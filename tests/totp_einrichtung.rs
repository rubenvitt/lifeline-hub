//! TOTP-Einrichtung nur mit dem aktuellen Passwort (LFH-1013): `POST /api/auth/totp/enroll/start`.
//!
//! Ohne diese Prüfung richtete jemand mit einer fremden Sitzung (unbeaufsichtigter Fükw,
//! entwendetes Tablet) auf einem Konto ohne Zweitfaktor seinen eigenen Authenticator ein und
//! sperrte den Eigentümer aus. Gepinnt ist: ohne gültiges Passwort entsteht kein Secret.
//!
//! Dazu Frist, Fehlversuche und Zugangsprotokoll der Einrichtung (LLH-2175): ein begonnenes
//! Secret gilt nur [`schutz::EINRICHTUNG_FRIST_SEKUNDEN`] und höchstens
//! [`schutz::MAX_FEHLVERSUCHE`] Versuche lang, sonst rät dieselbe fremde Sitzung den Code von
//! `enroll/finish`.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use tower::ServiceExt;

use crate::common;
use common::{anfrage, benutzer_anlegen, login_cookie, setup_mit_pool};
use lifeline_hub::auth::totp::schutz;

const PFAD: &str = "/api/auth/totp/enroll/start";

fn body(passwort: &str) -> String {
    format!(r#"{{"passwort":"{passwort}"}}"#)
}

/// Legt eine Nicht-Admin-Benutzerin an und meldet sie an. `benutzer_anlegen` vergibt das
/// Passwort `<name>pw1`.
async fn nutzerin(app: &axum::Router) -> String {
    let admin = login_cookie(app, "admin", "startpw12").await;
    benutzer_anlegen(app, &admin, "nutzerin", "keine").await;
    login_cookie(app, "nutzerin", "nutzerinpw1").await
}

async fn secret_von(pool: &sqlx::SqlitePool, benutzername: &str) -> Option<String> {
    sqlx::query_scalar("SELECT totp_secret FROM benutzer WHERE benutzername = ?")
        .bind(benutzername)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// `enroll/start` von der Quelle `ip`.
async fn start_von(app: &axum::Router, ip: &str, cookie: &str, passwort: &str) -> StatusCode {
    let mut req = Request::builder()
        .method("POST")
        .uri(PFAD)
        .header(header::COOKIE, cookie)
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body(passwort)))
        .unwrap();
    let peer: std::net::SocketAddr = format!("{ip}:40000").parse().unwrap();
    req.extensions_mut()
        .insert(axum::extract::ConnectInfo(peer));
    app.clone().oneshot(req).await.unwrap().status()
}

#[tokio::test]
async fn mit_korrektem_passwort_liefert_start_das_secret() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;

    let (status, json) = anfrage(&app, "POST", PFAD, &cookie, Some(&body("nutzerinpw1"))).await;
    assert_eq!(status, StatusCode::OK);
    let secret = json["secret_base32"]
        .as_str()
        .expect("secret_base32 erwartet");
    assert_eq!(secret_von(&pool, "nutzerin").await.as_deref(), Some(secret));
}

#[tokio::test]
async fn ohne_body_ist_400_und_speichert_kein_secret() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;

    let (status, _) = anfrage(&app, "POST", PFAD, &cookie, None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(secret_von(&pool, "nutzerin").await, None);
}

#[tokio::test]
async fn leeres_passwort_ist_400_und_speichert_kein_secret() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;

    let (status, _) = anfrage(&app, "POST", PFAD, &cookie, Some(&body(""))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(secret_von(&pool, "nutzerin").await, None);
}

/// 422, nicht 401: die Sitzung ist gültig, ein 401 ließe die Sitzungswache des Frontends abmelden.
#[tokio::test]
async fn falsches_passwort_ist_422_und_speichert_kein_secret() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;

    let (status, _) = anfrage(&app, "POST", PFAD, &cookie, Some(&body("falsch123"))).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(secret_von(&pool, "nutzerin").await, None);
}

/// Ein falsches Passwort zählt in die Sperre je Quelle, sonst wäre `enroll/start` ein
/// ungebremster Rateweg für jeden, der ein Cookie hat.
#[tokio::test]
async fn falsche_passwoerter_sperren_die_quelle() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    // Eigene Adresse je Test: die Sperre je Quelle ist prozessweit.
    let quelle = "198.51.100.131";

    for i in 0..lifeline_hub::auth::rate_limit::MAX_FEHLVERSUCHE {
        let status = start_von(&app, quelle, &cookie, "falsch123").await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "Versuch {i}");
    }
    let status = start_von(&app, quelle, &cookie, "nutzerinpw1").await;
    assert_eq!(
        status,
        StatusCode::TOO_MANY_REQUESTS,
        "die gesperrte Quelle kommt auch mit dem richtigen Passwort nicht durch"
    );
    assert_eq!(secret_von(&pool, "nutzerin").await, None);
    assert_eq!(
        audit_ereignisse(&pool).await.len(),
        lifeline_hub::auth::rate_limit::MAX_FEHLVERSUCHE as usize,
        "je falsches Passwort eine Zeile, die 429 schreibt keine (LLH-2175)"
    );
}

/// Ein SSO-only-Konto hat kein lokales Passwort und kann keines nennen. TOTP schützt nur den
/// Passwort-Login; dort einzurichten hätte keine Wirkung.
#[tokio::test]
async fn sso_only_konto_kann_kein_totp_einrichten() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    sqlx::query("UPDATE benutzer SET passwort_hash = ? WHERE benutzername = 'nutzerin'")
        .bind(lifeline_hub::auth::PASSWORT_HASH_SSO_ONLY)
        .execute(&pool)
        .await
        .unwrap();

    for passwort in [
        "irgendwas1",
        "nutzerinpw1",
        lifeline_hub::auth::PASSWORT_HASH_SSO_ONLY,
    ] {
        let (status, _) = anfrage(&app, "POST", PFAD, &cookie, Some(&body(passwort))).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{passwort}");
    }
    assert_eq!(secret_von(&pool, "nutzerin").await, None);
}

#[tokio::test]
async fn deaktivierter_passwort_provider_ist_403_und_speichert_kein_secret() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    sqlx::query(
        "INSERT INTO auth_provider (id, aktiviert) VALUES ('passwort', 0) \
         ON CONFLICT(id) DO UPDATE SET aktiviert = 0",
    )
    .execute(&pool)
    .await
    .unwrap();

    let (status, _) = anfrage(&app, "POST", PFAD, &cookie, Some(&body("nutzerinpw1"))).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(secret_von(&pool, "nutzerin").await, None);
    assert_eq!(
        audit_ereignisse(&pool).await,
        vec![],
        "403 prüft kein Passwort"
    );
}

// ===== Frist, Fehlversuche und Zugangsprotokoll (LLH-2175) =====

/// `(totp_fehlversuche, totp_gesperrt_bis, totp_einrichtung_seit)` der Nutzerin.
async fn zaehler_von(pool: &sqlx::SqlitePool) -> (i64, Option<i64>, Option<String>) {
    sqlx::query_as(
        "SELECT totp_fehlversuche, totp_gesperrt_bis, totp_einrichtung_seit \
         FROM benutzer WHERE benutzername = 'nutzerin'",
    )
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Belegt Zähler und Sperre der Nutzerin vor, als hätte sie zuvor Fehlversuche gesammelt.
async fn zaehler_vorbelegen(pool: &sqlx::SqlitePool) {
    sqlx::query(
        "UPDATE benutzer SET totp_fehlversuche = 3, totp_gesperrt_bis = unixepoch() + 600 \
         WHERE benutzername = 'nutzerin'",
    )
    .execute(pool)
    .await
    .unwrap();
}

/// `(ereignis, provider)` der Zugangsspur zur Nutzerin, in Reihenfolge; prüft dabei, dass jede
/// Zeile den Benutzer selbst trägt.
async fn audit_ereignisse(pool: &sqlx::SqlitePool) -> Vec<(String, String)> {
    let zeilen: Vec<(String, String, Option<i64>)> = sqlx::query_as(
        "SELECT a.ereignis, a.provider, a.benutzer_id FROM auth_audit a \
         WHERE a.benutzername = 'nutzerin' AND a.ereignis NOT IN ('login_ok', 'logout') \
         ORDER BY a.id",
    )
    .fetch_all(pool)
    .await
    .unwrap();
    let id: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'nutzerin'")
        .fetch_one(pool)
        .await
        .unwrap();
    zeilen
        .into_iter()
        .map(|(ereignis, provider, benutzer_id)| {
            assert_eq!(benutzer_id, Some(id), "{ereignis} trägt den Benutzer");
            (ereignis, provider)
        })
        .collect()
}

fn paar(ereignis: &str, provider: &str) -> (String, String) {
    (ereignis.to_string(), provider.to_string())
}

#[tokio::test]
async fn start_setzt_den_zeitstempel_der_einrichtung() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;

    let (status, _) = anfrage(&app, "POST", PFAD, &cookie, Some(&body("nutzerinpw1"))).await;
    assert_eq!(status, StatusCode::OK);
    let frisch: bool = sqlx::query_scalar(
        "SELECT totp_einrichtung_seit BETWEEN datetime('now', '-1 minute') AND datetime('now') \
         FROM benutzer WHERE benutzername = 'nutzerin'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(
        frisch,
        "der Zeitstempel ist gesetzt und aktuell: {:?}",
        zaehler_von(&pool).await
    );
}

/// Wer mit richtigem Passwort neu beginnt, hat sich ausgewiesen und soll nicht auf eine Sperre
/// aus verworfenen Versuchen warten.
#[tokio::test]
async fn start_raeumt_zaehler_und_sperre() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    zaehler_vorbelegen(&pool).await;

    let (status, _) = anfrage(&app, "POST", PFAD, &cookie, Some(&body("nutzerinpw1"))).await;
    assert_eq!(status, StatusCode::OK);
    let (fehlversuche, gesperrt_bis, _) = zaehler_von(&pool).await;
    assert_eq!((fehlversuche, gesperrt_bis), (0, None));
}

/// Bei aktivem TOTP gehören Zähler und Sperre der Anmeldung; ein Start darf sie nicht räumen,
/// sonst umginge ein Passwortkenner die Sperre des zweiten Faktors.
#[tokio::test]
async fn start_bei_aktivem_totp_laesst_zaehler_und_sperre_stehen() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    sqlx::query(
        "UPDATE benutzer SET totp_secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', totp_aktiviert = 1 \
         WHERE benutzername = 'nutzerin'",
    )
    .execute(&pool)
    .await
    .unwrap();
    zaehler_vorbelegen(&pool).await;
    let vorher = zaehler_von(&pool).await;

    let (status, _) = anfrage(&app, "POST", PFAD, &cookie, Some(&body("nutzerinpw1"))).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(zaehler_von(&pool).await, vorher);
}

#[tokio::test]
async fn falsches_passwort_schreibt_einrichtung_abgewiesen() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;

    let (status, _) = anfrage(&app, "POST", PFAD, &cookie, Some(&body("falsch123"))).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        audit_ereignisse(&pool).await,
        vec![paar("zweitfaktor_einrichtung_abgewiesen", "passwort")]
    );
}

/// Ein leeres Passwort hat nichts geprüft und schreibt nichts, wie beim Passwortwechsel.
#[tokio::test]
async fn leeres_passwort_schreibt_kein_audit() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;

    let (status, _) = anfrage(&app, "POST", PFAD, &cookie, Some(&body(""))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(audit_ereignisse(&pool).await, vec![]);
}

const FINISH: &str = "/api/auth/totp/enroll/finish";
const NEU_BEGINNEN: &str = "Keine offene Einrichtung. Bitte neu beginnen.";

fn jetzt_unix() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
}

/// Beginnt die Einrichtung der Nutzerin und liefert das Secret.
async fn einrichtung_beginnen(app: &axum::Router, cookie: &str) -> String {
    let (status, json) = anfrage(app, "POST", PFAD, cookie, Some(&body("nutzerinpw1"))).await;
    assert_eq!(status, StatusCode::OK);
    json["secret_base32"].as_str().unwrap().to_string()
}

async fn bestaetigen(
    app: &axum::Router,
    cookie: &str,
    code: &str,
) -> (StatusCode, serde_json::Value) {
    anfrage(
        app,
        "POST",
        FINISH,
        cookie,
        Some(&format!(r#"{{"code":"{code}"}}"#)),
    )
    .await
}

fn richtiger_code(secret: &str) -> String {
    lifeline_hub::auth::totp::generiere_code(secret, jetzt_unix()).unwrap()
}

/// Ein Code, der in keinem Zeitschritt um jetzt gilt (±2, damit auch ein Schrittwechsel zwischen
/// Test und Server ihn nicht gültig macht).
fn falscher_code(secret: &str) -> String {
    let jetzt = jetzt_unix();
    let gueltig: Vec<String> = (0..5)
        .map(|i| lifeline_hub::auth::totp::generiere_code(secret, jetzt + i * 30 - 60).unwrap())
        .collect();
    (0..10)
        .map(|i| format!("{i}{i}{i}{i}{i}{i}"))
        .find(|c| !gueltig.contains(c))
        .unwrap()
}

async fn totp_aktiv(pool: &sqlx::SqlitePool) -> bool {
    sqlx::query_scalar("SELECT totp_aktiviert FROM benutzer WHERE benutzername = 'nutzerin'")
        .fetch_one(pool)
        .await
        .unwrap()
}

fn fehlermeldung(json: &serde_json::Value) -> &str {
    json["error"].as_str().unwrap_or_default()
}

#[tokio::test]
async fn fuenf_falsche_codes_verwerfen_die_einrichtung() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    let secret = einrichtung_beginnen(&app, &cookie).await;
    let falsch = falscher_code(&secret);

    for i in 1..schutz::MAX_FEHLVERSUCHE {
        let (status, json) = bestaetigen(&app, &cookie, &falsch).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "Versuch {i}");
        assert_eq!(fehlermeldung(&json), "Code ungültig", "Versuch {i}");
    }
    let (status, json) = bestaetigen(&app, &cookie, &falsch).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        fehlermeldung(&json),
        NEU_BEGINNEN,
        "der letzte freie Versuch verwirft"
    );
    assert_eq!(secret_von(&pool, "nutzerin").await, None);

    let (status, json) = bestaetigen(&app, &cookie, &richtiger_code(&secret)).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(fehlermeldung(&json), NEU_BEGINNEN);
    assert!(
        !totp_aktiv(&pool).await,
        "ein danach richtiger Code aktiviert nichts"
    );
}

#[tokio::test]
async fn vier_falsche_codes_dann_der_richtige_aktivieren() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    let secret = einrichtung_beginnen(&app, &cookie).await;
    let falsch = falscher_code(&secret);
    for _ in 1..schutz::MAX_FEHLVERSUCHE {
        bestaetigen(&app, &cookie, &falsch).await;
    }

    let (status, json) = bestaetigen(&app, &cookie, &richtiger_code(&secret)).await;
    assert_eq!(status, StatusCode::OK, "{json}");
    assert_eq!(json["recovery_codes"].as_array().unwrap().len(), 10);
    assert!(totp_aktiv(&pool).await);
    let (fehlversuche, gesperrt_bis, seit) = zaehler_von(&pool).await;
    assert_eq!((fehlversuche, gesperrt_bis, seit), (0, None, None));
}

#[tokio::test]
async fn abgelaufene_einrichtung_laesst_sich_nicht_aktivieren() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    let secret = einrichtung_beginnen(&app, &cookie).await;
    sqlx::query(
        "UPDATE benutzer SET totp_einrichtung_seit = datetime('now', '-16 minutes') \
         WHERE benutzername = 'nutzerin'",
    )
    .execute(&pool)
    .await
    .unwrap();

    let (status, json) = bestaetigen(&app, &cookie, &richtiger_code(&secret)).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(fehlermeldung(&json), NEU_BEGINNEN);
    assert_eq!(secret_von(&pool, "nutzerin").await, None);
    assert!(!totp_aktiv(&pool).await);
}

/// Ein Secret aus der Zeit vor der Frist (Spalte leer) gilt als abgelaufen.
#[tokio::test]
async fn einrichtung_ohne_zeitstempel_gilt_als_abgelaufen() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    let secret = einrichtung_beginnen(&app, &cookie).await;
    sqlx::query("UPDATE benutzer SET totp_einrichtung_seit = NULL WHERE benutzername = 'nutzerin'")
        .execute(&pool)
        .await
        .unwrap();

    let (status, json) = bestaetigen(&app, &cookie, &richtiger_code(&secret)).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(fehlermeldung(&json), NEU_BEGINNEN);
    assert_eq!(secret_von(&pool, "nutzerin").await, None);
}

#[tokio::test]
async fn ohne_begonnene_einrichtung_meldet_neu_beginnen() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;

    let (status, json) = bestaetigen(&app, &cookie, "123456").await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(fehlermeldung(&json), NEU_BEGINNEN);
    assert_eq!(
        audit_ereignisse(&pool).await,
        vec![],
        "kein Code geprüft, keine Zeile"
    );
}

#[tokio::test]
async fn nach_dem_verwerfen_fuehrt_ein_neustart_zum_ziel() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    let secret = einrichtung_beginnen(&app, &cookie).await;
    let falsch = falscher_code(&secret);
    for _ in 0..schutz::MAX_FEHLVERSUCHE {
        bestaetigen(&app, &cookie, &falsch).await;
    }
    assert_eq!(secret_von(&pool, "nutzerin").await, None);

    let neu = einrichtung_beginnen(&app, &cookie).await;
    let (status, json) = bestaetigen(&app, &cookie, &richtiger_code(&neu)).await;
    assert_eq!(status, StatusCode::OK, "{json}");
    assert!(totp_aktiv(&pool).await);
}

/// Gleichzeitige Fehlcodes: höchstens die Schwelle kommt zur Codeprüfung, danach ist das Secret
/// weg. Sonst schickte eine fremde Sitzung ihre Rateversuche einfach auf einmal.
#[tokio::test]
async fn gleichzeitige_falsche_codes_pruefen_hoechstens_fuenf() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    let secret = einrichtung_beginnen(&app, &cookie).await;
    let falsch = falscher_code(&secret);

    let laeufe: Vec<_> = (0..40)
        .map(|_| {
            let app = app.clone();
            let cookie = cookie.clone();
            let falsch = falsch.clone();
            tokio::spawn(async move { bestaetigen(&app, &cookie, &falsch).await.0 })
        })
        .collect();
    for lauf in laeufe {
        assert_eq!(lauf.await.unwrap(), StatusCode::UNPROCESSABLE_ENTITY);
    }

    let geprueft = audit_ereignisse(&pool)
        .await
        .into_iter()
        .filter(|(e, _)| e == "zweitfaktor_einrichtung_abgewiesen")
        .count();
    assert!(
        geprueft <= schutz::MAX_FEHLVERSUCHE as usize,
        "{geprueft} Codes geprüft"
    );
    assert_eq!(secret_von(&pool, "nutzerin").await, None);
    assert!(!totp_aktiv(&pool).await);
}

#[tokio::test]
async fn aktivierung_und_fehlcode_stehen_im_zugangsprotokoll() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = nutzerin(&app).await;
    let secret = einrichtung_beginnen(&app, &cookie).await;

    bestaetigen(&app, &cookie, &falscher_code(&secret)).await;
    let (status, _) = bestaetigen(&app, &cookie, &richtiger_code(&secret)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        audit_ereignisse(&pool).await,
        vec![
            paar("zweitfaktor_einrichtung_abgewiesen", "totp"),
            paar("zweitfaktor_aktiviert", "totp"),
        ]
    );
}
