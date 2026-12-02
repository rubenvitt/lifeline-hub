//! Offline-Queue an die Instanz gebunden (LLH-2205, ADR-0128): der Kopf `X-Offline-Queue-Instanz`
//! wird gegen die Speicherkennung dieser Instanz geprüft.
//!
//! Eigenständiges Testprogramm (`src/AGENTS.md`, „Integrationstests in Bündeln“): es setzt die
//! prozessweite Speicherkennung (`instanz::set_speicher_kennung`) wie `main`.

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use serde_json::Value;
use tower::ServiceExt;

mod common;
use common::{anfrage, einsatz_anlegen_mit, login_cookie, setup_mit_pool};

const KENNUNG: &str = "00000000-0000-4000-8000-000000000000";

fn eigene() -> String {
    lifeline_hub::instanz::identitaet::speicher_kennung(KENNUNG)
}

fn kennung_setzen() {
    lifeline_hub::instanz::set_speicher_kennung(eigene());
}

/// POST mit den Queue-Köpfen; `instanz = None` lässt den Instanz-Kopf weg.
async fn senden(
    app: &axum::Router,
    uri: &str,
    cookie: &str,
    body: &str,
    benutzer_id: i64,
    instanz: Option<&str>,
) -> StatusCode {
    let mut req = Request::builder()
        .method("POST")
        .uri(uri)
        .header(header::COOKIE, cookie)
        .header(header::CONTENT_TYPE, "application/json")
        .header("X-Offline-Queue-Benutzer-Id", benutzer_id.to_string());
    if let Some(i) = instanz {
        req = req.header("X-Offline-Queue-Instanz", i);
    }
    let resp = app
        .clone()
        .oneshot(req.body(Body::from(body.to_string())).unwrap())
        .await
        .unwrap();
    let status = resp.status();
    let _ = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    status
}

async fn admin_id(app: &axum::Router, cookie: &str) -> i64 {
    let (s, me) = anfrage(app, "GET", "/api/auth/me", cookie, None).await;
    assert_eq!(s, StatusCode::OK);
    me["id"].as_i64().unwrap()
}

async fn inhalte(app: &axum::Router, cookie: &str, einsatz: i64) -> Vec<String> {
    let (_, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        cookie,
        None,
    )
    .await;
    json.as_array()
        .unwrap()
        .iter()
        .filter_map(|e| e["inhalt"].as_str().map(str::to_string))
        .collect()
}

#[tokio::test]
async fn me_liefert_die_gesetzte_speicherkennung() {
    kennung_setzen();
    let (app, _) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, me) = anfrage(&app, "GET", "/api/auth/me", &admin, None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(me["speicher_kennung"], Value::String(eigene()));
}

#[tokio::test]
async fn queue_eintrag_einer_fremden_instanz_ist_412_und_schreibt_nichts() {
    kennung_setzen();
    let (app, _) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = admin_id(&app, &admin).await;
    let e = einsatz_anlegen_mit(&app, &admin, "Instanzbindung").await;
    let uri = format!("/api/incidents/{e}/etb");
    let body = r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Fremde Instanz","client_id":"instanz-fremd-1"}"#;

    let status = senden(
        &app,
        &uri,
        &admin,
        body,
        id,
        Some("ffffffffffffffffffffffffffffffff"),
    )
    .await;
    assert_eq!(status, StatusCode::PRECONDITION_FAILED);
    assert!(
        !inhalte(&app, &admin, e)
            .await
            .iter()
            .any(|i| i == "Fremde Instanz"),
        "nichts geschrieben"
    );
}

#[tokio::test]
async fn queue_eintrag_der_eigenen_instanz_oder_ohne_kopf_geht_durch() {
    kennung_setzen();
    let (app, _) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = admin_id(&app, &admin).await;
    let e = einsatz_anlegen_mit(&app, &admin, "Instanzbindung").await;
    let uri = format!("/api/incidents/{e}/etb");

    let eigen = r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Eigene Instanz","client_id":"instanz-eigen-1"}"#;
    assert_eq!(
        senden(&app, &uri, &admin, eigen, id, Some(&eigene())).await,
        StatusCode::CREATED
    );
    // Ältere Clients senden den Kopf nicht: wie bisher.
    let alt = r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Ohne Kopf","client_id":"instanz-alt-1"}"#;
    assert_eq!(
        senden(&app, &uri, &admin, alt, id, None).await,
        StatusCode::CREATED
    );
    let da = inhalte(&app, &admin, e).await;
    assert!(da.iter().any(|i| i == "Eigene Instanz"), "{da:?}");
    assert!(da.iter().any(|i| i == "Ohne Kopf"), "{da:?}");
}
