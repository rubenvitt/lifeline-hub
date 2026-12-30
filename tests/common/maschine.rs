//! Helfer für signierte Anfragen eines Fremdsystems unter `/api/v1/` (LLH-1652, LLH-1638):
//! Anbindung anlegen, Code einlösen, signieren und senden. Geteilt von
//! `tests/maschinenzugang.rs`, `tests/public_api_lage.rs`, `tests/einsatz_anbindungen.rs`,
//! `tests/programmpunkt.rs` und `tests/rechner_api.rs`.

use super::anfrage_json;
use axum::body::{to_bytes, Body};
use axum::extract::ConnectInfo;
use axum::http::{Request, StatusCode};
use lifeline_machine_client::{
    finish_redeem, prepare_redeem, Credentials, MachineKey, RedeemResponse,
};
use serde_json::{json, Value};
use std::net::SocketAddr;
use tower::ServiceExt;

/// Verwaltung der Anbindungen.
pub const ANBINDUNGEN: &str = "/api/admin/integrations";

/// Deterministischer Schlüssel eines Fremdsystems, hybrid (Ed25519 und ML-DSA-65, LLH-2654).
pub fn schluessel(n: u8) -> MachineKey {
    MachineKey::from_seeds([n; 32], [n ^ 0xA5; 32])
}

pub fn jetzt() -> i64 {
    chrono::Utc::now().timestamp()
}

/// Sendet roh, mit der Quell-IP `ip`; liefert Status, Köpfe und Body.
pub async fn senden(
    app: &axum::Router,
    methode: &str,
    pfad: &str,
    kopf: Option<(&str, String)>,
    body: Vec<u8>,
    ip: &str,
) -> (StatusCode, axum::http::HeaderMap, Vec<u8>) {
    let mut req = Request::builder().method(methode).uri(pfad);
    if let Some((name, wert)) = kopf {
        req = req.header(name, wert);
    }
    if !body.is_empty() {
        req = req.header("content-type", "application/json");
    }
    let mut req = req.body(Body::from(body)).unwrap();
    req.extensions_mut().insert(ConnectInfo::<SocketAddr>(
        format!("{ip}:4000").parse().unwrap(),
    ));
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let headers = resp.headers().clone();
    let bytes = to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap()
        .to_vec();
    (status, headers, bytes)
}

/// Legt eine Anbindung an (`POST /api/admin/integrations`).
pub async fn anbindung_anlegen(
    app: &axum::Router,
    admin: &str,
    body: Value,
) -> (StatusCode, Value) {
    anfrage_json(app, "POST", ANBINDUNGEN, admin, Some(&body)).await
}

/// Löst `code` mit `key` ein; liefert Status und, bei Erfolg, die Zugangsdaten.
pub async fn einloesen(
    app: &axum::Router,
    code: &str,
    key: &MachineKey,
    ip: &str,
) -> (StatusCode, Option<Credentials>) {
    let (d, anfrage) = prepare_redeem(code, key).unwrap();
    let (s, _, bytes) = senden(
        app,
        "POST",
        "/api/v1/access/redeem",
        None,
        serde_json::to_vec(&anfrage).unwrap(),
        ip,
    )
    .await;
    if s != StatusCode::OK {
        return (s, None);
    }
    let antwort: RedeemResponse = serde_json::from_slice(&bytes).unwrap();
    (
        s,
        Some(finish_redeem(&d, key, "http://test", &antwort).unwrap()),
    )
}

/// Löst `code` wie ein Client von vor LLH-2654 ein: nur der Ed25519-Teil von `key`, ohne
/// `public_key_pq`. Die Zugangsdaten tragen keinen ML-DSA-Schlüssel und signieren `EdDSA`.
pub async fn einloesen_eddsa(
    app: &axum::Router,
    code: &str,
    key: &MachineKey,
    ip: &str,
) -> (StatusCode, Value, Option<Credentials>) {
    use lifeline_hub::instanz::code as kcode;
    let normal = lifeline_machine_client::normalize_code(code).unwrap();
    let d = kcode::derive_mit_salz(&normal, kcode::SALZ_MACHINE);
    let x = lifeline_machine_client::b64(&key.ed25519.verifying_key().to_bytes());
    let anfrage = json!({
        "lookup": d.suche,
        "public_key": { "kty": "OKP", "crv": "Ed25519", "x": x },
        "proof": kcode::pruefwert(
            &d.k_einloeser,
            &kcode::transkript_machine_einloeser(&d.suche, &x, None),
        ),
    });
    let (s, _, bytes) = senden(
        app,
        "POST",
        "/api/v1/access/redeem",
        None,
        serde_json::to_vec(&anfrage).unwrap(),
        ip,
    )
    .await;
    let v: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    if s != StatusCode::OK {
        return (s, v, None);
    }
    let cred = Credentials {
        zugang_id: v["zugang_id"].as_str().unwrap().into(),
        instanz_id: v["instanz_id"].as_str().unwrap().into(),
        base_url: "http://test".into(),
        private_key: lifeline_machine_client::b64(&key.ed25519.to_bytes()),
        public_key: x,
        instanz_public_key: v["instanz_public_key"]["x"].as_str().unwrap().into(),
        private_key_pq: None,
        public_key_pq: None,
        instanz_public_key_pq: None,
    };
    (s, v, Some(cred))
}

/// Signiert und sendet ohne Body; liefert Status, Köpfe und Body als JSON.
pub async fn signiert(
    app: &axum::Router,
    cred: &Credentials,
    methode: &str,
    pfad: &str,
    iat: i64,
    jti: &str,
    ip: &str,
) -> (StatusCode, axum::http::HeaderMap, Value) {
    signiert_mit_body(app, cred, methode, pfad, vec![], iat, jti, ip).await
}

/// Signiert über `body` und sendet ihn; liefert Status, Köpfe und Body als JSON.
#[allow(clippy::too_many_arguments)]
pub async fn signiert_mit_body(
    app: &axum::Router,
    cred: &Credentials,
    methode: &str,
    pfad: &str,
    body: Vec<u8>,
    iat: i64,
    jti: &str,
    ip: &str,
) -> (StatusCode, axum::http::HeaderMap, Value) {
    let auth = cred.sign_request(methode, pfad, &body, iat, jti).unwrap();
    let (s, h, b) = senden(app, methode, pfad, Some(("authorization", auth)), body, ip).await;
    (s, h, serde_json::from_slice(&b).unwrap_or(Value::Null))
}

/// Legt eine Anbindung mit Namen an und löst ihren Code ein.
pub async fn angebunden_als(
    app: &axum::Router,
    admin: &str,
    name: &str,
    scopes: Value,
    key: &MachineKey,
    ip: &str,
) -> Credentials {
    let (s, v) = anbindung_anlegen(app, admin, json!({ "name": name, "scopes": scopes })).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, cred) = einloesen(app, v["code"].as_str().unwrap(), key, ip).await;
    assert_eq!(s, StatusCode::OK);
    cred.unwrap()
}

/// Legt eine Anbindung „Fremdsystem“ an und löst ihren Code ein.
pub async fn angebunden(
    app: &axum::Router,
    admin: &str,
    scopes: Value,
    key: &MachineKey,
    ip: &str,
) -> Credentials {
    angebunden_als(app, admin, "Fremdsystem", scopes, key, ip).await
}
