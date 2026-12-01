//! Bestätigung der eigenen Sitzung (LLH-2174): `POST`/`GET /api/auth/confirm`.
//!
//! Gepinnt: Passwort (plus Code bei aktivem zweiten Faktor) bestätigt genau die aktuelle
//! Sitzung, jede Abweisung eines Faktors steht im Auth-Audit, ein fehlender Code ist 422 mit
//! `grund: "code_noetig"`, ein SSO-only-Konto kann sich so nicht bestätigen.

use axum::http::StatusCode;
use serde_json::{json, Value};

mod common;
use common::{anfrage, anfrage_json, benutzer_anlegen, login_cookie, setup_mit_pool};

const PFAD: &str = "/api/auth/confirm";

/// Eine Nicht-Admin-Benutzerin `nutzerin` (Passwort `nutzerinpw1`) mit Sitzung.
async fn nutzerin() -> (axum::Router, sqlx::SqlitePool, String) {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "nutzerin", "keine").await;
    let cookie = login_cookie(&app, "nutzerin", "nutzerinpw1").await;
    (app, pool, cookie)
}

/// Löscht das Fenster, das die Anmeldung gesetzt hat.
async fn fenster_leeren(pool: &sqlx::SqlitePool) {
    sqlx::query("UPDATE session SET bestaetigt_at = NULL")
        .execute(pool)
        .await
        .unwrap();
}

fn body(passwort: &str, code: Option<&str>) -> Value {
    json!({"password": passwort, "code": code})
}

async fn abgewiesen_zaehler(pool: &sqlx::SqlitePool) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM auth_audit WHERE ereignis = 'bestaetigung_abgewiesen'")
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn totp_an(pool: &sqlx::SqlitePool) -> String {
    let secret = lifeline_hub::auth::totp::neues_secret();
    sqlx::query(
        "UPDATE benutzer SET totp_secret = ?, totp_aktiviert = 1 WHERE benutzername = 'nutzerin'",
    )
    .bind(&secret)
    .execute(pool)
    .await
    .unwrap();
    secret
}

fn jetzt_unix() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
}

#[tokio::test]
async fn confirm_mit_richtigem_passwort_bestaetigt_die_sitzung() {
    let (app, pool, cookie) = nutzerin().await;
    fenster_leeren(&pool).await;
    let (s, v) = anfrage_json(&app, "GET", PFAD, &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["confirmed_until"], Value::Null);

    let (s, v) = anfrage_json(
        &app,
        "POST",
        PFAD,
        &cookie,
        Some(&body("nutzerinpw1", None)),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");

    let (s, v) = anfrage_json(&app, "GET", PFAD, &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["confirmed_until"].is_string(), "{v}");
    assert_eq!(abgewiesen_zaehler(&pool).await, 0);
}

#[tokio::test]
async fn confirm_mit_falschem_passwort_ist_422_und_steht_im_protokoll() {
    let (app, pool, cookie) = nutzerin().await;
    fenster_leeren(&pool).await;
    let (s, v) = anfrage_json(&app, "POST", PFAD, &cookie, Some(&body("daneben123", None))).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(abgewiesen_zaehler(&pool).await, 1);
    let (_, v) = anfrage_json(&app, "GET", PFAD, &cookie, None).await;
    assert_eq!(v["confirmed_until"], Value::Null, "nichts bestätigt");
}

#[tokio::test]
async fn confirm_mit_leerem_passwort_ist_400() {
    let (app, _pool, cookie) = nutzerin().await;
    let (s, v) = anfrage_json(&app, "POST", PFAD, &cookie, Some(&body("", None))).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
}

#[tokio::test]
async fn confirm_ohne_code_bei_totp_ist_422_code_noetig() {
    let (app, pool, cookie) = nutzerin().await;
    totp_an(&pool).await;
    fenster_leeren(&pool).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        PFAD,
        &cookie,
        Some(&body("nutzerinpw1", None)),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["grund"], "code_noetig");
    assert_eq!(abgewiesen_zaehler(&pool).await, 0, "keine Abweisung");
    let (_, v) = anfrage_json(&app, "GET", PFAD, &cookie, None).await;
    assert_eq!(v["code_required"], true);
}

#[tokio::test]
async fn confirm_mit_falschem_code_ist_422() {
    let (app, pool, cookie) = nutzerin().await;
    totp_an(&pool).await;
    fenster_leeren(&pool).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        PFAD,
        &cookie,
        Some(&body("nutzerinpw1", Some("000000"))),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_ne!(v["grund"], "code_noetig");
    assert_eq!(abgewiesen_zaehler(&pool).await, 1);
}

#[tokio::test]
async fn confirm_mit_richtigem_code_bestaetigt_und_der_code_gilt_nur_einmal() {
    let (app, pool, cookie) = nutzerin().await;
    let secret = totp_an(&pool).await;
    fenster_leeren(&pool).await;
    let code = lifeline_hub::auth::totp::generiere_code(&secret, jetzt_unix()).unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        PFAD,
        &cookie,
        Some(&body("nutzerinpw1", Some(&code))),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        PFAD,
        &cookie,
        Some(&body("nutzerinpw1", Some(&code))),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "Replay-Schutz: {v}");
}

#[tokio::test]
async fn confirm_sso_only_konto_ist_422() {
    let (app, pool, cookie) = nutzerin().await;
    sqlx::query("UPDATE benutzer SET passwort_hash = ? WHERE benutzername = 'nutzerin'")
        .bind(lifeline_hub::auth::PASSWORT_HASH_SSO_ONLY)
        .execute(&pool)
        .await
        .unwrap();
    let (s, v) = anfrage_json(&app, "POST", PFAD, &cookie, Some(&body("irgendwas", None))).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let (_, v) = anfrage_json(&app, "GET", PFAD, &cookie, None).await;
    assert_eq!(v["methods"], json!([]));
}

#[tokio::test]
async fn status_nennt_password_fuer_passwortkonto() {
    let (app, _pool, cookie) = nutzerin().await;
    let (s, v) = anfrage_json(&app, "GET", PFAD, &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["methods"], json!(["password"]));
    assert_eq!(v["code_required"], false);
    // Frisch angemeldet gilt als bestätigt.
    assert!(v["confirmed_until"].is_string(), "{v}");
}

#[tokio::test]
async fn confirm_ohne_sitzung_ist_401() {
    let (app, _pool, _cookie) = nutzerin().await;
    let (s, _) = anfrage(&app, "GET", PFAD, "", None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let (s, _) = anfrage_json(&app, "POST", PFAD, "", Some(&body("x", None))).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

// --- Passkey-Registrierung nur im Fenster (AUTH-01), ein Eintrag je Person (AUTH-07) ---

const REG_START: &str = "/api/auth/webauthn/register/start";
const REG_FINISH: &str = "/api/auth/webauthn/register/finish";

/// Der Zeremonie-Speicher ist prozessweit und hält höchstens einen Eintrag je Person
/// (`speichere_je_person`). `nutzerin` hat in jeder Test-Datenbank dieselbe ID: parallel liefen
/// die Tests einander die Einträge weg. Wer eine Zeremonie startet, läuft deshalb nacheinander.
static NACHEINANDER: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

async fn webauthn_aktivieren() -> tokio::sync::MutexGuard<'static, ()> {
    let reihe = NACHEINANDER.lock().await;
    lifeline_hub::auth::provider::registry::set_webauthn_konfiguriert(true);
    lifeline_hub::auth::webauthn::set_webauthn(
        lifeline_hub::auth::webauthn::baue("localhost", "https://localhost").unwrap(),
    );
    reihe
}

/// Sendet `methode uri` mit Sitzungs-Cookie (und weiteren Cookies) und optionalem JSON-Body;
/// liefert Status, Körper und die gesetzten Cookies.
async fn senden(
    app: &axum::Router,
    uri: &str,
    cookie: &str,
    body: Option<&str>,
) -> (StatusCode, Value, Vec<String>) {
    use axum::body::{to_bytes, Body};
    use axum::http::{header, Request};
    use tower::ServiceExt;
    let mut req = Request::builder()
        .method("POST")
        .uri(uri)
        .header(header::COOKIE, cookie.to_string());
    let body = match body {
        Some(b) => {
            req = req.header(header::CONTENT_TYPE, "application/json");
            Body::from(b.to_string())
        }
        None => Body::empty(),
    };
    let resp = app.clone().oneshot(req.body(body).unwrap()).await.unwrap();
    let status = resp.status();
    let gesetzt = resp
        .headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .map(|c| c.to_str().unwrap().to_string())
        .collect();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        gesetzt,
    )
}

fn reg_cookie(gesetzt: &[String]) -> String {
    gesetzt
        .iter()
        .find(|c| c.starts_with("webauthn_reg="))
        .expect("Cookie webauthn_reg erwartet")
        .split(';')
        .next()
        .unwrap()
        .to_string()
}

#[tokio::test]
async fn register_start_ohne_bestaetigung_ist_422_bestaetigung_noetig() {
    let _reihe = webauthn_aktivieren().await;
    let (app, pool, cookie) = nutzerin().await;
    fenster_leeren(&pool).await;
    let (s, v, gesetzt) = senden(&app, REG_START, &cookie, None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["grund"], "bestaetigung_noetig");
    assert!(gesetzt.is_empty(), "keine Zeremonie ohne Bestätigung");
}

#[tokio::test]
async fn register_start_nach_bestaetigung_liefert_ccr() {
    let _reihe = webauthn_aktivieren().await;
    let (app, pool, cookie) = nutzerin().await;
    fenster_leeren(&pool).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        PFAD,
        &cookie,
        Some(&body("nutzerinpw1", None)),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let (s, v, gesetzt) = senden(&app, REG_START, &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["publicKey"]["challenge"].is_string(), "{v}");
    assert!(gesetzt.iter().any(|c| c.starts_with("webauthn_reg=")));
}

#[tokio::test]
async fn register_start_nimmt_bezeichnung_im_body() {
    let _reihe = webauthn_aktivieren().await;
    let (app, _pool, cookie) = nutzerin().await;
    let (s, v, _) = senden(
        &app,
        REG_START,
        &cookie,
        Some(r#"{"label":"  Mein Laptop "}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v, _) = senden(&app, REG_START, &cookie, Some("{}")).await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

#[tokio::test]
async fn zu_lange_bezeichnung_ist_400() {
    let _reihe = webauthn_aktivieren().await;
    let (app, _pool, cookie) = nutzerin().await;
    let zu_lang = json!({"label": "ä".repeat(81)}).to_string();
    let (s, v, gesetzt) = senden(&app, REG_START, &cookie, Some(&zu_lang)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    assert!(gesetzt.is_empty());
    let genau = json!({"label": "ä".repeat(80)}).to_string();
    let (s, v, _) = senden(&app, REG_START, &cookie, Some(&genau)).await;
    assert_eq!(s, StatusCode::OK, "80 Zeichen sind erlaubt: {v}");
}

#[tokio::test]
async fn register_finish_mit_cookie_einer_anderen_person_ist_422() {
    // Fremder, verbrauchter, unbekannter oder fehlender Eintrag ist ein Zustand, kein Feldfehler
    // (`src/AGENTS.md`, Statuscode-Konvention), wie bei der Bestätigung per Passkey.
    let _reihe = webauthn_aktivieren().await;
    let (app, pool, cookie_a) = nutzerin().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let _ = pool;
    let (s, v, gesetzt) = senden(&app, REG_START, &cookie_a, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let reg = reg_cookie(&gesetzt);

    let finish = json!({
        "id": "AAAA", "rawId": "AAAA", "type": "public-key",
        "response": {"attestationObject": "AAAA", "clientDataJSON": "AAAA"},
        "extensions": {}
    })
    .to_string();
    let (s, v, _) = senden(&app, REG_FINISH, &format!("{admin}; {reg}"), Some(&finish)).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Registrierung abgelaufen oder unbekannt");

    // Der Eintrag ist verbraucht, auch für die Besitzerin.
    let (s, v, _) = senden(
        &app,
        REG_FINISH,
        &format!("{cookie_a}; {reg}"),
        Some(&finish),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Registrierung abgelaufen oder unbekannt");

    // Unbekannter Schlüssel und gar kein Cookie.
    let (s, v, _) = senden(
        &app,
        REG_FINISH,
        &format!("{cookie_a}; webauthn_reg=unbekannt"),
        Some(&finish),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let (s, v, _) = senden(&app, REG_FINISH, &cookie_a, Some(&finish)).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Keine laufende Registrierung");
}

// --- Bestätigung per Passkey (`/api/auth/confirm/passkey/start|finish`) ---

const BEST_START: &str = "/api/auth/confirm/passkey/start";
const BEST_FINISH: &str = "/api/auth/confirm/passkey/finish";

fn assertion_body() -> String {
    json!({
        "id": "AAAA", "rawId": "AAAA", "type": "public-key",
        "response": {
            "authenticatorData": "AAAA", "clientDataJSON": "AAAA",
            "signature": "AAAA", "userHandle": null
        },
        "extensions": {}
    })
    .to_string()
}

/// Echter `Passkey` aus einer synthetischen `Credential` (kryptografisch ungültig, reicht für
/// den Start der Zeremonie).
fn test_passkey(cred_id: &[u8]) -> webauthn_rs::prelude::Passkey {
    use webauthn_rs_core::proto::{
        AttestationFormat, COSEAlgorithm, COSEEC2Key, COSEKey, COSEKeyType, Credential, ECDSACurve,
        ParsedAttestation, RegisteredExtensions, UserVerificationPolicy,
    };
    webauthn_rs::prelude::Passkey::from(Credential {
        cred_id: cred_id.to_vec().into(),
        cred: COSEKey {
            type_: COSEAlgorithm::ES256,
            key: COSEKeyType::EC_EC2(COSEEC2Key {
                curve: ECDSACurve::SECP256R1,
                x: vec![7u8; 32].into(),
                y: vec![9u8; 32].into(),
            }),
        },
        counter: 0,
        transports: None,
        user_verified: true,
        backup_eligible: false,
        backup_state: false,
        registration_policy: UserVerificationPolicy::Required,
        extensions: RegisteredExtensions::none(),
        attestation: ParsedAttestation::default(),
        attestation_format: AttestationFormat::None,
    })
}

async fn benutzer_id(pool: &sqlx::SqlitePool, name: &str) -> i64 {
    sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = ?")
        .bind(name)
        .fetch_one(pool)
        .await
        .unwrap()
}

fn best_cookie(gesetzt: &[String]) -> String {
    gesetzt
        .iter()
        .find(|c| c.starts_with("webauthn_confirm="))
        .expect("Cookie webauthn_confirm erwartet")
        .split(';')
        .next()
        .unwrap()
        .to_string()
}

#[tokio::test]
async fn passkey_start_ohne_passkeys_ist_422() {
    let _reihe = webauthn_aktivieren().await;
    let (app, pool, cookie) = nutzerin().await;
    let (s, v, gesetzt) = senden(&app, BEST_START, &cookie, None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Für dieses Konto ist kein Passkey hinterlegt.");
    assert!(gesetzt.is_empty());
    assert_eq!(abgewiesen_zaehler(&pool).await, 0);
}

#[tokio::test]
async fn passkey_start_mit_passkey_liefert_challenge_und_cookie() {
    let _reihe = webauthn_aktivieren().await;
    let (app, pool, cookie) = nutzerin().await;
    let id = benutzer_id(&pool, "nutzerin").await;
    lifeline_hub::auth::webauthn::storage::speichere_passkey(
        &pool,
        id,
        &test_passkey(b"best-cred-1"),
        "",
    )
    .await
    .unwrap();
    let (s, v, gesetzt) = senden(&app, BEST_START, &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["publicKey"]["challenge"].is_string(), "{v}");
    let roh = gesetzt
        .iter()
        .find(|c| c.starts_with("webauthn_confirm="))
        .unwrap();
    assert!(roh.contains("Path=/api/auth/confirm"), "{roh}");
    assert!(roh.contains("HttpOnly"), "{roh}");
}

#[tokio::test]
async fn passkey_start_ohne_sitzung_ist_401() {
    let _reihe = webauthn_aktivieren().await;
    let (app, _pool, _cookie) = nutzerin().await;
    let (s, _, _) = senden(&app, BEST_START, "", None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn passkey_finish_ohne_cookie_ist_422() {
    let _reihe = webauthn_aktivieren().await;
    let (app, pool, cookie) = nutzerin().await;
    let (s, v, _) = senden(&app, BEST_FINISH, &cookie, Some(&assertion_body())).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Bestätigung abgelaufen oder unbekannt.");
    assert_eq!(
        abgewiesen_zaehler(&pool).await,
        0,
        "keine Zeremonie, kein Eintrag"
    );
}

#[tokio::test]
async fn passkey_finish_mit_unbekanntem_cookie_ist_422_ohne_eintrag() {
    let _reihe = webauthn_aktivieren().await;
    let (app, pool, cookie) = nutzerin().await;
    let (s, v, _) = senden(
        &app,
        BEST_FINISH,
        &format!("{cookie}; webauthn_confirm=gibt-es-nicht"),
        Some(&assertion_body()),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Bestätigung abgelaufen oder unbekannt.");
    assert_eq!(abgewiesen_zaehler(&pool).await, 0);
}

#[tokio::test]
async fn passkey_finish_mit_fremdem_cookie_ist_422_und_steht_im_protokoll() {
    use lifeline_hub::auth::webauthn::state::{speichere_je_person, CeremonyZustand};
    let _reihe = webauthn_aktivieren().await;
    let (app, pool, cookie) = nutzerin().await;
    let eigene = benutzer_id(&pool, "nutzerin").await;
    let fremde = benutzer_id(&pool, "admin").await;
    let (_, auth) = lifeline_hub::auth::webauthn::webauthn()
        .unwrap()
        .start_passkey_authentication(&[test_passkey(b"fremd-cred")])
        .unwrap();
    speichere_je_person(
        fremde,
        "fremder-schluessel".to_string(),
        CeremonyZustand::Bestaetigung {
            auth,
            benutzer_id: fremde,
        },
    )
    .unwrap();
    assert_ne!(eigene, fremde);

    let (s, v, _) = senden(
        &app,
        BEST_FINISH,
        &format!("{cookie}; webauthn_confirm=fremder-schluessel"),
        Some(&assertion_body()),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Bestätigung mit Passkey fehlgeschlagen.");
    assert_eq!(abgewiesen_zaehler(&pool).await, 1);
}

#[tokio::test]
async fn passkey_finish_mit_ungueltiger_assertion_ist_422_und_steht_im_protokoll() {
    let _reihe = webauthn_aktivieren().await;
    let (app, pool, cookie) = nutzerin().await;
    let id = benutzer_id(&pool, "nutzerin").await;
    lifeline_hub::auth::webauthn::storage::speichere_passkey(
        &pool,
        id,
        &test_passkey(b"best-cred-2"),
        "",
    )
    .await
    .unwrap();
    fenster_leeren(&pool).await;
    let (s, _, gesetzt) = senden(&app, BEST_START, &cookie, None).await;
    assert_eq!(s, StatusCode::OK);
    let best = best_cookie(&gesetzt);

    let (s, v, _) = senden(
        &app,
        BEST_FINISH,
        &format!("{cookie}; {best}"),
        Some(&assertion_body()),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Bestätigung mit Passkey fehlgeschlagen.");
    assert_eq!(abgewiesen_zaehler(&pool).await, 1);
    let (_, v) = anfrage_json(&app, "GET", PFAD, &cookie, None).await;
    assert_eq!(v["confirmed_until"], Value::Null, "nichts bestätigt");
}
