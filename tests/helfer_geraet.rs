//! Helfergerät (ADR-0153, Spec `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`,
//! „Server“): Org-QR, Antrag, Freischalten durch den Admin und der Geräteschlüssel.
//!
//! Dazu Liste, Katalog und Zielliste des Geräts (`/api/helper-devices/me/…`) und der Schalter der
//! Einsatzleitung für die Selbstanmeldung (`PUT /api/incidents/{id}/helpers/enrollment`).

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

#[tokio::test]
async fn antrag_prueft_geraetenamen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    for geraetename in ["", &"x".repeat(61), "Handy\u{7}", "Handy\nzwei"] {
        let (s, v) = roh(
            &app,
            "POST",
            "/api/helper-devices/enroll",
            None,
            None,
            Some(json!({"code": code, "name": "Max", "device_name": geraetename})),
        )
        .await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{geraetename:?}: {v}");
    }
}

#[tokio::test]
async fn entfernen_eines_fremden_geraets_ist_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    beantragen(&app, &code, "Max").await;
    let id = letztes_geraet(&pool).await;
    let (fremde_org, _) =
        common::fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw123", "keine").await;
    sqlx::query("UPDATE helfer_geraet SET org_id = ? WHERE id = ?")
        .bind(fremde_org)
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let (s, v) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/helper-devices/{id}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM helfer_geraet WHERE id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 1, "das fremde Gerät bleibt");
}

// ---------- Liste, Katalog, Ziele ----------

const LISTE: &str = "/api/helper-devices/me/incidents";

/// Beantragt ein Gerät und schaltet es frei; liefert `(schlüssel, geraet_id)`.
async fn freigeschaltet(app: &axum::Router, pool: &sqlx::SqlitePool, admin: &str) -> (String, i64) {
    let code = org_qr(app, admin).await;
    let (s, v) = beantragen(app, &code, "Max M.").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let key = v["key"].as_str().unwrap().to_string();
    let id = letztes_geraet(pool).await;
    assert_eq!(
        admin_aktion(app, admin, id, "confirm").await,
        StatusCode::NO_CONTENT
    );
    (key, id)
}

/// Legt einen Einsatz mit Stichwort und Ort an.
async fn einsatz_mit_kopf(app: &axum::Router, admin: &str, bezeichnung: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        "/api/incidents",
        admin,
        Some(&json!({
            "bezeichnung": bezeichnung,
            "stichwort": "ÜBUNG – Starkregen",
            "einsatzort": "Musterstadt, Marktplatz",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

/// Öffnet oder schließt die Selbstanmeldung am Einsatz (Einsatzleitung).
async fn selbstanmeldung(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    offen: bool,
) -> StatusCode {
    let (s, v) = anfrage_json(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/helpers/enrollment"),
        cookie,
        Some(&json!({ "open": offen })),
    )
    .await;
    assert!(s.is_success() || s.is_client_error(), "{s} {v}");
    s
}

/// Kennungen der Einsätze in der Liste des Geräts.
fn ids(liste: &Value) -> Vec<i64> {
    liste
        .as_array()
        .expect("Liste")
        .iter()
        .map(|e| e["id"].as_i64().unwrap())
        .collect()
}

#[tokio::test]
async fn liste_erst_nach_freischaltung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    let (_, v) = beantragen(&app, &code, "Max").await;
    let key = v["key"].as_str().unwrap().to_string();
    let id = letztes_geraet(&pool).await;

    // Beantragt: 401.
    let (s, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "beantragt: {v}");
    for pfad in [
        "/api/helper-devices/me/qualifications",
        "/api/helper-devices/me/incidents/1/targets",
    ] {
        let (s, v) = mit_schluessel(&app, "GET", pfad, &key, None).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED, "beantragt {pfad}: {v}");
    }

    // Freigeschaltet: 200.
    admin_aktion(&app, &admin, id, "confirm").await;
    let (s, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::OK, "freigeschaltet: {v}");
    assert!(v.is_array(), "{v}");

    // Eine andere Methode am GET-Pfad öffnet nichts.
    let (s, v) = mit_schluessel(&app, "POST", LISTE, &key, Some(json!({}))).await;
    assert!(
        s == StatusCode::UNAUTHORIZED || s == StatusCode::METHOD_NOT_ALLOWED,
        "POST {LISTE}: {s} {v}"
    );

    // Gesperrt: 401.
    admin_aktion(&app, &admin, id, "deactivate").await;
    let (s, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "gesperrt: {v}");

    // Entsperrt und entfernt: 401.
    admin_aktion(&app, &admin, id, "reactivate").await;
    let (s, _) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::OK);
    let (s, v) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/helper-devices/{id}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let (s, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "entfernt: {v}");

    // Das Cookie einer Helfer-Kopplung (Einsatz-QR) statt eines Schlüssels: 401.
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        "/api/org-settings",
        &admin,
        Some(&json!({"ortung_im_einsatz": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let einheit = common::einheit_bilden(&app, &admin, einsatz, "San-Trupp 2").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helpers/invitations"),
        &admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let einladung = v["code"].as_str().unwrap().to_string();
    let req = Request::builder()
        .method("POST")
        .uri("/api/devices/helpers/redeem")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            json!({
                "code": einladung,
                "display_name": "Max M.",
                "target": {"kind": "unit", "id": einheit},
            })
            .to_string(),
        ))
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);
    let cookie = resp
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(';').next())
        .expect("Set-Cookie")
        .to_string();
    let req = Request::builder()
        .method("GET")
        .uri(LISTE)
        .header(header::COOKIE, &cookie)
        .body(Body::empty())
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED, "Kopplungs-Cookie");
}

#[tokio::test]
async fn liste_zeigt_nur_offene_einsaetze_der_eigenen_org() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;

    let offen = einsatz_mit_kopf(&app, &admin, "Übungslage").await;
    let geschlossen = common::einsatz_anlegen(&app, &admin).await;
    assert_eq!(
        selbstanmeldung(&app, &admin, geschlossen, false).await,
        StatusCode::NO_CONTENT
    );
    let beendet = common::einsatz_anlegen(&app, &admin).await;
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(beendet)
        .execute(&pool)
        .await
        .unwrap();
    let (fremde_org, _) =
        common::fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw123", "keine").await;
    sqlx::query("INSERT INTO einsatz (org_id, bezeichnung) VALUES (?, 'Fremd')")
        .bind(fremde_org)
        .execute(&pool)
        .await
        .unwrap();

    let (s, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(ids(&v), [offen], "{v}");
    let e = &v[0];
    assert_eq!(e["keyword"], "ÜBUNG – Starkregen", "{v}");
    assert_eq!(e["location"], "Musterstadt, Marktplatz", "{v}");
    assert!(e["started_at"].as_str().is_some(), "{v}");
    assert_eq!(e["led_by"], lifeline_hub::instanz::name(), "{v}");
    assert_eq!(e["relayed"], false, "{v}");
    assert_eq!(e["reachable"], true, "{v}");
    // Nichts sonst aus dem Einsatzkopf.
    let mut felder: Vec<&str> = e.as_object().unwrap().keys().map(String::as_str).collect();
    felder.sort_unstable();
    assert_eq!(
        felder,
        [
            "id",
            "keyword",
            "led_by",
            "location",
            "reachable",
            "relayed",
            "started_at"
        ]
    );

    // Ohne Stichwort steht die Bezeichnung als Stichwort, ohne Ort fehlt der Ort.
    assert_eq!(
        selbstanmeldung(&app, &admin, geschlossen, true).await,
        StatusCode::NO_CONTENT
    );
    let (_, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    let zweiter = v
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == geschlossen)
        .expect("wieder offen");
    assert_eq!(zweiter["keyword"], "Lage", "{v}");
    assert!(
        !zweiter.as_object().unwrap().contains_key("location"),
        "{v}"
    );
}

/// Markiert einen Einsatz als Spiegel einer gekoppelten Instanz „ELW 1“, zuletzt gesehen vor
/// `sekunden` Sekunden.
async fn als_spiegel(pool: &sqlx::SqlitePool, einsatz: i64, sekunden: i64) {
    let kopplung: i64 = sqlx::query_scalar(
        "INSERT INTO instanz_kopplung (gegenueber_kennung, gegenueber_schluessel, \
         gegenueber_name, richtung, zustand, zuletzt_gesehen_at) \
         VALUES (?, 'k', 'ELW 1', 'wird_gemeldet', 'aktiv', datetime('now', ?)) RETURNING id",
    )
    .bind(format!("elw/{einsatz}"))
    .bind(format!("-{sekunden} seconds"))
    .fetch_one(pool)
    .await
    .unwrap();
    let zuordnung: i64 = sqlx::query_scalar(
        "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
         fremde_org_name) SELECT ?, org_id, 'fremd/1', 'Fremd' FROM einsatz WHERE id = ? \
         RETURNING id",
    )
    .bind(kopplung)
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("INSERT INTO spiegel_uebernahme (id) VALUES (1)")
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_spiegel (einsatz_id, kopplung_org_id, fremde_kennung) \
         VALUES (?, ?, 'x/' || ?)",
    )
    .bind(einsatz)
    .bind(zuordnung)
    .bind(einsatz)
    .execute(&mut *tx)
    .await
    .unwrap();
    sqlx::query("DELETE FROM spiegel_uebernahme")
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
}

#[tokio::test]
async fn liste_zeigt_spiegel_als_vermittelt() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let frisch = common::einsatz_anlegen_mit(&app, &admin, "Frisch").await;
    let still = common::einsatz_anlegen_mit(&app, &admin, "Still").await;
    als_spiegel(&pool, frisch, 30).await;
    als_spiegel(&pool, still, 400).await;

    let (s, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let eintrag = |id: i64| {
        v.as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == id)
            .cloned()
            .unwrap_or_else(|| panic!("{id} fehlt: {v}"))
    };
    let f = eintrag(frisch);
    assert_eq!(f["relayed"], true, "{f}");
    assert_eq!(f["reachable"], true, "{f}");
    assert_eq!(f["led_by"], "ELW 1", "{f}");
    let st = eintrag(still);
    assert_eq!(st["relayed"], true, "{st}");
    assert_eq!(st["reachable"], false, "{st}");

    // Eingefroren (Abgleich beendet, Org-Zuordnung widerrufen): nicht in der Liste, Ziele 404,
    // auch wenn die Kopplung gerade gesehen wurde.
    let beendet = common::einsatz_anlegen_mit(&app, &admin, "Beendet").await;
    let widerrufen = common::einsatz_anlegen_mit(&app, &admin, "Widerrufen").await;
    als_spiegel(&pool, beendet, 10).await;
    als_spiegel(&pool, widerrufen, 10).await;
    sqlx::query("UPDATE einsatz_spiegel SET beendet_at = datetime('now') WHERE einsatz_id = ?")
        .bind(beendet)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "UPDATE instanz_kopplung_org SET widerrufen_at = datetime('now') WHERE id = \
         (SELECT kopplung_org_id FROM einsatz_spiegel WHERE einsatz_id = ?)",
    )
    .bind(widerrufen)
    .execute(&pool)
    .await
    .unwrap();
    let (s, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let mut sichtbar = ids(&v);
    sichtbar.sort_unstable();
    let mut erwartet = vec![frisch, still];
    erwartet.sort_unstable();
    assert_eq!(sichtbar, erwartet, "{v}");
    for e in [beendet, widerrufen] {
        let (s, v) = mit_schluessel(
            &app,
            "GET",
            &format!("/api/helper-devices/me/incidents/{e}/targets"),
            &key,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "Spiegel {e}: {v}");
    }
    let (s, v) = mit_schluessel(
        &app,
        "GET",
        &format!("/api/helper-devices/me/incidents/{frisch}/targets"),
        &key,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "laufender Spiegel: {v}");

    // Am Spiegel schaltet die Leitung die Selbstanmeldung nicht: 409 (Schreibschutz).
    assert_eq!(
        selbstanmeldung(&app, &admin, frisch, false).await,
        StatusCode::CONFLICT
    );
}

#[tokio::test]
async fn ziele_fremder_einsatz_ist_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let ziele = |e: i64| format!("/api/helper-devices/me/incidents/{e}/targets");

    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let einheit = common::einheit_bilden(&app, &admin, einsatz, "San-Trupp 2").await;
    let (s, v) = mit_schluessel(&app, "GET", &ziele(einsatz), &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["targets"][0]["kind"], "unit", "{v}");
    assert_eq!(v["targets"][0]["id"], einheit, "{v}");
    assert_eq!(v["targets"][0]["name"], "San-Trupp 2", "{v}");
    // Die Ortung der Organisation ist aus: die Liste kommt trotzdem, mit beiden Schaltern.
    assert_eq!(v["tracking_allowed"], false, "{v}");
    assert_eq!(v["person_tracking_allowed"], false, "{v}");

    // Selbstanmeldung geschlossen: 409 `enrollment_closed`.
    selbstanmeldung(&app, &admin, einsatz, false).await;
    let (s, v) = mit_schluessel(&app, "GET", &ziele(einsatz), &key, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "enrollment_closed", "{v}");

    // Fremde Organisation, beendet, unbekannt: 404.
    let (fremde_org, _) =
        common::fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw123", "keine").await;
    let fremd: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (?, 'Fremd') RETURNING id",
    )
    .bind(fremde_org)
    .fetch_one(&pool)
    .await
    .unwrap();
    let beendet = common::einsatz_anlegen(&app, &admin).await;
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(beendet)
        .execute(&pool)
        .await
        .unwrap();
    for e in [fremd, beendet, 999_999] {
        let (s, v) = mit_schluessel(&app, "GET", &ziele(e), &key, None).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "Einsatz {e}: {v}");
    }
}

#[tokio::test]
async fn katalog_der_org() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    // Zwei Qualifikationen, die zweite vor der ersten sortiert, und eine deaktivierte.
    for (label, sortier, aktiv) in [
        ("Übungsqualifikation B", 9001, 1),
        ("Übungsqualifikation A", 9000, 1),
        ("Übungsqualifikation alt", 8999, 0),
    ] {
        sqlx::query(
            "INSERT INTO qualifikation (org_id, label, sortier, aktiv) VALUES (1, ?, ?, ?)",
        )
        .bind(label)
        .bind(sortier)
        .bind(aktiv)
        .execute(&pool)
        .await
        .unwrap();
    }
    let (fremde_org, _) =
        common::fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw123", "keine").await;
    sqlx::query(
        "INSERT INTO qualifikation (org_id, label, sortier) VALUES (?, 'Fremde Qualifikation', 0)",
    )
    .bind(fremde_org)
    .execute(&pool)
    .await
    .unwrap();
    let erwartet: Vec<(i64, String)> = sqlx::query_as(
        "SELECT id, label FROM qualifikation WHERE org_id = 1 AND aktiv = 1 \
         ORDER BY sortier, id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();

    let (s, v) = mit_schluessel(
        &app,
        "GET",
        "/api/helper-devices/me/qualifications",
        &key,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let katalog: Vec<(i64, String)> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|q| {
            let mut felder: Vec<&str> = q.as_object().unwrap().keys().map(String::as_str).collect();
            felder.sort_unstable();
            assert_eq!(felder, ["id", "label"], "{q}");
            (
                q["id"].as_i64().unwrap(),
                q["label"].as_str().unwrap().to_string(),
            )
        })
        .collect();
    assert_eq!(katalog, erwartet);
    let labels: Vec<&str> = katalog.iter().map(|(_, l)| l.as_str()).collect();
    let n = labels.len();
    assert_eq!(
        labels[n - 2..],
        ["Übungsqualifikation A", "Übungsqualifikation B"],
        "{v}"
    );
    assert!(!labels.contains(&"Übungsqualifikation alt"), "{v}");
    assert!(!labels.contains(&"Fremde Qualifikation"), "{v}");
}

#[tokio::test]
async fn schalter_selbstanmeldung_schreibt_etb() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let uebersicht = |app: axum::Router, admin: String| async move {
        let (s, v) = anfrage_json(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/helpers"),
            &admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
        v["enrollment_open"].clone()
    };
    assert_eq!(uebersicht(app.clone(), admin.clone()).await, true);

    assert_eq!(
        selbstanmeldung(&app, &admin, einsatz, false).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(uebersicht(app.clone(), admin.clone()).await, false);
    // Ein zweites Schließen ändert nichts und schreibt nichts.
    assert_eq!(
        selbstanmeldung(&app, &admin, einsatz, false).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        selbstanmeldung(&app, &admin, einsatz, true).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(uebersicht(app.clone(), admin.clone()).await, true);
    let etb: Vec<String> = common::system_etb_inhalte(&app, &admin, einsatz)
        .await
        .into_iter()
        .filter(|t| t.starts_with("Selbstanmeldung"))
        .collect();
    // Das ETB liefert den jüngsten Eintrag zuerst.
    assert_eq!(
        etb,
        [
            "Selbstanmeldung aus der App geöffnet",
            "Selbstanmeldung aus der App geschlossen",
        ]
    );
    let wert: i64 = sqlx::query_scalar("SELECT helfer_selbstanmeldung FROM einsatz WHERE id = ?")
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(wert, 1);

    // Nur die Einsatzleitung: Führungspersonal 403; ein fehlendes Feld 400 bzw. 422.
    let fk_id = benutzer_anlegen(&app, &admin, "fuehrungskraft", "fuehrungskraft").await;
    let fk = login_cookie(&app, "fuehrungskraft", "fuehrungskraftpw1").await;
    common::rolle_setzen(&app, &admin, einsatz, fk_id, "fuehrungspersonal").await;
    assert_eq!(
        selbstanmeldung(&app, &fk, einsatz, false).await,
        StatusCode::FORBIDDEN
    );
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/helpers/enrollment"),
        &admin,
        Some(&json!({})),
    )
    .await;
    assert!(s.is_client_error(), "{s} {v}");
}
