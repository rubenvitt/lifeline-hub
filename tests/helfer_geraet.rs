//! Helfergerät (ADR-0153, Spec `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`,
//! „Server“): Org-QR, Antrag, Freischalten durch den Admin und der Geräteschlüssel.
//!
//! Liste und Selbstanmeldung (`/api/helper-devices/me/incidents…`) kommen später dazu.

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};
use tower::ServiceExt;

use crate::common;
use common::{anfrage_json, benutzer_anlegen, login_cookie, setup_mit_pool};

/// Legt den Org-QR an (Admin) und liefert seinen Code.
async fn org_qr(app: &axum::Router, admin: &str) -> String {
    let (s, v) = anfrage_json(app, "POST", "/api/helper-devices/invitations", admin, None).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert!(v["url"].is_null(), "{v}");
    v["code"].as_str().expect("code").to_string()
}

/// Rohe Anfrage ohne Cookie, optional mit `Authorization` und fester Quelladresse.
async fn roh(
    app: &axum::Router,
    methode: &str,
    uri: &str,
    autorisierung: Option<&str>,
    quelle: Option<std::net::SocketAddr>,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut req = Request::builder().method(methode).uri(uri);
    if let Some(a) = autorisierung {
        req = req.header(header::AUTHORIZATION, a);
    }
    let body = match body {
        Some(b) => {
            req = req.header(header::CONTENT_TYPE, "application/json");
            Body::from(b.to_string())
        }
        None => Body::empty(),
    };
    let mut req = req.body(body).unwrap();
    if let Some(q) = quelle {
        req.extensions_mut().insert(axum::extract::ConnectInfo(q));
    }
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

/// Beantragt die Freischaltung eines Geräts mit dem Org-Code.
async fn beantragen(app: &axum::Router, code: &str, name: &str) -> (StatusCode, Value) {
    roh(
        app,
        "POST",
        "/api/helper-devices/enroll",
        None,
        None,
        Some(json!({
            "code": code,
            "name": name,
            "device_name": "Handy der Bereitschaft",
            "shared": false,
        })),
    )
    .await
}

/// Anfrage mit dem Geräteschlüssel als Bearer.
async fn mit_schluessel(
    app: &axum::Router,
    methode: &str,
    uri: &str,
    key: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    roh(
        app,
        methode,
        uri,
        Some(&format!("Bearer {key}")),
        None,
        body,
    )
    .await
}

/// Kennung des jüngsten Helfergeräts.
async fn letztes_geraet(pool: &sqlx::SqlitePool) -> i64 {
    sqlx::query_scalar("SELECT id FROM helfer_geraet ORDER BY id DESC LIMIT 1")
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn admin_aktion(app: &axum::Router, admin: &str, id: i64, aktion: &str) -> StatusCode {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/helper-devices/{id}/{aktion}"),
        admin,
        None,
    )
    .await;
    assert!(s.is_success() || s.is_client_error(), "{aktion}: {s} {v}");
    s
}

#[tokio::test]
async fn antrag_wartet_bis_zur_freischaltung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;

    let (s, v) = beantragen(&app, &code, "Erika M.").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["state"], "pending", "{v}");
    let key = v["key"].as_str().expect("key").to_string();
    assert!(key.starts_with("llh_hg_"), "{key}");
    assert_eq!(key.len(), "llh_hg_".len() + 64, "32 Byte hex: {key}");

    // Nur der Hash steht in der DB.
    let hash: String =
        sqlx::query_scalar("SELECT schluessel_hash FROM helfer_geraet ORDER BY id DESC LIMIT 1")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_ne!(hash, key);
    assert_eq!(hash, lifeline_hub::auth::session::hash_token(&key));

    let (s, v) = mit_schluessel(&app, "GET", "/api/helper-devices/me", &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "pending", "{v}");
    assert_eq!(v["shared"], false, "{v}");
    assert!(v["org_name"].as_str().is_some(), "{v}");

    // Die Liste des Admins zeigt den Antrag.
    let (s, liste) = anfrage_json(&app, "GET", "/api/helper-devices", &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    let eintrag = &liste.as_array().expect("Liste")[0];
    assert_eq!(eintrag["name"], "Erika M.", "{liste}");
    assert_eq!(eintrag["device_name"], "Handy der Bereitschaft", "{liste}");
    assert_eq!(eintrag["state"], "pending", "{liste}");
    assert!(eintrag["requested_at"].as_str().is_some(), "{liste}");

    let id = letztes_geraet(&pool).await;
    assert_eq!(
        admin_aktion(&app, &admin, id, "confirm").await,
        StatusCode::NO_CONTENT
    );
    let (s, v) = mit_schluessel(&app, "GET", "/api/helper-devices/me", &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "approved", "{v}");

    let (s, liste) = anfrage_json(&app, "GET", "/api/helper-devices", &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    assert_eq!(liste[0]["state"], "approved", "{liste}");
    assert!(liste[0]["switched_at"].as_str().is_some(), "{liste}");
    assert!(liste[0]["last_seen_at"].as_str().is_some(), "{liste}");

    // Sperren und wieder freischalten; `GET /me` antwortet in jedem Zustand.
    assert_eq!(
        admin_aktion(&app, &admin, id, "deactivate").await,
        StatusCode::NO_CONTENT
    );
    let (s, v) = mit_schluessel(&app, "GET", "/api/helper-devices/me", &key, None).await;
    assert_eq!((s, v["state"].clone()), (StatusCode::OK, json!("blocked")));
    assert_eq!(
        admin_aktion(&app, &admin, id, "reactivate").await,
        StatusCode::NO_CONTENT
    );
    let (_, v) = mit_schluessel(&app, "GET", "/api/helper-devices/me", &key, None).await;
    assert_eq!(v["state"], "approved", "{v}");

    // Jede Aktion steht in der Admin-Spur.
    let aktionen: Vec<String> = sqlx::query_scalar(
        "SELECT aktion FROM admin_audit WHERE aktion LIKE 'helfergeraet_%' ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        aktionen,
        [
            "helfergeraet_einladung_angelegt",
            "helfergeraet_freigeschaltet",
            "helfergeraet_gesperrt",
            "helfergeraet_entsperrt",
        ]
    );

    // Entfernen: der Schlüssel gilt nicht mehr.
    let (s, v) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/helper-devices/{id}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let (s, _) = mit_schluessel(&app, "GET", "/api/helper-devices/me", &key, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn abgelehnter_antrag_ist_weg() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    let (s, v) = beantragen(&app, &code, "Max M.").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let key = v["key"].as_str().unwrap().to_string();
    let id = letztes_geraet(&pool).await;

    assert_eq!(
        admin_aktion(&app, &admin, id, "reject").await,
        StatusCode::NO_CONTENT
    );
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM helfer_geraet WHERE id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 0, "der abgelehnte Antrag wird gelöscht");
    let (s, _) = mit_schluessel(&app, "GET", "/api/helper-devices/me", &key, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    // Ein zweites Ablehnen trifft nichts mehr.
    assert_eq!(
        admin_aktion(&app, &admin, id, "reject").await,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn falscher_org_code_ist_401_und_zaehlt() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    let quelle: std::net::SocketAddr = "198.51.100.241:4000".parse().unwrap();
    let antrag =
        |code: &str| json!({"code": code, "name": "Max", "device_name": "Handy", "shared": true});
    for n in 0..10 {
        let (s, v) = roh(
            &app,
            "POST",
            "/api/helper-devices/enroll",
            None,
            Some(quelle),
            Some(antrag("ZZZZZZZZ")),
        )
        .await;
        assert_eq!(s, StatusCode::UNAUTHORIZED, "Versuch {n}: {v}");
    }
    // Gesperrt, auch mit dem richtigen Code.
    let (s, v) = roh(
        &app,
        "POST",
        "/api/helper-devices/enroll",
        None,
        Some(quelle),
        Some(antrag(&code)),
    )
    .await;
    assert_eq!(s, StatusCode::TOO_MANY_REQUESTS, "{v}");
    // Eine andere Quelle bleibt frei.
    let (s, v) = beantragen(&app, &code, "Max").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
}

#[tokio::test]
async fn neuer_org_qr_ersetzt_alten() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let alt = org_qr(&app, &admin).await;
    let neu = org_qr(&app, &admin).await;
    assert_ne!(alt, neu);
    let (s, v) = beantragen(&app, &alt, "Max").await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "{v}");
    let (s, v) = beantragen(&app, &neu, "Max").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    // Widerrufen: auch der neue gilt nicht mehr.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/helper-devices/invitations/revoke",
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let (s, v) = beantragen(&app, &neu, "Max").await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "{v}");
}

#[tokio::test]
async fn schluessel_oeffnet_keine_fremde_route() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    let (_, v) = beantragen(&app, &code, "Max").await;
    let key = v["key"].as_str().unwrap().to_string();
    let id = letztes_geraet(&pool).await;
    admin_aktion(&app, &admin, id, "confirm").await;

    for (methode, pfad) in [
        ("GET", "/api/devices/me"),
        ("GET", "/api/incidents"),
        ("GET", "/api/helper-devices"),
        ("GET", "/api/auth/me"),
    ] {
        let (s, v) = mit_schluessel(&app, methode, pfad, &key, None).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED, "{methode} {pfad}: {v}");
    }
    // Mit dem Sitzungs-Cookie eines Admins, aber ohne Schlüssel: auch `…/me` ist 401.
    let (s, v) = anfrage_json(&app, "GET", "/api/helper-devices/me", &admin, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "{v}");
    // Ein Schlüssel einer fremden Form (Lagebild-Link) ist ebenso 401.
    let (s, _) = mit_schluessel(&app, "GET", "/api/helper-devices/me", "llh_lb_abc", None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn nur_admin_schaltet_frei() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    beantragen(&app, &code, "Max").await;
    let id = letztes_geraet(&pool).await;
    benutzer_anlegen(&app, &admin, "fuehrungskraft", "fuehrungskraft").await;
    let fk = login_cookie(&app, "fuehrungskraft", "fuehrungskraftpw1").await;

    for (methode, pfad) in [
        ("POST", format!("/api/helper-devices/{id}/confirm")),
        ("POST", format!("/api/helper-devices/{id}/reject")),
        ("POST", format!("/api/helper-devices/{id}/deactivate")),
        ("POST", format!("/api/helper-devices/{id}/reactivate")),
        ("DELETE", format!("/api/helper-devices/{id}")),
        ("GET", "/api/helper-devices".to_string()),
        ("POST", "/api/helper-devices/invitations".to_string()),
        ("POST", "/api/helper-devices/invitations/revoke".to_string()),
    ] {
        let (s, v) = anfrage_json(&app, methode, &pfad, &fk, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{methode} {pfad}: {v}");
    }
    let zustand: String = sqlx::query_scalar("SELECT zustand FROM helfer_geraet WHERE id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(zustand, "beantragt");
}

#[tokio::test]
async fn uebergang_ausser_der_reihe_ist_422_und_fremde_org_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    beantragen(&app, &code, "Max").await;
    let id = letztes_geraet(&pool).await;
    // Ein Antrag wird nicht gesperrt oder entsperrt, sondern freigeschaltet oder abgelehnt.
    assert_eq!(
        admin_aktion(&app, &admin, id, "deactivate").await,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        admin_aktion(&app, &admin, id, "reactivate").await,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    admin_aktion(&app, &admin, id, "confirm").await;
    // Freigeschaltet: zweites Freischalten bleibt, Ablehnen geht nicht mehr.
    assert_eq!(
        admin_aktion(&app, &admin, id, "confirm").await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        admin_aktion(&app, &admin, id, "reject").await,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    // Ein Gerät einer anderen Organisation ist 404.
    let fremde_org: i64 =
        sqlx::query_scalar("INSERT INTO organisation (name) VALUES ('Fremd') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();
    sqlx::query("UPDATE helfer_geraet SET org_id = ? WHERE id = ?")
        .bind(fremde_org)
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        admin_aktion(&app, &admin, id, "deactivate").await,
        StatusCode::NOT_FOUND
    );
    let (_, liste) = anfrage_json(&app, "GET", "/api/helper-devices", &admin, None).await;
    assert_eq!(liste, json!([]));
}

#[tokio::test]
async fn antrag_prueft_namen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    for name in ["", "   ", &"x".repeat(61), "Max\nM.", "Max\u{202E}M."] {
        let (s, v) = beantragen(&app, &code, name).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{name:?}: {v}");
    }
}
