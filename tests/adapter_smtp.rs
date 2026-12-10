//! Adapterart `smtp` (LLH-2093): Einstellungen, eine Anbindung je Org, Verbindungsprüfung.

use axum::http::StatusCode;
use lifeline_hub::adapter::art::Verzeichnis;
use lifeline_hub::adapter::smtp::SmtpFehler;
use serde_json::{json, Value};

use crate::adapter_testart;
use crate::common;
use common::{anfrage_json, login_cookie, setup_mit_state};

const LISTE: &str = "/api/admin/adapter";

fn einstellungen() -> Value {
    json!({
        "host": "mail.example.org",
        "port": 587,
        "verschluesselung": "starttls",
        "benutzer": "versand",
        "absender": "einsatz@example.org",
        "absender_name": "Lifeline Hub"
    })
}

async fn setup() -> (
    axum::Router,
    String,
    std::sync::Arc<adapter_testart::SmtpSkript>,
) {
    let (rahmen, pruefer) = adapter_testart::rahmen_smtp();
    let (app, _pool) = setup_mit_state(|s| s.adapter = rahmen).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    (app, admin, pruefer)
}

async fn anlegen(app: &axum::Router, admin: &str, e: Value) -> (StatusCode, Value) {
    let body = json!({ "art": "smtp", "name": "Ausgang", "einstellungen": e });
    anfrage_json(app, "POST", LISTE, admin, Some(&body)).await
}

#[test]
fn smtp_art_ist_im_verzeichnis() {
    let v = Verzeichnis::produktiv(
        std::sync::Arc::new(lifeline_hub::drohne::Store::new()),
        Default::default(),
    );
    let art = v.find("smtp").expect("Art smtp");
    assert_eq!(art.bezeichnung(), "E-Mail (SMTP)");
    assert_eq!(art.intervall_min_s(), 900);
    assert_eq!(art.intervall_vorschlag_s(), 3600);
    assert_eq!(art.plaetze()[0].name, "passwort");
    assert!(!art.plaetze()[0].pflicht);
}

#[tokio::test]
async fn anlegen_mit_gueltigen_einstellungen_ist_201() {
    let (app, admin, _) = setup().await;
    let (s, a) = anlegen(&app, &admin, einstellungen()).await;
    assert_eq!(s, StatusCode::CREATED, "{a}");
    assert_eq!(a["intervall_s"], 3600);
}

#[tokio::test]
async fn einstellungen_ohne_absender_sind_400() {
    let (app, admin, _) = setup().await;
    let mut e = einstellungen();
    e.as_object_mut().unwrap().remove("absender");
    let (s, _) = anlegen(&app, &admin, e).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let mut e = einstellungen();
    e["absender"] = json!("keine adresse");
    let (s, _) = anlegen(&app, &admin, e).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn verschluesselung_klartext_ist_400() {
    let (app, admin, _) = setup().await;
    let mut e = einstellungen();
    e["verschluesselung"] = json!("klartext");
    let (s, _) = anlegen(&app, &admin, e).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn port_ausserhalb_des_bereichs_ist_400() {
    let (app, admin, _) = setup().await;
    for port in [0, 70000, -1] {
        let mut e = einstellungen();
        e["port"] = json!(port);
        let (s, _) = anlegen(&app, &admin, e).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "Port {port}");
    }
}

#[tokio::test]
async fn zweite_smtp_anbindung_ist_422() {
    let (app, admin, _) = setup().await;
    let (s, a) = anlegen(&app, &admin, einstellungen()).await;
    assert_eq!(s, StatusCode::CREATED, "{a}");
    let (s, _) = anlegen(&app, &admin, einstellungen()).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);

    // Auch eine angehaltene Anbindung zählt.
    let id = a["id"].as_str().unwrap();
    let (s, _) = anfrage_json(&app, "POST", &format!("{LISTE}/{id}/pause"), &admin, None).await;
    assert!(s.is_success(), "{s}");
    let (s, _) = anlegen(&app, &admin, einstellungen()).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn probe_meldet_anmeldefehler_als_abgelehnt() {
    let (app, admin, pruefer) = setup().await;
    let (_, a) = anlegen(&app, &admin, einstellungen()).await;
    let id = a["id"].as_str().unwrap();
    let pfad = format!("{LISTE}/{id}/check");

    let (_, e) = anfrage_json(&app, "POST", &pfad, &admin, None).await;
    assert_eq!(e["erfolg"], true, "{e}");
    assert_eq!(e["anzahl"], 0);

    pruefer
        .skript
        .lock()
        .unwrap()
        .push_back(Err(SmtpFehler::Anmeldung));
    let (_, e) = anfrage_json(&app, "POST", &pfad, &admin, None).await;
    assert_eq!(e["erfolg"], false);
    assert_eq!(e["fehler_art"], "abgelehnt");

    pruefer
        .skript
        .lock()
        .unwrap()
        .push_back(Err(SmtpFehler::Abgelehnt(554)));
    let (_, e) = anfrage_json(&app, "POST", &pfad, &admin, None).await;
    assert_eq!(e["fehler_art"], "status");
    assert_eq!(e["status"], 554);
}

// LLH-2126: Eine Versand-Anbindung meldet ihren Zweck und prüft im festen Takt der Art.

#[tokio::test]
async fn arten_liste_meldet_zweck_versand() {
    let (app, admin, _) = setup().await;
    let (s, liste) = anfrage_json(&app, "GET", LISTE, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    assert_eq!(liste["arten"][0]["code"], "smtp");
    assert_eq!(liste["arten"][0]["zweck"], "versand");
}

#[tokio::test]
async fn anlegen_mit_abweichendem_intervall_ist_400() {
    let (app, admin, _) = setup().await;
    let body = json!({
        "art": "smtp", "name": "Ausgang", "einstellungen": einstellungen(), "intervall_s": 900
    });
    let (s, b) = anfrage_json(&app, "POST", LISTE, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{b}");
    assert!(b.to_string().contains("fest"), "{b}");
}

#[tokio::test]
async fn aendern_mit_abweichendem_intervall_ist_400() {
    let (app, admin, _) = setup().await;
    let (_, a) = anlegen(&app, &admin, einstellungen()).await;
    let pfad = format!("{LISTE}/{}", a["id"].as_str().unwrap());
    let (s, b) = anfrage_json(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(&json!({ "intervall_s": 7200 })),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{b}");
    assert!(b.to_string().contains("fest"), "{b}");
}

#[tokio::test]
async fn aendern_mit_vorschlag_intervall_ist_200() {
    let (app, admin, _) = setup().await;
    let (_, a) = anlegen(&app, &admin, einstellungen()).await;
    let pfad = format!("{LISTE}/{}", a["id"].as_str().unwrap());
    let (s, b) = anfrage_json(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(&json!({ "intervall_s": 3600 })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{b}");
    assert_eq!(b["intervall_s"], 3600);
}

#[tokio::test]
async fn aendern_ohne_intervall_laesst_altwert_stehen() {
    let (rahmen, _) = adapter_testart::rahmen_smtp();
    let (app, pool) = setup_mit_state(|s| s.adapter = rahmen).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, a) = anlegen(&app, &admin, einstellungen()).await;
    let id = a["id"].as_str().unwrap().to_string();
    sqlx::query("UPDATE adapter SET intervall_s = 900 WHERE id = ?")
        .bind(&id)
        .execute(&pool)
        .await
        .unwrap();
    let pfad = format!("{LISTE}/{id}");
    let (s, b) = anfrage_json(
        &app,
        "PATCH",
        &pfad,
        &admin,
        Some(&json!({ "name": "Mail" })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{b}");
    assert_eq!(b["name"], "Mail");
    assert_eq!(b["intervall_s"], 900);
}

/// Ein abgeschlossener Versand im Ausgang, wie der Lauf ihn hinterlässt (LLH-2160).
async fn versand(
    pool: &sqlx::SqlitePool,
    org_id: i64,
    zustand: &str,
    fehler: Option<&str>,
    at: &str,
) {
    let benutzer: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE org_id = ? LIMIT 1")
        .bind(org_id)
        .fetch_one(pool)
        .await
        .unwrap();
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (?, 'Hochwasser') RETURNING id",
    )
    .bind(org_id)
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO ausgang (id, org_id, einsatz_id, client_id, quelle_art, quelle_id, kanal, \
             stelle_bezeichnung, adresse, betreff, inhalt, zustand, versuche, fehler_art, \
             erstellt_von_id, erstellt_at, letzter_versuch_at) \
         VALUES (?, ?, ?, ?, 'lagebericht', 1, 'email', 'ILS Nord', 'lage@ils.example', \
             'Lagebericht Nr. 1', 'Text', ?, 1, ?, ?, ?, ?)",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(org_id)
    .bind(einsatz)
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(zustand)
    .bind(fehler)
    .bind(benutzer)
    .bind(at)
    .bind(at)
    .execute(pool)
    .await
    .unwrap();
}

#[tokio::test]
async fn zeigt_die_letzte_uebergabe_ohne_empfaenger_und_inhalt() {
    let (rahmen, _) = adapter_testart::rahmen_smtp();
    let (app, pool) = setup_mit_state(|s| s.adapter = rahmen).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, a) = anlegen(&app, &admin, einstellungen()).await;
    let pfad = format!("{LISTE}/{}", a["id"].as_str().unwrap());
    // Ohne Versand fehlt das Feld; die Ansicht schreibt „noch keine“.
    assert!(a.get("letzte_uebergabe").is_none(), "{a}");

    let org_id: i64 =
        sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(&pool)
            .await
            .unwrap();
    versand(&pool, org_id, "uebergeben", None, "2026-12-10 09:00:00").await;
    versand(
        &pool,
        org_id,
        "fehlgeschlagen",
        Some("abgelehnt"),
        "2026-12-10 10:00:00",
    )
    .await;
    // Ein jüngerer Versand einer anderen Org zählt nicht.
    let (fremd, _) =
        common::fremde_org_anlegen(&pool, "Fremde Orga", "fremd", "fremdpw123", "keine").await;
    versand(&pool, fremd, "uebergeben", None, "2026-12-10 11:00:00").await;

    let (s, b) = anfrage_json(&app, "GET", &pfad, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{b}");
    assert_eq!(
        b["letzte_uebergabe"],
        json!({
            "at": "2026-12-10 10:00:00",
            "channel": "email",
            "state": "fehlgeschlagen",
            "error": "abgelehnt"
        })
    );
    let text = b.to_string();
    for geheim in ["lage@ils.example", "Lagebericht Nr. 1", "ILS Nord"] {
        assert!(!text.contains(geheim), "{geheim} in {text}");
    }
    let (_, liste) = anfrage_json(&app, "GET", LISTE, &admin, None).await;
    assert_eq!(
        liste["adapter"][0]["letzte_uebergabe"]["state"],
        "fehlgeschlagen"
    );
}
