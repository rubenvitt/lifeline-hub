//! Bestätigung der eigenen Sitzung (LLH-2174): `POST`/`GET /api/auth/confirm`.
//!
//! Gepinnt: Passwort (plus Code bei aktivem zweiten Faktor) bestätigt genau die aktuelle
//! Sitzung, jede Abweisung eines Faktors steht im Auth-Audit, ein fehlender Code ist 422 mit
//! `grund: "code_noetig"`, ein SSO-only-Konto kann sich so nicht bestätigen.

use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::common;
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
