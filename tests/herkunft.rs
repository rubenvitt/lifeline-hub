//! Herkunftsprüfung für schreibende Browseranfragen (LLH-2190, ADR-0141, `crates/lifeline-fachmodule/src/origin_check.rs`).
//!
//! Über den echten Router: Eine schreibende Anfrage, die ein Browser im Auftrag einer anderen
//! Seite schickt (`Sec-Fetch-Site: same-site`/`cross-site`, fremder `Origin`, `Origin: null`),
//! endet mit 403, bevor ein Handler läuft. Was heute schreibt, läuft weiter: die eigene
//! Oberfläche (auch hinter dem Vite-Proxy), eingetippte Adressen, die Helfer-Apps und die
//! iOS-Hülle (ohne Browser-Köpfe), der CSP-Bericht des Browsers und die OIDC-Rückleitung (GET).

use axum::body::{to_bytes, Body};
use axum::http::{header, HeaderMap, Request, StatusCode};
use serde_json::Value;
use tower::ServiceExt;

use crate::common;
use common::{benutzer_anlegen, login_cookie, setup, setup_mit_pool};

const MELDUNG: &str = "Anfrage einer fremden Seite abgelehnt.";
const LOGIN: &str = r#"{"benutzername":"admin","passwort":"startpw12"}"#;

/// Schickt eine Anfrage mit den gegebenen Köpfen; liefert Status, Antwortköpfe und JSON-Body.
async fn senden(
    app: &axum::Router,
    methode: &str,
    uri: &str,
    koepfe: &[(&str, &str)],
    body: Option<&str>,
) -> (StatusCode, HeaderMap, Value) {
    let mut req = Request::builder().method(methode).uri(uri);
    for (name, wert) in koepfe {
        req = req.header(*name, *wert);
    }
    let body = match body {
        Some(b) => {
            req = req.header(header::CONTENT_TYPE, "application/json");
            Body::from(b.to_string())
        }
        None => Body::empty(),
    };
    let resp = app.clone().oneshot(req.body(body).unwrap()).await.unwrap();
    let status = resp.status();
    let headers = resp.headers().clone();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (
        status,
        headers,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn ist_aktiv(pool: &sqlx::SqlitePool, id: i64) -> bool {
    sqlx::query_scalar::<_, i64>("SELECT aktiv FROM benutzer WHERE id = ?")
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap()
        == 1
}

/// Nicht die 403 der Schicht: anderer Status oder eine andere Meldung.
fn nicht_von_der_schicht(status: StatusCode, body: &Value, was: &str) {
    assert!(
        status != StatusCode::FORBIDDEN || body["error"] != MELDUNG,
        "{was}: von der Herkunftsprüfung abgelehnt ({status}, {body})"
    );
}

#[tokio::test]
async fn schreibend_same_site_ergibt_403_und_wirkt_nicht() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let erika = benutzer_anlegen(&app, &admin, "erika", "keine").await;

    for site in ["same-site", "cross-site"] {
        let (status, headers, body) = senden(
            &app,
            "POST",
            &format!("/api/users/{erika}/deactivate"),
            &[("cookie", &admin), ("sec-fetch-site", site)],
            None,
        )
        .await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{site}: {body}");
        assert_eq!(body, serde_json::json!({ "error": MELDUNG }), "{site}");
        assert!(ist_aktiv(&pool, erika).await, "{site}: Konto deaktiviert");
        // Die 403 trägt Request-ID, `nosniff` und `no-store` wie jede Antwort unter `/api/`.
        assert!(headers.contains_key("x-request-id"), "{site}: {headers:?}");
        assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
        assert_eq!(headers[header::CACHE_CONTROL], "no-store");
    }
}

#[tokio::test]
async fn schreibend_fremder_origin_und_null_ergeben_403() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let erika = benutzer_anlegen(&app, &admin, "erika", "keine").await;

    for origin in [
        "http://hub.local:8081",
        "http://karte.hub.local:8080",
        "null",
    ] {
        let (status, _, body) = senden(
            &app,
            "POST",
            &format!("/api/users/{erika}/deactivate"),
            &[
                ("cookie", &admin),
                ("host", "hub.local:8080"),
                ("origin", origin),
            ],
            None,
        )
        .await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{origin}: {body}");
        assert_eq!(body["error"], MELDUNG, "{origin}");
        assert!(ist_aktiv(&pool, erika).await, "{origin}: Konto deaktiviert");
    }
}

#[tokio::test]
async fn schreibend_same_origin_none_passender_origin_und_ohne_koepfe_laufen() {
    let app = setup().await;
    let faelle: [&[(&str, &str)]; 4] = [
        &[("sec-fetch-site", "same-origin")],
        &[("sec-fetch-site", "none")],
        &[
            ("host", "hub.local:8080"),
            ("origin", "https://hub.local:8080"),
        ],
        &[],
    ];
    for koepfe in faelle {
        let (status, _, body) = senden(&app, "POST", "/api/auth/login", koepfe, Some(LOGIN)).await;
        assert_eq!(status, StatusCode::OK, "{koepfe:?}: {body}");
    }
}

#[tokio::test]
async fn login_csrf_same_site_ergibt_403() {
    let app = setup().await;
    let (status, headers, body) = senden(
        &app,
        "POST",
        "/api/auth/login",
        &[("sec-fetch-site", "same-site")],
        Some(LOGIN),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
    assert_eq!(body["error"], MELDUNG);
    assert!(
        !headers.contains_key(header::SET_COOKIE),
        "keine Sitzung für eine fremde Seite: {headers:?}"
    );
}

#[tokio::test]
async fn helfer_logout_ohne_koepfe_laeuft() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    // Die Helfer-Apps schicken das Cookie von Hand, ohne `Origin` und ohne `Sec-Fetch-*`.
    let (status, _, body) = senden(
        &app,
        "POST",
        "/api/auth/logout",
        &[("cookie", &admin)],
        None,
    )
    .await;
    assert!(status.is_success(), "{status}: {body}");
}

#[tokio::test]
async fn ios_push_unregister_ohne_koepfe_laeuft() {
    let app = setup().await;
    // Die iOS-Hülle schickt nativ, ohne Cookie und ohne Browser-Köpfe.
    let (status, _, body) = senden(
        &app,
        "POST",
        "/api/ios-push/unregister",
        &[],
        Some(r#"{"kennung":"geraet-1","nachweis":"AAAA"}"#),
    )
    .await;
    nicht_von_der_schicht(status, &body, "ios-push/unregister");
}

#[tokio::test]
async fn csp_report_same_origin_laeuft() {
    let app = setup().await;
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/csp-reports")
                .header(header::CONTENT_TYPE, "application/csp-report")
                .header("sec-fetch-site", "same-origin")
                .body(Body::from(
                    r#"{"csp-report":{"effective-directive":"img-src","blocked-uri":"http://x.invalid/a.png"}}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn oidc_callback_cross_site_nicht_betroffen() {
    let app = setup().await;
    // Die Rückleitung des Identitätsanbieters ist ein Top-Level-GET von fremder Site.
    let (status, _, body) = senden(
        &app,
        "GET",
        "/api/auth/oidc/callback?code=x&state=y",
        &[
            ("sec-fetch-site", "cross-site"),
            ("sec-fetch-dest", "document"),
        ],
        None,
    )
    .await;
    nicht_von_der_schicht(status, &body, "oidc/callback");
}

#[tokio::test]
async fn vite_proxy_same_origin_mit_fremdem_origin_laeuft() {
    let app = setup().await;
    // `changeOrigin: true` schreibt `Host` um; `Origin` bleibt der des Dev-Servers.
    let (status, _, body) = senden(
        &app,
        "POST",
        "/api/auth/login",
        &[
            ("sec-fetch-site", "same-origin"),
            ("origin", "http://localhost:5173"),
            ("host", "localhost:3000"),
        ],
        Some(LOGIN),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
}
