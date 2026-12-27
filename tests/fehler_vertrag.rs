//! Vertragstest: JEDE Fehlerantwort der API folgt dem `{error}`-JSON-Kontrakt (LFH-267/F22).
//!
//! Motivation: `AppError` beantwortet Fehler einheitlich als `{"error": "<Meldung>"}`
//! (crates/lifeline-kern/src/error.rs), aber die axum-Extractor-Rejections laufen daran vorbei — sie antworten
//! mit `text/plain`. Das Frontend (`frontend/src/api/client.ts`) liest die Servermeldung aus
//! dem JSON-Body; bei `text/plain` fällt es auf ein generisches „Serverfehler (status)" zurück,
//! und die Einsatzkraft sieht statt einer deutschen Fachmeldung eine Nullaussage.
//!
//! Diese Datei prüft die querschnittlichen Fälle, die KEINE Route einzeln abdeckt.

use crate::common;

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use lifeline_hub::extract::{EINGABE_FORMAT_TEXT, PFAD_FORMAT_TEXT};
use serde_json::Value;
use tower::ServiceExt;

/// Prüft den Fehler-Envelope: `application/json` + parsebarer Body + String-Feld `error`.
///
/// Bewusst getrennt vom Statuscode-Assert: ein Fall kann den richtigen Status und trotzdem
/// den falschen Body-Typ liefern (axums `JsonSyntaxError` etwa: 400, aber `text/plain`).
/// Beides einzeln zu prüfen macht sichtbar, welche Hälfte bricht.
async fn assert_fehler_envelope(resp: axum::response::Response, fall: &str) -> Value {
    let status = resp.status();
    assert!(
        status.is_client_error() || status.is_server_error(),
        "[{fall}] erwartet Fehlerstatus, war {status}"
    );

    let content_type = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("<fehlt>")
        .to_string();
    assert!(
        content_type.starts_with("application/json"),
        "[{fall}] content-type war {content_type:?}, erwartet application/json"
    );

    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap_or_else(|e| {
        panic!(
            "[{fall}] Body ist kein JSON ({e}): {:?}",
            String::from_utf8_lossy(&bytes)
        )
    });
    assert!(
        json.get("error").and_then(Value::as_str).is_some(),
        "[{fall}] Body hat kein String-Feld 'error': {json}"
    );
    json
}

/// Formatfehler zeigen den festen Text, nie den Wortlaut von serde oder axum (LLH-1830).
fn assert_neutraler_formattext(json: &Value, fall: &str) {
    let text = json["error"].as_str().unwrap();
    assert_eq!(text, EINGABE_FORMAT_TEXT, "{fall}: fester Text");
    assert!(!text.contains("deserialize"), "{fall}: kein serde-Wortlaut");
}

/// Baut einen POST auf einen Endpunkt, der ohne Session erreichbar ist (Login).
/// `content_type = None` lässt den Header bewusst weg.
fn login_request(body: &str, content_type: Option<&str>) -> Request<Body> {
    let mut req = Request::builder().method("POST").uri("/api/auth/login");
    if let Some(ct) = content_type {
        req = req.header(header::CONTENT_TYPE, ct);
    }
    req.body(Body::from(body.to_string())).unwrap()
}

/// Syntaktisch kaputter Body: axum liefert von sich aus den richtigen Status (400), aber
/// `text/plain` — den Envelope muss der Wrapper liefern.
#[tokio::test]
async fn kaputtes_json_liefert_400_im_fehler_envelope() {
    let app = common::setup().await;
    let resp = app
        .oneshot(login_request(r#"{kaputt"#, Some("application/json")))
        .await
        .unwrap();

    let status = resp.status();
    let json = assert_fehler_envelope(resp, "Syntaxfehler").await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "Syntaxfehler ist 400");
    assert_neutraler_formattext(&json, "Syntaxfehler");
}

/// Falscher Skalartyp: axums `JsonDataError` wäre 422 + `text/plain`. Nach LFH-267 ist das
/// ein formaler Eingabefehler → 400 („unbekannter Enum-Wert / Typfehler = formal ungültig").
#[tokio::test]
async fn falscher_feldtyp_liefert_400_im_fehler_envelope() {
    let app = common::setup().await;
    let resp = app
        .oneshot(login_request(
            r#"{"benutzername":123,"passwort":"x"}"#,
            Some("application/json"),
        ))
        .await
        .unwrap();

    let status = resp.status();
    let json = assert_fehler_envelope(resp, "Typfehler").await;
    assert_neutraler_formattext(&json, "Typfehler");
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "Typfehler ist formal ungültig → 400, nicht 422"
    );
}

/// Fehlender `Content-Type`: axums `MissingJsonContentType` wäre 415 + `text/plain`. Wird
/// bewusst auf 400 gefaltet — `AppError` trägt keinen 415-Code.
#[tokio::test]
async fn fehlender_content_type_liefert_fehler_envelope() {
    let app = common::setup().await;
    let resp = app
        .oneshot(login_request(
            r#"{"benutzername":"admin","passwort":"startpw12"}"#,
            None,
        ))
        .await
        .unwrap();

    let json = assert_fehler_envelope(resp, "kein Content-Type").await;
    assert_neutraler_formattext(&json, "kein Content-Type");
}

/// Regressionsschutz, KEIN Rot-Nachweis: `static_files::serve` prüft den `/api/`-Präfix
/// bereits vor dem SPA-Fallback und liefert korrekt 404 + JSON. Der Test hält das fest,
/// damit eine spätere Änderung am Fallback nicht unbemerkt HTML auf API-Pfade zurückgibt.
#[tokio::test]
async fn unbekannter_api_pfad_liefert_404_im_fehler_envelope() {
    let app = common::setup().await;
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/gibtsnicht")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    let status = resp.status();
    assert_fehler_envelope(resp, "unbekannter API-Pfad").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

/// Existierender Pfad, nicht registrierte Methode: axums MethodRouter-Default antwortet
/// 405 mit LEEREM Body. Kein Json-Extractor beteiligt — dieser Fall wäre durch den
/// Wrapper allein nie geschlossen worden.
#[tokio::test]
async fn falsche_methode_liefert_405_im_fehler_envelope() {
    let app = common::setup().await;
    let resp = app
        .oneshot(
            Request::builder()
                .method("DELETE")
                .uri("/api/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    let status = resp.status();
    assert_fehler_envelope(resp, "falsche Methode").await;
    assert_eq!(status, StatusCode::METHOD_NOT_ALLOWED);
}

/// Nicht-numerische Route-ID (LFH-317): axums `Path` lieferte hier `text/plain`,
/// `crate::extract::PfadParam` liefert 400 im `{error}`-Envelope. Genutzt wird die ÖFFENTLICHE
/// Offline-Kachelroute (`/api/map/offline/{karte_id}/tiles/{z}/{x}/{y}`) — sie erreicht den
/// Extractor VOR dem Handler-Rumpf, also ohne Session oder DB-Fixture. Der Status bleibt 400
/// (axum-Default), nur der Body wird JSON.
#[tokio::test]
async fn nicht_numerische_route_id_liefert_400_im_fehler_envelope() {
    let app = common::setup().await;
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/map/offline/abc/tiles/1/1/1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    let status = resp.status();
    let json = assert_fehler_envelope(resp, "nicht-numerische Route-ID").await;
    assert_eq!(json["error"], PFAD_FORMAT_TEXT, "fester Text (LLH-1830)");
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "Path-Rejection ist formal ungültig → 400"
    );
}

/// Meldung, mit der `JsonBody` einen Body über der Grenze abweist (413, LFH-1074, s.
/// `crates/lifeline-kern/src/extract.rs`).
const BODY_ZU_GROSS: &str = "Anfrage ist zu groß.";

/// Öffentliche Anmelde-Starts begrenzen den Body auf 4 KiB (LFH-921): ohne eigene Grenze gälte
/// das allgemeine Body-Limit von 256 KiB. Die Abweisung kommt als 413 im `{error}`-Format (LFH-1074).
#[tokio::test]
async fn zu_grosser_login_body_liefert_413_im_fehler_envelope() {
    let app = common::setup().await;
    let body =
        serde_json::json!({ "benutzername": "a".repeat(5 * 1024), "passwort": "x" }).to_string();
    let resp = app
        .oneshot(login_request(&body, Some("application/json")))
        .await
        .unwrap();

    let status = resp.status();
    let json = assert_fehler_envelope(resp, "Login-Body über 4 KiB").await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(json["error"], BODY_ZU_GROSS, "abgewiesen wegen der Größe");
}

/// Die übrigen öffentlichen Routen mit Body tragen nur einen kurzen Code (oder ein neues Passwort
/// nach einem Einmalpasswort, LFH-1121) und haben ebenfalls 4 KiB (LFH-1061).
const OEFFENTLICHE_CODE_ROUTEN: [&str; 4] = [
    "/api/auth/totp/finish",
    "/api/auth/app-code/redeem",
    "/api/devices/pair",
    "/api/auth/password/set",
];

fn json_post(pfad: &str, body: &str) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri(pfad)
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap()
}

#[tokio::test]
async fn zu_grosser_body_der_code_routen_liefert_413_im_fehler_envelope() {
    let app = common::setup().await;
    let body = serde_json::json!({ "code": "a".repeat(5 * 1024), "verifier": "x" }).to_string();
    for pfad in OEFFENTLICHE_CODE_ROUTEN {
        let resp = app.clone().oneshot(json_post(pfad, &body)).await.unwrap();
        let status = resp.status();
        let json = assert_fehler_envelope(resp, pfad).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE, "{pfad}");
        assert_eq!(
            json["error"], BODY_ZU_GROSS,
            "{pfad}: abgewiesen wegen der Größe"
        );
    }
}

/// Unter der Grenze geht der Body an den Handler weiter und scheitert erst an seinem Inhalt.
#[tokio::test]
async fn code_routen_nehmen_body_unter_4_kib_an() {
    let app = common::setup().await;
    let body = serde_json::json!({ "code": "a".repeat(3 * 1024), "verifier": "x" }).to_string();
    for pfad in OEFFENTLICHE_CODE_ROUTEN {
        let resp = app.clone().oneshot(json_post(pfad, &body)).await.unwrap();
        let json = assert_fehler_envelope(resp, pfad).await;
        assert_ne!(
            json["error"], BODY_ZU_GROSS,
            "{pfad}: 3 KiB müssen unter der Grenze liegen"
        );
    }
}

/// Die Passkey-Abschlüsse haben 16 KiB (LFH-921): ein 6-KiB-Body scheitert dort an seinem
/// Inhalt, nicht an der Größe.
#[tokio::test]
async fn passkey_abschluss_nimmt_mehr_als_4_kib_an() {
    let app = common::setup().await;
    let body = serde_json::json!({ "polster": "a".repeat(6 * 1024) }).to_string();
    for pfad in [
        "/api/auth/webauthn/auth/finish",
        "/api/auth/webauthn/discoverable/finish",
    ] {
        let req = Request::builder()
            .method("POST")
            .uri(pfad)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.clone()))
            .unwrap();
        let resp = app.clone().oneshot(req).await.unwrap();
        let json = assert_fehler_envelope(resp, pfad).await;
        assert_ne!(
            json["error"], BODY_ZU_GROSS,
            "{pfad}: 6 KiB müssen unter der Grenze liegen"
        );
    }
}

/// Die Ablehnung je Zeile (LLH-1100, `AppError::Zeilen`) bleibt im `{error}`-Umschlag und trägt
/// `zeilen` zusätzlich, damit der Client die Gründe an die Zeilen schreiben kann.
#[tokio::test]
async fn ablehnung_je_zeile_liefert_422_im_fehler_envelope_mit_zeilen() {
    let app = common::setup().await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let req = Request::builder()
        .method("POST")
        .uri(format!("/api/incidents/{einsatz}/personnel/bulk"))
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::COOKIE, &admin)
        .body(Body::from(r#"{"personal_ids":[424242]}"#))
        .unwrap();
    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let json = assert_fehler_envelope(resp, "Sammel-Disposition").await;
    assert_eq!(
        json["zeilen"],
        serde_json::json!([{"art": "personal", "id": 424242, "grund": "unbekannt"}])
    );
}

/// Instanzkopplung (LLH-1490): die Ablehnung einer unsignierten oder zu großen Anfrage an
/// `/api/instance/check-in` und eines falschen Codes an `/api/instance/pair` kommt im Envelope.
#[tokio::test]
async fn instanzkopplung_ablehnungen_im_fehler_envelope() {
    let app = common::setup().await;
    let unsigniert = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/instance/check-in")
                .header(header::AUTHORIZATION, "Instanz kaputt")
                .body(Body::from("{}"))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unsigniert.status(), StatusCode::UNAUTHORIZED);
    assert_fehler_envelope(unsigniert, "Melden unsigniert").await;

    let falscher_code = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/instance/pair")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"suche":"x","jti":"j","protokoll":1,"kennung":"k","schluessel":"s",
                        "name":"n","softwarestand":"1","org":{"kennung":"k/1","name":"o"},
                        "pruefwert":"p"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(falscher_code.status(), StatusCode::UNAUTHORIZED);
    assert_fehler_envelope(falscher_code, "Koppeln mit falschem Code").await;
}

// ── Öffentliche API v1 (LLH-1653, Spec `oeffentliche-api-vertrag`) ─────────────────────────────

/// Wie [`assert_fehler_envelope`], zusätzlich mit dem stabilen `code` der öffentlichen API.
async fn assert_v1_error(resp: axum::response::Response, fall: &str, code: &str) -> Value {
    assert_eq!(
        resp.headers()
            .get(header::CACHE_CONTROL)
            .and_then(|v| v.to_str().ok()),
        Some("no-store"),
        "[{fall}] v1-Fehler ohne Cache-Control: no-store"
    );
    let json = assert_fehler_envelope(resp, fall).await;
    assert_eq!(json["code"], code, "[{fall}] falscher code: {json}");
    json
}

fn empty_request(method: &str, path: &str) -> Request<Body> {
    Request::builder()
        .method(method)
        .uri(path)
        .body(Body::empty())
        .unwrap()
}

#[tokio::test]
async fn unbekannter_v1_pfad_ist_404_not_found() {
    let app = common::setup().await;
    let resp = app
        .oneshot(empty_request("GET", "/api/v1/gibt-es-nicht"))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    assert_v1_error(resp, "unbekannter v1-Pfad", "not_found").await;
}

#[tokio::test]
async fn falsche_methode_unter_v1_ist_405_method_not_allowed() {
    let app = common::setup().await;
    let resp = app
        .oneshot(empty_request("DELETE", "/api/v1/openapi.json"))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::METHOD_NOT_ALLOWED);
    assert_v1_error(resp, "falsche Methode unter v1", "method_not_allowed").await;
}

/// Ein Fehler-Body unter der Packgrenze bleibt ungepackt und bekommt seinen Code, auch wenn der
/// Client Brotli anbietet.
#[tokio::test]
async fn v1_fehler_mit_accept_encoding_traegt_code() {
    let app = common::setup().await;
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/gibt-es-nicht")
                .header(header::ACCEPT_ENCODING, "br, gzip")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(resp.headers().get(header::CONTENT_ENCODING).is_none());
    assert_v1_error(resp, "v1-Fehler mit Accept-Encoding", "not_found").await;
}

/// Außerhalb von `/api/v1/` bleibt die Fehlerform `{error}`, ohne `code`. `no-store` tragen sie
/// seit LLH-2191 trotzdem, aus der allgemeinen Schicht für `/api/` (`schutzkoepfe::api_no_store`,
/// Nachweis `tests/schutzkoepfe.rs`), nicht aus dem v1-Vertrag.
#[tokio::test]
async fn interne_fehler_bleiben_ohne_code() {
    let app = common::setup().await;
    for path in ["/api/gibt-es-nicht", "/api/v10/x", "/api/v1x"] {
        let resp = app
            .clone()
            .oneshot(empty_request("GET", path))
            .await
            .unwrap();
        let json = assert_fehler_envelope(resp, path).await;
        assert!(
            !json.as_object().unwrap().contains_key("code"),
            "[{path}] interne Route mit code: {json}"
        );
    }
}
