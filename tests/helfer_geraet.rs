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
pub(crate) async fn mit_schluessel(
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

pub(crate) async fn admin_aktion(
    app: &axum::Router,
    admin: &str,
    id: i64,
    aktion: &str,
) -> StatusCode {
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
    // Die Spur ist unveränderlich: sie nennt das Gerät nur mit seiner Kennung, nie mit dem
    // Gerätenamen, den die Person eingegeben hat.
    let ziele: Vec<String> = sqlx::query_scalar(
        "SELECT ziel FROM admin_audit WHERE aktion LIKE 'helfergeraet_%' ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let geraet = format!("Helfergerät #{id}");
    assert_eq!(
        ziele,
        ["Org-QR", geraet.as_str(), geraet.as_str(), geraet.as_str()]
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
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let alt = org_qr(&app, &admin).await;
    let neu = org_qr(&app, &admin).await;
    assert_ne!(alt, neu);
    let (s, v) = beantragen(&app, &alt, "Max").await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "{v}");
    let (s, v) = beantragen(&app, &neu, "Max").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    // Höchstens ein gültiger Org-QR je Organisation, auch an der Datenbank vorbei.
    let zweiter = sqlx::query(
        "INSERT INTO helfer_org_einladung (org_id, code_hash, erstellt_von, erstellt_at) \
         VALUES (1, 'zweiter', 1, datetime('now'))",
    )
    .execute(&pool)
    .await;
    assert!(zweiter.is_err(), "zweiter gültiger Org-QR: {zweiter:?}");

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
    // Nach dem Widerruf geht ein neuer.
    let dritter = org_qr(&app, &admin).await;
    let (s, v) = beantragen(&app, &dritter, "Max").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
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
pub(crate) async fn freigeschaltet(
    app: &axum::Router,
    pool: &sqlx::SqlitePool,
    admin: &str,
) -> (String, i64) {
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
pub(crate) async fn einsatz_mit_kopf(app: &axum::Router, admin: &str, bezeichnung: &str) -> i64 {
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
    assert_eq!(e["relay_supported"], true, "{v}");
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
            "relay_supported",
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
pub(crate) async fn als_spiegel(pool: &sqlx::SqlitePool, einsatz: i64, sekunden: i64) {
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
    // Ein laufender Spiegel steht in der Liste, die Zielliste antwortet aber wie `join` mit 409
    // `relay_unsupported`, bis die Vermittlung steht (LLH-2392).
    assert_eq!(s, StatusCode::CONFLICT, "laufender Spiegel: {v}");
    assert_eq!(v["reason"], "relay_unsupported", "{v}");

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

    // Nur die Einsatzleitung: Führungspersonal 403; ein fehlendes Feld 400.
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
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
}

// ---------- Beitreten („Ich bin dabei“) ----------

/// Antwort auf `POST …/join`: Status, Cookie aus `Set-Cookie` (nur `name=wert`) und Body.
pub(crate) struct Beitritt {
    pub(crate) status: StatusCode,
    pub(crate) cookie: Option<String>,
    pub(crate) body: Value,
    /// Kopf `Retry-After` (Sekunden), wenn die Antwort ihn trägt.
    pub(crate) retry_after: Option<u64>,
}

/// `POST /api/helper-devices/me/incidents/{einsatz}/join` mit dem Geräteschlüssel.
pub(crate) async fn beitreten(
    app: &axum::Router,
    key: &str,
    einsatz: i64,
    body: Value,
) -> Beitritt {
    beitreten_mit_cookie(app, key, None, einsatz, body).await
}

/// Wie [`beitreten`], optional mit dem Cookie einer schon laufenden Sitzung.
async fn beitreten_mit_cookie(
    app: &axum::Router,
    key: &str,
    cookie: Option<&str>,
    einsatz: i64,
    body: Value,
) -> Beitritt {
    let mut req = Request::builder()
        .method("POST")
        .uri(format!("/api/helper-devices/me/incidents/{einsatz}/join"))
        .header(header::AUTHORIZATION, format!("Bearer {key}"))
        .header(header::CONTENT_TYPE, "application/json");
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    let req = req.body(Body::from(body.to_string())).unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let cookie = resp
        .headers()
        .get(header::SET_COOKIE)
        .map(|v| v.to_str().unwrap().split(';').next().unwrap().to_string());
    let retry_after = resp
        .headers()
        .get(header::RETRY_AFTER)
        .map(|v| v.to_str().unwrap().parse().unwrap());
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    Beitritt {
        status,
        cookie,
        body: serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        retry_after,
    }
}

/// Profil wie aus der App: Name, zwei Qualifikationen, Telefon.
pub(crate) fn profil() -> Value {
    json!({
        "name": "Max M.",
        "qualifications": ["Sanitäter", "Gruppenführer"],
        "phone": "+49 151 123-45",
    })
}

/// Die Helfer-Kopplungen des Einsatzes, wie die Leitung sie sieht.
async fn helfer_der_leitung(app: &axum::Router, admin: &str, einsatz: i64) -> Value {
    let (s, v) = anfrage_json(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/helpers"),
        admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v["helpers"].clone()
}

/// Status von `GET /api/devices/me` mit dem Cookie einer Kopplung.
async fn eigener_zustand(app: &axum::Router, cookie: &str) -> StatusCode {
    common::anfrage(app, "GET", "/api/devices/me", cookie, None)
        .await
        .0
}

async fn helfer_kopplungen(pool: &sqlx::SqlitePool) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM geraet_kopplung WHERE ansicht = 'helfer'")
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn join_legt_unbestaetigte_kopplung_mit_profil_an() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, geraet_id) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;

    let a = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let cookie = a.cookie.expect("Set-Cookie");
    assert!(cookie.starts_with("lifeline_sid="), "{cookie}");
    assert_eq!(a.body["state"], "unbestaetigt", "{}", a.body);
    assert_eq!(a.body["incident"]["id"], einsatz, "{}", a.body);
    assert!(a.body["target"].is_null(), "ohne Ziel: {}", a.body);

    // Die Leitung sieht Profil und Herkunft.
    let helfer = helfer_der_leitung(&app, &admin, einsatz).await;
    let h = &helfer[0];
    assert_eq!(h["state"], "unbestaetigt", "{h}");
    assert_eq!(h["display_name"], "Max M.", "{h}");
    assert_eq!(
        h["qualifications"],
        json!(["Sanitäter", "Gruppenführer"]),
        "{h}"
    );
    assert_eq!(h["phone"], "+49 151 123-45", "{h}");
    assert_eq!(h["via_device"], true, "{h}");
    assert_eq!(h["wants_tracking"], false, "{h}");
    assert!(h["target"].is_null(), "{h}");

    // Gespeichert: Gerät, Freischalter als Ersteller, keine Einladung, Ortung nicht gewünscht.
    let (gid, einladung, erstellt_von, geschaltet_von, ortung, quali): (
        Option<i64>,
        Option<i64>,
        i64,
        i64,
        bool,
        String,
    ) = sqlx::query_as(
        "SELECT gk.helfer_geraet_id, gk.einladung_id, gk.erstellt_von, hg.geschaltet_von, \
                gk.ortung_gewuenscht <> 0, gk.qualifikationen \
         FROM geraet_kopplung gk JOIN helfer_geraet hg ON hg.id = ? \
         WHERE gk.ansicht = 'helfer'",
    )
    .bind(geraet_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(gid, Some(geraet_id));
    assert_eq!(einladung, None);
    assert_eq!(erstellt_von, geschaltet_von);
    assert!(!ortung);
    assert_eq!(quali, "Sanitäter,Gruppenführer");

    // Die Kopplung lebt wie nach dem Einlösen: eigener Zustand mit dem Cookie.
    assert_eq!(eigener_zustand(&app, &cookie).await, StatusCode::OK);

    // Mit Ziel und Ortung (die Organisation erlaubt sie): beides gespeichert; ein fremdes Ziel
    // ist 422.
    org_ortung(&app, &admin, json!({"ortung_im_einsatz": true})).await;
    let einheit = common::einheit_bilden(&app, &admin, einsatz, "San-Trupp 2").await;
    let a = beitreten(
        &app,
        &key,
        einsatz,
        json!({
            "profile": {"name": "Max M."},
            "target": {"kind": "unit", "id": einheit},
            "track": true,
        }),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    assert_eq!(a.body["target"]["id"], einheit, "{}", a.body);
    let (ortung, quali, telefon): (bool, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT ortung_gewuenscht <> 0, qualifikationen, telefon FROM geraet_kopplung \
         WHERE ansicht = 'helfer' ORDER BY id DESC LIMIT 1",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(ortung);
    assert_eq!((quali, telefon), (None, None));
    let a = beitreten(
        &app,
        &key,
        einsatz,
        json!({"profile": profil(), "target": {"kind": "unit", "id": 999_999}}),
    )
    .await;
    assert_eq!(a.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", a.body);
}

/// Setzt die Ortungsschalter der Organisation (Org-Admin).
async fn org_ortung(app: &axum::Router, admin: &str, schalter: Value) {
    let (s, v) = anfrage_json(app, "PUT", "/api/org-settings", admin, Some(&schalter)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// Ortung als Häkchen (LLH-2391): ein Häkchen, das die Organisation nicht erlaubt, ist 422
/// `tracking_not_allowed`; „… auch als Person“ ohne „Mich orten lassen“ ist 422
/// `person_tracking_needs_tracking`. Nichts angelegt.
#[tokio::test]
async fn join_track_gegen_org_schalter_422() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let mit = |track: bool, track_person: bool| json!({"profile": profil(), "track": track, "track_person": track_person});

    // Ortung der Organisation aus.
    for (track, track_person) in [(true, false), (true, true)] {
        let a = beitreten(&app, &key, einsatz, mit(track, track_person)).await;
        assert_eq!(a.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", a.body);
        assert_eq!(a.body["reason"], "tracking_not_allowed", "{}", a.body);
        assert!(a.cookie.is_none());
    }
    // Ortung an, Personenortung aus.
    org_ortung(&app, &admin, json!({"ortung_im_einsatz": true})).await;
    let a = beitreten(&app, &key, einsatz, mit(true, true)).await;
    assert_eq!(a.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", a.body);
    assert_eq!(a.body["reason"], "tracking_not_allowed", "{}", a.body);
    // Beides erlaubt, aber Person ohne Ortung: 422 mit eigenem Grund.
    org_ortung(
        &app,
        &admin,
        json!({"ortung_im_einsatz": true, "ortung_personen": true}),
    )
    .await;
    let a = beitreten(&app, &key, einsatz, mit(false, true)).await;
    assert_eq!(a.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", a.body);
    assert_eq!(
        a.body["reason"], "person_tracking_needs_tracking",
        "{}",
        a.body
    );
    assert!(a.cookie.is_none());
    assert_eq!(helfer_kopplungen(&pool).await, 0);

    // Erlaubt und gewählt: gespeichert.
    let a = beitreten(&app, &key, einsatz, mit(true, true)).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    assert_eq!(a.body["tracking_requested"], true, "{}", a.body);
    let (ortung, person): (bool, bool) = sqlx::query_as(
        "SELECT ortung_gewuenscht <> 0, person_gewuenscht <> 0 FROM geraet_kopplung \
         WHERE ansicht = 'helfer'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(ortung && person);
}

#[tokio::test]
async fn join_bei_geschlossener_selbstanmeldung_409() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    selbstanmeldung(&app, &admin, einsatz, false).await;

    let a = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::CONFLICT, "{}", a.body);
    assert_eq!(a.body["reason"], "enrollment_closed", "{}", a.body);
    assert!(a.cookie.is_none());

    // Unbekannt oder beendet: 404 ohne Grund.
    let beendet = common::einsatz_anlegen(&app, &admin).await;
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(beendet)
        .execute(&pool)
        .await
        .unwrap();
    for e in [beendet, 999_999] {
        let a = beitreten(&app, &key, e, json!({ "profile": profil() })).await;
        assert_eq!(a.status, StatusCode::NOT_FOUND, "Einsatz {e}: {}", a.body);
    }
    assert_eq!(helfer_kopplungen(&pool).await, 0);
}

/// An einem Spiegel antworten `join` und die Zielliste gleich: 409 `relay_unsupported`, bis die
/// Vermittlung steht (LLH-2392).
#[tokio::test]
async fn join_und_ziele_am_spiegel_409_relay_unsupported() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    als_spiegel(&pool, einsatz, 30).await;

    let ziele = format!("/api/helper-devices/me/incidents/{einsatz}/targets");
    let (s, v) = mit_schluessel(&app, "GET", &ziele, &key, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "relay_unsupported", "{v}");

    let a = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::CONFLICT, "{}", a.body);
    assert_eq!(a.body["reason"], "relay_unsupported", "{}", a.body);
    assert_eq!(helfer_kopplungen(&pool).await, 0);
}

/// Review Focus 2: ein zweites „Ich bin dabei“ vom selben Gerät beendet die offene erste
/// Kopplung (`abgemeldet`); unbestätigt ohne ETB, bestätigt mit dem ETB der Abmeldung.
#[tokio::test]
async fn zweites_join_beendet_das_erste() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, geraet_id) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let einheit = common::einheit_bilden(&app, &admin, einsatz, "San-Trupp 2").await;
    let letzte = || async {
        sqlx::query_scalar::<_, i64>(
            "SELECT id FROM geraet_kopplung WHERE ansicht = 'helfer' ORDER BY id DESC LIMIT 1",
        )
        .fetch_one(&pool)
        .await
        .unwrap()
    };
    let ende = |gid: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_as::<_, (bool, i64)>(
                "SELECT gk.widerrufen_at IS NOT NULL, \
                        (SELECT COUNT(*) FROM geraet_kopplung_ereignis e \
                         WHERE e.kopplung_id = gk.id AND e.ereignis = 'abgemeldet') \
                 FROM geraet_kopplung gk WHERE gk.id = ?",
            )
            .bind(gid)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    let abmeldungen_im_etb = || async {
        common::system_etb_inhalte(&app, &admin, einsatz)
            .await
            .into_iter()
            .filter(|t| t.contains("abgemeldet"))
            .count()
    };

    let a = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let erstes = a.cookie.unwrap();
    let erste = letzte().await;

    let b = beitreten(
        &app,
        &key,
        einsatz,
        json!({"profile": profil(), "target": {"kind": "unit", "id": einheit}}),
    )
    .await;
    assert_eq!(b.status, StatusCode::CREATED, "{}", b.body);
    let zweites = b.cookie.unwrap();
    let zweite = letzte().await;
    assert_ne!(erste, zweite);

    assert_eq!(ende(erste).await, (true, 1), "erste beendet, `abgemeldet`");
    assert_eq!(ende(zweite).await, (false, 0), "zweite gilt");
    assert_eq!(abmeldungen_im_etb().await, 0, "unbestätigt: kein ETB");
    assert_eq!(
        eigener_zustand(&app, &erstes).await,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(eigener_zustand(&app, &zweites).await, StatusCode::OK);
    let offen: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM geraet_kopplung WHERE helfer_geraet_id = ? AND widerrufen_at IS NULL",
    )
    .bind(geraet_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(offen, 1, "höchstens eine offene Kopplung je Gerät");

    // Bestätigt die Leitung die zweite, beendet ein drittes Beitreten sie mit ETB wie die
    // Abmeldung in der App.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helpers/{zweite}/confirm"),
        &admin,
        Some(&json!({
            "expected_target": {"kind": "unit", "id": einheit},
            "is_tracker": false,
        })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let c = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(c.status, StatusCode::CREATED, "{}", c.body);
    assert_eq!(ende(zweite).await, (true, 1));
    let etb = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t == "Helfer „Max M.“ hat sich abgemeldet."),
        "{etb:?}"
    );
    assert_eq!(abmeldungen_im_etb().await, 1);
    assert_eq!(
        eigener_zustand(&app, &zweites).await,
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn profil_mit_zeilenumbruch_oder_buchstaben_im_telefon_400() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let elf: Vec<String> = (1..=11).map(|i| format!("Q{i}")).collect();
    for p in [
        json!({"name": "A\nB"}),
        json!({"name": "A\u{202E}B"}),
        json!({"name": "   "}),
        json!({"name": "Max", "phone": "0151 abc"}),
        json!({"name": "Max", "phone": "0".repeat(31)}),
        json!({"name": "Max", "qualifications": elf}),
        json!({"name": "Max", "qualifications": ["Sanitäter, Gruppenführer"]}),
        json!({"name": "Max", "qualifications": ["a".repeat(61)]}),
        json!({"name": "Max", "qualifications": [""]}),
        json!({"name": "Max", "qualifications": ["San\u{200B}itäter"]}),
    ] {
        let a = beitreten(&app, &key, einsatz, json!({ "profile": p })).await;
        assert_eq!(a.status, StatusCode::BAD_REQUEST, "{p}: {}", a.body);
    }
    // Ohne Profil: 400 (Pflichtfeld).
    let a = beitreten(&app, &key, einsatz, json!({})).await;
    assert_eq!(a.status, StatusCode::BAD_REQUEST, "{}", a.body);
    assert_eq!(helfer_kopplungen(&pool).await, 0);

    // Grenzen selbst sind erlaubt.
    let zehn: Vec<String> = (1..=10).map(|_| "ä".repeat(60)).collect();
    let a = beitreten(
        &app,
        &key,
        einsatz,
        json!({"profile": {"name": "ä".repeat(60), "qualifications": zehn,
                           "phone": format!("+49 {}", "1".repeat(26))}}),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
}

/// Review Focus 1: Sperren nimmt dem Gerät Liste und `join`, beendet aber eine laufende
/// Helfer-Kopplung nicht (die führt die Leitung).
#[tokio::test]
async fn gesperrt_nimmt_liste_nicht_laufende_kopplung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, geraet_id) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let a = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let cookie = a.cookie.unwrap();

    assert_eq!(
        admin_aktion(&app, &admin, geraet_id, "deactivate").await,
        StatusCode::NO_CONTENT
    );
    let (s, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "{v}");
    let b = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(b.status, StatusCode::UNAUTHORIZED, "{}", b.body);
    assert_eq!(eigener_zustand(&app, &cookie).await, StatusCode::OK);
    assert_eq!(helfer_kopplungen(&pool).await, 1);
}

/// Erst über den Einsatz-QR gekoppelt (ohne Helfergerät), von der Leitung als Ortungsgerät
/// bestätigt, dann aus der Liste beigetreten: die QR-Kopplung im Cookie endet wie bei einem neuen
/// Scan, statt still neben der neuen weiterzulaufen.
#[tokio::test]
async fn join_beendet_die_kopplung_im_cookie() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        "/api/org-settings",
        &admin,
        Some(&json!({"ortung_im_einsatz": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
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
    let code = v["code"].as_str().unwrap().to_string();

    let req = Request::builder()
        .method("POST")
        .uri("/api/devices/helpers/redeem")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            json!({
                "code": code,
                "display_name": "Max M.",
                "target": {"kind": "unit", "id": einheit},
            })
            .to_string(),
        ))
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);
    let qr_cookie = resp
        .headers()
        .get(header::SET_COOKIE)
        .map(|v| v.to_str().unwrap().split(';').next().unwrap().to_string())
        .unwrap();
    let qr: i64 = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE ansicht = 'helfer' AND helfer_geraet_id IS NULL",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helpers/{qr}/confirm"),
        &admin,
        Some(&json!({
            "expected_target": {"kind": "unit", "id": einheit},
            "is_tracker": true,
        })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let b = beitreten_mit_cookie(
        &app,
        &key,
        Some(&qr_cookie),
        einsatz,
        json!({ "profile": profil() }),
    )
    .await;
    assert_eq!(b.status, StatusCode::CREATED, "{}", b.body);
    let neu = b.cookie.unwrap();

    let (beendet, abgemeldet): (bool, i64) = sqlx::query_as(
        "SELECT gk.widerrufen_at IS NOT NULL, \
                (SELECT COUNT(*) FROM geraet_kopplung_ereignis e \
                 WHERE e.kopplung_id = gk.id AND e.ereignis = 'abgemeldet') \
         FROM geraet_kopplung gk WHERE gk.id = ?",
    )
    .bind(qr)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((beendet, abgemeldet), (true, 1), "QR-Kopplung beendet");
    assert_eq!(
        eigener_zustand(&app, &qr_cookie).await,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(eigener_zustand(&app, &neu).await, StatusCode::OK);
    let etb = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert_eq!(
        etb.iter()
            .filter(|t| *t == "Helfer „Max M.“ hat sich abgemeldet.")
            .count(),
        1,
        "bestätigt: ein ETB-Eintrag; {etb:?}"
    );
    let helfer = helfer_der_leitung(&app, &admin, einsatz).await;
    let alt = helfer
        .as_array()
        .unwrap()
        .iter()
        .find(|h| h["id"] == qr)
        .unwrap();
    assert_eq!(alt["state"], "beendet", "{helfer}");
}

/// Mit dem Cookie eines Personenkontos beitreten: 409 wie beim Einlösen, nichts angelegt.
#[tokio::test]
async fn join_mit_personensitzung_409() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let b = beitreten_mit_cookie(
        &app,
        &key,
        Some(&admin),
        einsatz,
        json!({ "profile": profil() }),
    )
    .await;
    assert_eq!(b.status, StatusCode::CONFLICT, "{}", b.body);
    assert_eq!(b.body["reason"], "person_session", "{}", b.body);
    assert!(b.cookie.is_none());
    assert_eq!(helfer_kopplungen(&pool).await, 0);
    let (s, _) = common::anfrage(&app, "GET", "/api/auth/me", &admin, None).await;
    assert_eq!(s, StatusCode::OK, "Personensitzung bleibt");
}

/// Doppelte Qualifikationen stehen einmal an der Kopplung, in der Reihenfolge der Eingabe.
#[tokio::test]
async fn doppelte_qualifikationen_einmal() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let b = beitreten(
        &app,
        &key,
        einsatz,
        json!({"profile": {"name": "Max M.", "qualifications": ["San", "Gruppenführer", " San "]}}),
    )
    .await;
    assert_eq!(b.status, StatusCode::CREATED, "{}", b.body);
    let gespeichert: String =
        sqlx::query_scalar("SELECT qualifikationen FROM geraet_kopplung WHERE ansicht = 'helfer'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(gespeichert, "San,Gruppenführer");
}

/// Ein gelöschter Einsatz (`geloescht_at`) steht nicht in der Liste; Zielliste und `join`
/// antworten 404 wie bei einem unbekannten.
#[tokio::test]
async fn geloeschter_einsatz_fehlt_und_ist_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let (s, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(ids(&v).contains(&einsatz), "{v}");

    sqlx::query("UPDATE einsatz SET geloescht_at = datetime('now') WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let (s, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(!ids(&v).contains(&einsatz), "{v}");
    let ziele = format!("/api/helper-devices/me/incidents/{einsatz}/targets");
    let (s, v) = mit_schluessel(&app, "GET", &ziele, &key, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
    let a = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::NOT_FOUND, "{}", a.body);
    assert_eq!(helfer_kopplungen(&pool).await, 0);
}

/// `HelferGeraetSelbst` lässt jeden Zustand nur an `GET /api/helper-devices/me` durch. Stünde er
/// an einer anderen Route der Liste, käme ein beantragtes Gerät dort nicht durch (401).
#[tokio::test]
async fn selbst_gilt_nur_an_der_eigenen_route() {
    use axum::routing::{get, post};
    use lifeline_hub::helfer::geraet::HelferGeraetSelbst;

    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    let (s, v) = beantragen(&app, &code, "Max").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let key = v["key"].as_str().unwrap().to_string();

    async fn zustand(g: HelferGeraetSelbst) -> String {
        g.zustand.as_str().to_string()
    }
    let probe = axum::Router::new()
        .route("/api/helper-devices/me", get(zustand))
        .route("/api/helper-devices/me/incidents", get(zustand))
        .route("/api/helper-devices/me/incidents/{id}/join", post(zustand))
        .with_state(common::test_state(
            &pool,
            &lifeline_hub::live::LiveHub::new(),
        ));
    let anfrage = |methode: &str, uri: &str| {
        Request::builder()
            .method(methode)
            .uri(uri)
            .header(header::AUTHORIZATION, format!("Bearer {key}"))
            .body(Body::empty())
            .unwrap()
    };
    let resp = probe
        .clone()
        .oneshot(anfrage("GET", "/api/helper-devices/me"))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    for (methode, uri) in [
        ("GET", "/api/helper-devices/me/incidents"),
        ("POST", "/api/helper-devices/me/incidents/1/join"),
    ] {
        let resp = probe.clone().oneshot(anfrage(methode, uri)).await.unwrap();
        assert_eq!(resp.status(), StatusCode::UNAUTHORIZED, "{methode} {uri}");
    }
}

/// `join` prüft den Zustand des Geräts noch einmal in seiner Schreibtransaktion: gesperrt oder
/// inzwischen entfernt ist 401, nicht eine verletzte Fremdschlüssel-Bedingung (500). Den Wechsel
/// zwischen Extractor und Transaktion stellt ein Test nicht sicher her; geprüft wird der Baustein,
/// den `join` in der Transaktion ruft.
#[tokio::test]
async fn join_prueft_das_geraet_in_der_transaktion() {
    use lifeline_hub::error::AppError;
    use lifeline_hub::helfer::geraet::check_freigeschaltet;

    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, geraet_id) = freigeschaltet(&app, &pool, &admin).await;
    // Je Prüfung eine eigene Verbindung: die Anfragen dazwischen brauchen den Pool.
    let pruefe = |pool: sqlx::SqlitePool| async move {
        let mut conn = pool.acquire().await.unwrap();
        check_freigeschaltet(&mut conn, geraet_id).await
    };
    assert!(pruefe(pool.clone()).await.is_ok());

    assert_eq!(
        admin_aktion(&app, &admin, geraet_id, "deactivate").await,
        StatusCode::NO_CONTENT
    );
    assert!(matches!(
        pruefe(pool.clone()).await,
        Err(AppError::Unauthorized)
    ));

    sqlx::query("DELETE FROM helfer_geraet WHERE id = ?")
        .bind(geraet_id)
        .execute(&pool)
        .await
        .unwrap();
    assert!(matches!(
        pruefe(pool.clone()).await,
        Err(AppError::Unauthorized)
    ));
}

// ---------- Vermittelte Kopplung am Hub (LLH-2392) ----------

/// Die Instanzkopplung, über die der Spiegel `einsatz` läuft.
async fn kopplung_des_spiegels(pool: &sqlx::SqlitePool, einsatz: i64) -> i64 {
    sqlx::query_scalar(
        "SELECT iko.kopplung_id FROM einsatz_spiegel es \
         JOIN instanz_kopplung_org iko ON iko.id = es.kopplung_org_id WHERE es.einsatz_id = ?",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Das ELW des Spiegels `einsatz` nennt die Fähigkeit `helfer_vermittlung`.
async fn mit_faehigkeit(pool: &sqlx::SqlitePool, einsatz: i64) {
    sqlx::query("UPDATE instanz_kopplung SET gegenueber_helfer_vermittlung = 1 WHERE id = ?")
        .bind(kopplung_des_spiegels(pool, einsatz).await)
        .execute(pool)
        .await
        .unwrap();
}

/// Ein Hub mit freigeschaltetem Gerät und einem laufenden Spiegel, dessen ELW die Vermittlung
/// kann und sich vor `sekunden` Sekunden gemeldet hat. Die Einheit entsteht vor dem Spiegel
/// (danach schreibt am Spiegel nur die Übernahme).
struct Vermittelbar {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    key: String,
    einsatz: i64,
    einheit: i64,
    kopplung: i64,
}

async fn vermittelbar(sekunden: i64) -> Vermittelbar {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    let einheit = common::einheit_bilden(&app, &admin, einsatz, "San-Trupp 2").await;
    als_spiegel(&pool, einsatz, sekunden).await;
    mit_faehigkeit(&pool, einsatz).await;
    let kopplung = kopplung_des_spiegels(&pool, einsatz).await;
    Vermittelbar {
        app,
        pool,
        key,
        einsatz,
        einheit,
        kopplung,
    }
}

/// Der Ausgang des Hubs als `(art, daten)`, älteste zuerst.
async fn ausgang(pool: &sqlx::SqlitePool) -> Vec<(String, Value)> {
    let zeilen: Vec<(String, String)> =
        sqlx::query_as("SELECT art, daten FROM helfer_vermittlung_ausgang ORDER BY id")
            .fetch_all(pool)
            .await
            .unwrap();
    zeilen
        .into_iter()
        .map(|(art, daten)| (art, serde_json::from_str(&daten).unwrap()))
        .collect()
}

/// `GET /api/devices/me` mit dem Cookie einer Kopplung.
async fn zustand_json(app: &axum::Router, cookie: &str) -> Value {
    let (s, v) = common::anfrage(app, "GET", "/api/devices/me", cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

async fn etb_eintraege(pool: &sqlx::SqlitePool, einsatz: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
        .bind(einsatz)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn join_am_spiegel_mit_faehigkeit_legt_vermittelte_kopplung_an() {
    let v = vermittelbar(30).await;
    // Die Zielliste nennt die Einheiten des Spiegels wie lokal.
    let (s, ziele) = mit_schluessel(
        &v.app,
        "GET",
        &format!("/api/helper-devices/me/incidents/{}/targets", v.einsatz),
        &v.key,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{ziele}");
    assert_eq!(ziele["targets"][0]["id"], v.einheit, "{ziele}");

    let a = beitreten(
        &v.app,
        &v.key,
        v.einsatz,
        json!({"profile": profil(), "target": {"kind": "unit", "id": v.einheit}}),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let cookie = a.cookie.expect("Set-Cookie");
    assert_eq!(a.body["state"], "unbestaetigt", "{}", a.body);
    assert_eq!(a.body["relayed"], true, "{}", a.body);

    let (vermittelt_an, kennung): (Option<i64>, Option<String>) = sqlx::query_as(
        "SELECT vermittelt_an, ferne_kennung FROM geraet_kopplung WHERE ansicht = 'helfer'",
    )
    .fetch_one(&v.pool)
    .await
    .unwrap();
    assert_eq!(vermittelt_an, Some(v.kopplung));
    let kennung = kennung.expect("ferne Kennung");
    assert_eq!(kennung.len(), 36, "{kennung}");

    let a = ausgang(&v.pool).await;
    assert_eq!(a.len(), 1, "{a:?}");
    let (art, daten) = &a[0];
    assert_eq!(art, "angemeldet");
    assert_eq!(daten["name"], "Max M.", "{daten}");
    assert_eq!(
        daten["qualifikationen"],
        json!(["Sanitäter", "Gruppenführer"]),
        "{daten}"
    );
    assert_eq!(daten["telefon"], "+49 151 123-45", "{daten}");
    assert_eq!(daten["ziel"]["tabelle"], "einheit", "{daten}");
    assert_eq!(
        daten["ziel"]["schluessel"],
        v.einheit.to_string(),
        "{daten}"
    );
    assert_eq!(daten["ortung_gewuenscht"], false, "{daten}");
    assert_eq!(daten["person_gewuenscht"], false, "{daten}");
    assert!(daten["laeuft_ab_at"].is_string(), "{daten}");
    let (an, k): (i64, String) =
        sqlx::query_as("SELECT instanz_kopplung_id, ferne_kennung FROM helfer_vermittlung_ausgang")
            .fetch_one(&v.pool)
            .await
            .unwrap();
    assert_eq!((an, k), (v.kopplung, kennung));

    let z = zustand_json(&v.app, &cookie).await;
    assert_eq!(z["relayed"], true, "{z}");
    assert_eq!(z["reachable"], true, "{z}");
    assert_eq!(z["target"]["id"], v.einheit, "Ziel-ID des Spiegels: {z}");
}

#[tokio::test]
async fn liste_nennt_relay_supported() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let lokal = common::einsatz_anlegen_mit(&app, &admin, "Lokal").await;
    let mit = common::einsatz_anlegen_mit(&app, &admin, "Mit").await;
    let ohne = common::einsatz_anlegen_mit(&app, &admin, "Ohne").await;
    als_spiegel(&pool, mit, 30).await;
    als_spiegel(&pool, ohne, 30).await;
    mit_faehigkeit(&pool, mit).await;

    let (s, v) = mit_schluessel(&app, "GET", LISTE, &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let feld = |id: i64| {
        v.as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == id)
            .unwrap_or_else(|| panic!("{id} fehlt: {v}"))["relay_supported"]
            .clone()
    };
    assert_eq!(feld(lokal), true, "{v}");
    assert_eq!(feld(mit), true, "{v}");
    assert_eq!(feld(ohne), false, "{v}");

    // Lokal nicht vermittelt und immer erreichbar.
    let a = beitreten(&app, &key, lokal, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    assert_eq!(a.body["relayed"], false, "{}", a.body);
    assert_eq!(a.body["reachable"], true, "{}", a.body);
    let ohne_vermittlung: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM geraet_kopplung WHERE vermittelt_an IS NULL AND ferne_kennung IS NULL",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(ohne_vermittlung, 1);
    assert!(ausgang(&pool).await.is_empty());
}

#[tokio::test]
async fn vermittelt_raus_ohne_etb_mit_meldung() {
    let v = vermittelbar(30).await;
    let a = beitreten(&v.app, &v.key, v.einsatz, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let cookie = a.cookie.unwrap();
    sqlx::query("UPDATE geraet_kopplung SET helfer_zustand = 'aktiv' WHERE ansicht = 'helfer'")
        .execute(&v.pool)
        .await
        .unwrap();
    let etb_vorher = etb_eintraege(&v.pool, v.einsatz).await;

    let (s, b) = common::anfrage(&v.app, "POST", "/api/devices/me/leave", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{b}");
    assert_eq!(
        etb_eintraege(&v.pool, v.einsatz).await,
        etb_vorher,
        "kein ETB am Spiegel"
    );
    let a = ausgang(&v.pool).await;
    assert_eq!(
        a.iter().map(|(art, _)| art.as_str()).collect::<Vec<_>>(),
        ["angemeldet", "raus"]
    );
    assert_eq!(
        eigener_zustand(&v.app, &cookie).await,
        StatusCode::UNAUTHORIZED
    );
}

/// Nur „Ich bin raus“ meldet `raus`: ein Logout einer aktiven vermittelten Kopplung entlässt
/// nicht und meldet `abgemeldet` (Spec).
#[tokio::test]
async fn vermittelt_logout_aktiv_meldet_abgemeldet() {
    let v = vermittelbar(30).await;
    let a = beitreten(&v.app, &v.key, v.einsatz, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let cookie = a.cookie.unwrap();
    sqlx::query("UPDATE geraet_kopplung SET helfer_zustand = 'aktiv' WHERE ansicht = 'helfer'")
        .execute(&v.pool)
        .await
        .unwrap();

    let (s, b) = common::anfrage(&v.app, "POST", "/api/auth/logout", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{b}");
    let a = ausgang(&v.pool).await;
    assert_eq!(
        a.iter().map(|(art, _)| art.as_str()).collect::<Vec<_>>(),
        ["angemeldet", "abgemeldet"]
    );
}

#[tokio::test]
async fn vermittelt_abmelden_unbestaetigt_meldet_abgemeldet() {
    let v = vermittelbar(30).await;
    let a = beitreten(&v.app, &v.key, v.einsatz, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let cookie = a.cookie.unwrap();

    let (s, b) = common::anfrage(&v.app, "POST", "/api/auth/logout", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{b}");
    let a = ausgang(&v.pool).await;
    assert_eq!(
        a.iter().map(|(art, _)| art.as_str()).collect::<Vec<_>>(),
        ["angemeldet", "abgemeldet"]
    );
    let beendet: bool = sqlx::query_scalar(
        "SELECT widerrufen_at IS NOT NULL FROM geraet_kopplung WHERE ansicht = 'helfer'",
    )
    .fetch_one(&v.pool)
    .await
    .unwrap();
    assert!(beendet);
}

#[tokio::test]
async fn ziel_aendern_vermittelt_meldet_ziel() {
    let v = vermittelbar(30).await;
    let a = beitreten(&v.app, &v.key, v.einsatz, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let cookie = a.cookie.unwrap();
    assert!(ausgang(&v.pool).await[0].1["ziel"].is_null());

    let (s, z) = anfrage_json(
        &v.app,
        "PUT",
        "/api/devices/me",
        &cookie,
        Some(&json!({"target": {"kind": "unit", "id": v.einheit}})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{z}");
    assert_eq!(z["target"]["id"], v.einheit, "{z}");
    let a = ausgang(&v.pool).await;
    assert_eq!(a.len(), 2, "{a:?}");
    let (art, daten) = &a[1];
    assert_eq!(art, "ziel_geaendert");
    assert_eq!(daten["ziel"]["tabelle"], "einheit", "{daten}");
    assert_eq!(
        daten["ziel"]["schluessel"],
        v.einheit.to_string(),
        "{daten}"
    );
}

/// Review Focus 5: über `AUSGANG_JE_EINSATZ_MAX` (500) offenen Meldungen nimmt der Hub kein `join`
/// und kein Ziel an (503 `relay_backlog`); „Ich bin raus“ geht immer und wird eingereiht.
#[tokio::test]
async fn volle_warteschlange_503_raus_geht_immer() {
    let v = vermittelbar(30).await;
    let a = beitreten(&v.app, &v.key, v.einsatz, json!({ "profile": profil() })).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let cookie = a.cookie.unwrap();
    sqlx::query(
        "INSERT INTO helfer_vermittlung_ausgang \
         (instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten) \
         WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 499) \
         SELECT ?, ?, 0, '00000000-0000-4000-8000-000000000000', 'raus', '{}' FROM n",
    )
    .bind(v.kopplung)
    .bind(v.einsatz)
    .execute(&v.pool)
    .await
    .unwrap();
    assert_eq!(ausgang(&v.pool).await.len(), 500);

    let b = beitreten(&v.app, &v.key, v.einsatz, json!({ "profile": profil() })).await;
    assert_eq!(b.status, StatusCode::SERVICE_UNAVAILABLE, "{}", b.body);
    assert_eq!(b.body["reason"], "relay_backlog", "{}", b.body);
    assert!(b.cookie.is_none());
    assert_eq!(helfer_kopplungen(&v.pool).await, 1, "nichts angelegt");
    assert_eq!(
        eigener_zustand(&v.app, &cookie).await,
        StatusCode::OK,
        "die alte gilt"
    );

    let (s, z) = anfrage_json(
        &v.app,
        "PUT",
        "/api/devices/me",
        &cookie,
        Some(&json!({"target": {"kind": "unit", "id": v.einheit}})),
    )
    .await;
    assert_eq!(s, StatusCode::SERVICE_UNAVAILABLE, "{z}");
    assert_eq!(z["reason"], "relay_backlog", "{z}");

    let (s, b) = common::anfrage(&v.app, "POST", "/api/devices/me/leave", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{b}");
    let a = ausgang(&v.pool).await;
    assert_eq!(a.len(), 501, "über der Grenze eingereiht");
    assert_eq!(a[500].0, "abgemeldet");
}

#[tokio::test]
async fn stummes_elw_ist_nicht_erreichbar() {
    let v = vermittelbar(240).await;
    let (s, liste) = mit_schluessel(&v.app, "GET", LISTE, &v.key, None).await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    assert_eq!(liste[0]["reachable"], false, "{liste}");
    assert_eq!(liste[0]["relay_supported"], true, "{liste}");

    let a = beitreten(&v.app, &v.key, v.einsatz, json!({ "profile": profil() })).await;
    assert_eq!(
        a.status,
        StatusCode::CREATED,
        "angenommen, wird zugestellt: {}",
        a.body
    );
    let z = zustand_json(&v.app, &a.cookie.unwrap()).await;
    assert_eq!(z["relayed"], true, "{z}");
    assert_eq!(z["reachable"], false, "{z}");
}

const ORG_QR_STAND: &str = "/api/helper-devices/invitations";

#[tokio::test]
async fn org_qr_stand_ohne_code_und_nach_anlegen_und_widerruf() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    // Ohne gültigen Org-QR: 200 mit `null`.
    let (s, v) = anfrage_json(&app, "GET", ORG_QR_STAND, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v.is_null(), "{v}");

    // Nach dem Anlegen: Zeitpunkt gesetzt, noch nicht eingelöst; der Code steht nicht darin.
    let code = org_qr(&app, &admin).await;
    let (s, v) = anfrage_json(&app, "GET", ORG_QR_STAND, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(
        v["created_at"].as_str().is_some_and(|t| !t.is_empty()),
        "{v}"
    );
    assert_eq!(v["redemptions"], 0, "{v}");
    assert!(!v.to_string().contains(&code), "{v}");
    assert_eq!(
        v["pending_limit"],
        lifeline_hub::helfer::geraet::ANTRAEGE_OFFEN_MAX,
        "{v}"
    );
    assert_eq!(v.as_object().unwrap().len(), 3, "{v}");

    // Ein Antrag zählt als Einlösung.
    let (s, b) = beantragen(&app, &code, "Max").await;
    assert_eq!(s, StatusCode::CREATED, "{b}");
    let (_, v) = anfrage_json(&app, "GET", ORG_QR_STAND, &admin, None).await;
    assert_eq!(v["redemptions"], 1, "{v}");

    // Ersetzen: neuer Stand ohne Einlösungen.
    org_qr(&app, &admin).await;
    let (_, v) = anfrage_json(&app, "GET", ORG_QR_STAND, &admin, None).await;
    assert_eq!(v["redemptions"], 0, "{v}");

    // Widerruf: wieder `null`.
    let (s, _) = anfrage_json(
        &app,
        "POST",
        "/api/helper-devices/invitations/revoke",
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, v) = anfrage_json(&app, "GET", ORG_QR_STAND, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v.is_null(), "{v}");
}

#[tokio::test]
async fn org_qr_stand_nur_fuer_admin_und_nur_eigene_org() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    org_qr(&app, &admin).await;
    benutzer_anlegen(&app, &admin, "fuehrungskraft", "fuehrungskraft").await;
    let fk = login_cookie(&app, "fuehrungskraft", "fuehrungskraftpw1").await;
    let (s, v) = anfrage_json(&app, "GET", ORG_QR_STAND, &fk, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");

    // Der Org-QR einer fremden Organisation erscheint nicht.
    let (fremde_org, _) =
        common::fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw123", "keine").await;
    sqlx::query("UPDATE helfer_org_einladung SET org_id = ?")
        .bind(fremde_org)
        .execute(&pool)
        .await
        .unwrap();
    let (s, v) = anfrage_json(&app, "GET", ORG_QR_STAND, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v.is_null(), "{v}");
}

#[tokio::test]
async fn uebersicht_nennt_relay_supported_und_led_by() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let lokal = common::einsatz_anlegen_mit(&app, &admin, "Lokal").await;
    let mit = common::einsatz_anlegen_mit(&app, &admin, "Mit").await;
    let ohne = common::einsatz_anlegen_mit(&app, &admin, "Ohne").await;
    als_spiegel(&pool, mit, 30).await;
    als_spiegel(&pool, ohne, 30).await;
    mit_faehigkeit(&pool, mit).await;

    let uebersicht = |id: i64| {
        let (app, admin) = (app.clone(), admin.clone());
        async move {
            let (s, v) = anfrage_json(
                &app,
                "GET",
                &format!("/api/incidents/{id}/helpers"),
                &admin,
                None,
            )
            .await;
            assert_eq!(s, StatusCode::OK, "{v}");
            v
        }
    };
    let v = uebersicht(lokal).await;
    assert_eq!(v["relay_supported"], true, "{v}");
    assert!(v.get("led_by").is_none_or(|l| l.is_null()), "{v}");
    let v = uebersicht(mit).await;
    assert_eq!(v["relay_supported"], true, "{v}");
    assert_eq!(v["led_by"], "ELW 1", "{v}");
    let v = uebersicht(ohne).await;
    assert_eq!(v["relay_supported"], false, "{v}");
    assert_eq!(v["led_by"], "ELW 1", "{v}");
}

// ---------- Obergrenze offener Anträge und Beitrittsdrossel (LLH-2398) ----------

/// Legt `n` offene Anträge der Organisation des Org-QR direkt in der Datenbank an.
async fn offene_antraege_anlegen(pool: &sqlx::SqlitePool, n: i64) {
    sqlx::query(
        "WITH RECURSIVE z(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM z WHERE i < ?) \
         INSERT INTO helfer_geraet \
             (org_id, schluessel_hash, name_bei_antrag, geraetename, geteilt, zustand, beantragt_at) \
         SELECT (SELECT org_id FROM helfer_org_einladung WHERE widerrufen_at IS NULL), \
                'hash-' || i, 'Helfer ' || i, 'Handy', 0, 'beantragt', datetime('now') FROM z",
    )
    .bind(n)
    .execute(pool)
    .await
    .unwrap();
}

/// Über der Obergrenze offener Anträge je Org weist der Antrag mit 422 `requests_limit` ab. Die
/// Transaktion rollt zurück (der Zähler des Org-QR steigt nicht), und die Abweisung zählt weder als
/// Fehlversuch (Sperre nach zehn) noch als gelungener Antrag (Sperre nach 20) der Adresse: auch der
/// 21. Versuch derselben Quelle ist 422, nicht 429. Ablehnen eines Antrags gibt sofort Platz frei.
#[tokio::test]
async fn antrag_ueber_der_obergrenze_ist_422_und_drosselt_die_adresse_nicht() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    offene_antraege_anlegen(&pool, lifeline_hub::helfer::geraet::ANTRAEGE_OFFEN_MAX - 1).await;
    let quelle: std::net::SocketAddr = "198.51.100.243:4000".parse().unwrap();
    let antrag = || json!({"code": code, "name": "Max", "device_name": "Handy", "shared": false});
    let (s, v) = roh(
        &app,
        "POST",
        "/api/helper-devices/enroll",
        None,
        Some(quelle),
        Some(antrag()),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "der 100. Antrag geht noch: {v}");

    for n in 0..21 {
        let (s, v) = roh(
            &app,
            "POST",
            "/api/helper-devices/enroll",
            None,
            Some(quelle),
            Some(antrag()),
        )
        .await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "Versuch {n}: {v}");
        assert_eq!(v["reason"], "requests_limit", "{v}");
        assert!(
            v["error"].as_str().unwrap().contains("offene Anträge"),
            "{v}"
        );
    }
    let offen: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM helfer_geraet WHERE zustand = 'beantragt'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(offen, 100);
    let (s, stand) =
        anfrage_json(&app, "GET", "/api/helper-devices/invitations", &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{stand}");
    assert_eq!(
        stand["redemptions"], 1,
        "nur der gelungene Antrag zählt: {stand}"
    );
    assert_eq!(stand["pending_limit"], 100, "{stand}");

    // Ablehnen gibt Platz frei; dieselbe Quelle ist nicht gesperrt.
    let id = letztes_geraet(&pool).await;
    assert_eq!(
        admin_aktion(&app, &admin, id, "reject").await,
        StatusCode::NO_CONTENT
    );
    let (s, v) = roh(
        &app,
        "POST",
        "/api/helper-devices/enroll",
        None,
        Some(quelle),
        Some(antrag()),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
}

/// Freigeschaltete und gesperrte Geräte zählen nicht als offene Anträge.
#[tokio::test]
async fn freigeschaltete_geraete_zaehlen_nicht_zur_obergrenze() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let code = org_qr(&app, &admin).await;
    offene_antraege_anlegen(&pool, lifeline_hub::helfer::geraet::ANTRAEGE_OFFEN_MAX).await;
    let (s, v) = beantragen(&app, &code, "Max").await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    sqlx::query(
        "UPDATE helfer_geraet SET zustand = 'freigeschaltet' WHERE id IN \
                 (SELECT id FROM helfer_geraet ORDER BY id LIMIT 1)",
    )
    .execute(&pool)
    .await
    .unwrap();
    let (s, v) = beantragen(&app, &code, "Max").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
}

/// Höchstens zehn neue Kopplungen je Gerät in 60 min: das elfte Beitreten ist 429 `join_limit`
/// mit `Retry-After`, legt nichts an und beendet die laufende Kopplung nicht. Ein anderes Gerät
/// derselben Organisation bleibt frei; ältere Kopplungen außerhalb des Fensters zählen nicht.
#[tokio::test]
async fn elftes_beitreten_in_der_stunde_ist_429() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, geraet_id) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = common::einsatz_anlegen(&app, &admin).await;
    for n in 0..lifeline_hub::helfer::geraet::BEITRITTE_MAX {
        let b = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
        assert_eq!(b.status, StatusCode::CREATED, "Beitritt {n}: {}", b.body);
    }
    let vorher = helfer_kopplungen(&pool).await;
    let b = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(b.status, StatusCode::TOO_MANY_REQUESTS, "{}", b.body);
    assert_eq!(b.body["reason"], "join_limit", "{}", b.body);
    assert!(b.cookie.is_none());
    let warten = b.retry_after.expect("Retry-After");
    assert!((3500..=3600).contains(&warten), "Retry-After {warten}");
    assert_eq!(helfer_kopplungen(&pool).await, vorher, "nichts angelegt");
    let offen: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM geraet_kopplung WHERE helfer_geraet_id = ? AND widerrufen_at IS NULL",
    )
    .bind(geraet_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(offen, 1, "die laufende Kopplung bleibt");

    // Ein anderes Gerät derselben Organisation ist frei.
    let (anderer, _) = freigeschaltet(&app, &pool, &admin).await;
    let b = beitreten(&app, &anderer, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(b.status, StatusCode::CREATED, "{}", b.body);

    // Die älteste Kopplung fällt aus dem Fenster: wieder Platz für genau eine.
    sqlx::query(
        "UPDATE geraet_kopplung SET erstellt_at = datetime('now', '-61 minutes') \
         WHERE id = (SELECT MIN(id) FROM geraet_kopplung WHERE helfer_geraet_id = ?)",
    )
    .bind(geraet_id)
    .execute(&pool)
    .await
    .unwrap();
    let b = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(b.status, StatusCode::CREATED, "{}", b.body);
    let b = beitreten(&app, &key, einsatz, json!({ "profile": profil() })).await;
    assert_eq!(b.status, StatusCode::TOO_MANY_REQUESTS, "{}", b.body);
}
