//! Fassungen der Fernmeldepläne (LLH-2604, ADR-0183): Ausgeben friert das Netz ein, eine Fassung
//! ändert sich nie, Nummer fortlaufend je Einsatz (409 bei Überholen), Ausschnitt nur als Kennung,
//! ETB-Eintrag je Ausgabe, Lesen als Ganzes am Fernmeldewesen, Ausgeben nur mit Lesen in jeder
//! sichtbaren Quelle, Schwärzung leert Inhalt und Zeilen.

use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::common;
use common::*;

fn pfad(einsatz: i64) -> String {
    format!("/api/incidents/{einsatz}/staff/comms-editions")
}

async fn ausgeben(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    body: Value,
) -> (StatusCode, Value) {
    anfrage(app, "POST", &pfad(einsatz), cookie, Some(&body.to_string())).await
}

async fn admin_und_einsatz() -> (axum::Router, sqlx::SqlitePool, String, i64) {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    (app, pool, admin, einsatz)
}

/// Ein Mitglied mit einer eigenen Rolle aus genau `rechte` (ohne Lesen der übrigen Module).
async fn mitglied_mit(
    app: &axum::Router,
    admin: &str,
    einsatz: i64,
    name: &str,
    rechte: &[&str],
) -> String {
    let (s, rolle) = anfrage_json(
        app,
        "POST",
        "/api/incident-roles",
        admin,
        Some(&json!({"name": format!("Rolle {name}"), "permissions": rechte})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{rolle}");
    let id = benutzer_anlegen(app, admin, name, "keine").await;
    let (s, j) = anfrage_json(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/members/{id}"),
        admin,
        Some(&json!({"rolle_id": rolle["id"]})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    login_cookie(app, name, &format!("{name}pw1")).await
}

fn namen(liste: &Value) -> Vec<String> {
    liste
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["name"].as_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn ausgegebene_fassung_aendert_sich_nie_und_schreibt_ins_etb() {
    let (app, _pool, admin, einsatz) = admin_und_einsatz().await;
    einheit_bilden(&app, &admin, einsatz, "Logistiktrupp").await;
    let etb_vorher = system_etb_anzahl(&app, &admin, einsatz).await;

    let (s, f) = ausgeben(
        &app,
        &admin,
        einsatz,
        json!({"nummer": 1, "plaene": ["kommunikationsplan", "funkplan"], "luecken": 7,
               "gueltig_ab": "2026-12-14T14:45"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{f}");
    assert_eq!(f["nummer"], 1);
    assert_eq!(f["plaene"], json!(["kommunikationsplan", "funkplan"]));
    assert_eq!(f["gueltig_ab"], "2026-12-14 14:45:00");
    assert_eq!(f["luecken"], 7);
    assert!(f.get("ausschnitt").is_none(), "Gesamt: {f}");
    assert_eq!(namen(&f["daten"]["einheiten"]), ["Logistiktrupp"]);
    assert_eq!(f["daten"]["version"], 1);
    assert!(
        f["daten"]["mitglieder"][0]["benutzername"] == "",
        "ohne Benutzernamen: {f}"
    );

    let inhalte = system_etb_inhalte(&app, &admin, einsatz).await;
    assert_eq!(inhalte.len(), etb_vorher + 1);
    let eintrag = inhalte
        .iter()
        .find(|t| t.starts_with("Fernmeldewesen: Fassung 1 ausgegeben"))
        .unwrap_or_else(|| panic!("ETB: {inhalte:?}"));
    assert!(
        eintrag.contains("(Kommunikationsplan, Funkplan), Ausschnitt Gesamt"),
        "{eintrag}"
    );
    assert!(eintrag.ends_with("7 Lücken offen."), "{eintrag}");

    // Später angelegt: steht im Live-Stand, nie in Fassung 1.
    einheit_bilden(&app, &admin, einsatz, "Erkundungstrupp").await;
    let (s, f1) = anfrage(&app, "GET", &format!("{}/1", pfad(einsatz)), &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{f1}");
    assert_eq!(namen(&f1["daten"]["einheiten"]), ["Logistiktrupp"]);

    let (s, liste) = anfrage(&app, "GET", &pfad(einsatz), &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    assert_eq!(liste.as_array().unwrap().len(), 1);
    assert!(liste[0].get("daten").is_none(), "Liste ohne daten: {liste}");

    for methode in ["PATCH", "DELETE", "PUT"] {
        let (s, _) = anfrage(
            &app,
            methode,
            &format!("{}/1", pfad(einsatz)),
            &admin,
            Some("{}"),
        )
        .await;
        assert_eq!(s, StatusCode::METHOD_NOT_ALLOWED, "{methode}");
    }
    let (s, _) = anfrage(&app, "GET", &format!("{}/2", pfad(einsatz)), &admin, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn nummer_zaehlt_je_einsatz_und_ueberholen_ist_409() {
    let (app, _pool, admin, einsatz) = admin_und_einsatz().await;
    let body = |n: i64| json!({"nummer": n, "plaene": ["funkplan"], "luecken": 0});
    let (s, _) = ausgeben(&app, &admin, einsatz, body(2)).await;
    assert_eq!(s, StatusCode::CONFLICT, "erst Fassung 1");
    let (s, _) = ausgeben(&app, &admin, einsatz, body(1)).await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, j) = ausgeben(&app, &admin, einsatz, body(1)).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    let (s, f) = ausgeben(
        &app,
        &admin,
        einsatz,
        json!({"nummer": 2, "plaene": ["skizze"], "luecken": 0, "seit_nummer": 1,
               "aenderungen": ["+ Logistiktrupp · Rufname Musterstadt 93-1"]}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{f}");
    assert_eq!(f["seit_nummer"], 1);
    assert_eq!(
        f["aenderungen"],
        json!(["+ Logistiktrupp · Rufname Musterstadt 93-1"])
    );
    let inhalte = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        inhalte.iter().any(|t| t
            .contains("Fassung 2 ausgegeben (Fernmeldeskizze), Ausschnitt Gesamt, gültig ab")
            && t.contains("Seit Fassung 1: + Logistiktrupp · Rufname Musterstadt 93-1.")),
        "{inhalte:?}"
    );

    // Ein anderer Einsatz zählt eigen.
    let zweiter = einsatz_anlegen(&app, &admin).await;
    let (s, _) = ausgeben(&app, &admin, zweiter, body(1)).await;
    assert_eq!(s, StatusCode::CREATED);
}

#[tokio::test]
async fn ausschnitt_ist_ein_abschnitt_des_einsatzes() {
    let (app, _pool, admin, einsatz) = admin_und_einsatz().await;
    let (s, a) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/sectors"),
        &admin,
        Some(r#"{"name":"Sanitätsdienst","kurzbezeichnung":"EA 1"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{a}");
    let ab = a["id"].as_i64().unwrap();

    let (s, j) = ausgeben(
        &app,
        &admin,
        einsatz,
        json!({"nummer": 1, "plaene": ["funkplan"], "luecken": 0, "ausschnitt": "ab-999999"}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{j}");
    let (s, j) = ausgeben(
        &app,
        &admin,
        einsatz,
        json!({"nummer": 1, "plaene": ["funkplan"], "luecken": 0, "ausschnitt": "eh-1"}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{j}");

    let (s, f) = ausgeben(
        &app,
        &admin,
        einsatz,
        json!({"nummer": 1, "plaene": ["funkplan"], "luecken": 0, "ausschnitt": format!("ab-{ab}")}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{f}");
    assert_eq!(f["ausschnitt"], format!("ab-{ab}"));
    assert_eq!(f["ausschnitt_name"], "EA 1 Sanitätsdienst");
    // Eingefroren wird trotzdem der ganze Einsatz.
    assert_eq!(f["daten"]["abschnitte"].as_array().unwrap().len(), 1);
    let inhalte = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        inhalte
            .iter()
            .any(|t| t.contains("Ausschnitt EA 1 Sanitätsdienst")),
        "{inhalte:?}"
    );
}

#[tokio::test]
async fn ausgeben_braucht_lesen_in_jeder_quelle_lesen_braucht_nur_das_fernmeldewesen() {
    let (app, _pool, admin, einsatz) = admin_und_einsatz().await;
    einheit_bilden(&app, &admin, einsatz, "Logistiktrupp").await;

    let schreiber = mitglied_mit(
        &app,
        &admin,
        einsatz,
        "sechs",
        &["module:fernmeldewesen:read", "module:fernmeldewesen:write"],
    )
    .await;
    let (s, j) = ausgeben(
        &app,
        &schreiber,
        einsatz,
        json!({"nummer": 1, "plaene": ["funkplan"], "luecken": 0}),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{j}");
    assert!(
        j.to_string()
            .contains("Ausgeben braucht Lesen in Abschnitte, Einheiten, Fahrzeuge."),
        "{j}"
    );

    let (s, _) = ausgeben(
        &app,
        &admin,
        einsatz,
        json!({"nummer": 1, "plaene": ["funkplan"], "luecken": 0}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);

    // Wer nur das Fernmeldewesen liest, liest die Fassung als Ganzes, auch die Einheiten.
    let leser = mitglied_mit(
        &app,
        &admin,
        einsatz,
        "leser",
        &["module:fernmeldewesen:read"],
    )
    .await;
    let (s, j) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &leser,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "live keine Einheiten: {j}");
    let (s, f) = anfrage(&app, "GET", &format!("{}/1", pfad(einsatz)), &leser, None).await;
    assert_eq!(s, StatusCode::OK, "{f}");
    assert_eq!(namen(&f["daten"]["einheiten"]), ["Logistiktrupp"]);
    let (s, _) = ausgeben(
        &app,
        &leser,
        einsatz,
        json!({"nummer": 2, "plaene": ["funkplan"], "luecken": 0}),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Lesen ist kein Ausgeben");

    // Ohne Fernmeldewesen keine Fassung.
    let fremd = mitglied_mit(&app, &admin, einsatz, "fremd", &["module:einheiten:read"]).await;
    let (s, _) = anfrage(&app, "GET", &pfad(einsatz), &fremd, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn schwaerzung_leert_inhalt_und_zeilen_und_behaelt_das_skelett() {
    let (app, pool, admin, einsatz) = admin_und_einsatz().await;
    einheit_bilden(&app, &admin, einsatz, "Logistiktrupp").await;
    let (s, _) = ausgeben(
        &app,
        &admin,
        einsatz,
        json!({"nummer": 1, "plaene": ["kommunikationsplan"], "luecken": 2,
               "aenderungen": ["+ Logistiktrupp · Mobil 0170 999"]}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);

    let mut tx = pool.begin().await.unwrap();
    lifeline_hub::einsatz::schwaerzung_registry::scrubbe_aus_registry(
        &mut tx,
        einsatz,
        lifeline_hub::einsatz::schwaerzung_registry::Umfang::Alles,
    )
    .await
    .unwrap();
    tx.commit().await.unwrap();

    let (daten, aenderungen, nummer, luecken): (String, String, i64, i64) = sqlx::query_as(
        "SELECT daten, aenderungen, nummer, luecken FROM fernmelde_fassung WHERE einsatz_id = ?",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(daten, "{}");
    assert_eq!(aenderungen, "[]");
    assert_eq!((nummer, luecken), (1, 2));
}
