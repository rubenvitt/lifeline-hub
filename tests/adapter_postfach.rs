//! Adapterart `postfach` (LLH-1195): Anlegen über die Verwaltung, „Beispielmail prüfen“.

use std::sync::Arc;

use axum::http::StatusCode;
use base64::Engine;
use lifeline_hub::adapter::art::Verzeichnis;
use lifeline_hub::adapter::geheimnis::{GeheimnisSchluessel, Geheimnisspeicher};
use lifeline_hub::adapter::postfach::art::{Abholer, PostfachArt};
use lifeline_hub::adapter::postfach::imap::{Abholung, Auftrag, PostfachFehler, PostfachZiel};
use lifeline_hub::adapter::Rahmen;
use serde_json::{json, Value};

use crate::common;
use common::{anfrage_json, login_cookie, setup_mit_state};

const LISTE: &str = "/api/admin/adapter";

/// Holt nie etwas: die Route liest die Mail selbst.
struct Leer;

impl Abholer for Leer {
    fn abholen<'a>(
        &'a self,
        _ziel: &'a PostfachZiel<'a>,
        _auftrag: Auftrag<'a>,
    ) -> futures::future::BoxFuture<'a, Result<Abholung, PostfachFehler>> {
        Box::pin(async { Ok(Abholung::default()) })
    }
}

fn einstellungen(profil: &str) -> Value {
    json!({
        "host": "imap.example.org",
        "benutzer": "alarm@wache.example",
        "absender": "@leitstelle.example",
        "profil": profil,
        "freitext_stichwort": "Stichwort; EST",
    })
}

async fn setup() -> (axum::Router, String) {
    let rahmen = Rahmen::new(
        Geheimnisspeicher::new(Some(GeheimnisSchluessel::generate())),
        Verzeichnis::new(vec![Arc::new(PostfachArt::new(Arc::new(Leer)))]),
    );
    let (app, _pool) = setup_mit_state(|s| s.adapter = rahmen).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    (app, admin)
}

async fn anlegen(app: &axum::Router, admin: &str, e: Value) -> (StatusCode, Value) {
    let body = json!({ "art": "postfach", "name": "Postfach Leitstelle", "einstellungen": e });
    anfrage_json(app, "POST", LISTE, admin, Some(&body)).await
}

const MAIL: &str = "From: ILS <alarm@leitstelle.example>\r\n\
                    Subject: Alarm\r\n\
                    Message-ID: <a1@leitstelle.example>\r\n\
                    \r\n\
                    Einsatznummer: 2026-5\r\n\
                    EST: B 2\r\n\
                    Ort: Musterstadt\r\n\
                    Sachverhalt: ÜBUNG – Starkregen Musterstadt\r\n";

#[test]
fn postfach_art_ist_im_verzeichnis() {
    let v = Verzeichnis::produktiv(
        Arc::new(lifeline_hub::drohne::Store::new()),
        Default::default(),
    );
    let art = v.find("postfach").expect("Art postfach");
    assert_eq!(art.bezeichnung(), "Postfach (IMAP)");
    assert_eq!(art.intervall_min_s(), 15);
    assert_eq!(art.intervall_vorschlag_s(), 30);
    assert!(art.is_alarm());
}

#[tokio::test]
async fn anlegen_und_beispielmail_pruefen() {
    let (app, admin) = setup().await;
    let (s, a) = anlegen(&app, &admin, einstellungen("freitext")).await;
    assert_eq!(s, StatusCode::CREATED, "{a}");
    assert_eq!(a["intervall_s"], 30);
    let id = a["id"].as_str().unwrap().to_string();
    let pfad = format!("{LISTE}/{id}/mail-test");

    let (s, r) = anfrage_json(&app, "POST", &pfad, &admin, Some(&json!({ "text": MAIL }))).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["sender"], "alarm@leitstelle.example");
    assert_eq!(r["sender_allowed"], true);
    assert_eq!(r["profile"], "freitext");
    assert_eq!(r["message_id"], "a1@leitstelle.example");
    assert_eq!(r["alarm"]["stichwort"], "B 2");
    assert_eq!(r["alarm"]["external_id"], "2026-5");
    assert_eq!(r["alarm"]["ort"]["gemeinde"], "Musterstadt");
    assert_eq!(r["alarm"]["kind"], "neu");

    // Als Datei (Base64), fremder Absender: gelesen, aber nicht freigegeben.
    let fremd = MAIL.replace("leitstelle.example>", "spam.example>");
    let b64 = base64::engine::general_purpose::STANDARD.encode(fremd);
    let (s, r) = anfrage_json(&app, "POST", &pfad, &admin, Some(&json!({ "base64": b64 }))).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["sender_allowed"], false);

    // Nichts gespeichert.
    let (_, liste) = anfrage_json(&app, "GET", LISTE, &admin, None).await;
    assert!(liste["adapter"][0].get("abgewiesen").is_none());

    let (s, _) = anfrage_json(&app, "POST", &pfad, &admin, Some(&json!({}))).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &pfad,
        &admin,
        Some(&json!({ "text": "x", "base64": "eA==" })),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn anhangprofil_ohne_anhang_erkennt_nichts() {
    let (app, admin) = setup().await;
    let (_, a) = anlegen(&app, &admin, einstellungen("fireboard")).await;
    let pfad = format!("{LISTE}/{}/mail-test", a["id"].as_str().unwrap());
    let (s, r) = anfrage_json(&app, "POST", &pfad, &admin, Some(&json!({ "text": MAIL }))).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert!(r.get("alarm").is_none());
    assert!(r.get("attachment").is_none());
}

#[tokio::test]
async fn einstellungen_werden_geprueft() {
    let (app, admin) = setup().await;
    let (s, _) = anlegen(&app, &admin, einstellungen("mau")).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let mut e = einstellungen("freitext");
    e["absender"] = json!("");
    let (s, _) = anlegen(&app, &admin, e).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn unbekannter_adapter_ist_404() {
    let (app, admin) = setup().await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("{LISTE}/gibts-nicht/mail-test"),
        &admin,
        Some(&json!({ "text": MAIL })),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}
