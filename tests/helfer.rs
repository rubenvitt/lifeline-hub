//! Helfer-App (Spec `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`, ADR-0101):
//! Helfer-Einladung, Anmeldung und Bestätigung durch die Leitung.

use axum::http::StatusCode;
use lifeline_hub::error::AppError;
use lifeline_hub::helfer::einladung::einladung_einloesen;
use serde_json::{json, Value};

use crate::common;
use common::{
    anfrage, anfrage_json, benutzer_anlegen, einsatz_anlegen, login_cookie, rolle_setzen,
    setup_mit_pool,
};

// ---------- Helfer ----------

/// Schaltet „Ortung im Einsatz“ der Organisation ein (Org-Admin).
async fn ortung_einschalten(app: &axum::Router, admin: &str) {
    let (s, v) = anfrage_json(
        app,
        "PUT",
        "/api/org-settings",
        admin,
        Some(&json!({"ortung_im_einsatz": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

async fn einladen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    body: Value,
) -> (StatusCode, Value) {
    anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/helpers/invitations"),
        cookie,
        Some(&body),
    )
    .await
}

async fn einloesen(pool: &sqlx::SqlitePool, code: &str) -> Result<(i64, i64, i64), AppError> {
    let mut conn = pool.acquire().await.unwrap();
    einladung_einloesen(&mut conn, code).await
}

// ---------- Einladung ----------

#[tokio::test]
async fn leitung_legt_helfer_einladung_an_und_neue_ersetzt_alte() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    ortung_einschalten(&app, &admin).await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    let (s, erste) = einladen(&app, &admin, einsatz, json!({})).await;
    assert_eq!(s, StatusCode::CREATED, "{erste}");
    let code1 = erste["code"].as_str().unwrap().to_string();
    assert_eq!(code1.len(), 8, "{erste}");
    assert!(erste["id"].is_i64(), "{erste}");
    assert!(erste["expires_at"].is_string(), "{erste}");
    // Vorgabe 4 h.
    let ab = chrono::NaiveDateTime::parse_from_str(
        erste["expires_at"].as_str().unwrap(),
        "%Y-%m-%d %H:%M:%S",
    )
    .unwrap();
    let minuten = (ab - chrono::Utc::now().naive_utc()).num_minutes();
    assert!((238..=240).contains(&minuten), "Vorgabe 240 min: {minuten}");

    // Mehrfach einlösbar, zählt hoch.
    let (eid, e_einsatz, org) = einloesen(&pool, &code1).await.expect("erste Einlösung");
    assert_eq!(eid, erste["id"].as_i64().unwrap());
    assert_eq!(e_einsatz, einsatz);
    assert_eq!(org, 1);
    einloesen(&pool, &code1).await.expect("zweite Einlösung");
    let n: i64 = sqlx::query_scalar("SELECT einloesungen FROM helfer_einladung WHERE id = ?")
        .bind(eid)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 2);

    // Übersicht zeigt die gültige Einladung ohne Code.
    let (s, uebersicht) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/helpers"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{uebersicht}");
    assert_eq!(uebersicht["invitation"]["id"], erste["id"], "{uebersicht}");
    assert!(
        !uebersicht["invitation"]
            .as_object()
            .unwrap()
            .contains_key("code"),
        "kein Code in der Übersicht: {uebersicht}"
    );
    assert_eq!(uebersicht["helpers"], json!([]));

    // Eine neue ersetzt die alte.
    let (s, zweite) = einladen(&app, &admin, einsatz, json!({"valid_minutes": 60})).await;
    assert_eq!(s, StatusCode::CREATED, "{zweite}");
    let code2 = zweite["code"].as_str().unwrap().to_string();
    assert_ne!(code1, code2);
    assert!(
        matches!(einloesen(&pool, &code1).await, Err(AppError::Unauthorized)),
        "alte Einladung ist ersetzt"
    );
    einloesen(&pool, &code2).await.expect("neue Einladung gilt");

    // Widerruf: 204, danach 401 beim Einlösen und keine Einladung in der Übersicht.
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!(
            "/api/incidents/{einsatz}/helpers/invitations/{}/revoke",
            zweite["id"]
        ),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert!(matches!(
        einloesen(&pool, &code2).await,
        Err(AppError::Unauthorized)
    ));
    let (_, uebersicht) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/helpers"),
        &admin,
        None,
    )
    .await;
    assert!(
        !uebersicht.as_object().unwrap().contains_key("invitation"),
        "{uebersicht}"
    );

    // Ein falscher Code ist 401.
    assert!(matches!(
        einloesen(&pool, "ZZZZZZZZ").await,
        Err(AppError::Unauthorized)
    ));
}

#[tokio::test]
async fn einladung_endet_mit_dem_einsatz() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    ortung_einschalten(&app, &admin).await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, v) = einladen(&app, &admin, einsatz, json!({})).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    assert!(matches!(
        einloesen(&pool, v["code"].as_str().unwrap()).await,
        Err(AppError::Unauthorized)
    ));
}

/// LLH-2197 (GER-04): Abschluss und Wiederöffnen beleben eine alte Einladung nicht; der alte QR
/// nimmt danach nichts an, eine neue Einladung gilt.
#[tokio::test]
async fn einladung_bleibt_nach_dem_wiederoeffnen_beendet() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    ortung_einschalten(&app, &admin).await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, v) = einladen(&app, &admin, einsatz, json!({})).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let alt = v["code"].as_str().unwrap().to_string();

    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/reopen"),
        &admin,
        Some(&json!({ "grund": "Versehen" })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    assert!(matches!(
        einloesen(&pool, &alt).await,
        Err(AppError::Unauthorized)
    ));
    let (s, v) = einladen(&app, &admin, einsatz, json!({})).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert!(einloesen(&pool, v["code"].as_str().unwrap()).await.is_ok());
}

/// Ortung als Häkchen (LLH-2391, Entscheidung 4): ohne „Ortung im Einsatz“ gibt es Einladung,
/// Zielliste und Einlösen; die Kraft wird nur nicht geortet.
#[tokio::test]
async fn einladung_ohne_ortungsschalter_geht() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let einheit = common::einheit_bilden(&app, &admin, einsatz, "San-Trupp 2").await;
    let (s, v) = einladen(&app, &admin, einsatz, json!({})).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let code = v["code"].as_str().unwrap().to_string();

    let a = ziele(&app, &code).await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    assert_eq!(a.body["targets"][0]["id"], einheit, "{}", a.body);
    assert_eq!(a.body["tracking_allowed"], false, "{}", a.body);
    assert_eq!(a.body["person_tracking_allowed"], false, "{}", a.body);

    let mut body = anmeldung(&code, "unit", einheit);
    body["track"] = json!(false);
    let a = redeem(&app, None, body).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    assert!(a.cookie.is_some());
    assert_eq!(a.body["tracking_requested"], false, "{}", a.body);
    // Eine ältere App schickt kein `track`: es gilt als gewählt, auch ohne Ortung der
    // Organisation (kein 422).
    let a = redeem(&app, None, anmeldung(&code, "unit", einheit)).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    assert_eq!(a.body["tracking_requested"], true, "{}", a.body);
    let gewuenscht: Vec<bool> = sqlx::query_scalar(
        "SELECT ortung_gewuenscht <> 0 FROM geraet_kopplung WHERE ansicht = 'helfer' ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(gewuenscht, [false, true]);
}

#[tokio::test]
async fn fuehrungspersonal_darf_keine_einladung_anlegen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    ortung_einschalten(&app, &admin).await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let fp = benutzer_anlegen(&app, &admin, "fuehrung", "keine").await;
    rolle_setzen(&app, &admin, einsatz, fp, "fuehrungspersonal").await;
    let fp = login_cookie(&app, "fuehrung", "fuehrungpw1").await;

    let (s, _) = einladen(&app, &fp, einsatz, json!({})).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/helpers"),
        &fp,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM helfer_einladung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn einladung_gilt_hoechstens_72_stunden() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    ortung_einschalten(&app, &admin).await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    // Der Wertebereich des Felds für sich: 400 (`src/AGENTS.md`, Statuscode-Konvention).
    let (s, v) = einladen(&app, &admin, einsatz, json!({"valid_minutes": 10000})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    let (s, v) = einladen(&app, &admin, einsatz, json!({"valid_minutes": 0})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM helfer_einladung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 0);
    let (s, v) = einladen(&app, &admin, einsatz, json!({"valid_minutes": 4320})).await;
    assert_eq!(s, StatusCode::CREATED, "72 h genau: {v}");
}

#[tokio::test]
async fn fremde_einladung_ist_404_beim_widerruf() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    ortung_einschalten(&app, &admin).await;
    let a = einsatz_anlegen(&app, &admin).await;
    let b = einsatz_anlegen(&app, &admin).await;
    let (_, v) = einladen(&app, &admin, a, json!({})).await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{b}/helpers/invitations/{}/revoke", v["id"]),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

// ---------- Einlösen ----------

struct Antwort {
    status: StatusCode,
    cookie: Option<String>,
    body: Value,
}

/// Anfrage an einen öffentlichen Helfer-Weg, optional mit einem Cookie.
async fn oeffentlich(
    app: &axum::Router,
    methode: &str,
    uri: &str,
    cookie: Option<&str>,
    body: Option<Value>,
) -> Antwort {
    use axum::body::{to_bytes, Body};
    use axum::http::{header, Request};
    use tower::ServiceExt;
    let mut req = Request::builder().method(methode).uri(uri);
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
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
    let cookie = resp
        .headers()
        .get(header::SET_COOKIE)
        .map(|v| v.to_str().unwrap().split(';').next().unwrap().to_string());
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    Antwort {
        status,
        cookie,
        body: serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    }
}

/// Zielliste vor dem Einlösen: `POST /api/devices/helpers/targets` mit dem Code im Body.
async fn ziele(app: &axum::Router, code: &str) -> Antwort {
    oeffentlich(
        app,
        "POST",
        "/api/devices/helpers/targets",
        None,
        Some(json!({ "code": code })),
    )
    .await
}

async fn redeem(app: &axum::Router, cookie: Option<&str>, body: Value) -> Antwort {
    oeffentlich(
        app,
        "POST",
        "/api/devices/helpers/redeem",
        cookie,
        Some(body),
    )
    .await
}

/// Ein Einsatz mit Ortung, einer Einheit, einem Fahrzeug und einer Einladung.
struct Lage {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    live: lifeline_hub::live::LiveHub,
    admin: String,
    einsatz: i64,
    einheit: i64,
    fahrzeug: i64,
    code: String,
}

async fn lage() -> Lage {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    ortung_einschalten(&app, &admin).await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let einheit = common::einheit_bilden(&app, &admin, einsatz, "San-Trupp 2").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles"),
        &admin,
        Some(&json!({"adhoc": {"funkrufname": "Rotkreuz 10/83-1", "fahrzeugtyp": "RTW"}})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let fahrzeug = v["id"].as_i64().unwrap();
    let (s, v) = einladen(&app, &admin, einsatz, json!({})).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let code = v["code"].as_str().unwrap().to_string();
    Lage {
        app,
        pool,
        live,
        admin,
        einsatz,
        einheit,
        fahrzeug,
        code,
    }
}

/// Body des Einlösens wie aus einer älteren App: ohne `track` (gilt als gewählt, auch ohne
/// Ortung der Organisation) und ohne `track_person`.
fn anmeldung(code: &str, kind: &str, id: i64) -> Value {
    json!({
        "code": code,
        "display_name": "Max M., San-Trupp 2",
        "target": {"kind": kind, "id": id},
    })
}

async fn helfer_kopplungen(pool: &sqlx::SqlitePool) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM geraet_kopplung WHERE ansicht = 'helfer'")
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn helfer_loest_einladung_ein_und_ist_unbestaetigt() {
    let l = lage().await;

    // Die Zielliste vor dem Einlösen: Einheiten und Fahrzeuge, keine Personen.
    let a = ziele(&l.app, &l.code).await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    let ziele = a.body["targets"].as_array().unwrap();
    assert!(
        ziele
            .iter()
            .any(|z| z["kind"] == "unit" && z["id"] == l.einheit && z["name"] == "San-Trupp 2"),
        "{}",
        a.body
    );
    assert!(
        ziele.iter().any(|z| z["kind"] == "vehicle"
            && z["id"] == l.fahrzeug
            && z["name"] == "Rotkreuz 10/83-1"),
        "{}",
        a.body
    );
    assert_eq!(a.body["tracking_allowed"], true, "{}", a.body);
    assert_eq!(a.body["person_tracking_allowed"], false, "{}", a.body);
    assert!(a.body.get("persons").is_none());
    // Die Zielliste zählt keine Einlösung.
    let n: i64 = sqlx::query_scalar("SELECT einloesungen FROM helfer_einladung")
        .fetch_one(&l.pool)
        .await
        .unwrap();
    assert_eq!(n, 0);

    let a = redeem(&l.app, None, anmeldung(&l.code, "unit", l.einheit)).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let cookie = a.cookie.expect("Set-Cookie");
    assert_eq!(a.body["state"], "unbestaetigt", "{}", a.body);
    assert!(a.body.get("reason").is_none(), "{}", a.body);
    assert_eq!(a.body["incident"]["id"], l.einsatz, "{}", a.body);
    assert!(a.body["incident"]["name"].is_string(), "{}", a.body);
    assert_eq!(a.body["target"]["kind"], "unit");
    assert_eq!(a.body["target"]["id"], l.einheit);
    assert_eq!(a.body["target"]["name"], "San-Trupp 2");
    assert_eq!(a.body["is_tracker"], false);
    assert_eq!(a.body["paused"], false);
    assert!(a.body["server_time"].is_string(), "{}", a.body);

    // Ablauf 2 h; ohne `track_person` keine Personenortung.
    let (ansicht, zustand, minuten, gewuenscht, einladung): (String, String, i64, bool, i64) =
        sqlx::query_as(
            "SELECT ansicht, helfer_zustand, \
                    CAST((julianday(laeuft_ab_at) - julianday('now')) * 1440 AS INTEGER), \
                    person_gewuenscht <> 0, einladung_id FROM geraet_kopplung",
        )
        .fetch_one(&l.pool)
        .await
        .unwrap();
    assert_eq!(ansicht, "helfer");
    assert_eq!(zustand, "unbestaetigt");
    assert!((118..=120).contains(&minuten), "2 h: {minuten}");
    assert!(!gewuenscht);
    assert!(einladung > 0);

    // Der eigene Zustand mit dem Cookie der Kopplung.
    let (s, v) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "unbestaetigt");
    assert_eq!(v["target"]["id"], l.einheit);

    // Die Leitung sieht den wartenden Helfer.
    let (_, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/helpers", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(v["helpers"][0]["state"], "unbestaetigt", "{v}");
    assert_eq!(v["helpers"][0]["display_name"], "Max M., San-Trupp 2");
    // In der Geräteliste der Einsatzleitung steht der Helfer nicht ein zweites Mal.
    let (_, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/devices", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(v["kopplungen"], json!([]), "{v}");
    assert!(
        !v["ansichten"]
            .as_array()
            .unwrap()
            .iter()
            .any(|a| a["ansicht"] == "helfer"),
        "{v}"
    );
}

#[tokio::test]
async fn mit_personenortung_bleibt_der_wunsch_stehen() {
    let l = lage().await;
    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        "/api/org-settings",
        &l.admin,
        Some(&json!({"ortung_im_einsatz": true, "ortung_personen": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let a = ziele(&l.app, &l.code).await;
    assert_eq!(a.body["person_tracking_allowed"], true, "{}", a.body);
    let mut body = anmeldung(&l.code, "vehicle", l.fahrzeug);
    body["track_person"] = json!(true);
    let a = redeem(&l.app, None, body).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let gewuenscht: bool = sqlx::query_scalar("SELECT person_gewuenscht <> 0 FROM geraet_kopplung")
        .fetch_one(&l.pool)
        .await
        .unwrap();
    assert!(gewuenscht);
}

/// Ein Häkchen, das die Organisation nicht erlaubt, ist 422 `tracking_not_allowed` (statt still
/// `false`); „… auch als Person“ ohne „Mich orten lassen“ ist 422
/// `person_tracking_needs_tracking`. Nichts angelegt, nichts gezählt.
#[tokio::test]
async fn track_gegen_org_schalter_422() {
    let l = lage().await;
    // Ortung an, Personenortung aus.
    let mut body = anmeldung(&l.code, "unit", l.einheit);
    body["track_person"] = json!(true);
    let a = redeem(&l.app, None, body).await;
    assert_eq!(a.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", a.body);
    assert_eq!(a.body["reason"], "tracking_not_allowed", "{}", a.body);
    assert!(a.cookie.is_none());

    let mut body = anmeldung(&l.code, "unit", l.einheit);
    body["track"] = json!(false);
    body["track_person"] = json!(true);
    personenortung_einschalten(&l).await;
    let a = redeem(&l.app, None, body).await;
    assert_eq!(
        a.status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "Person ohne Ortung: {}",
        a.body
    );
    assert_eq!(
        a.body["reason"], "person_tracking_needs_tracking",
        "{}",
        a.body
    );
    assert!(a.cookie.is_none());

    // Ortung ganz aus: ein ausdrückliches `track` wie `track_person` sind 422; ohne `track`
    // (ältere App) nur wegen `track_person`.
    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        "/api/org-settings",
        &l.admin,
        Some(&json!({"ortung_im_einsatz": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for (track, track_person) in [
        (json!(true), false),
        (json!(true), true),
        (Value::Null, true),
    ] {
        let mut body = anmeldung(&l.code, "unit", l.einheit);
        if !track.is_null() {
            body["track"] = track.clone();
        }
        body["track_person"] = json!(track_person);
        let a = redeem(&l.app, None, body).await;
        assert_eq!(
            a.status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "track {track}, track_person {track_person}: {}",
            a.body
        );
        assert_eq!(a.body["reason"], "tracking_not_allowed", "{}", a.body);
    }

    assert_eq!(helfer_kopplungen(&l.pool).await, 0);
    let n: i64 = sqlx::query_scalar("SELECT einloesungen FROM helfer_einladung")
        .fetch_one(&l.pool)
        .await
        .unwrap();
    assert_eq!(n, 0, "ein abgewiesenes Einlösen zählt nicht");
}

#[tokio::test]
async fn zwei_geraete_loesen_dieselbe_einladung_ein() {
    let l = lage().await;
    let a = redeem(&l.app, None, anmeldung(&l.code, "unit", l.einheit)).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let b = redeem(&l.app, None, anmeldung(&l.code, "vehicle", l.fahrzeug)).await;
    assert_eq!(b.status, StatusCode::CREATED, "{}", b.body);
    assert_ne!(a.cookie, b.cookie);
    let zustaende: Vec<String> = sqlx::query_scalar(
        "SELECT helfer_zustand FROM geraet_kopplung WHERE ansicht = 'helfer' ORDER BY id",
    )
    .fetch_all(&l.pool)
    .await
    .unwrap();
    assert_eq!(zustaende, ["unbestaetigt", "unbestaetigt"]);
    // Zwei Gerätekonten, je eines je Kopplung.
    let konten: i64 = sqlx::query_scalar(
        "SELECT COUNT(DISTINCT benutzer_id) FROM geraet_kopplung WHERE ansicht = 'helfer'",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(konten, 2);
    // Die Sitzung des ersten Geräts gilt weiter.
    let (s, _) = anfrage(&l.app, "GET", "/api/devices/me", &a.cookie.unwrap(), None).await;
    assert_eq!(s, StatusCode::OK);
}

#[tokio::test]
async fn personensitzung_kann_nicht_einloesen() {
    let l = lage().await;
    let a = redeem(
        &l.app,
        Some(&l.admin),
        anmeldung(&l.code, "unit", l.einheit),
    )
    .await;
    assert_eq!(a.status, StatusCode::CONFLICT, "{}", a.body);
    assert_eq!(a.body["reason"], "person_session", "{}", a.body);
    assert!(a.cookie.is_none());
    assert_eq!(helfer_kopplungen(&l.pool).await, 0);
    // Die Personensitzung bleibt bestehen.
    let (s, _) = anfrage(&l.app, "GET", "/api/auth/me", &l.admin, None).await;
    assert_eq!(s, StatusCode::OK);

    // Die Sitzung eines anderen Helfers ersetzt das Einlösen dagegen ohne Rückfrage.
    let erster = redeem(&l.app, None, anmeldung(&l.code, "unit", l.einheit)).await;
    let zweiter = redeem(
        &l.app,
        erster.cookie.as_deref(),
        anmeldung(&l.code, "unit", l.einheit),
    )
    .await;
    assert_eq!(zweiter.status, StatusCode::CREATED, "{}", zweiter.body);
    assert_eq!(helfer_kopplungen(&l.pool).await, 2);
}

#[tokio::test]
async fn ziel_aus_fremdem_einsatz_ist_422() {
    let l = lage().await;
    let anderer = einsatz_anlegen(&l.app, &l.admin).await;
    let fremde_einheit = common::einheit_bilden(&l.app, &l.admin, anderer, "Fremd").await;

    let a = redeem(&l.app, None, anmeldung(&l.code, "unit", fremde_einheit)).await;
    assert_eq!(a.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", a.body);
    let a = redeem(&l.app, None, anmeldung(&l.code, "vehicle", l.einheit + 999)).await;
    assert_eq!(a.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", a.body);
    let mut ohne_ziel = anmeldung(&l.code, "unit", l.einheit);
    ohne_ziel.as_object_mut().unwrap().remove("target");
    // Fehlendes Ziel, leerer oder zu langer Name: das Feld für sich, 400.
    let a = redeem(&l.app, None, ohne_ziel).await;
    assert_eq!(a.status, StatusCode::BAD_REQUEST, "{}", a.body);
    let mut leer = anmeldung(&l.code, "unit", l.einheit);
    leer["display_name"] = json!("   ");
    let a = redeem(&l.app, None, leer).await;
    assert_eq!(a.status, StatusCode::BAD_REQUEST, "{}", a.body);
    let mut lang = anmeldung(&l.code, "unit", l.einheit);
    lang["display_name"] = json!("x".repeat(61));
    let a = redeem(&l.app, None, lang).await;
    assert_eq!(a.status, StatusCode::BAD_REQUEST, "{}", a.body);

    assert_eq!(helfer_kopplungen(&l.pool).await, 0);
    let n: i64 = sqlx::query_scalar("SELECT einloesungen FROM helfer_einladung")
        .fetch_one(&l.pool)
        .await
        .unwrap();
    assert_eq!(n, 0, "ein abgewiesenes Einlösen zählt nicht");
}

#[tokio::test]
async fn falscher_code_ist_401_auch_fuer_die_zielliste() {
    let l = lage().await;
    let a = redeem(&l.app, None, anmeldung("ZZZZZZZZ", "unit", l.einheit)).await;
    assert_eq!(a.status, StatusCode::UNAUTHORIZED, "{}", a.body);
    let a = ziele(&l.app, "ZZZZZZZZ").await;
    assert_eq!(a.status, StatusCode::UNAUTHORIZED, "{}", a.body);
    assert_eq!(helfer_kopplungen(&l.pool).await, 0);
}

#[tokio::test]
async fn helfer_darf_keine_lage_lesen() {
    let l = lage().await;
    let a = redeem(&l.app, None, anmeldung(&l.code, "unit", l.einheit)).await;
    let cookie = a.cookie.unwrap();
    for pfad in [
        format!("/api/incidents/{}/units", l.einsatz),
        format!("/api/incidents/{}/vehicles", l.einsatz),
        format!("/api/incidents/{}/persons", l.einsatz),
        format!("/api/incidents/{}", l.einsatz),
        format!("/api/incidents/{}/helpers", l.einsatz),
        "/api/organization".to_string(),
    ] {
        let (s, v) = anfrage(&l.app, "GET", &pfad, &cookie, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{pfad}: {v}");
    }
    // Der eigene Anmeldestatus bleibt erreichbar.
    let (s, v) = anfrage(&l.app, "GET", "/api/auth/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["geraet"]["ansicht"], "helfer", "{v}");
}

#[tokio::test]
async fn unbestaetigte_kopplung_laeuft_nach_zwei_stunden_ab() {
    let l = lage().await;
    let a = redeem(&l.app, None, anmeldung(&l.code, "unit", l.einheit)).await;
    let cookie = a.cookie.unwrap();
    let (s, _) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK);
    sqlx::query("UPDATE geraet_kopplung SET laeuft_ab_at = datetime('now', '-1 minute')")
        .execute(&l.pool)
        .await
        .unwrap();
    let (s, _) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn ziel_aendern_nur_unbestaetigt() {
    let l = lage().await;
    let a = redeem(&l.app, None, anmeldung(&l.code, "unit", l.einheit)).await;
    let cookie = a.cookie.unwrap();

    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        "/api/devices/me",
        &cookie,
        Some(&json!({"target": {"kind": "vehicle", "id": l.fahrzeug}})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["target"]["kind"], "vehicle", "{v}");
    assert_eq!(v["target"]["id"], l.fahrzeug, "{v}");
    let (einheit, fahrzeug): (Option<i64>, Option<i64>) =
        sqlx::query_as("SELECT einheit_id, fahrzeug_id FROM geraet_kopplung")
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert_eq!((einheit, fahrzeug), (None, Some(l.fahrzeug)));

    // Ein fremdes Ziel ist 422.
    let anderer = einsatz_anlegen(&l.app, &l.admin).await;
    let fremd = common::einheit_bilden(&l.app, &l.admin, anderer, "Fremd").await;
    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        "/api/devices/me",
        &cookie,
        Some(&json!({"target": {"kind": "unit", "id": fremd}})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");

    // Nach der Bestätigung setzt nur die Leitung ein neues Ziel.
    sqlx::query("UPDATE geraet_kopplung SET helfer_zustand = 'aktiv'")
        .execute(&l.pool)
        .await
        .unwrap();
    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        "/api/devices/me",
        &cookie,
        Some(&json!({"target": {"kind": "unit", "id": l.einheit}})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    let fahrzeug: Option<i64> = sqlx::query_scalar("SELECT fahrzeug_id FROM geraet_kopplung")
        .fetch_one(&l.pool)
        .await
        .unwrap();
    assert_eq!(fahrzeug, Some(l.fahrzeug));
    let (s, v) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "aktiv");
}

// ---------- Bestätigen, Ablehnen, Entfernen (Leitung) ----------

/// Meldet einen Helfer an und liefert Kennung der Kopplung und Cookie des Geräts; wie die App
/// setzt er „… auch als Person“ nur, wenn die Organisation es anbietet
/// (`person_tracking_allowed` der Zielliste).
async fn anmelden(l: &Lage, kind: &str, id: i64, name: &str) -> (i64, String) {
    let mut body = anmeldung(&l.code, kind, id);
    body["display_name"] = json!(name);
    let angeboten = ziele(&l.app, &l.code).await.body["person_tracking_allowed"] == true;
    body["track_person"] = json!(angeboten);
    let a = redeem(&l.app, None, body).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let gid: i64 = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE ansicht = 'helfer' ORDER BY id DESC LIMIT 1",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    (gid, a.cookie.unwrap())
}

async fn leitung(l: &Lage, pfad: &str, body: Option<Value>) -> (StatusCode, Value) {
    anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/helpers{pfad}", l.einsatz),
        &l.admin,
        body.as_ref(),
    )
    .await
}

/// Bestätigt wie der Dialog der Leitung: ohne `target` und `expected_target` im Body schickt er das
/// Ziel mit, das gerade gespeichert ist (was der Dialog beim Öffnen zeigt).
async fn bestaetigen(l: &Lage, gid: i64, mut body: Value) -> (StatusCode, Value) {
    if body.get("target").is_none() && body.get("expected_target").is_none() {
        if let Some(ziel) = gespeichertes_ziel(&l.pool, gid).await {
            body["expected_target"] = ziel;
        }
    }
    bestaetigen_roh(l, gid, body).await
}

/// Bestätigt mit genau diesem Body.
async fn bestaetigen_roh(l: &Lage, gid: i64, body: Value) -> (StatusCode, Value) {
    leitung(l, &format!("/{gid}/confirm"), Some(body)).await
}

/// Das gespeicherte Ziel einer Kopplung als `{kind, id}`; `None` ohne Kopplung oder Ziel.
async fn gespeichertes_ziel(pool: &sqlx::SqlitePool, gid: i64) -> Option<Value> {
    let zeile: Option<(Option<i64>, Option<i64>)> =
        sqlx::query_as("SELECT einheit_id, fahrzeug_id FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_optional(pool)
            .await
            .unwrap();
    match zeile? {
        (Some(id), _) => Some(json!({"kind": "unit", "id": id})),
        (None, Some(id)) => Some(json!({"kind": "vehicle", "id": id})),
        (None, None) => None,
    }
}

async fn helfer_zustand(pool: &sqlx::SqlitePool, gid: i64) -> String {
    sqlx::query_scalar("SELECT helfer_zustand FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn bestaetigt_eintraege(pool: &sqlx::SqlitePool, gid: i64) -> i64 {
    sqlx::query_scalar(
        "SELECT COUNT(*) FROM geraet_kopplung_ereignis WHERE kopplung_id = ? AND ereignis = 'bestaetigt'",
    )
    .bind(gid)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Der Helfer wechselt sein Ziel, während der Dialog der Leitung offen ist (LLH-2194, GER-03):
/// die Bestätigung nennt das gesehene Ziel, der Server lehnt mit 409 ab und schreibt nichts.
#[tokio::test]
async fn zieltausch_zwischen_oeffnen_und_bestaetigen_ist_409_und_nichts_bestaetigt() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let gesehen = json!({"kind": "unit", "id": l.einheit});

    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        "/api/devices/me",
        &cookie,
        Some(&json!({"target": {"kind": "vehicle", "id": l.fahrzeug}})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, v) = bestaetigen_roh(
        &l,
        gid,
        json!({"is_tracker": true, "expected_target": gesehen.clone()}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "target_changed", "{v}");
    assert_eq!(helfer_zustand(&l.pool, gid).await, "unbestaetigt");
    assert_eq!(bestaetigt_eintraege(&l.pool, gid).await, 0);
    assert!(!ist_ortungsgeraet(&l.pool, gid).await);
    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(!etb.iter().any(|t| t.contains("bestätigt von")), "{etb:?}");

    // Auch ein ausdrücklich gewähltes Ziel gilt nur für den Stand, den die Leitung gesehen hat.
    let (s, v) = bestaetigen_roh(
        &l,
        gid,
        json!({
            "is_tracker": false,
            "target": {"kind": "unit", "id": l.einheit},
            "expected_target": gesehen,
        }),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(helfer_zustand(&l.pool, gid).await, "unbestaetigt");

    // Mit dem neuen Stand gelingt es.
    let (s, v) = bestaetigen_roh(
        &l,
        gid,
        json!({"is_tracker": true, "expected_target": {"kind": "vehicle", "id": l.fahrzeug}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "aktiv", "{v}");
    assert_eq!(v["target"]["kind"], "vehicle", "{v}");
    assert_eq!(v["target"]["id"], l.fahrzeug, "{v}");
}

/// Ein abgelehnter Helfer bleibt abgelehnt: das 409 nennt den Lebenszyklus, nicht einen Zieltausch.
#[tokio::test]
async fn abgelehnter_helfer_meldet_keinen_zieltausch() {
    let l = lage().await;
    let (gid, _) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = leitung(&l, &format!("/{gid}/reject"), None).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, v) = bestaetigen_roh(
        &l,
        gid,
        json!({"is_tracker": false, "expected_target": {"kind": "vehicle", "id": l.fahrzeug}}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_ne!(v["reason"], "target_changed", "{v}");
}

/// Das erste Bestätigen bindet sich an ein Ziel: ohne `target` und `expected_target` ist es 422.
#[tokio::test]
async fn erstes_bestaetigen_ohne_gesehenes_ziel_ist_422() {
    let l = lage().await;
    let (gid, _) = anmelden(&l, "unit", l.einheit, "Max M.").await;

    let (s, v) = bestaetigen_roh(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(helfer_zustand(&l.pool, gid).await, "unbestaetigt");
    assert_eq!(bestaetigt_eintraege(&l.pool, gid).await, 0);

    // Ein ausdrücklich gewähltes Ziel genügt.
    let (s, v) = bestaetigen_roh(
        &l,
        gid,
        json!({"is_tracker": false, "target": {"kind": "vehicle", "id": l.fahrzeug}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["target"]["id"], l.fahrzeug, "{v}");
}

/// Am aktiven Helfer ist `expected_target` freiwillig; mitgeschickt wird es geprüft.
#[tokio::test]
async fn aendern_eines_aktiven_prueft_ein_mitgeschicktes_ziel() {
    let l = lage().await;
    let (gid, _) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false})).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, v) = bestaetigen_roh(
        &l,
        gid,
        json!({
            "is_tracker": true,
            "expected_target": {"kind": "vehicle", "id": l.fahrzeug},
        }),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "target_changed", "{v}");
    assert!(!ist_ortungsgeraet(&l.pool, gid).await);

    let (s, v) = bestaetigen_roh(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["is_tracker"], true, "{v}");
}

async fn ist_ortungsgeraet(pool: &sqlx::SqlitePool, gid: i64) -> bool {
    sqlx::query_scalar("SELECT ortungsgeraet <> 0 FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn personenortung_einschalten(l: &Lage) {
    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        "/api/org-settings",
        &l.admin,
        Some(&json!({"ortung_im_einsatz": true, "ortung_personen": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

#[tokio::test]
async fn bestaetigung_macht_aktiv_und_schreibt_etb() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;

    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["id"], gid, "{v}");
    assert_eq!(v["state"], "aktiv", "{v}");
    assert_eq!(v["is_tracker"], true, "{v}");
    assert_eq!(v["target"]["id"], l.einheit, "{v}");

    // 72 h ab der Bestätigung, die Sitzung des Geräts endet mit.
    let (minuten, sitzung_gleich, bestaetigt): (i64, bool, bool) = sqlx::query_as(
        "SELECT CAST((julianday(gk.laeuft_ab_at) - julianday('now')) * 1440 AS INTEGER), \
                (SELECT s.expires_at FROM session s WHERE s.kopplung_id = gk.id) = gk.laeuft_ab_at, \
                gk.bestaetigt_at IS NOT NULL AND gk.bestaetigt_von IS NOT NULL \
         FROM geraet_kopplung gk WHERE gk.id = ?",
    )
    .bind(gid)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert!(
        (72 * 60 - 2..=72 * 60).contains(&minuten),
        "72 h: {minuten}"
    );
    assert!(sitzung_gleich, "Sitzung endet mit der Kopplung");
    assert!(bestaetigt);
    let spur: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM geraet_kopplung_ereignis WHERE kopplung_id = ? AND ereignis = 'bestaetigt'",
    )
    .bind(gid)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(spur, 1);

    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t.starts_with("Helfer „Max M.“ für San-Trupp 2 bestätigt von ")),
        "{etb:?}"
    );

    // Das Gerät sieht den neuen Zustand.
    let (s, v) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "aktiv", "{v}");
    assert_eq!(v["is_tracker"], true, "{v}");

    // Ein fremder Helfer ist 404.
    let (s, _) = bestaetigen(&l, gid + 100, json!({"is_tracker": false})).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn zweites_ortungsgeraet_fuer_dieselbe_einheit_ist_409() {
    let l = lage().await;
    let (a, _) = anmelden(&l, "unit", l.einheit, "A").await;
    let (b, _) = anmelden(&l, "unit", l.einheit, "B").await;
    let (s, v) = bestaetigen(&l, a, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, v) = bestaetigen(&l, b, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "tracker_taken", "{v}");
    assert_eq!(v["holder"], a, "{v}");
    let zustand: String =
        sqlx::query_scalar("SELECT helfer_zustand FROM geraet_kopplung WHERE id = ?")
            .bind(b)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert_eq!(zustand, "unbestaetigt", "nichts geschrieben");

    // Ohne Ortungsrolle geht es.
    let (s, v) = bestaetigen(&l, b, json!({"is_tracker": false})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["is_tracker"], false, "{v}");
    assert!(ist_ortungsgeraet(&l.pool, a).await);

    // Ein abgelaufenes Ortungsgerät hält die Rolle nicht fest.
    sqlx::query(
        "UPDATE geraet_kopplung SET laeuft_ab_at = datetime('now', '-1 minute') WHERE id = ?",
    )
    .bind(a)
    .execute(&l.pool)
    .await
    .unwrap();
    let (s, v) = bestaetigen(&l, b, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["is_tracker"], true, "{v}");
}

#[tokio::test]
async fn zwei_parallele_bestaetigungen_ergeben_ein_ortungsgeraet() {
    let l = lage().await;
    let (a, _) = anmelden(&l, "vehicle", l.fahrzeug, "A").await;
    let (b, _) = anmelden(&l, "vehicle", l.fahrzeug, "B").await;
    let ((sa, va), (sb, vb)) = tokio::join!(
        bestaetigen(&l, a, json!({"is_tracker": true})),
        bestaetigen(&l, b, json!({"is_tracker": true})),
    );
    let mut status = [sa, sb];
    status.sort();
    assert_eq!(
        status,
        [StatusCode::OK, StatusCode::CONFLICT],
        "{va} / {vb}"
    );
    let n: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM geraet_kopplung WHERE ansicht = 'helfer' AND ortungsgeraet = 1",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(n, 1);
}

#[tokio::test]
async fn ersetzen_uebertraegt_die_ortungsrolle() {
    let l = lage().await;
    let (a, _) = anmelden(&l, "unit", l.einheit, "A").await;
    let (b, _) = anmelden(&l, "unit", l.einheit, "B").await;
    let (s, _) = bestaetigen(&l, a, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK);

    let (s, v) = bestaetigen(&l, b, json!({"is_tracker": true, "replace": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["is_tracker"], true, "{v}");
    assert!(!ist_ortungsgeraet(&l.pool, a).await, "A verliert die Rolle");
    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t.contains("Helfer „B“") && t.contains("„A“")),
        "{etb:?}"
    );

    // Derselbe Weg rückt die Rolle bei einem schon aktiven Helfer nach; das Ende bleibt.
    let ende_vorher: String =
        sqlx::query_scalar("SELECT laeuft_ab_at FROM geraet_kopplung WHERE id = ?")
            .bind(a)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    let (s, v) = bestaetigen(&l, a, json!({"is_tracker": true, "replace": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(ist_ortungsgeraet(&l.pool, a).await);
    assert!(!ist_ortungsgeraet(&l.pool, b).await);
    assert_eq!(v["expires_at"], ende_vorher, "{v}");
}

#[tokio::test]
async fn ablehnen_beendet_die_sitzung() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let mut ende = l.live.abonniere_kopplung_ende();

    let (s, v) = leitung(&l, &format!("/{gid}/reject"), None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "abgelehnt", "{v}");
    assert_eq!(ende.try_recv().unwrap(), gid, "Live: Kopplung endet");
    let (s, _) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t.starts_with("Helfer „Max M.“ abgelehnt von ")),
        "{etb:?}"
    );

    // Abgelehnt ist abgelehnt: kein zweites Ablehnen, kein Bestätigen.
    let (s, _) = leitung(&l, &format!("/{gid}/reject"), None).await;
    assert_eq!(s, StatusCode::CONFLICT);
    let (s, _) = bestaetigen(&l, gid, json!({"is_tracker": false})).await;
    assert_eq!(s, StatusCode::CONFLICT);
}

#[tokio::test]
async fn entfernen_loescht_personenposition() {
    let l = lage().await;
    personenortung_einschalten(&l).await;
    let person = common::stammpersonal_disponieren(&l.app, &l.admin, l.einsatz, "Erika M.").await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Erika").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true, "person_id": person})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["person"]["id"], person, "{v}");
    for (tabelle, id) in [("einsatz_personal", person), ("einsatz_einheit", l.einheit)] {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE {tabelle} SET lat = 50.1, lon = 8.6, position_quelle = 'helfer', \
             position_aktualisiert_at = datetime('now') WHERE id = ?"
        )))
        .bind(id)
        .execute(&l.pool)
        .await
        .unwrap();
    }

    let (s, v) = leitung(&l, &format!("/{gid}/revoke"), None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "beendet", "{v}");
    let (lat, quelle): (Option<f64>, Option<String>) =
        sqlx::query_as("SELECT lat, position_quelle FROM einsatz_personal WHERE id = ?")
            .bind(person)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert_eq!(lat, None, "Person nicht mehr auf der Karte");
    assert_eq!(
        quelle.as_deref(),
        Some("helfer"),
        "Quelle bleibt als Hinweis"
    );
    let einheit_lat: Option<f64> =
        sqlx::query_scalar("SELECT lat FROM einsatz_einheit WHERE id = ?")
            .bind(l.einheit)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert_eq!(
        einheit_lat,
        Some(50.1),
        "Einheit behält den letzten Lagestand"
    );
    let (s, _) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t.starts_with("Helfer „Erika“ abgemeldet von ")),
        "{etb:?}"
    );
}

#[tokio::test]
async fn alle_abmelden_beendet_alle_helfer() {
    let l = lage().await;
    let (a, ca) = anmelden(&l, "unit", l.einheit, "A").await;
    let (_b, cb) = anmelden(&l, "vehicle", l.fahrzeug, "B").await;
    let (s, _) = bestaetigen(&l, a, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK);

    let (s, v) = leitung(&l, "/revoke", None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let zustaende: Vec<&str> = v["helpers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|h| h["state"].as_str().unwrap())
        .collect();
    assert_eq!(zustaende, ["beendet", "beendet"], "{v}");
    for c in [ca, cb] {
        let (s, _) = anfrage(&l.app, "GET", "/api/devices/me", &c, None).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED);
    }
    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert_eq!(
        etb.iter()
            .filter(|t| t.starts_with("2 Helfer abgemeldet von "))
            .count(),
        1,
        "{etb:?}"
    );
}

/// Eine Kraft zuordnen ist kein Orten (LLH-2391): auch ohne „Auch Personen orten“ der
/// Organisation geht die Zuordnung; die Position geht dann nicht an die Person.
#[tokio::test]
async fn person_zuordnen_auch_ohne_personenortung_der_org() {
    let l = lage().await;
    let person = common::stammpersonal_disponieren(&l.app, &l.admin, l.einsatz, "Erika M.").await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Erika").await;
    let anderer = einsatz_anlegen(&l.app, &l.admin).await;
    let fremd = common::stammpersonal_disponieren(&l.app, &l.admin, anderer, "Fremd").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true, "person_id": fremd})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");

    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true, "person_id": person})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["person"]["id"], person, "{v}");
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        Some(50.1)
    );
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await.0,
        None,
        "ohne Personenortung der Organisation nicht an die Person"
    );
}

#[tokio::test]
async fn leitung_verlaengert_einen_helfer() {
    let l = lage().await;
    let (gid, _) = anmelden(&l, "unit", l.einheit, "A").await;
    let ende = lifeline_hub::zeit::formatiere_utc(chrono::Utc::now() + chrono::Duration::hours(10));
    // Unbestätigt: erst bestätigen.
    let (s, _) = leitung(
        &l,
        &format!("/{gid}/extend"),
        Some(json!({"laeuft_ab_at": ende})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
    let (s, _) = bestaetigen(&l, gid, json!({"is_tracker": false})).await;
    assert_eq!(s, StatusCode::OK);
    let (s, v) = leitung(
        &l,
        &format!("/{gid}/extend"),
        Some(json!({"laeuft_ab_at": ende})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["expires_at"], ende, "{v}");
}

/// 30 Minuten vor dem Ablauf einer bestätigten Helfer-Kopplung schreibt der Takt einen Hinweis
/// ins ETB, genau einmal; unbestätigte und beendete melden nichts.
#[tokio::test]
async fn bestaetigter_helfer_warnt_30_minuten_vor_ablauf() {
    use lifeline_hub::geraet::ablauf::AblaufFenster;
    let l = lage().await;
    let (a, _) = anmelden(&l, "unit", l.einheit, "A").await;
    let (_b, _) = anmelden(&l, "vehicle", l.fahrzeug, "B").await;
    let (s, _) = bestaetigen(&l, a, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK);
    let jetzt = chrono::Utc::now();
    let ende = lifeline_hub::zeit::formatiere_utc(jetzt + chrono::Duration::minutes(30));
    sqlx::query("UPDATE geraet_kopplung SET laeuft_ab_at = ? WHERE ansicht = 'helfer'")
        .bind(&ende)
        .execute(&l.pool)
        .await
        .unwrap();
    let vorher = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz)
        .await
        .len();

    let takt = chrono::Duration::seconds(30);
    let mut fenster = AblaufFenster::ab(jetzt - takt * 2);
    fenster.takt(&l.pool, &l.live, jetzt - takt).await.unwrap();
    assert_eq!(
        common::system_etb_inhalte(&l.app, &l.admin, l.einsatz)
            .await
            .len(),
        vorher,
        "vor der Warnzeit"
    );
    fenster.takt(&l.pool, &l.live, jetzt).await.unwrap();
    fenster.takt(&l.pool, &l.live, jetzt + takt).await.unwrap();
    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert_eq!(etb.len(), vorher + 1, "{etb:?}");
    assert!(
        etb.iter().any(|t| t.contains("„A“") && t.contains("endet")),
        "{etb:?}"
    );
    assert!(
        !etb.iter().any(|t| t.contains("„B“") && t.contains("endet")),
        "{etb:?}"
    );
}

// ---------- Position senden (Helfer-Sitzung) ----------

/// `PUT /api/devices/me/position` mit dem Cookie des Geräts.
async fn senden(l: &Lage, cookie: &str, body: Value) -> (StatusCode, Value) {
    anfrage_json(
        &l.app,
        "PUT",
        "/api/devices/me/position",
        cookie,
        Some(&body),
    )
    .await
}

fn punkt(lat: f64, lon: f64) -> Value {
    json!({"lat": lat, "lon": lon, "accuracy_m": 8.5, "recorded_at": chrono::Utc::now().to_rfc3339()})
}

/// `lat` und `position_quelle` einer Zeile in `einsatz_einheit`, `einsatz_fahrzeug` oder
/// `einsatz_personal`.
async fn position_von(
    pool: &sqlx::SqlitePool,
    tabelle: &str,
    id: i64,
) -> (Option<f64>, Option<String>) {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT lat, position_quelle FROM {tabelle} WHERE id = ?"
    )))
    .bind(id)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Ein bestätigter Helfer an der Einheit, als Ortungsgerät und mit Person (Personenortung an).
async fn helfer_mit_person(l: &Lage) -> (i64, String, i64) {
    personenortung_einschalten(l).await;
    let person = common::stammpersonal_disponieren(&l.app, &l.admin, l.einsatz, "Erika M.").await;
    let (gid, cookie) = anmelden(l, "unit", l.einheit, "Erika").await;
    let (s, v) = bestaetigen(l, gid, json!({"is_tracker": true, "person_id": person})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    (gid, cookie, person)
}

/// Sammelt die bisher verteilten Live-Ereignisse mit Namen `tag`.
fn ereignisse(
    rx: &mut tokio::sync::broadcast::Receiver<lifeline_hub::live::LiveNachricht>,
    tag: &str,
) -> Vec<Value> {
    let mut alle = Vec::new();
    while let Ok(n) = rx.try_recv() {
        if n.event.as_str() == tag {
            alle.push(serde_json::from_str(&n.data).unwrap());
        }
    }
    alle
}

#[tokio::test]
async fn unbestaetigt_antwortet_409_ohne_speichern() {
    let l = lage().await;
    let (_gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "unconfirmed", "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        None
    );
}

#[tokio::test]
async fn ortungsgeraet_schreibt_an_einheit_mit_quelle_helfer() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    sqlx::query("UPDATE geraet_kopplung SET letzter_zugriff_at = NULL WHERE id = ?")
        .bind(gid)
        .execute(&l.pool)
        .await
        .unwrap();
    let mut rx = l.live.abonniere(l.einsatz);

    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["stored"], true, "{v}");
    assert!(v["server_time"].is_string(), "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await,
        (Some(50.1), Some("helfer".into()))
    );
    let zugriff: Option<String> =
        sqlx::query_scalar("SELECT letzter_zugriff_at FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert!(zugriff.is_some(), "letzter Zugriff gesetzt");
    let helfer_live = ereignisse(&mut rx, "helfer");
    assert_eq!(
        helfer_live,
        vec![json!({"einsatz_id": l.einsatz, "helfer_id": gid})],
        "Leitung sieht die erste Position, nur mit Kennungen"
    );

    // Die zweite Position innerhalb von 30 s schreibt, meldet der Leitung aber nichts Neues;
    // die Lagekarte bekommt jede.
    let (s, v) = senden(&l, &cookie, punkt(50.2, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["stored"], true, "{v}");
    let mut rx2 = l.live.abonniere(l.einsatz);
    let (s, _) = senden(&l, &cookie, punkt(50.3, 8.6)).await;
    assert_eq!(s, StatusCode::OK);
    assert!(ereignisse(&mut rx, "helfer").is_empty(), "gedrosselt");
    assert_eq!(ereignisse(&mut rx2, "einheit").len(), 1, "Lagekarte live");

    // Ein älterer Zeitpunkt wird verworfen.
    let (s, v) = senden(
        &l,
        &cookie,
        json!({"lat": 1.0, "lon": 1.0, "recorded_at": "2020-01-01T00:00:00Z"}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["stored"], false, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        Some(50.3)
    );

    // Die Leitung sieht den Zeitpunkt der letzten Position.
    let (s, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/helpers", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["helpers"][0]["last_position_at"].is_string(), "{v}");
}

#[tokio::test]
async fn ohne_ortungsrolle_nur_person() {
    let l = lage().await;
    personenortung_einschalten(&l).await;
    let person = common::stammpersonal_disponieren(&l.app, &l.admin, l.einsatz, "Erika M.").await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Erika").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "person_id": person})).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["stored"], true, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await,
        (Some(50.1), Some("helfer".into()))
    );
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        None,
        "ohne Ortungsrolle bleibt die Einheit unberührt"
    );
}

#[tokio::test]
async fn ohne_rolle_und_person_403() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["reason"], "no_role", "{v}");
}

#[tokio::test]
async fn geloeschtes_ziel_403_target_removed() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    sqlx::query("UPDATE einsatz_einheit SET aufgeloest_at = datetime('now') WHERE id = ?")
        .bind(l.einheit)
        .execute(&l.pool)
        .await
        .unwrap();
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["reason"], "target_removed", "{v}");

    // Ebenso, wenn das Fahrzeug ganz weg ist (Verweis auf NULL).
    let (gid, cookie) = anmelden(&l, "vehicle", l.fahrzeug, "Fahrer").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    sqlx::query("UPDATE geraet_kopplung SET fahrzeug_id = NULL WHERE id = ?")
        .bind(gid)
        .execute(&l.pool)
        .await
        .unwrap();
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["reason"], "target_removed", "{v}");
}

/// Ohne „Mich orten lassen“ nimmt der Server keine Position und keine Pause an: 403
/// `tracking_not_requested`, vor jeder anderen Prüfung (unbestätigt, Org-Schalter, Feld).
#[tokio::test]
async fn position_ohne_track_403_tracking_not_requested() {
    let l = lage().await;
    let mut body = anmeldung(&l.code, "unit", l.einheit);
    body["track"] = json!(false);
    let a = redeem(&l.app, None, body).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let cookie = a.cookie.unwrap();
    let (s, v) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["tracking_requested"], false, "{v}");
    let gid: i64 = sqlx::query_scalar("SELECT id FROM geraet_kopplung WHERE ansicht = 'helfer'")
        .fetch_one(&l.pool)
        .await
        .unwrap();

    // Unbestätigt: sonst 409 `unconfirmed`, hier zuerst 403; auch ein kaputter Body.
    for body in [punkt(50.1, 8.6), json!({"paused": true}), json!({})] {
        let (s, v) = senden(&l, &cookie, body.clone()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{body}: {v}");
        assert_eq!(v["reason"], "tracking_not_requested", "{body}: {v}");
    }

    // Als Ortungsgerät bestätigen geht nicht (LLH-2391): die App sendet ja nicht.
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["reason"], "tracking_not_requested", "{v}");
    assert_eq!(
        helfer_zustand(&l.pool, gid).await,
        "unbestaetigt",
        "nichts geschrieben"
    );
    assert!(!ist_ortungsgeraet(&l.pool, gid).await);

    // Bestätigt ohne Ortungsrolle: weiter 403, nichts geschrieben.
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["reason"], "tracking_not_requested", "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        None
    );
    let pausiert: bool =
        sqlx::query_scalar("SELECT pausiert_at IS NOT NULL FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert!(!pausiert);

    // Auch mit ausgeschalteter Ortung der Organisation zuerst `tracking_not_requested`.
    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        "/api/org-settings",
        &l.admin,
        Some(&json!({"ortung_im_einsatz": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["reason"], "tracking_not_requested", "{v}");
}

/// Eine ältere App schickt kein `track` und kennt `tracking_not_requested` nicht (sie läse es als
/// „von der Einsatzleitung entfernt“). Ohne Ortung der Organisation löst sie trotzdem ein, ihr
/// Wunsch gilt als gewählt, und ihre erste Sendung bekommt das bekannte `tracking_off`; sobald
/// die Organisation die Ortung einschaltet, sendet sie.
#[tokio::test]
async fn aeltere_app_ohne_track_ruht_mit_tracking_off() {
    let l = lage().await;
    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        "/api/org-settings",
        &l.admin,
        Some(&json!({"ortung_im_einsatz": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let a = redeem(&l.app, None, anmeldung(&l.code, "unit", l.einheit)).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    assert_eq!(a.body["tracking_requested"], true, "{}", a.body);
    let cookie = a.cookie.unwrap();
    let (s, v) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["tracking_requested"], true, "{v}");

    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["reason"], "tracking_off", "{v}");

    // Die Organisation schaltet die Ortung ein, die Leitung bestätigt: die Sendung gilt.
    ortung_einschalten(&l.app, &l.admin).await;
    let gid: i64 = sqlx::query_scalar("SELECT id FROM geraet_kopplung WHERE ansicht = 'helfer'")
        .fetch_one(&l.pool)
        .await
        .unwrap();
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        Some(50.1)
    );
}

#[tokio::test]
async fn org_schalter_aus_403_und_personen_geloescht() {
    let l = lage().await;
    let (_gid, cookie, person) = helfer_mit_person(&l).await;
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await.0,
        Some(50.1)
    );

    // „Auch Personen orten“ aus: die Person verschwindet von der Karte, die Einheit bleibt, und
    // eine neue Position geht nur noch an die Einheit.
    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        "/api/org-settings",
        &l.admin,
        Some(&json!({"ortung_im_einsatz": true, "ortung_personen": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await.0,
        None
    );
    let (s, v) = senden(&l, &cookie, punkt(50.2, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await.0,
        None,
        "keine Personenposition ohne Personenortung"
    );
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        Some(50.2)
    );

    // Ortung ganz aus: 403 mit Grund, nichts geschrieben.
    personenortung_einschalten(&l).await;
    let (s, _) = senden(&l, &cookie, punkt(50.3, 8.6)).await;
    assert_eq!(s, StatusCode::OK);
    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        "/api/org-settings",
        &l.admin,
        Some(&json!({"ortung_im_einsatz": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await.0,
        None,
        "Personenposition beim Ausschalten gelöscht"
    );
    let (s, v) = senden(&l, &cookie, punkt(50.4, 8.6)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["reason"], "tracking_off", "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        Some(50.3)
    );
}

#[tokio::test]
async fn pausieren_loescht_personenposition() {
    let l = lage().await;
    let (gid, cookie, person) = helfer_mit_person(&l).await;
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let mut rx = l.live.abonniere(l.einsatz);

    let (s, v) = senden(&l, &cookie, json!({"paused": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await,
        (None, Some("helfer".into())),
        "Person weg, Quelle bleibt"
    );
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        Some(50.1),
        "Einheit behält den letzten Stand"
    );
    assert_eq!(
        ereignisse(&mut rx, "helfer"),
        vec![json!({"einsatz_id": l.einsatz, "helfer_id": gid})]
    );
    let (s, v) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["paused"], true, "{v}");

    // Pausiert schreibt eine verspätete Position nichts.
    let (s, v) = senden(&l, &cookie, punkt(50.2, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["stored"], false, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        Some(50.1)
    );

    // Fortsetzen.
    let (s, v) = senden(&l, &cookie, json!({"paused": false})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (_, v) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(v["paused"], false, "{v}");
    let (s, v) = senden(&l, &cookie, punkt(50.3, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["stored"], true, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await.0,
        Some(50.3)
    );
}

#[tokio::test]
async fn einsatz_beendet_401() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/close", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "{v}");
}

#[tokio::test]
async fn unplausible_koordinate_422() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for (body, status) in [
        (punkt(91.0, 8.6), StatusCode::UNPROCESSABLE_ENTITY),
        (punkt(50.1, 181.0), StatusCode::UNPROCESSABLE_ENTITY),
        // Das Feld für sich: kein RFC 3339 oder fehlend, 400.
        (
            json!({"lat": 50.1, "lon": 8.6, "recorded_at": "gestern"}),
            StatusCode::BAD_REQUEST,
        ),
        (json!({"lat": 50.1, "lon": 8.6}), StatusCode::BAD_REQUEST),
        (json!({}), StatusCode::BAD_REQUEST),
    ] {
        let (s, v) = senden(&l, &cookie, body.clone()).await;
        assert_eq!(s, status, "{body} → {v}");
    }
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        None
    );
}

#[tokio::test]
async fn leitung_hoert_helfer_live() {
    let l = lage().await;
    let mut rx = l.live.abonniere(l.einsatz);
    let (gid, _cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let erwartet = json!({"einsatz_id": l.einsatz, "helfer_id": gid});
    assert_eq!(
        ereignisse(&mut rx, "helfer"),
        vec![erwartet.clone()],
        "Einlösen"
    );
    let (s, _) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        ereignisse(&mut rx, "helfer"),
        vec![erwartet.clone()],
        "Bestätigen"
    );
    let ende = chrono::Utc::now() + chrono::TimeDelta::hours(10);
    let (s, v) = leitung(
        &l,
        &format!("/{gid}/extend"),
        Some(json!({"laeuft_ab_at": ende.format("%Y-%m-%d %H:%M:%S").to_string()})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        ereignisse(&mut rx, "helfer"),
        vec![erwartet.clone()],
        "Verlängern"
    );
    let (s, _) = leitung(&l, &format!("/{gid}/revoke"), None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(ereignisse(&mut rx, "helfer"), vec![erwartet], "Abmelden");

    let (b, _) = anmelden(&l, "unit", l.einheit, "B").await;
    let (s, _) = leitung(&l, &format!("/{b}/reject"), None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        ereignisse(&mut rx, "helfer").len(),
        2,
        "Einlösen und Ablehnen"
    );
    let (c, _) = anmelden(&l, "unit", l.einheit, "C").await;
    let _ = ereignisse(&mut rx, "helfer");
    let (s, _) = leitung(&l, "/revoke", None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        ereignisse(&mut rx, "helfer"),
        vec![json!({"einsatz_id": l.einsatz, "helfer_id": c})],
        "alle abmelden"
    );
}

#[tokio::test]
async fn uebersicht_nennt_ortungsfreigabe_der_org() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let pfad = format!("/api/incidents/{einsatz}/helpers");

    let (s, v) = anfrage_json(&app, "GET", &pfad, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["tracking_enabled"], json!(false), "{v}");
    assert_eq!(v["person_tracking_allowed"], json!(false), "{v}");

    let (s, v) = anfrage_json(
        &app,
        "PUT",
        "/api/org-settings",
        &admin,
        Some(&json!({"ortung_im_einsatz": true, "ortung_personen": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage_json(&app, "GET", &pfad, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["tracking_enabled"], json!(true), "{v}");
    assert_eq!(v["person_tracking_allowed"], json!(true), "{v}");
}

// ---------- Enden der Helfer-Kopplung (Review Backend, I1–I3) ----------

/// Kopplung widerrufen? Und wie oft steht `ereignis` in ihrer Spur?
async fn ende_und_spur(pool: &sqlx::SqlitePool, gid: i64, ereignis: &str) -> (bool, i64) {
    sqlx::query_as(
        "SELECT gk.widerrufen_at IS NOT NULL, \
                (SELECT COUNT(*) FROM geraet_kopplung_ereignis e \
                 WHERE e.kopplung_id = gk.id AND e.ereignis = ?) \
         FROM geraet_kopplung gk WHERE gk.id = ?",
    )
    .bind(ereignis)
    .bind(gid)
    .fetch_one(pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn abmelden_in_der_app_beendet_die_helfer_kopplung() {
    let l = lage().await;
    let (gid, cookie, person) = helfer_mit_person(&l).await;
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let mut rx = l.live.abonniere(l.einsatz);
    let mut ende = l.live.abonniere_kopplung_ende();

    let (s, v) = anfrage(&l.app, "POST", "/api/auth/logout", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");

    assert_eq!(
        ende_und_spur(&l.pool, gid, "abgemeldet").await,
        (true, 1),
        "beendet wie ein Widerruf, Ereignis `abgemeldet`"
    );
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await,
        (None, Some("helfer".into())),
        "Person nicht mehr auf der Karte"
    );
    assert_eq!(ende.try_recv().unwrap(), gid, "Live: Kopplung endet");
    assert_eq!(
        ereignisse(&mut rx, "helfer"),
        vec![json!({"einsatz_id": l.einsatz, "helfer_id": gid})]
    );
    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t == "Helfer „Erika“ hat sich abgemeldet."),
        "{etb:?}"
    );
    let (s, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/helpers", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["helpers"][0]["state"], "beendet", "{v}");

    // Der Platz als Ortungsgerät ist frei.
    let (b, _) = anmelden(&l, "unit", l.einheit, "B").await;
    let (s, v) = bestaetigen(&l, b, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

#[tokio::test]
async fn abmelden_einer_personensitzung_beruehrt_keine_helfer() {
    let l = lage().await;
    let (gid, _cookie, _person) = helfer_mit_person(&l).await;
    let (s, _) = anfrage(&l.app, "POST", "/api/auth/logout", &l.admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(ende_und_spur(&l.pool, gid, "abgemeldet").await, (false, 0));
}

#[tokio::test]
async fn neues_einloesen_meldet_die_alte_helfer_kopplung_ab() {
    let l = lage().await;
    let (gid, cookie, person) = helfer_mit_person(&l).await;
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let a = redeem(
        &l.app,
        Some(&cookie),
        anmeldung(&l.code, "vehicle", l.fahrzeug),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    assert_eq!(ende_und_spur(&l.pool, gid, "abgemeldet").await, (true, 1));
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await.0,
        None
    );
    let (b, _) = anmelden(&l, "unit", l.einheit, "B").await;
    let (s, v) = bestaetigen(&l, b, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "Platz frei: {v}");
}

#[tokio::test]
async fn einsatzabschluss_loescht_personenposition() {
    let l = lage().await;
    let (_gid, cookie, person) = helfer_mit_person(&l).await;
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/close", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await,
        (None, Some("helfer".into()))
    );
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        Some(50.1),
        "Einheit behält den letzten Stand"
    );
}

#[tokio::test]
async fn ablauf_loescht_personenposition_im_takt() {
    use lifeline_hub::geraet::ablauf::AblaufFenster;
    let l = lage().await;
    let (gid, cookie, person) = helfer_mit_person(&l).await;
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    sqlx::query(
        "UPDATE geraet_kopplung SET laeuft_ab_at = datetime('now', '-1 minute') WHERE id = ?",
    )
    .bind(gid)
    .execute(&l.pool)
    .await
    .unwrap();
    let mut rx = l.live.abonniere(l.einsatz);

    let jetzt = chrono::Utc::now();
    let mut fenster = AblaufFenster::ab(jetzt - chrono::Duration::seconds(30));
    fenster.takt(&l.pool, &l.live, jetzt).await.unwrap();
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await.0,
        None
    );
    assert_eq!(
        ereignisse(&mut rx, "personal"),
        vec![json!({"einsatz_id": l.einsatz, "personal_id": person})]
    );
    // Ein zweiter Takt findet nichts mehr.
    fenster
        .takt(&l.pool, &l.live, jetzt + chrono::Duration::seconds(30))
        .await
        .unwrap();
    assert!(ereignisse(&mut rx, "personal").is_empty());
}

#[tokio::test]
async fn alle_abmelden_raeumt_auch_abgelaufene() {
    let l = lage().await;
    let (gid, cookie, person) = helfer_mit_person(&l).await;
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    sqlx::query(
        "UPDATE geraet_kopplung SET laeuft_ab_at = datetime('now', '-1 minute') WHERE id = ?",
    )
    .bind(gid)
    .execute(&l.pool)
    .await
    .unwrap();
    let (s, v) = leitung(&l, "/revoke", None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await.0,
        None
    );
}

#[tokio::test]
async fn einheit_aufloesen_loescht_personenposition_des_helfers() {
    let l = lage().await;
    let (gid, cookie, person) = helfer_mit_person(&l).await;
    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let mut rx = l.live.abonniere(l.einsatz);
    let (s, v) = anfrage(
        &l.app,
        "DELETE",
        &format!("/api/incidents/{}/units/{}", l.einsatz, l.einheit),
        &l.admin,
        None,
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    assert_eq!(ende_und_spur(&l.pool, gid, "widerrufen").await, (true, 1));
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await.0,
        None
    );
    assert!(
        ereignisse(&mut rx, "helfer").contains(&json!({"einsatz_id": l.einsatz, "helfer_id": gid})),
        "Leitung sieht das Ende"
    );
}

#[tokio::test]
async fn generische_geraetewege_kennen_keine_helfer() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let ende = lifeline_hub::zeit::formatiere_utc(chrono::Utc::now() + chrono::Duration::hours(10));
    for (pfad, body) in [
        ("extend", Some(json!({"laeuft_ab_at": ende}))),
        ("revoke", None),
        ("code", None),
    ] {
        let (s, v) = anfrage_json(
            &l.app,
            "POST",
            &format!("/api/incidents/{}/devices/{gid}/{pfad}", l.einsatz),
            &l.admin,
            body.as_ref(),
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{pfad}: {v}");
    }
    let (s, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/devices", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(
        !v.to_string().contains(&format!("\"id\":{gid},")),
        "kein Helfer in der Geräteliste: {v}"
    );
    // Nichts verändert: der Helfer wartet weiter, mit 2 h.
    let (s, v) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "unbestaetigt", "{v}");
    let codes: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM geraet_kopplungscode WHERE kopplung_id = ?")
            .bind(gid)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert_eq!(codes, 0);
}

// ---------- Personenortung nur auf Wunsch (I4) ----------

/// Zuordnen geht ohne „Mich als Person orten“ (LLH-2391); der Wunsch regelt nur, ob die
/// Position an die Person geht.
#[tokio::test]
async fn person_zuordnen_ohne_personenortung_geht() {
    let l = lage().await;
    personenortung_einschalten(&l).await;
    let person = common::stammpersonal_disponieren(&l.app, &l.admin, l.einsatz, "Erika M.").await;
    let mut body = anmeldung(&l.code, "unit", l.einheit);
    body["track"] = json!(true);
    body["track_person"] = json!(false);
    let a = redeem(&l.app, None, body).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let cookie = a.cookie.unwrap();
    let gid: i64 = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE ansicht = 'helfer' ORDER BY id DESC LIMIT 1",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true, "person_id": person})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["person"]["id"], person, "{v}");

    let (s, v) = senden(&l, &cookie, punkt(50.1, 8.6)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        position_von(&l.pool, "einsatz_einheit", l.einheit).await.0,
        Some(50.1)
    );
    assert_eq!(
        position_von(&l.pool, "einsatz_personal", person).await.0,
        None,
        "ohne Wunsch der Kraft nicht an die Person"
    );
}

// ---------- Schwärzung des Namens (I5) ----------

#[tokio::test]
async fn name_des_helfers_steht_nur_in_der_geschwaerzten_spalte() {
    let l = lage().await;
    let (gid, _) = anmelden(&l, "unit", l.einheit, "Max Mustermann").await;
    let (bezeichnung, konto): (String, String) = sqlx::query_as(
        "SELECT gk.bezeichnung, b.anzeigename FROM geraet_kopplung gk \
         JOIN benutzer b ON b.id = gk.benutzer_id WHERE gk.id = ?",
    )
    .bind(gid)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert!(!bezeichnung.contains("Mustermann"), "{bezeichnung}");
    assert!(!konto.contains("Mustermann"), "{konto}");
    let (s, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/helpers", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["helpers"][0]["display_name"], "Max Mustermann", "{v}");

    let mut tx = l.pool.begin().await.unwrap();
    lifeline_hub::einsatz::schwaerzung_registry::scrubbe_aus_registry(
        &mut tx,
        l.einsatz,
        lifeline_hub::einsatz::schwaerzung_registry::Umfang::Alles,
    )
    .await
    .unwrap();
    tx.commit().await.unwrap();
    let rest: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM geraet_kopplung gk JOIN benutzer b ON b.id = gk.benutzer_id \
         WHERE gk.id = ? AND (COALESCE(gk.anzeigename, '') || gk.bezeichnung || b.anzeigename) \
               LIKE '%Mustermann%'",
    )
    .bind(gid)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(rest, 0, "kein Name mehr nach der Schwärzung");
}

// ---------- Einlösen begrenzt, Person einmal, Spiegel (Review Backend, Minor) ----------

#[tokio::test]
async fn ausgeschoepfte_einladung_ist_422_mit_grund() {
    let l = lage().await;
    sqlx::query("UPDATE helfer_einladung SET einloesungen = 200")
        .execute(&l.pool)
        .await
        .unwrap();
    let a = redeem(&l.app, None, anmeldung(&l.code, "unit", l.einheit)).await;
    assert_eq!(a.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", a.body);
    assert_eq!(a.body["reason"], "invitation_exhausted", "{}", a.body);
    let a = ziele(&l.app, &l.code).await;
    assert_eq!(a.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", a.body);
    assert_eq!(a.body["reason"], "invitation_exhausted", "{}", a.body);
    assert_eq!(helfer_kopplungen(&l.pool).await, 0);

    sqlx::query("UPDATE helfer_einladung SET einloesungen = 199")
        .execute(&l.pool)
        .await
        .unwrap();
    let a = redeem(&l.app, None, anmeldung(&l.code, "unit", l.einheit)).await;
    assert_eq!(a.status, StatusCode::CREATED, "die 200. gilt: {}", a.body);
}

#[tokio::test]
async fn gelungene_einloesungen_sind_je_quelle_begrenzt() {
    use axum::body::{to_bytes, Body};
    use axum::extract::ConnectInfo;
    use axum::http::{header, Request};
    use tower::ServiceExt;
    let l = lage().await;
    let quelle: std::net::SocketAddr = "198.51.100.231:4000".parse().unwrap();
    let einheit = l.einheit;
    let einloesen_von = |app: axum::Router, code: String| async move {
        let mut req = Request::builder()
            .method("POST")
            .uri("/api/devices/helpers/redeem")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                json!({
                    "code": code,
                    "display_name": "Max",
                    "target": {"kind": "unit", "id": einheit},
                })
                .to_string(),
            ))
            .unwrap();
        req.extensions_mut().insert(ConnectInfo(quelle));
        let resp = app.oneshot(req).await.unwrap();
        let status = resp.status();
        let _ = to_bytes(resp.into_body(), usize::MAX).await;
        status
    };
    for n in 0..lifeline_hub::auth::rate_limit::helfer_einloesung::MAX {
        let s = einloesen_von(l.app.clone(), l.code.clone()).await;
        assert_eq!(s, StatusCode::CREATED, "Einlösung {n}");
    }
    let s = einloesen_von(l.app.clone(), l.code.clone()).await;
    assert_eq!(s, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(
        helfer_kopplungen(&l.pool).await,
        lifeline_hub::auth::rate_limit::helfer_einloesung::MAX as i64
    );
    // Ohne Quelle (andere Adresse) geht es weiter.
    let a = redeem(&l.app, None, anmeldung(&l.code, "unit", l.einheit)).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
}

#[tokio::test]
async fn eine_person_ortet_nur_ein_helfer() {
    let l = lage().await;
    let (_a, _, person) = helfer_mit_person(&l).await;
    let (b, _) = anmelden(&l, "vehicle", l.fahrzeug, "Erika 2").await;
    let (s, v) = bestaetigen(&l, b, json!({"is_tracker": true, "person_id": person})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let (s, v) = bestaetigen(&l, b, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "ohne Person: {v}");
}

#[tokio::test]
async fn am_spiegel_gibt_es_keine_helfer_einladung() {
    let l = lage().await;
    let mut tx = l.pool.begin().await.unwrap();
    for sql in [
        "INSERT INTO spiegel_uebernahme (id) VALUES (1)",
        "INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung) VALUES (?1, 'x/' || ?1)",
        "DELETE FROM spiegel_uebernahme",
    ] {
        sqlx::query(sql)
            .bind(l.einsatz)
            .execute(&mut *tx)
            .await
            .unwrap();
    }
    tx.commit().await.unwrap();
    let a = redeem(&l.app, None, anmeldung(&l.code, "unit", l.einheit)).await;
    assert_eq!(
        a.status,
        StatusCode::UNAUTHORIZED,
        "die alte Einladung gilt nicht mehr: {}",
        a.body
    );
    let (s, v) = einladen(&l.app, &l.admin, l.einsatz, json!({})).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
}

/// Profil auch beim Einlösen (LLH-2391): `profile.name` ersetzt `display_name`, Qualifikationen
/// und Telefon stehen an der Kopplung; ohne `track` bleibt die Ortung gewünscht (alte Apps).
#[tokio::test]
async fn einloesen_nimmt_profil_an() {
    let l = lage().await;
    let a = redeem(
        &l.app,
        None,
        json!({
            "code": l.code,
            "profile": {
                "name": "Erika M.",
                "qualifications": ["Sanitäter", "Gruppenführer"],
                "phone": "0151 123/45",
            },
            "target": {"kind": "unit", "id": l.einheit},
        }),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let (name, quali, telefon, ortung, geraet): (
        String,
        Option<String>,
        Option<String>,
        bool,
        Option<i64>,
    ) = sqlx::query_as(
        "SELECT anzeigename, qualifikationen, telefon, ortung_gewuenscht <> 0, helfer_geraet_id \
         FROM geraet_kopplung WHERE ansicht = 'helfer'",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(name, "Erika M.");
    assert_eq!(quali.as_deref(), Some("Sanitäter,Gruppenführer"));
    assert_eq!(telefon.as_deref(), Some("0151 123/45"));
    assert!(ortung, "ohne `track` wie bisher geortet");
    assert_eq!(geraet, None);
    let (_, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/helpers", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    let h = &v["helpers"][0];
    assert_eq!(h["display_name"], "Erika M.", "{h}");
    assert_eq!(
        h["qualifications"],
        json!(["Sanitäter", "Gruppenführer"]),
        "{h}"
    );
    assert_eq!(h["phone"], "0151 123/45", "{h}");
    assert_eq!(h["via_device"], false, "{h}");
    assert_eq!(h["wants_tracking"], true, "{h}");

    // Der alte Body ohne Profil zeigt leere Profilfelder; `track: false` wird gespeichert.
    let mut body = anmeldung(&l.code, "unit", l.einheit);
    body["track"] = json!(false);
    let a = redeem(&l.app, None, body).await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let ortung: bool = sqlx::query_scalar(
        "SELECT ortung_gewuenscht <> 0 FROM geraet_kopplung ORDER BY id DESC LIMIT 1",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert!(!ortung);
    let (_, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/helpers", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    let h = &v["helpers"][1];
    assert_eq!(h["qualifications"], json!([]), "{h}");
    assert!(h["phone"].is_null(), "{h}");

    // Ein ungültiges Profil ist 400, auch ein Zeilenumbruch im Anzeigenamen.
    for body in [
        json!({"code": l.code, "profile": {"name": "Erika", "phone": "abc"},
               "target": {"kind": "unit", "id": l.einheit}}),
        json!({"code": l.code, "display_name": "Erika\nM.",
               "target": {"kind": "unit", "id": l.einheit}}),
        json!({"code": l.code, "target": {"kind": "unit", "id": l.einheit}}),
    ] {
        let a = redeem(&l.app, None, body.clone()).await;
        assert_eq!(a.status, StatusCode::BAD_REQUEST, "{body}: {}", a.body);
    }
}

// ---------- Aufnahme als Kraft und „Ich bin raus“ (LLH-2391) ----------

/// Meldet einen Helfer mit Profil an der Einheit an (mit „Mich orten lassen“).
async fn anmelden_mit_profil(l: &Lage, name: &str, qualifikationen: Value) -> (i64, String) {
    let a = redeem(
        &l.app,
        None,
        json!({
            "code": l.code,
            "profile": {"name": name, "qualifications": qualifikationen},
            "target": {"kind": "unit", "id": l.einheit},
            "track": true,
        }),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let gid: i64 = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE ansicht = 'helfer' ORDER BY id DESC LIMIT 1",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    (gid, a.cookie.unwrap())
}

/// Die aktiven (`entlassene = false`) bzw. entlassenen Kräfte des Einsatzes.
async fn kraefte(l: &Lage, entlassene: bool) -> Vec<Value> {
    let pfad = if entlassene {
        format!("/api/incidents/{}/personnel?entlassene=1", l.einsatz)
    } else {
        format!("/api/incidents/{}/personnel", l.einsatz)
    };
    let (s, v) = anfrage(&l.app, "GET", &pfad, &l.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v.as_array().unwrap().clone()
}

async fn kraft_namens(l: &Lage, name: &str) -> Value {
    kraefte(l, false)
        .await
        .into_iter()
        .find(|k| k["name"] == name)
        .unwrap_or_else(|| panic!("keine Kraft „{name}“"))
}

async fn person_der_kopplung(pool: &sqlx::SqlitePool, gid: i64) -> Option<i64> {
    sqlx::query_scalar("SELECT person_id FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// „Ich bin raus“ mit dem Cookie des Geräts.
async fn raus(l: &Lage, cookie: &str) -> StatusCode {
    anfrage(&l.app, "POST", "/api/devices/me/leave", cookie, None)
        .await
        .0
}

/// Die nicht gestrichenen Ereignisse der Kräfte-Zeitachse einer Person als `(art, quelle)`.
async fn zeitachse_der_kraft(l: &Lage, ep: i64) -> Vec<(String, String)> {
    let (s, z) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/personnel/{ep}/timeline", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{z}");
    z["ereignisse"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e.get("gestrichen_at").is_none())
        .map(|e| {
            (
                e["art"].as_str().unwrap().to_string(),
                e["quelle"].as_str().unwrap().to_string(),
            )
        })
        .collect()
}

/// Wie viele ETB-Einträge den Text enthalten.
async fn etb_mit(l: &Lage, text: &str) -> usize {
    common::system_etb_inhalte(&l.app, &l.admin, l.einsatz)
        .await
        .iter()
        .filter(|t| t.contains(text))
        .count()
}

#[tokio::test]
async fn bestaetigen_mit_admit_legt_kraft_an() {
    let l = lage().await;
    let (gid, _) = anmelden_mit_profil(&l, "Max M.", json!(["Sanitäter"])).await;
    let (s, v) = bestaetigen(
        &l,
        gid,
        json!({"is_tracker": false, "admit": {"strength_position": "mannschaft"}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "aktiv", "{v}");

    let kraft = kraft_namens(&l, "Max M.").await;
    assert_eq!(kraft["funktion"], "Sanitäter", "{kraft}");
    assert_eq!(kraft["ist_adhoc"], true, "{kraft}");
    assert_eq!(kraft["einheit_id"], l.einheit, "{kraft}");
    assert_eq!(kraft["staerke_position"], "mannschaft", "{kraft}");
    let ep = kraft["id"].as_i64().unwrap();
    assert_eq!(person_der_kopplung(&l.pool, gid).await, Some(ep));
    assert_eq!(v["person"]["id"], ep, "{v}");
    // Die Aufnahme schreibt die Zeitachse des Initialstatus wie jede Disposition.
    assert_eq!(
        zeitachse_der_kraft(&l, ep).await,
        vec![("alarmierung".to_string(), "status".to_string())]
    );

    // Genau ein ETB-Eintrag für Bestätigung und Aufnahme, ohne Telefon oder Qualifikationen.
    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    let eintraege: Vec<&String> = etb.iter().filter(|t| t.contains("Max M.")).collect();
    // Wie die übrigen Bestätigungen mit der Leitung, dazu das Ziel (Spec „… als Kraft
    // aufgenommen (<Einheit>)“).
    assert_eq!(eintraege.len(), 1, "{etb:?}");
    assert!(
        eintraege[0].starts_with("Helfer „Max M.“ bestätigt von ")
            && eintraege[0].ends_with(", als Kraft aufgenommen (San-Trupp 2)."),
        "{etb:?}"
    );

    // Funktion: die erste Qualifikation des Profils in Katalogreihenfolge, sonst die erste;
    // eine mitgeschickte Funktion gilt vor dem Profil.
    for (name, qualis, admit, erwartet) in [
        (
            "Erika M.",
            json!(["Kochen", "Gruppenführer", "Sanitäter"]),
            json!({}),
            Some("Sanitäter"),
        ),
        ("Paul P.", json!(["Kochen"]), json!({}), Some("Kochen")),
        (
            "Jana J.",
            json!(["Sanitäter"]),
            json!({"function": "Fahrerin"}),
            Some("Fahrerin"),
        ),
        ("Ohne Q.", json!([]), json!({}), None),
    ] {
        let (gid, _) = anmelden_mit_profil(&l, name, qualis).await;
        let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "admit": admit})).await;
        assert_eq!(s, StatusCode::OK, "{name}: {v}");
        let kraft = kraft_namens(&l, name).await;
        assert_eq!(kraft["funktion"].as_str(), erwartet, "{name}: {kraft}");
    }
}

#[tokio::test]
async fn bestaetigen_mit_personal_id_disponiert_stammsatz() {
    let l = lage().await;
    let stamm = common::stammpersonal_anlegen(&l.app, &l.admin, "Erika M.").await;
    let (gid, _) = anmelden(&l, "unit", l.einheit, "Erika").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "personal_id": stamm})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let kraft = kraefte(&l, false)
        .await
        .into_iter()
        .find(|k| k["personal_id"] == stamm)
        .expect("Stammsatz disponiert");
    assert_eq!(kraft["ist_adhoc"], false, "{kraft}");
    assert_eq!(kraft["einheit_id"], l.einheit, "{kraft}");
    let ep = kraft["id"].as_i64().unwrap();
    assert_eq!(person_der_kopplung(&l.pool, gid).await, Some(ep));
    assert_eq!(v["person"]["id"], ep, "{v}");
    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t
                .starts_with("Helfer „Erika“ für San-Trupp 2 (Person Erika M.) bestätigt von ")),
        "{etb:?}"
    );

    // Schon disponiert: 409, nichts geschrieben.
    let (gid, _) = anmelden(&l, "unit", l.einheit, "Erika 2").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "personal_id": stamm})).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(helfer_zustand(&l.pool, gid).await, "unbestaetigt");
    assert_eq!(person_der_kopplung(&l.pool, gid).await, None);
}

/// Mehr als eine Kraft ist eine Feld-Kombination (422); eine unbekannte Stärke-Position ist das
/// Feld für sich (400) und geht der Kombination vor (`src/AGENTS.md`, Statuscode-Konvention).
#[tokio::test]
async fn admit_und_person_id_zugleich_422() {
    let l = lage().await;
    let person = common::stammpersonal_disponieren(&l.app, &l.admin, l.einsatz, "Erika M.").await;
    let stamm = common::stammpersonal_anlegen(&l.app, &l.admin, "Paul P.").await;
    let (gid, _) = anmelden_mit_profil(&l, "Max M.", json!(["Sanitäter"])).await;
    for (body, erwartet) in [
        (
            json!({"is_tracker": false, "admit": {}, "person_id": person}),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (
            json!({"is_tracker": false, "admit": {}, "personal_id": stamm}),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (
            json!({"is_tracker": false, "person_id": person, "personal_id": stamm}),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (
            json!({"is_tracker": false, "admit": {"strength_position": "chef"}}),
            StatusCode::BAD_REQUEST,
        ),
        (
            json!({"is_tracker": false, "admit": {"strength_position": "chef"}, "person_id": person}),
            StatusCode::BAD_REQUEST,
        ),
    ] {
        let (s, v) = bestaetigen(&l, gid, body.clone()).await;
        assert_eq!(s, erwartet, "{body}: {v}");
    }
    assert_eq!(helfer_zustand(&l.pool, gid).await, "unbestaetigt");
    assert_eq!(kraefte(&l, false).await.len(), 1, "keine Kraft angelegt");
}

/// Ein Helfer ohne Ziel (Selbstanmeldung): bestätigen geht ohne Ziel, `admit` legt die Kraft
/// dann ohne Einheit an; mit `target` kommt sie an die Einheit. Ortungsgerät nur mit Ziel.
#[tokio::test]
async fn bestaetigen_ohne_ziel_mit_und_ohne_aufnahme() {
    let l = lage().await;
    let mut ohne_ziel = Vec::new();
    for name in ["Max M.", "Erika M.", "Paul P."] {
        let (gid, _) = anmelden_mit_profil(&l, name, json!(["Sanitäter"])).await;
        sqlx::query("UPDATE geraet_kopplung SET einheit_id = NULL WHERE id = ?")
            .bind(gid)
            .execute(&l.pool)
            .await
            .unwrap();
        ohne_ziel.push(gid);
    }
    let (s, v) = bestaetigen_roh(&l, ohne_ziel[0], json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(helfer_zustand(&l.pool, ohne_ziel[0]).await, "unbestaetigt");

    let (s, v) = bestaetigen_roh(&l, ohne_ziel[0], json!({"is_tracker": false, "admit": {}})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["target"].is_null(), "{v}");
    assert!(kraft_namens(&l, "Max M.").await["einheit_id"].is_null());

    let (s, v) = bestaetigen_roh(
        &l,
        ohne_ziel[1],
        json!({"is_tracker": false, "admit": {}, "target": {"kind": "unit", "id": l.einheit}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(kraft_namens(&l, "Erika M.").await["einheit_id"], l.einheit);

    let (s, v) = bestaetigen_roh(&l, ohne_ziel[2], json!({"is_tracker": false})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "aktiv", "{v}");
    assert_eq!(person_der_kopplung(&l.pool, ohne_ziel[2]).await, None);
}

#[tokio::test]
async fn ich_bin_raus_entlaesst_kraft() {
    let l = lage().await;
    let (gid, cookie) = anmelden_mit_profil(&l, "Max M.", json!(["Sanitäter"])).await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "admit": {}})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ep = kraft_namens(&l, "Max M.").await["id"].as_i64().unwrap();
    let mut ende = l.live.abonniere_kopplung_ende();

    assert_eq!(raus(&l, &cookie).await, StatusCode::NO_CONTENT);

    assert_eq!(ende_und_spur(&l.pool, gid, "abgemeldet").await, (true, 1));
    assert_eq!(ende.try_recv().unwrap(), gid, "Live: Kopplung endet");
    assert!(kraefte(&l, false).await.iter().all(|k| k["id"] != ep));
    let entlassen = kraefte(&l, true)
        .await
        .into_iter()
        .find(|k| k["id"] == ep)
        .expect("Kraft entlassen");
    assert_eq!(entlassen["beendet_als"], "entlassen", "{entlassen}");
    let konto: i64 = sqlx::query_scalar("SELECT benutzer_id FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(&l.pool)
        .await
        .unwrap();
    assert_eq!(
        entlassen["beendet_von"], konto,
        "Akteur ist das Gerätekonto"
    );
    let zeitachse = zeitachse_der_kraft(&l, ep).await;
    assert_eq!(
        zeitachse.last().map(|(art, _)| art.as_str()),
        Some("entlassung"),
        "Entlassung auf der Zeitachse: {zeitachse:?}"
    );
    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    let eintraege: Vec<&String> = etb
        .iter()
        .filter(|t| t.contains("Max M.") && !t.contains("aufgenommen"))
        .collect();
    assert_eq!(
        eintraege,
        vec!["Helfer „Max M.“ hat sich abgemeldet und wurde entlassen."],
        "{etb:?}"
    );

    // Die Sitzung ist danach ungültig.
    let (s, _) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    assert_eq!(raus(&l, &cookie).await, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn ich_bin_raus_unbestaetigt_ohne_etb() {
    let l = lage().await;
    let (gid, cookie) = anmelden_mit_profil(&l, "Max M.", json!(["Sanitäter"])).await;
    let vorher = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;

    assert_eq!(raus(&l, &cookie).await, StatusCode::NO_CONTENT);

    assert_eq!(ende_und_spur(&l.pool, gid, "abgemeldet").await, (true, 1));
    assert_eq!(
        common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await,
        vorher,
        "kein ETB-Eintrag"
    );
    let (s, _) = anfrage(&l.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

/// Review Focus 5: die Leitung hat die Kraft schon entlassen. „Ich bin raus“ ist trotzdem 204,
/// die Kopplung endet, kein zweites Entlassen, ein ETB-Eintrag fürs Abmelden.
#[tokio::test]
async fn ich_bin_raus_nach_entlassung_durch_leitung() {
    let l = lage().await;
    let (gid, cookie) = anmelden_mit_profil(&l, "Max M.", json!(["Sanitäter"])).await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "admit": {}})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ep = kraft_namens(&l, "Max M.").await["id"].as_i64().unwrap();
    let (s, v) = anfrage(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/personnel/{ep}/stand-down", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (beendet_at, beendet_von): (String, i64) =
        sqlx::query_as("SELECT beendet_at, beendet_von FROM einsatz_personal WHERE id = ?")
            .bind(ep)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    let vorher = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;

    assert_eq!(raus(&l, &cookie).await, StatusCode::NO_CONTENT);

    assert_eq!(ende_und_spur(&l.pool, gid, "abgemeldet").await, (true, 1));
    let nachher: (String, i64) =
        sqlx::query_as("SELECT beendet_at, beendet_von FROM einsatz_personal WHERE id = ?")
            .bind(ep)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert_eq!(nachher, (beendet_at, beendet_von), "kein zweites Entlassen");
    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    let neu: Vec<&String> = etb.iter().filter(|t| !vorher.contains(t)).collect();
    assert_eq!(
        neu,
        vec!["Helfer „Max M.“ hat sich abgemeldet."],
        "genau ein Eintrag: {etb:?}"
    );
}

/// Wiederholtes Bestätigen mit `admit` (Antwort verloren, Dialog mit vorgewählter Aufnahme):
/// die schon aufgenommene, aktive Kraft bleibt, keine zweite, kein zweiter Aufnahme-Eintrag.
/// Nach dem Entlassen durch die Leitung legt `admit` eine neue an.
#[tokio::test]
async fn admit_zweimal_legt_keine_zweite_kraft_an() {
    let l = lage().await;
    let (gid, _) = anmelden_mit_profil(&l, "Max M.", json!(["Sanitäter"])).await;
    let ziel = json!({"kind": "unit", "id": l.einheit});
    let body = json!({"is_tracker": false, "admit": {}, "expected_target": ziel});
    let (s, v) = bestaetigen_roh(&l, gid, body.clone()).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ep = kraft_namens(&l, "Max M.").await["id"].as_i64().unwrap();

    let (s, v) = bestaetigen_roh(&l, gid, body.clone()).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let max: Vec<Value> = kraefte(&l, false)
        .await
        .into_iter()
        .filter(|k| k["name"] == "Max M.")
        .collect();
    assert_eq!(max.len(), 1, "genau eine aktive Kraft: {max:?}");
    assert_eq!(max[0]["id"], ep);
    assert_eq!(person_der_kopplung(&l.pool, gid).await, Some(ep));
    assert_eq!(v["person"]["id"], ep, "{v}");
    assert_eq!(etb_mit(&l, "als Kraft aufgenommen").await, 1);

    // Ein anderes Ziel im selben Aufruf gilt; die Kraft bleibt, wo sie ist.
    let staffel = common::einheit_bilden(&l.app, &l.admin, l.einsatz, "San-Trupp 3").await;
    let (s, v) = bestaetigen_roh(
        &l,
        gid,
        json!({"is_tracker": false, "admit": {}, "target": {"kind": "unit", "id": staffel}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        gespeichertes_ziel(&l.pool, gid).await,
        Some(json!({"kind": "unit", "id": staffel}))
    );
    assert_eq!(kraft_namens(&l, "Max M.").await["einheit_id"], l.einheit);
    assert_eq!(etb_mit(&l, "als Kraft aufgenommen").await, 1);
    assert_eq!(person_der_kopplung(&l.pool, gid).await, Some(ep));

    // Entlassen durch die Leitung: `admit` nimmt neu auf.
    let (s, v) = anfrage(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/personnel/{ep}/stand-down", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = bestaetigen_roh(&l, gid, json!({"is_tracker": false, "admit": {}})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let neu = kraft_namens(&l, "Max M.").await["id"].as_i64().unwrap();
    assert_ne!(neu, ep);
    assert_eq!(person_der_kopplung(&l.pool, gid).await, Some(neu));
    assert_eq!(etb_mit(&l, "als Kraft aufgenommen").await, 2);
}

/// Die Leitung hat die aufgenommene Kraft entlassen, der Dialog „Ändern“ schickt sie aber noch
/// als `person_id` mit: die Zuordnung endet, statt mit 422 „gehört nicht zu diesem Einsatz“
/// steckenzubleiben. Eine andere entlassene Kraft bleibt 422.
#[tokio::test]
async fn aendern_mit_entlassener_eigener_kraft_loest_die_zuordnung() {
    let l = lage().await;
    let (gid, _) = anmelden_mit_profil(&l, "Max M.", json!(["Sanitäter"])).await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "admit": {}})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ep = kraft_namens(&l, "Max M.").await["id"].as_i64().unwrap();
    let fremd = common::stammpersonal_disponieren(&l.app, &l.admin, l.einsatz, "Erika M.").await;
    for kraft in [ep, fremd] {
        let (s, v) = anfrage(
            &l.app,
            "POST",
            &format!("/api/incidents/{}/personnel/{kraft}/stand-down", l.einsatz),
            &l.admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
    }

    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "person_id": fremd})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(person_der_kopplung(&l.pool, gid).await, Some(ep));

    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "person_id": ep})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["person"].is_null(), "{v}");
    assert_eq!(person_der_kopplung(&l.pool, gid).await, None);
    assert_eq!(helfer_zustand(&l.pool, gid).await, "aktiv");
}

/// Fahrzeug als Ziel: die neue Kraft wird Besatzung des Fahrzeugs und kommt an dessen Einheit,
/// wie beim Disponieren mit Fahrzeug; ohne Einheit des Fahrzeugs nur Besatzung.
#[tokio::test]
async fn admit_mit_fahrzeug_als_ziel_setzt_auf_die_besatzung() {
    let l = lage().await;
    let (gid, _) = anmelden(&l, "vehicle", l.fahrzeug, "Max M.").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "admit": {}})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let kraft = kraft_namens(&l, "Max M.").await;
    assert_eq!(kraft["fahrzeug_id"], l.fahrzeug, "{kraft}");
    assert!(kraft["einheit_id"].is_null(), "{kraft}");

    let (s, v) = anfrage(
        &l.app,
        "PUT",
        &format!(
            "/api/incidents/{}/units/{}/vehicles/{}",
            l.einsatz, l.einheit, l.fahrzeug
        ),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let (gid, _) = anmelden(&l, "vehicle", l.fahrzeug, "Erika M.").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "admit": {}})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let kraft = kraft_namens(&l, "Erika M.").await;
    assert_eq!(kraft["fahrzeug_id"], l.fahrzeug, "{kraft}");
    assert_eq!(kraft["einheit_id"], l.einheit, "{kraft}");

    // Ein Stammsatz ebenso.
    let stamm = common::stammpersonal_anlegen(&l.app, &l.admin, "Paul P.").await;
    let (gid, _) = anmelden(&l, "vehicle", l.fahrzeug, "Paul").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": false, "personal_id": stamm})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let kraft = kraefte(&l, false)
        .await
        .into_iter()
        .find(|k| k["personal_id"] == stamm)
        .expect("Stammsatz disponiert");
    assert_eq!(kraft["fahrzeug_id"], l.fahrzeug, "{kraft}");
    assert_eq!(kraft["einheit_id"], l.einheit, "{kraft}");
}

/// Beschränkt ein Modul des Einsatzes auf System-Admins (Override, LFH-132).
async fn modul_nur_fuer_admins(l: &Lage, modul: &str) {
    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        &format!("/api/incidents/{}/module-overrides/{modul}", l.einsatz),
        &l.admin,
        Some(&json!({"sichtbar": true, "benoetigte_rolle": "admin"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// Aufnahme und Stammsatz schreiben in Personal und an den Platz: ohne Recht am Modul Personal,
/// Einheiten bzw. Fahrzeuge 403, und nichts ist geschrieben. Ohne Kraft genügt die Leitung.
#[tokio::test]
async fn aufnahme_braucht_die_zielmodule() {
    let l = lage().await;
    let leitung_id = benutzer_anlegen(&l.app, &l.admin, "leitung", "keine").await;
    rolle_setzen(&l.app, &l.admin, l.einsatz, leitung_id, "einsatzleitung").await;
    let leitung = login_cookie(&l.app, "leitung", "leitungpw1").await;
    let als_leitung = |gid: i64, body: Value| {
        let app = l.app.clone();
        let leitung = leitung.clone();
        let pfad = format!("/api/incidents/{}/helpers/{gid}/confirm", l.einsatz);
        async move { anfrage_json(&app, "POST", &pfad, &leitung, Some(&body)).await }
    };
    let stamm = common::stammpersonal_anlegen(&l.app, &l.admin, "Paul P.").await;
    let (an_einheit, _) = anmelden_mit_profil(&l, "Max M.", json!(["Sanitäter"])).await;
    let (am_fahrzeug, _) = anmelden(&l, "vehicle", l.fahrzeug, "Erika M.").await;
    let einheit = json!({"kind": "unit", "id": l.einheit});
    let fahrzeug = json!({"kind": "vehicle", "id": l.fahrzeug});

    modul_nur_fuer_admins(&l, "einheiten").await;
    for body in [
        json!({"is_tracker": false, "admit": {}, "expected_target": einheit}),
        json!({"is_tracker": false, "personal_id": stamm, "expected_target": einheit}),
    ] {
        let (s, v) = als_leitung(an_einheit, body.clone()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{body}: {v}");
    }
    modul_nur_fuer_admins(&l, "fahrzeuge").await;
    let (s, v) = als_leitung(
        am_fahrzeug,
        json!({"is_tracker": false, "admit": {}, "expected_target": fahrzeug}),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    // Ohne Ziel braucht es weder Einheiten noch Fahrzeuge: das 403 kommt vom Modul Personal.
    let (ohne_ziel, _) = anmelden_mit_profil(&l, "Olaf O.", json!([])).await;
    sqlx::query("UPDATE geraet_kopplung SET einheit_id = NULL WHERE id = ?")
        .bind(ohne_ziel)
        .execute(&l.pool)
        .await
        .unwrap();
    let (s, v) = als_leitung(ohne_ziel, json!({"is_tracker": false, "admit": {}})).await;
    assert_eq!(s, StatusCode::OK, "vor der Sperre: {v}");
    modul_nur_fuer_admins(&l, "personal").await;
    let (ohne_ziel, _) = anmelden_mit_profil(&l, "Jana J.", json!([])).await;
    sqlx::query("UPDATE geraet_kopplung SET einheit_id = NULL WHERE id = ?")
        .bind(ohne_ziel)
        .execute(&l.pool)
        .await
        .unwrap();
    let (s, v) = als_leitung(ohne_ziel, json!({"is_tracker": false, "admit": {}})).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(helfer_zustand(&l.pool, ohne_ziel).await, "unbestaetigt");
    assert_eq!(helfer_zustand(&l.pool, an_einheit).await, "unbestaetigt");
    assert_eq!(helfer_zustand(&l.pool, am_fahrzeug).await, "unbestaetigt");
    let namen: Vec<Value> = kraefte(&l, false)
        .await
        .into_iter()
        .map(|k| k["name"].clone())
        .collect();
    assert_eq!(
        namen,
        vec![json!("Olaf O.")],
        "nur die Kraft vor der Sperre"
    );

    // Ohne Kraft braucht die Bestätigung keines der Module.
    let (s, v) = als_leitung(
        an_einheit,
        json!({"is_tracker": false, "expected_target": einheit}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

// ---------- Unbestätigte Helfer (LLH-2193: GER-01, GER-02, GER-05, GER-09) ----------

/// Gerätekonto einer Helfer-Kopplung.
async fn geraetekonto(pool: &sqlx::SqlitePool, gid: i64) -> i64 {
    sqlx::query_scalar("SELECT benutzer_id FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// `GET /api/incidents/{id}/live` mit `cookie`; liefert Status und Body (der Body bleibt offen).
async fn live_anfrage(l: &Lage, cookie: &str) -> axum::response::Response {
    use axum::body::Body;
    use axum::http::{header, Request};
    use tower::ServiceExt;
    l.app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/incidents/{}/live", l.einsatz))
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
}

#[tokio::test]
async fn unbestaetigter_helfer_bekommt_keinen_live_strom() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let konto = geraetekonto(&l.pool, gid).await;

    let resp = live_anfrage(&l, &cookie).await;
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    let v: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(v["reason"], "not_confirmed", "{v}");
    assert_eq!(l.live.stroeme.offen(konto), 0, "kein Platz belegt");

    // Bestätigt: ein Strom und einer zum Neuverbinden, kein dritter.
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let erster = common::live_oeffnen(&l.app, &cookie, l.einsatz).await;
    let zweiter = common::live_oeffnen(&l.app, &cookie, l.einsatz).await;
    let dritter = live_anfrage(&l, &cookie).await;
    assert_eq!(dritter.status(), StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(l.live.stroeme.offen(konto), 2);
    drop((erster, zweiter));
}

#[tokio::test]
async fn abmelden_eines_unbestaetigten_helfers_schreibt_kein_etb() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "X“ – EL: räumen! „").await;
    let mut rx = l.live.abonniere(l.einsatz);

    let (s, v) = anfrage(&l.app, "POST", "/api/auth/logout", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    assert_eq!(
        ende_und_spur(&l.pool, gid, "abgemeldet").await,
        (true, 1),
        "die Kopplungsspur hält das Ende fest"
    );
    assert!(ereignisse(&mut rx, "etb").is_empty(), "kein ETB live");

    // Neues Einlösen mit der Sitzung eines unbestätigten Helfers ebenso.
    let (alt, cookie) = anmelden(&l, "unit", l.einheit, "Y").await;
    let a = redeem(
        &l.app,
        Some(&cookie),
        anmeldung(&l.code, "vehicle", l.fahrzeug),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    assert_eq!(ende_und_spur(&l.pool, alt, "abgemeldet").await, (true, 1));

    let etb = common::system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        !etb.iter().any(|t| t.contains("hat sich abgemeldet")),
        "{etb:?}"
    );
}

#[tokio::test]
async fn anzeigename_mit_steuer_oder_formatzeichen_ist_400() {
    let l = lage().await;
    for name in [
        "A\nB",
        "A\rB",
        "A\tB",
        "A\u{2028}B",
        "A\u{202E}B",
        "A\u{200B}B",
        "A\u{FEFF}B",
        "\u{3164}",
        "\u{2800}\u{2800}",
        "A\u{E0041}B",
    ] {
        let mut body = anmeldung(&l.code, "unit", l.einheit);
        body["display_name"] = json!(name);
        let a = redeem(&l.app, None, body).await;
        assert_eq!(a.status, StatusCode::BAD_REQUEST, "{name:?}: {}", a.body);
    }
    assert_eq!(helfer_kopplungen(&l.pool).await, 0);
    // Anführungszeichen und Apostroph bleiben erlaubt.
    let (_, _) = anmelden(&l, "unit", l.einheit, "Max „Maxi“ O'Neill").await;
}

#[tokio::test]
async fn helfer_strom_traegt_kein_einsatz_und_keine_mitglieder() {
    use lifeline_hub::live::LiveEvent;
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let helfer = common::live_oeffnen(&l.app, &cookie, l.einsatz).await;
    let leitung = common::live_oeffnen(&l.app, &l.admin, l.einsatz).await;
    l.live.publiziere_einsatz(l.einsatz, LiveEvent::Einsatz);
    l.live.publiziere_einsatz(l.einsatz, LiveEvent::Mitglieder);

    let gegenprobe = common::sse_anfang_lesen(leitung.into_body(), 300).await;
    assert!(gegenprobe.contains("event: einsatz"), "{gegenprobe}");
    assert!(gegenprobe.contains("event: mitglieder"), "{gegenprobe}");
    let gelesen = common::sse_anfang_lesen(helfer.into_body(), 300).await;
    assert!(!gelesen.contains("event: einsatz"), "{gelesen}");
    assert!(!gelesen.contains("event: mitglieder"), "{gelesen}");
}

#[tokio::test]
async fn pausieren_erst_ab_aktiv_und_nur_bei_aenderung() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let mut rx = l.live.abonniere(l.einsatz);

    let (s, v) = senden(&l, &cookie, json!({"paused": true})).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "unconfirmed", "{v}");
    let pausiert: bool =
        sqlx::query_scalar("SELECT pausiert_at IS NOT NULL FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert!(!pausiert);
    assert!(ereignisse(&mut rx, "helfer").is_empty());

    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let _ = ereignisse(&mut rx, "helfer");
    let (s, v) = senden(&l, &cookie, json!({"paused": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(ereignisse(&mut rx, "helfer").len(), 1, "Pause gemeldet");
    // Eine zweite Pause ändert nichts und meldet nichts, auch nach dem Fenster der Drossel (sonst
    // ginge die Meldung dort als Nachzügler unter und der Test sähe sie nicht).
    tokio::time::sleep(
        lifeline_hub::live::HELFER_MELDUNG_DROSSEL + std::time::Duration::from_millis(200),
    )
    .await;
    let (s, v) = senden(&l, &cookie, json!({"paused": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(ereignisse(&mut rx, "helfer").is_empty(), "zweite Pause");
}

#[tokio::test]
async fn hundert_zielwechsel_melden_der_leitung_einmal_sofort() {
    let l = lage().await;
    let (_gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let mut rx = l.live.abonniere(l.einsatz);
    for i in 0..100 {
        let ziel = if i % 2 == 0 {
            json!({"kind": "vehicle", "id": l.fahrzeug})
        } else {
            json!({"kind": "unit", "id": l.einheit})
        };
        let (s, v) = anfrage_json(
            &l.app,
            "PUT",
            "/api/devices/me",
            &cookie,
            Some(&json!({ "target": ziel })),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
    }
    // Der Rest kommt gebündelt als Nachzügler am Ende des Fensters (`live`, Unit-Test).
    assert_eq!(ereignisse(&mut rx, "helfer").len(), 1);
}

/// Body einer Sendung von Sichtungen (LLH-2444).
fn sichtungen_body(name: &str) -> Value {
    let jetzt = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    json!({
        "sent_at": jetzt,
        "triaged_by": name,
        "patients": [{
            "client_id": "p1", "number": "12345678", "number_kind": "pat",
            "triages": [{"client_id": "s1", "category": "sk2", "at": jetzt}],
        }],
    })
}

#[tokio::test]
async fn kopplung_sendet_sichtungen_erst_nach_bestaetigung() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        "/api/devices/me/triage",
        &cookie,
        Some(&sichtungen_body("Jemand anders")),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["reason"], "not_confirmed", "{v}");

    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        "/api/devices/me/triage",
        &cookie,
        Some(&sichtungen_body("Jemand anders")),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"][0]["result"], "new", "{v}");
    let name: Option<String> =
        sqlx::query_scalar("SELECT herkunft_name FROM person_sichtung WHERE einsatz_id = ?")
            .bind(l.einsatz)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert_eq!(name.as_deref(), Some("Max M."));
}

/// Rückkanal über die Kopplung (LLH-2451): erst nach der Bestätigung, dann der Stand der
/// eigenen Patienten.
#[tokio::test]
async fn kopplung_holt_den_stand_ihrer_sichtungen() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let p = "aaaaaaaa-0000-4000-8000-0000000000a1";
    let s1 = "bbbbbbbb-0000-4000-8000-0000000000a1";
    let stand = json!({"patients": [{"client_id": p, "triage_ids": [s1]}]});
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        "/api/devices/me/triage/state",
        &cookie,
        Some(&stand),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["reason"], "not_confirmed", "{v}");

    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let jetzt = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    let sendung = json!({
        "sent_at": jetzt,
        "patients": [{
            "client_id": p, "number": "777", "number_kind": "pat",
            "triages": [{"client_id": s1, "category": "sk3", "at": jetzt}],
        }],
    });
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        "/api/devices/me/triage",
        &cookie,
        Some(&sendung),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        "/api/devices/me/triage/state",
        &cookie,
        Some(&stand),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"][0]["category"], "sk3", "{v}");
    assert_eq!(v["patients"][0]["own"], true, "{v}");
}

#[tokio::test]
async fn vermittelte_kopplung_sendet_keine_sichtungen() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = bestaetigen(&l, gid, json!({"is_tracker": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ik: i64 = sqlx::query_scalar(
        "INSERT INTO instanz_kopplung (gegenueber_kennung, gegenueber_schluessel, \
         gegenueber_name, richtung, zustand, zuletzt_gesehen_at) \
         VALUES ('elw/1', 'k', 'ELW 1', 'wird_gemeldet', 'aktiv', datetime('now')) RETURNING id",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    sqlx::query("UPDATE geraet_kopplung SET vermittelt_an = ? WHERE id = ?")
        .bind(ik)
        .bind(gid)
        .execute(&l.pool)
        .await
        .unwrap();
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        "/api/devices/me/triage",
        &cookie,
        Some(&sichtungen_body("Max M.")),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "relayed_incident", "{v}");
    // Den Stand gibt es für eine vermittelte Kopplung nur aus einem Spiegel (LLH-2608); hier
    // ist der Einsatz ein eigener, also wie beim Senden 409.
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        "/api/devices/me/triage/state",
        &cookie,
        Some(&json!({"patients": []})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "relayed_incident", "{v}");
}

// ---------- Telefon nach dem Ende (LLH-2453) ----------

/// Meldet einen Helfer mit Telefon im Profil an; liefert die Kopplung.
async fn anmelden_mit_telefon(l: &Lage, name: &str, telefon: &str) -> i64 {
    let a = redeem(
        &l.app,
        None,
        json!({
            "code": l.code,
            "profile": {"name": name, "phone": telefon},
            "target": {"kind": "unit", "id": l.einheit},
        }),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE ansicht = 'helfer' ORDER BY id DESC LIMIT 1",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap()
}

async fn gespeichertes_telefon(pool: &sqlx::SqlitePool, gid: i64) -> Option<String> {
    sqlx::query_scalar("SELECT telefon FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// `phone` der Kopplung `gid` aus `GET /helpers` (fehlt das Feld: `Null`) und ihr Zustand.
async fn telefon_in_der_liste(l: &Lage, gid: i64) -> (Value, Value) {
    let (s, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/helpers", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let h = v["helpers"]
        .as_array()
        .unwrap()
        .iter()
        .find(|h| h["id"] == gid)
        .unwrap_or_else(|| panic!("Helfer {gid} fehlt: {v}"))
        .clone();
    (h["phone"].clone(), h["state"].clone())
}

/// Beendete Helfer liefern kein Telefon mehr, und die Spalte ist leer: nach Widerruf und
/// Ablehnung sofort (`geraet::repo::beenden`), nach dem Ablauf mit dem nächsten Takt (vorher
/// schon nicht mehr in der Liste) und mit dem Einsatzabschluss sofort.
#[tokio::test]
async fn beendete_helfer_liefern_kein_telefon() {
    use lifeline_hub::geraet::ablauf::AblaufFenster;
    let l = lage().await;
    let widerrufen = anmelden_mit_telefon(&l, "Anna", "0151 111").await;
    let abgelehnt = anmelden_mit_telefon(&l, "Berta", "0151 222").await;
    let abgelaufen = anmelden_mit_telefon(&l, "Carla", "0151 333").await;
    let offen = anmelden_mit_telefon(&l, "Dora", "0151 444").await;
    assert_eq!(
        telefon_in_der_liste(&l, offen).await,
        (json!("0151 444"), json!("unbestaetigt")),
        "ein wartender Helfer zeigt sein Telefon"
    );

    let (s, v) = leitung(&l, &format!("/{widerrufen}/revoke"), None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = leitung(&l, &format!("/{abgelehnt}/reject"), None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for gid in [widerrufen, abgelehnt] {
        assert_eq!(gespeichertes_telefon(&l.pool, gid).await, None, "{gid}");
        assert_eq!(telefon_in_der_liste(&l, gid).await.0, Value::Null, "{gid}");
    }

    sqlx::query(
        "UPDATE geraet_kopplung SET laeuft_ab_at = datetime('now', '-1 minute') WHERE id = ?",
    )
    .bind(abgelaufen)
    .execute(&l.pool)
    .await
    .unwrap();
    assert_eq!(
        telefon_in_der_liste(&l, abgelaufen).await,
        (Value::Null, json!("beendet")),
        "abgelaufen: schon vor dem Takt nicht mehr in der Liste"
    );
    let jetzt = chrono::Utc::now();
    let mut fenster = AblaufFenster::ab(jetzt - chrono::Duration::seconds(30));
    fenster.takt(&l.pool, &l.live, jetzt).await.unwrap();
    assert_eq!(gespeichertes_telefon(&l.pool, abgelaufen).await, None);
    assert_eq!(
        gespeichertes_telefon(&l.pool, offen).await.as_deref(),
        Some("0151 444"),
        "der Takt lässt offene Kopplungen stehen"
    );

    let (s, v) = anfrage(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/close", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        gespeichertes_telefon(&l.pool, offen).await,
        None,
        "der Abschluss leert es in derselben Transaktion"
    );
}
