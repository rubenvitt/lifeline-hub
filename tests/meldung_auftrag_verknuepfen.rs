//! Meldung ↔ Auftrag an beiden Enden (LLH-2411): der Auftrag nennt die Meldung, aus der er
//! stammt; eine Meldung lässt sich mit einem bestehenden Auftrag verknüpfen und, nur wenn sie
//! nachträglich verknüpft wurde, wieder lösen.
use axum::http::StatusCode;
use serde_json::Value;

use crate::common;
use common::{anfrage, einsatz_anlegen, login_cookie, setup};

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
    assert_eq!(m["is_auftrag_verknuepft"], false, "erteilt, nicht verknüpft");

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
    assert_eq!(aus_liste["meldung_id"], mid, "die Liste trägt die Herkunft auch");
    let ohne = liste.iter().find(|x| x["id"] == direkt).unwrap();
    assert!(
        ohne.get("meldung_id").is_none(),
        "ein direkt angelegter Auftrag hat keine Meldung: {ohne}"
    );

    let m = meldung_laden(&app, &admin, e, mid).await;
    assert_eq!(m["is_auftrag_verknuepft"], false);
}
