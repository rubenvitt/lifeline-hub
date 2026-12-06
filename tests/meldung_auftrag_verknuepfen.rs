//! Meldung ↔ Auftrag an beiden Enden (LLH-2411): der Auftrag nennt die Meldung, aus der er
//! stammt; eine Meldung lässt sich mit einem bestehenden Auftrag verknüpfen und, nur wenn sie
//! nachträglich verknüpft wurde, wieder lösen.
use axum::http::StatusCode;
use serde_json::Value;
use std::time::Duration;

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einsatz_anlegen, login_cookie, recv_until_tag, rolle_setzen, setup,
    setup_mit_pool_und_live,
};

fn meldung_body() -> String {
    serde_json::json!({
        "absender": "Florian Nord 1",
        "empfaenger": "ELW 1",
        "meldeweg": "funk",
        "inhalt": "Deich instabil",
        "ereigniszeit": "2026-06-12 09:00:00"
    })
    .to_string()
}

fn auftrag_body(text: &str) -> String {
    serde_json::json!({
        "auftrag_text": text,
        "empfaenger": [{ "empfaenger_typ": "funktion", "funktion_text": "S3" }]
    })
    .to_string()
}

async fn meldung_anlegen(app: &axum::Router, cookie: &str, e: i64) -> i64 {
    let (s, m) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{e}/reports"),
        cookie,
        Some(&meldung_body()),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{m}");
    m["id"].as_i64().unwrap()
}

async fn auftrag_anlegen(app: &axum::Router, cookie: &str, e: i64, text: &str) -> i64 {
    let (s, a) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{e}/tasks"),
        cookie,
        Some(&auftrag_body(text)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{a}");
    a["id"].as_i64().unwrap()
}

async fn auftrag_laden(app: &axum::Router, cookie: &str, e: i64, aid: i64) -> Value {
    let (s, a) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{e}/tasks/{aid}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{a}");
    a
}

async fn meldung_laden(app: &axum::Router, cookie: &str, e: i64, mid: i64) -> Value {
    let (s, m) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{e}/reports/{mid}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{m}");
    m
}

#[tokio::test]
async fn auftrag_nennt_die_meldung_aus_der_er_erteilt_wurde() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;
    let direkt = auftrag_anlegen(&app, &admin, e, "direkt").await;

    let (s, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/reports/{mid}/task"),
        &admin,
        Some(&auftrag_body("aus der Meldung")),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{m}");
    let aid = m["auftrag_id"].as_i64().unwrap();
    assert_eq!(
        m["is_auftrag_verknuepft"], false,
        "erteilt, nicht verknüpft"
    );

    let a = auftrag_laden(&app, &admin, e, aid).await;
    assert_eq!(a["meldung_id"], mid);
    assert_eq!(a["meldung_lfd_nr"], 1);

    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/tasks"),
        &admin,
        None,
    )
    .await;
    let liste = liste.as_array().unwrap();
    let aus_liste = liste.iter().find(|x| x["id"] == aid).unwrap();
    assert_eq!(
        aus_liste["meldung_id"], mid,
        "die Liste trägt die Herkunft auch"
    );
    let ohne = liste.iter().find(|x| x["id"] == direkt).unwrap();
    assert!(
        ohne.get("meldung_id").is_none(),
        "ein direkt angelegter Auftrag hat keine Meldung: {ohne}"
    );

    let m = meldung_laden(&app, &admin, e, mid).await;
    assert_eq!(m["is_auftrag_verknuepft"], false);
}

fn verknuepfung(aid: i64) -> String {
    serde_json::json!({ "task_id": aid }).to_string()
}

async fn verknuepfen(
    app: &axum::Router,
    cookie: &str,
    e: i64,
    mid: i64,
    aid: i64,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{e}/reports/{mid}/task"),
        cookie,
        Some(&verknuepfung(aid)),
    )
    .await
}

async fn loesen(app: &axum::Router, cookie: &str, e: i64, mid: i64) -> (StatusCode, Value) {
    anfrage(
        app,
        "DELETE",
        &format!("/api/incidents/{e}/reports/{mid}/task"),
        cookie,
        None,
    )
    .await
}

async fn erteilen(app: &axum::Router, cookie: &str, e: i64, mid: i64, text: &str) -> i64 {
    let (s, m) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{e}/reports/{mid}/task"),
        cookie,
        Some(&auftrag_body(text)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{m}");
    m["auftrag_id"].as_i64().unwrap()
}

async fn aufheben(app: &axum::Router, cookie: &str, e: i64, aid: i64) {
    let (s, v) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{e}/tasks/{aid}/void"),
        cookie,
        Some(&serde_json::json!({ "grund": "Lage erledigt" }).to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

#[tokio::test]
async fn verknuepfen_setzt_den_auftrag_und_der_auftrag_nennt_die_meldung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;
    let aid = auftrag_anlegen(&app, &admin, e, "per Funk erteilt").await;
    let status_vorher = meldung_laden(&app, &admin, e, mid).await["status"].clone();

    let (s, m) = verknuepfen(&app, &admin, e, mid, aid).await;
    assert_eq!(s, StatusCode::OK, "{m}");
    assert_eq!(m["auftrag_id"], aid);
    assert_eq!(m["is_auftrag_verknuepft"], true);
    assert_eq!(
        m["status"], status_vorher,
        "ein Verweis ist keine Bearbeitung"
    );

    let a = auftrag_laden(&app, &admin, e, aid).await;
    assert_eq!(a["meldung_id"], mid);
}

#[tokio::test]
async fn verknuepfen_einer_meldung_mit_geltendem_auftrag_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;
    let erteilt = erteilen(&app, &admin, e, mid, "erteilt").await;
    let anderer = auftrag_anlegen(&app, &admin, e, "anderer").await;

    let (s, v) = verknuepfen(&app, &admin, e, mid, anderer).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert!(
        v.to_string().contains("erteilt"),
        "der Grund nennt die Erteilung: {v}"
    );
    assert_eq!(
        meldung_laden(&app, &admin, e, mid).await["auftrag_id"],
        erteilt
    );
}

/// Review LLH-2411 (I2): ist die Meldung schon nachträglich verknüpft, nennt der 409 die
/// Verknüpfung mit ihrem Auftrag, nicht eine Erteilung, die es nie gab.
#[tokio::test]
async fn verknuepfen_einer_schon_verknuepften_meldung_nennt_den_auftrag() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;
    let erster = auftrag_anlegen(&app, &admin, e, "erster").await;
    let zweiter = auftrag_anlegen(&app, &admin, e, "zweiter").await;
    let lfd = auftrag_laden(&app, &admin, e, erster).await["lfd_nr"].clone();

    let (s, v) = verknuepfen(&app, &admin, e, mid, erster).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = verknuepfen(&app, &admin, e, mid, zweiter).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    let grund = v.to_string();
    assert!(
        grund.contains(&format!("schon mit Auftrag #{lfd} verknüpft")),
        "der Grund nennt den verknüpften Auftrag: {grund}"
    );
    assert!(
        !grund.contains("erteilt"),
        "keine Erteilung behaupten: {grund}"
    );
}

#[tokio::test]
async fn verknuepfen_eines_auftrags_mit_meldung_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let erste = meldung_anlegen(&app, &admin, e).await;
    let zweite = meldung_anlegen(&app, &admin, e).await;
    let aid = auftrag_anlegen(&app, &admin, e, "einer").await;

    let (s, v) = verknuepfen(&app, &admin, e, erste, aid).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = verknuepfen(&app, &admin, e, zweite, aid).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert!(
        v.to_string().contains("Meldung #1"),
        "der Grund nennt die Meldung: {v}"
    );
    let m = meldung_laden(&app, &admin, e, zweite).await;
    assert!(m.get("auftrag_id").is_none_or(Value::is_null), "{m}");
    assert_eq!(
        auftrag_laden(&app, &admin, e, aid).await["meldung_id"],
        erste
    );
}

#[tokio::test]
async fn verknuepfen_eines_aufgehobenen_auftrags_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;
    let aid = auftrag_anlegen(&app, &admin, e, "aufgehoben").await;
    aufheben(&app, &admin, e, aid).await;

    let (s, v) = verknuepfen(&app, &admin, e, mid, aid).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
}

#[tokio::test]
async fn verknuepfen_mit_auftrag_aus_fremdem_einsatz_ist_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let fremd = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;
    let aid = auftrag_anlegen(&app, &admin, fremd, "fremd").await;

    let (s, v) = verknuepfen(&app, &admin, e, mid, aid).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
    let m = meldung_laden(&app, &admin, e, mid).await;
    assert!(m.get("auftrag_id").is_none_or(Value::is_null), "{m}");
}

#[tokio::test]
async fn verknuepfen_mit_meldung_aus_fremdem_einsatz_ist_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let fremd = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, fremd).await;
    let aid = auftrag_anlegen(&app, &admin, e, "eigener").await;

    let (s, v) = verknuepfen(&app, &admin, e, mid, aid).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
    let (s, v) = loesen(&app, &admin, e, mid).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
}

#[tokio::test]
async fn verknuepfen_ohne_freigabe_der_auftraege_ist_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let id = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, e, id, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let mid = meldung_anlegen(&app, &frieda, e).await;
    let aid = auftrag_anlegen(&app, &admin, e, "nur für Admins").await;
    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{e}/module-overrides/auftraege"),
        &admin,
        Some(r#"{"sichtbar":true,"benoetigte_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, v) = verknuepfen(&app, &frieda, e, mid, aid).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    let (s, v) = loesen(&app, &frieda, e, mid).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
}

#[tokio::test]
async fn loesen_einer_verknuepften_meldung_raeumt_den_verweis_und_der_auftrag_bleibt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;
    let aid = auftrag_anlegen(&app, &admin, e, "verknüpft").await;
    let (s, v) = verknuepfen(&app, &admin, e, mid, aid).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, m) = loesen(&app, &admin, e, mid).await;
    assert_eq!(s, StatusCode::OK, "{m}");
    assert!(m.get("auftrag_id").is_none_or(Value::is_null), "{m}");
    assert_eq!(m["is_auftrag_verknuepft"], false);
    let a = auftrag_laden(&app, &admin, e, aid).await;
    assert!(a.get("meldung_id").is_none(), "{a}");

    // Rückgängig ist ein erneutes Verknüpfen.
    let (s, v) = verknuepfen(&app, &admin, e, mid, aid).await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

#[tokio::test]
async fn loesen_eines_erteilten_auftrags_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;
    let aid = erteilen(&app, &admin, e, mid, "erteilt").await;

    let (s, v) = loesen(&app, &admin, e, mid).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(meldung_laden(&app, &admin, e, mid).await["auftrag_id"], aid);
}

#[tokio::test]
async fn loesen_ohne_auftrag_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;

    let (s, v) = loesen(&app, &admin, e, mid).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
}

#[tokio::test]
async fn verknuepfen_nach_aufgehobenem_erteiltem_auftrag_gelingt_und_der_alte_verliert_die_meldung()
{
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;
    let alt = erteilen(&app, &admin, e, mid, "alt").await;
    aufheben(&app, &admin, e, alt).await;
    let neu = auftrag_anlegen(&app, &admin, e, "neu").await;

    let (s, m) = verknuepfen(&app, &admin, e, mid, neu).await;
    assert_eq!(s, StatusCode::OK, "{m}");
    assert_eq!(m["auftrag_id"], neu);
    assert_eq!(m["is_auftrag_aufgehoben"], false);
    let a = auftrag_laden(&app, &admin, e, alt).await;
    assert!(
        a.get("meldung_id").is_none(),
        "der aufgehobene verliert die Meldung (wie LLH-1177): {a}"
    );
}

#[tokio::test]
async fn erteilen_nach_aufgehobenem_verknuepftem_auftrag_gilt_als_erteilt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;
    let verknuepft = auftrag_anlegen(&app, &admin, e, "verknüpft").await;
    let (s, v) = verknuepfen(&app, &admin, e, mid, verknuepft).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    aufheben(&app, &admin, e, verknuepft).await;

    let neu = erteilen(&app, &admin, e, mid, "neu erteilt").await;
    let m = meldung_laden(&app, &admin, e, mid).await;
    assert_eq!(m["auftrag_id"], neu);
    assert_eq!(m["is_auftrag_verknuepft"], false);
    let (s, v) = loesen(&app, &admin, e, mid).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
}

#[tokio::test]
async fn verknuepfen_und_loesen_melden_auftrag_und_meldung_live() {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mid = meldung_anlegen(&app, &admin, e).await;
    let aid = auftrag_anlegen(&app, &admin, e, "live").await;

    let mut rx = live.abonniere(e);
    let (s, v) = verknuepfen(&app, &admin, e, mid, aid).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    recv_until_tag(&mut rx, "auftrag", Duration::from_secs(1)).await;
    let mut rx = live.abonniere(e);
    let (s, v) = loesen(&app, &admin, e, mid).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    recv_until_tag(&mut rx, "meldung", Duration::from_secs(1)).await;
}
