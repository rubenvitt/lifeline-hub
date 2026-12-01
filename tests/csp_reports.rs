//! Bericht-Endpunkt der App-CSP (LLH-2234, ADR-0127, `src/routes/csp_reports.rs`): ohne
//! Anmeldung, immer 204 außer bei falschem Typ (400) und zu großem Körper (413), beide im
//! `{error}`-Vertrag (`tests/fehler_vertrag.rs`). Parser, Kürzung
//! und Drosseln prüfen die Unit-Tests im Modul.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use tower::ServiceExt;

use crate::common::setup;

const PFAD: &str = "/api/csp-reports";
const BERICHT: &str = r#"{"csp-report":{"effective-directive":"img-src","blocked-uri":"http://x.invalid/a.png","disposition":"enforce"}}"#;

async fn senden(app: &axum::Router, typ: &str, body: Vec<u8>) -> StatusCode {
    antwort(app, typ, body).await.status()
}

async fn antwort(app: &axum::Router, typ: &str, body: Vec<u8>) -> axum::response::Response {
    app.clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(PFAD)
                .header(header::CONTENT_TYPE, typ)
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap()
}

/// Fehler tragen den `{error}`-Vertrag: JSON mit Feld `error`.
async fn ist_fehler_json(resp: axum::response::Response) {
    let typ = resp.headers()[header::CONTENT_TYPE]
        .to_str()
        .unwrap()
        .to_string();
    assert!(typ.starts_with("application/json"), "{typ}");
    let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    let wert: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert!(wert["error"].is_string(), "{wert}");
}

#[tokio::test]
async fn bericht_ohne_anmeldung_ergibt_204() {
    let app = setup().await;
    let s = senden(&app, "application/csp-report", BERICHT.into()).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let liste = r#"[{"type":"csp-violation","body":{"effectiveDirective":"img-src","blockedURL":"http://x.invalid/a.png"}}]"#;
    let s = senden(&app, "application/reports+json", liste.into()).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn bericht_falscher_typ_ergibt_400() {
    let app = setup().await;
    let resp = antwort(&app, "application/json", BERICHT.into()).await;
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
    ist_fehler_json(resp).await;
}

#[tokio::test]
async fn bericht_zu_gross_ergibt_413() {
    let app = setup().await;
    let gross = vec![b' '; lifeline_hub::app::CSP_REPORTS_BODY_MAX + 1];
    let resp = antwort(&app, "application/csp-report", gross).await;
    assert_eq!(resp.status(), StatusCode::PAYLOAD_TOO_LARGE);
    ist_fehler_json(resp).await;
}

#[tokio::test]
async fn bericht_kaputtes_json_ergibt_204() {
    let app = setup().await;
    for body in ["", "{kaputt", "[]", "{\"csp-report\":42}"] {
        let s = senden(&app, "application/csp-report", body.into()).await;
        assert_eq!(s, StatusCode::NO_CONTENT, "{body:?}");
    }
}

#[tokio::test]
async fn bericht_gedrosselt_ergibt_weiter_204() {
    let app = setup().await;
    for _ in 0..40 {
        let s = senden(&app, "application/csp-report", BERICHT.into()).await;
        assert_eq!(s, StatusCode::NO_CONTENT);
    }
}
