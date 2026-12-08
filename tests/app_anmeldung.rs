//! Anmeldung der macOS-Hülle im Systembrowser (LFH-818): Einmalcode ausstellen und einlösen.
//!
//! Spec: `openspec/changes/lfh-818-anmeldung-im-systembrowser/specs/anmeldung-systembrowser/`.
//! Der Browser (Cookie A) stellt einen an die `challenge` gebundenen Code aus, die Hülle löst ihn
//! mit dem `verifier` in einem anderen Cookie-Speicher ein.

use axum::body::{to_bytes, Body};
use axum::extract::ConnectInfo;
use axum::http::{header, Request, StatusCode};
use lifeline_hub::auth::huelle::state::{speichere_mit_ablauf, CodeEintrag};
use lifeline_hub::auth::session::hash_token;
use serde_json::{json, Value};
use std::net::SocketAddr;
use std::time::Instant;
use tokio::sync::{Mutex, MutexGuard};
use tower::ServiceExt;

use crate::common;
use common::{anfrage, benutzer_anlegen, login_cookie, setup_mit_pool};

// RFC 7636, Anhang B.
const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const FREMDER_VERIFIER: &str = "eBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

/// Der Code-Speicher ist prozessweit, und seit LFH-919 hat jede Person nur einen offenen Code.
/// Die Tests laufen gegen je eigene Datenbanken, in denen `admin` dieselbe id hat: parallel
/// machte ein Test den Code des anderen ungültig. Deshalb nacheinander.
static NACHEINANDER: Mutex<()> = Mutex::const_new(());

async fn aufbau() -> (MutexGuard<'static, ()>, axum::Router, sqlx::SqlitePool) {
    let reihe = NACHEINANDER.lock().await;
    let (app, pool) = setup_mit_pool().await;
    (reihe, app, pool)
}

struct Antwort {
    status: StatusCode,
    set_cookie: Option<String>,
    /// Der ganze `Set-Cookie`-Kopf samt Attributen (`Max-Age` …).
    set_cookie_voll: Option<String>,
    body: Value,
}

/// POST ohne Hilfs-Header, optional mit Cookie und Absenderadresse (für das Rate-Limit).
async fn post(
    app: &axum::Router,
    uri: &str,
    cookie: Option<&str>,
    body: &Value,
    peer: Option<SocketAddr>,
) -> Antwort {
    let mut req = Request::builder()
        .method("POST")
        .uri(uri)
        .header(header::CONTENT_TYPE, "application/json");
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    let mut req = req.body(Body::from(body.to_string())).unwrap();
    if let Some(p) = peer {
        req.extensions_mut().insert(ConnectInfo(p));
    }
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let set_cookie_voll = resp
        .headers()
        .get(header::SET_COOKIE)
        .map(|v| v.to_str().unwrap().to_string());
    let set_cookie = set_cookie_voll
        .as_deref()
        .map(|v| v.split(';').next().unwrap().to_string());
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    Antwort {
        status,
        set_cookie,
        set_cookie_voll,
        body: serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    }
}

async fn code_ausstellen(app: &axum::Router, cookie: &str, challenge: &str) -> String {
    let a = post(
        app,
        "/api/auth/app-code",
        Some(cookie),
        &json!({ "challenge": challenge }),
        None,
    )
    .await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    a.body["code"].as_str().unwrap().to_string()
}

async fn einloesen(app: &axum::Router, code: &str, verifier: &str) -> Antwort {
    post(
        app,
        "/api/auth/app-code/redeem",
        None,
        &json!({ "code": code, "verifier": verifier }),
        None,
    )
    .await
}

async fn me_status(app: &axum::Router, cookie: &str) -> (StatusCode, Value) {
    anfrage(app, "GET", "/api/auth/me", cookie, None).await
}

fn token_hash(cookie: &str) -> String {
    hash_token(
        cookie
            .strip_prefix("lifeline_sid=")
            .expect("Sitzungs-Cookie"),
    )
}

/// Höchstdauer und Ende der Sitzung hinter `cookie`, wie die DB sie speichert (LLH-2322).
async fn sitzung_grenzen(pool: &sqlx::SqlitePool, cookie: &str) -> (String, String) {
    sqlx::query_as("SELECT hoechstens_bis, expires_at FROM session WHERE token_hash = ?")
        .bind(token_hash(cookie))
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Eine Browsersitzung, deren Höchstdauer in drei Tagen erreicht ist und die ohne Benutzung in
/// zwei Tagen endet; liefert die Höchstdauer.
async fn hoechstdauer_in_drei_tagen(pool: &sqlx::SqlitePool, cookie: &str) -> String {
    sqlx::query(
        "UPDATE session SET hoechstens_bis = datetime('now', '+3 days'), \
                            expires_at = datetime('now', '+2 days') WHERE token_hash = ?",
    )
    .bind(token_hash(cookie))
    .execute(pool)
    .await
    .unwrap();
    sitzung_grenzen(pool, cookie).await.0
}

async fn audit(pool: &sqlx::SqlitePool) -> Vec<(String, Option<i64>, String)> {
    sqlx::query_as("SELECT ereignis, benutzer_id, provider FROM auth_audit ORDER BY id")
        .fetch_all(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn ausstellen_ohne_sitzung_ist_401() {
    let (_reihe, app, _pool) = aufbau().await;
    let a = post(
        &app,
        "/api/auth/app-code",
        None,
        &json!({ "challenge": CHALLENGE }),
        None,
    )
    .await;
    assert_eq!(a.status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn challenge_in_falscher_form_ist_400() {
    let (_reihe, app, _pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    for falsch in [
        "",
        "kurz",
        &CHALLENGE[..42],
        "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw+cM",
    ] {
        let a = post(
            &app,
            "/api/auth/app-code",
            Some(&browser),
            &json!({ "challenge": falsch }),
            None,
        )
        .await;
        assert_eq!(a.status, StatusCode::BAD_REQUEST, "challenge {falsch:?}");
    }
}

#[tokio::test]
async fn passender_verifier_ergibt_eigene_sitzung_und_browsersitzung_bleibt() {
    let (_reihe, app, pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;
    assert_eq!(code.len(), 64);

    let a = einloesen(&app, &code, VERIFIER).await;
    assert_eq!(a.status, StatusCode::NO_CONTENT);
    let app_cookie = a.set_cookie.expect("Sitzungs-Cookie");
    assert!(app_cookie.starts_with("lifeline_sid="));
    assert_ne!(app_cookie, browser, "die App bekommt eine eigene Sitzung");

    let (status, me) = me_status(&app, &app_cookie).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(me["benutzername"], "admin");
    assert_eq!(me_status(&app, &browser).await.0, StatusCode::OK);

    let admin_id: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&pool)
        .await
        .unwrap();
    let spur = audit(&pool).await;
    assert_eq!(
        spur.last().unwrap(),
        &(
            "login_ok".to_string(),
            Some(admin_id),
            "systembrowser".to_string()
        )
    );
}

/// LLH-2176, LLH-2322: Die App erbt die Höchstdauer der Browsersitzung, aus der der Code kam,
/// und gleitet bis dorthin selbst. Sonst prägte sich jede Sitzung ohne Anmeldung einen Nachfolger
/// mit voller Höchstdauer.
#[tokio::test]
async fn eingeloeste_sitzung_erbt_hoechstdauer_und_gleitet_selbst() {
    let (_reihe, app, pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let hoechstens = hoechstdauer_in_drei_tagen(&pool, &browser).await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;

    let a = einloesen(&app, &code, VERIFIER).await;
    assert_eq!(a.status, StatusCode::NO_CONTENT);
    let app_cookie = a.set_cookie.expect("Sitzungs-Cookie");
    // Ende = min(jetzt + Leerlauf, Höchstdauer) = die Höchstdauer, nicht das Ende der Browsersitzung.
    assert_eq!(
        sitzung_grenzen(&pool, &app_cookie).await,
        (hoechstens.clone(), hoechstens)
    );

    // Das Cookie lebt nicht länger als die Höchstdauer der Sitzung (LFH-779): drei Tage.
    let voll = a.set_cookie_voll.unwrap();
    let max_age: i64 = voll
        .split(';')
        .find_map(|teil| teil.trim().strip_prefix("Max-Age="))
        .expect("Max-Age")
        .parse()
        .unwrap();
    assert!(
        (259_190..=259_200).contains(&max_age),
        "Max-Age {max_age} statt Rest bis zur Höchstdauer"
    );
}

/// LLH-2176, LLH-2322: Code → Sitzung → Code verlängert die Höchstdauer nicht; am Ende der Kette
/// steht die Höchstdauer der ersten Anmeldung.
#[tokio::test]
async fn kette_verlaengert_die_hoechstdauer_nicht() {
    let (_reihe, app, pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let hoechstens = hoechstdauer_in_drei_tagen(&pool, &browser).await;

    let code = code_ausstellen(&app, &browser, CHALLENGE).await;
    let erste = einloesen(&app, &code, VERIFIER).await.set_cookie.unwrap();
    let code = code_ausstellen(&app, &erste, CHALLENGE).await;
    let zweite = einloesen(&app, &code, VERIFIER).await.set_cookie.unwrap();

    assert_eq!(sitzung_grenzen(&pool, &zweite).await.0, hoechstens);
}

/// LLH-2176: Endet die ausstellende Sitzung vor dem Einlösen, ergibt der Code keine Sitzung, und
/// die Antwort ist dasselbe 401 wie bei jedem anderen Fehlschlag.
#[tokio::test]
async fn abgemeldete_ausstellende_sitzung_ergibt_keine_sitzung() {
    let (_reihe, app, _pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;
    let (status, _) = anfrage(&app, "POST", "/api/auth/logout", &browser, None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let a = einloesen(&app, &code, VERIFIER).await;
    assert_eq!(a.status, StatusCode::UNAUTHORIZED);
    assert!(a.set_cookie.is_none());
}

/// LLH-2176: Ist die ausstellende Sitzung beim Einlösen abgelaufen, ergibt der Code keine
/// Sitzung, auch keine sofort tote mit negativem `Max-Age`.
#[tokio::test]
async fn abgelaufene_ausstellende_sitzung_ergibt_keine_sitzung() {
    let (_reihe, app, pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;
    let token = browser.strip_prefix("lifeline_sid=").unwrap();
    sqlx::query(
        "UPDATE session SET expires_at = datetime('now', '-1 minute') WHERE token_hash = ?",
    )
    .bind(hash_token(token))
    .execute(&pool)
    .await
    .unwrap();

    let a = einloesen(&app, &code, VERIFIER).await;
    assert_eq!(a.status, StatusCode::UNAUTHORIZED);
    assert!(a.set_cookie.is_none());
}

/// Die Sitzung der Mac-App merkt sich ihren Weg: ihre Abmeldung nennt `systembrowser`, nicht
/// `passwort` (LFH-1152).
#[tokio::test]
async fn abmeldung_der_mac_app_nennt_den_systembrowser() {
    let (_reihe, app, pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;
    let app_cookie = einloesen(&app, &code, VERIFIER)
        .await
        .set_cookie
        .expect("Sitzungs-Cookie");

    let (status, _) = anfrage(&app, "POST", "/api/auth/logout", &app_cookie, None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let spur = audit(&pool).await;
    let (ereignis, _, weg) = spur.last().unwrap();
    assert_eq!(
        (ereignis.as_str(), weg.as_str()),
        ("logout", "systembrowser")
    );
}

#[tokio::test]
async fn code_gilt_nur_einmal() {
    let (_reihe, app, _pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;

    assert_eq!(
        einloesen(&app, &code, VERIFIER).await.status,
        StatusCode::NO_CONTENT
    );
    let zweites = einloesen(&app, &code, VERIFIER).await;
    assert_eq!(zweites.status, StatusCode::UNAUTHORIZED);
    assert!(zweites.set_cookie.is_none());
}

#[tokio::test]
async fn fremder_verifier_verbraucht_den_code() {
    let (_reihe, app, pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;

    let fremd = einloesen(&app, &code, FREMDER_VERIFIER).await;
    assert_eq!(fremd.status, StatusCode::UNAUTHORIZED);
    assert!(fremd.set_cookie.is_none());
    // Auch der richtige verifier hilft danach nicht mehr.
    assert_eq!(
        einloesen(&app, &code, VERIFIER).await.status,
        StatusCode::UNAUTHORIZED
    );

    let spur = audit(&pool).await;
    assert!(spur
        .iter()
        .any(|(e, _, p)| e == "login_fehlgeschlagen" && p == "systembrowser"));
}

#[tokio::test]
async fn abgelaufener_code_ist_401() {
    let (_reihe, app, pool) = aufbau().await;
    let admin_id: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&pool)
        .await
        .unwrap();
    let code = "a".repeat(64);
    speichere_mit_ablauf(
        code.clone(),
        CodeEintrag {
            benutzer_id: admin_id,
            challenge: CHALLENGE.to_string(),
            sitzung_kennung: "k".repeat(32),
        },
        Instant::now(),
    );
    assert_eq!(
        einloesen(&app, &code, VERIFIER).await.status,
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn deaktiviertes_konto_ist_401() {
    let (_reihe, app, pool) = aufbau().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "gerda", "keine").await;
    let gerda = login_cookie(&app, "gerda", "gerdapw1").await;
    let code = code_ausstellen(&app, &gerda, CHALLENGE).await;
    sqlx::query("UPDATE benutzer SET aktiv = 0 WHERE benutzername = 'gerda'")
        .execute(&pool)
        .await
        .unwrap();

    let a = einloesen(&app, &code, VERIFIER).await;
    assert_eq!(a.status, StatusCode::UNAUTHORIZED);
    assert!(a.set_cookie.is_none());
}

#[tokio::test]
async fn unbekannt_und_falsch_gebunden_sind_nicht_unterscheidbar() {
    let (_reihe, app, _pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;

    let unbekannt = einloesen(&app, &"b".repeat(64), VERIFIER).await;
    let falsch = einloesen(&app, &code, FREMDER_VERIFIER).await;
    assert_eq!(unbekannt.status, StatusCode::UNAUTHORIZED);
    assert_eq!(unbekannt.status, falsch.status);
    assert_eq!(unbekannt.body, falsch.body);
}

#[tokio::test]
async fn einloesen_in_falscher_form_ist_400() {
    let (_reihe, app, _pool) = aufbau().await;
    let code = "c".repeat(64);
    for body in [
        json!({ "code": code, "verifier": "" }),
        json!({ "code": code }),
        json!({ "code": code, "verifier": "a".repeat(42) }),
        json!({ "code": code, "verifier": 5 }),
        json!({ "code": "", "verifier": VERIFIER }),
        json!({ "code": "Z".repeat(64), "verifier": VERIFIER }),
    ] {
        let a = post(&app, "/api/auth/app-code/redeem", None, &body, None).await;
        assert_eq!(a.status, StatusCode::BAD_REQUEST, "body {body}");
    }
}

#[tokio::test]
async fn formfehler_verbraucht_den_code_nicht() {
    let (_reihe, app, _pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;

    let a = einloesen(&app, &code, "zu-kurz").await;
    assert_eq!(a.status, StatusCode::BAD_REQUEST);
    assert_eq!(
        einloesen(&app, &code, VERIFIER).await.status,
        StatusCode::NO_CONTENT
    );
}

#[tokio::test]
async fn alte_sitzung_im_einloesenden_speicher_wird_geloescht() {
    let (_reihe, app, _pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    // Eine übrig gebliebene Sitzung im Webview der Hülle.
    let alt = login_cookie(&app, "admin", "startpw12").await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;

    let a = post(
        &app,
        "/api/auth/app-code/redeem",
        Some(&alt),
        &json!({ "code": code, "verifier": VERIFIER }),
        None,
    )
    .await;
    assert_eq!(a.status, StatusCode::NO_CONTENT);
    assert_eq!(me_status(&app, &alt).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(me_status(&app, &browser).await.0, StatusCode::OK);
}

#[tokio::test]
async fn gesperrte_adresse_bekommt_429_nach_fehlversuchen() {
    let (_reihe, app, _pool) = aufbau().await;
    // Eigene Adresse, damit parallele Tests die globale Sperre nicht teilen.
    let peer: SocketAddr = "203.0.113.81:40000".parse().unwrap();
    for i in 0..10 {
        let a = post(
            &app,
            "/api/auth/app-code/redeem",
            None,
            &json!({ "code": format!("{i:064x}"), "verifier": VERIFIER }),
            Some(peer),
        )
        .await;
        assert_eq!(a.status, StatusCode::UNAUTHORIZED, "Versuch {i}");
    }
    let a = post(
        &app,
        "/api/auth/app-code/redeem",
        None,
        &json!({ "code": "d".repeat(64), "verifier": VERIFIER }),
        Some(peer),
    )
    .await;
    assert_eq!(a.status, StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test]
async fn gesperrte_adresse_verbraucht_den_code_nicht() {
    let (_reihe, app, _pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;
    let gesperrt: SocketAddr = "203.0.113.82:40000".parse().unwrap();
    for i in 0..10 {
        post(
            &app,
            "/api/auth/app-code/redeem",
            None,
            &json!({ "code": format!("{i:064x}"), "verifier": VERIFIER }),
            Some(gesperrt),
        )
        .await;
    }
    let a = post(
        &app,
        "/api/auth/app-code/redeem",
        None,
        &json!({ "code": code, "verifier": VERIFIER }),
        Some(gesperrt),
    )
    .await;
    assert_eq!(a.status, StatusCode::TOO_MANY_REQUESTS);
    // Von einer anderen Adresse gilt derselbe Code noch.
    let frei: SocketAddr = "203.0.113.83:40000".parse().unwrap();
    let b = post(
        &app,
        "/api/auth/app-code/redeem",
        None,
        &json!({ "code": code, "verifier": VERIFIER }),
        Some(frei),
    )
    .await;
    assert_eq!(b.status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn ein_neuer_code_macht_den_vorigen_derselben_person_ungueltig() {
    let (_reihe, app, _pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let erster = code_ausstellen(&app, &browser, CHALLENGE).await;
    let zweiter = code_ausstellen(&app, &browser, CHALLENGE).await;

    assert_eq!(
        einloesen(&app, &erster, VERIFIER).await.status,
        StatusCode::UNAUTHORIZED,
        "der erste Code ist mit dem zweiten ungültig geworden"
    );
    assert_eq!(
        einloesen(&app, &zweiter, VERIFIER).await.status,
        StatusCode::NO_CONTENT
    );
}

/// Sind so viele Codes offen, wie die Obergrenze erlaubt, bekommt eine weitere Person 429; wer
/// schon einen offenen Code hat, ersetzt ihn und belegt keinen neuen Platz.
#[tokio::test]
async fn ueber_der_obergrenze_ist_429_ausser_fuer_den_ersatz() {
    let (_reihe, app, _pool) = aufbau().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "gerda", "keine").await;
    let gerda = login_cookie(&app, "gerda", "gerdapw1").await;
    code_ausstellen(&app, &admin, CHALLENGE).await;

    lifeline_hub::auth::huelle::state::platz_fuer_tests(Some(0));
    let anfordern = |cookie: String| {
        let app = app.clone();
        async move {
            post(
                &app,
                "/api/auth/app-code",
                Some(&cookie),
                &json!({ "challenge": CHALLENGE }),
                None,
            )
            .await
        }
    };
    let voll = anfordern(gerda).await;
    let ersatz = anfordern(admin).await;
    lifeline_hub::auth::huelle::state::platz_fuer_tests(None);

    assert_eq!(
        voll.status,
        StatusCode::TOO_MANY_REQUESTS,
        "{:?}",
        voll.body
    );
    assert_eq!(ersatz.status, StatusCode::OK, "{:?}", ersatz.body);
}

/// Die Sitzung der Mac-App ist nicht bestätigt (LLH-2174): das Bestätigungsfenster gilt nur
/// für die Sitzung, in der die Person Passwort oder Passkey gerade eingegeben hat.
#[tokio::test]
async fn eingeloeste_app_sitzung_ist_nicht_bestaetigt() {
    let (_reihe, app, pool) = aufbau().await;
    let browser = login_cookie(&app, "admin", "startpw12").await;
    let code = code_ausstellen(&app, &browser, CHALLENGE).await;
    let a = einloesen(&app, &code, VERIFIER).await;
    assert_eq!(a.status, StatusCode::NO_CONTENT);

    let zeilen: Vec<(String, bool)> = sqlx::query_as(
        "SELECT anmeldeweg, bestaetigt_at IS NOT NULL FROM session ORDER BY anmeldeweg",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        zeilen,
        vec![
            ("passwort".to_string(), true),
            ("systembrowser".to_string(), false)
        ]
    );
}
