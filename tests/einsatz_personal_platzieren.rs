//! Person in einem Schritt platzieren (LLH-2541, Umgliedern auf der Kräfte-Tafel):
//! `PUT …/personnel/{ep_id}/placement` setzt Einheit und Fahrzeug einer Person in einer
//! Transaktion, mit einer ETB-Zeile und Feld-CAS über `expected` (409 `veraltet`). Entwurf:
//! `docs/superpowers/specs/2026-12-09-jcfdl3w5-kraefte-umgliedern-design.md`, Ansatz A.

use axum::http::StatusCode;
use serde_json::{json, Value};
use sqlx::SqlitePool;

use crate::common;
use common::{
    anfrage, anfrage_json, benutzer_anlegen, einheit_bilden, einsatz_anlegen, login_cookie,
    mit_lesen, setup_mit_pool_und_live, system_etb_anzahl, system_etb_inhalte, EtbLive,
};

/// Ein Einsatz mit zwei Einheiten, je einem Fahrzeug darin und Anna in «Zug 1» auf «83-1».
struct Lage {
    app: axum::Router,
    pool: SqlitePool,
    live: lifeline_hub::live::LiveHub,
    admin: String,
    einsatz: i64,
    zug1: i64,
    zug2: i64,
    fz1: i64,
    fz2: i64,
    anna: i64,
}

async fn lage() -> Lage {
    let (app, pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let zug1 = einheit_bilden(&app, &admin, einsatz, "Zug 1").await;
    let zug2 = einheit_bilden(&app, &admin, einsatz, "Zug 2").await;
    let fz1 = fahrzeug_anlegen(&app, &admin, einsatz, "83-1").await;
    let fz2 = fahrzeug_anlegen(&app, &admin, einsatz, "83-2").await;
    zuordnen(
        &app,
        &admin,
        &format!("units/{zug1}/vehicles/{fz1}"),
        einsatz,
    )
    .await;
    zuordnen(
        &app,
        &admin,
        &format!("units/{zug2}/vehicles/{fz2}"),
        einsatz,
    )
    .await;
    let anna = kraft_anlegen(&app, &admin, einsatz, "Anna").await;
    zuordnen(
        &app,
        &admin,
        &format!("units/{zug1}/personnel/{anna}"),
        einsatz,
    )
    .await;
    zuordnen(
        &app,
        &admin,
        &format!("vehicles/{fz1}/crew/{anna}"),
        einsatz,
    )
    .await;
    Lage {
        app,
        pool,
        live,
        admin,
        einsatz,
        zug1,
        zug2,
        fz1,
        fz2,
        anna,
    }
}

async fn fahrzeug_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, json) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles"),
        cookie,
        Some(&json!({"adhoc": {"funkrufname": name}})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Fahrzeug {name}: {json}");
    json["id"].as_i64().unwrap()
}

async fn kraft_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, json) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel"),
        cookie,
        Some(&json!({"adhoc": {"name": name, "staerke_position": "mannschaft"}})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Kraft {name}: {json}");
    json["id"].as_i64().unwrap()
}

/// `PUT /api/incidents/{einsatz}/<pfad>` ohne Body, 204 erwartet.
async fn zuordnen(app: &axum::Router, cookie: &str, pfad: &str, einsatz: i64) {
    let (s, json) = anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/{pfad}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{pfad}: {json}");
}

async fn platzieren(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    ep: i64,
    body: Value,
) -> (StatusCode, Value) {
    anfrage_json(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/personnel/{ep}/placement"),
        cookie,
        Some(&body),
    )
    .await
}

async fn bezug(pool: &SqlitePool, ep: i64) -> (Option<i64>, Option<i64>) {
    sqlx::query_as("SELECT einheit_id, fahrzeug_id FROM einsatz_personal WHERE id = ?")
        .bind(ep)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn fuehrer(pool: &SqlitePool, eid: i64) -> Option<i64> {
    sqlx::query_scalar("SELECT fuehrer_id FROM einsatz_einheit WHERE id = ?")
        .bind(eid)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn platzieren_setzt_einheit_und_fahrzeug_in_einem_schritt() {
    let l = lage().await;
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    let mut etb = EtbLive::neu(&l.app, &l.admin, l.einsatz, &l.live).await;
    let mut rx = l.live.abonniere(l.einsatz);

    let (s, j) = platzieren(
        &l.app,
        &l.admin,
        l.einsatz,
        l.anna,
        json!({
            "unit_id": l.zug2,
            "vehicle_id": l.fz2,
            "expected": {"unit_id": l.zug1, "vehicle_id": l.fz1}
        }),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{j}");
    assert_eq!(bezug(&l.pool, l.anna).await, (Some(l.zug2), Some(l.fz2)));
    assert_eq!(
        system_etb_anzahl(&l.app, &l.admin, l.einsatz).await,
        vorher + 1,
        "eine ETB-Zeile für beide Spalten"
    );
    let texte = system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        texte.iter().any(|t| t == "«Anna» → «Zug 2» (83-2)"),
        "{texte:?}"
    );
    etb.pruefe(&l.app, &l.admin, l.einsatz, "Platzieren").await;

    let mut gemeldet = common::objekt_ereignisse(
        &mut rx,
        &[
            ("einheit", "einheit_id"),
            ("fahrzeug", "fahrzeug_id"),
            ("personal", "personal_id"),
        ],
    );
    gemeldet.sort();
    let mut erwartet = vec![
        ("einheit".to_string(), l.zug1),
        ("einheit".to_string(), l.zug2),
        ("fahrzeug".to_string(), l.fz1),
        ("fahrzeug".to_string(), l.fz2),
        ("personal".to_string(), l.anna),
    ];
    erwartet.sort();
    assert_eq!(gemeldet, erwartet);
}

#[tokio::test]
async fn platzieren_ohne_fahrzeug_nimmt_die_person_vom_fremden_fahrzeug() {
    let l = lage().await;
    let (s, j) = platzieren(
        &l.app,
        &l.admin,
        l.einsatz,
        l.anna,
        json!({"unit_id": l.zug2}),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{j}");
    assert_eq!(bezug(&l.pool, l.anna).await, (Some(l.zug2), None));
    let texte = system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        texte
            .iter()
            .any(|t| t == "«Anna» → «Zug 2», von 83-1 gelöst"),
        "{texte:?}"
    );
}

#[tokio::test]
async fn platzieren_ohne_fahrzeug_laesst_sie_auf_einem_fahrzeug_der_ziel_einheit() {
    let l = lage().await;
    // Anna gehört «Zug 1» an, sitzt aber auf dem Fahrzeug von «Zug 2».
    zuordnen(
        &l.app,
        &l.admin,
        &format!("vehicles/{}/crew/{}", l.fz2, l.anna),
        l.einsatz,
    )
    .await;
    let (s, j) = platzieren(
        &l.app,
        &l.admin,
        l.einsatz,
        l.anna,
        json!({"unit_id": l.zug2}),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{j}");
    assert_eq!(bezug(&l.pool, l.anna).await, (Some(l.zug2), Some(l.fz2)));
    let texte = system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        texte.iter().any(|t| t == "«Anna» → «Zug 2» (83-2)"),
        "{texte:?}"
    );
}

/// Ein ausdrückliches `vehicle_id: null` nimmt die Person vom Fahrzeug, auch in derselben
/// Einheit: sonst ginge Rückgängig nach „aufs Fahrzeug der eigenen Einheit“ ins Leere.
#[tokio::test]
async fn platzieren_mit_vehicle_id_null_nimmt_sie_vom_fahrzeug_der_eigenen_einheit() {
    let l = lage().await;
    assert_eq!(bezug(&l.pool, l.anna).await, (Some(l.zug1), Some(l.fz1)));
    let (s, j) = platzieren(
        &l.app,
        &l.admin,
        l.einsatz,
        l.anna,
        json!({
            "unit_id": l.zug1,
            "vehicle_id": null,
            "expected": {"unit_id": l.zug1, "vehicle_id": l.fz1},
        }),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{j}");
    assert_eq!(bezug(&l.pool, l.anna).await, (Some(l.zug1), None));
    let texte = system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        texte.iter().any(|t| t == "«Anna» von 83-1 gelöst"),
        "{texte:?}"
    );
}

#[tokio::test]
async fn platzieren_mit_veraltetem_expected_ist_409_veraltet_und_aendert_nichts() {
    let l = lage().await;
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    // Ein zweiter Arbeitsplatz hat Anna schon vom Fahrzeug genommen.
    let (s, j) = platzieren(
        &l.app,
        &l.admin,
        l.einsatz,
        l.anna,
        json!({
            "unit_id": l.zug2,
            "vehicle_id": l.fz2,
            "expected": {"unit_id": l.zug1, "vehicle_id": null}
        }),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_eq!(j["grund"], "veraltet", "{j}");
    assert_eq!(bezug(&l.pool, l.anna).await, (Some(l.zug1), Some(l.fz1)));
    assert_eq!(system_etb_anzahl(&l.app, &l.admin, l.einsatz).await, vorher);

    // Ein unvollständiges `expected` ist kein stiller Vergleich gegen „leer“.
    let (s, j) = platzieren(
        &l.app,
        &l.admin,
        l.einsatz,
        l.anna,
        json!({"unit_id": l.zug2, "expected": {"unit_id": l.zug1}}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{j}");
    assert_eq!(bezug(&l.pool, l.anna).await, (Some(l.zug1), Some(l.fz1)));
}

#[tokio::test]
async fn platzieren_auf_ein_fahrzeug_einer_anderen_einheit_ist_422() {
    let l = lage().await;
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    let (s, j) = platzieren(
        &l.app,
        &l.admin,
        l.einsatz,
        l.anna,
        json!({"unit_id": l.zug1, "vehicle_id": l.fz2}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{j}");
    assert!(
        j["error"].as_str().unwrap().contains("83-2"),
        "Grund nennt das Fahrzeug: {j}"
    );

    // Ein Fahrzeug ohne Einheit ist ebenso der Zusammenhang, nicht das Feld.
    let (s, j) = platzieren(
        &l.app,
        &l.admin,
        l.einsatz,
        l.anna,
        json!({"unit_id": null, "vehicle_id": l.fz1}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{j}");
    assert_eq!(bezug(&l.pool, l.anna).await, (Some(l.zug1), Some(l.fz1)));
    assert_eq!(system_etb_anzahl(&l.app, &l.admin, l.einsatz).await, vorher);

    // Ohne `unit_id` fehlt das Pflichtfeld (kein stilles Lösen).
    let (s, j) = platzieren(&l.app, &l.admin, l.einsatz, l.anna, json!({})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{j}");
    assert_eq!(bezug(&l.pool, l.anna).await, (Some(l.zug1), Some(l.fz1)));
}

#[tokio::test]
async fn platzieren_mit_unit_id_null_loest_einheit_und_fahrzeug() {
    let l = lage().await;
    let (s, j) = anfrage_json(
        &l.app,
        "PATCH",
        &format!("/api/incidents/{}/units/{}", l.einsatz, l.zug1),
        &l.admin,
        Some(&json!({"fuehrer_id": l.anna})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let mut rx = l.live.abonniere(l.einsatz);

    let (s, j) = platzieren(
        &l.app,
        &l.admin,
        l.einsatz,
        l.anna,
        json!({
            "unit_id": null,
            "expected": {"unit_id": l.zug1, "vehicle_id": l.fz1}
        }),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{j}");
    assert_eq!(bezug(&l.pool, l.anna).await, (None, None));
    assert_eq!(fuehrer(&l.pool, l.zug1).await, None, "die Führung endet");
    let texte = system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    let erwartet = "«Anna» aus «Zug 1» und von 83-1 gelöst, Einheitsführer von «Zug 1» endet";
    assert!(texte.iter().any(|t| t == erwartet), "{texte:?}");

    let mut gemeldet = common::objekt_ereignisse(
        &mut rx,
        &[
            ("einheit", "einheit_id"),
            ("fahrzeug", "fahrzeug_id"),
            ("personal", "personal_id"),
        ],
    );
    gemeldet.sort();
    let mut erwartet = vec![
        ("einheit".to_string(), l.zug1),
        ("fahrzeug".to_string(), l.fz1),
        ("personal".to_string(), l.anna),
    ];
    erwartet.sort();
    assert_eq!(gemeldet, erwartet);
}

#[tokio::test]
async fn gleicher_stand_schreibt_keine_etb_zeile() {
    let l = lage().await;
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    let mut rx = l.live.abonniere(l.einsatz);
    for body in [
        json!({"unit_id": l.zug1, "vehicle_id": l.fz1}),
        // Ohne Fahrzeug bleibt Anna auf dem Fahrzeug ihrer Einheit: derselbe Stand.
        json!({"unit_id": l.zug1, "expected": {"unit_id": l.zug1, "vehicle_id": l.fz1}}),
    ] {
        let (s, j) = platzieren(&l.app, &l.admin, l.einsatz, l.anna, body).await;
        assert_eq!(s, StatusCode::NO_CONTENT, "{j}");
    }
    assert_eq!(bezug(&l.pool, l.anna).await, (Some(l.zug1), Some(l.fz1)));
    assert_eq!(system_etb_anzahl(&l.app, &l.admin, l.einsatz).await, vorher);
    let gemeldet = common::objekt_ereignisse(
        &mut rx,
        &[
            ("einheit", "einheit_id"),
            ("fahrzeug", "fahrzeug_id"),
            ("personal", "personal_id"),
            ("etb", "etb_id"),
        ],
    );
    assert!(gemeldet.is_empty(), "nichts gemeldet: {gemeldet:?}");
}

#[tokio::test]
async fn ohne_schreibrecht_fahrzeuge_ist_ein_fahrzeugwechsel_403_ein_reiner_einheitswechsel_nicht()
{
    let l = lage().await;
    let bert = kraft_anlegen(&l.app, &l.admin, l.einsatz, "Bert").await;
    zuordnen(
        &l.app,
        &l.admin,
        &format!("units/{}/personnel/{bert}", l.zug1),
        l.einsatz,
    )
    .await;
    let (s, rolle) = anfrage_json(
        &l.app,
        "POST",
        "/api/incident-roles",
        &l.admin,
        Some(&json!({
            "name": "Kräfte ohne Fahrzeuge",
            "permissions": mit_lesen(&["module:einheiten:write"]),
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{rolle}");
    let erika_id = benutzer_anlegen(&l.app, &l.admin, "erika", "keine").await;
    let (s, j) = anfrage_json(
        &l.app,
        "PUT",
        &format!("/api/incidents/{}/members/{erika_id}", l.einsatz),
        &l.admin,
        Some(&json!({"rolle_id": rolle["id"]})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let erika = login_cookie(&l.app, "erika", "erikapw1").await;
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;

    // Anna säße danach auf einem anderen Fahrzeug: Recht Fahrzeuge fehlt.
    let (s, j) = platzieren(
        &l.app,
        &erika,
        l.einsatz,
        l.anna,
        json!({"unit_id": l.zug2, "vehicle_id": l.fz2}),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{j}");
    // Auch das Absteigen vom alten Fahrzeug ändert die Besatzung.
    let (s, j) = platzieren(
        &l.app,
        &erika,
        l.einsatz,
        l.anna,
        json!({"unit_id": l.zug2}),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{j}");
    assert_eq!(bezug(&l.pool, l.anna).await, (Some(l.zug1), Some(l.fz1)));
    assert_eq!(system_etb_anzahl(&l.app, &l.admin, l.einsatz).await, vorher);

    // Bert sitzt auf keinem Fahrzeug: ein reiner Einheitswechsel geht.
    let (s, j) = platzieren(
        &l.app,
        &erika,
        l.einsatz,
        bert,
        json!({"unit_id": l.zug2, "expected": {"unit_id": l.zug1, "vehicle_id": null}}),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{j}");
    assert_eq!(bezug(&l.pool, bert).await, (Some(l.zug2), None));
}

#[tokio::test]
async fn entlassene_person_ist_409() {
    let l = lage().await;
    let (s, j) = anfrage(
        &l.app,
        "POST",
        &format!(
            "/api/incidents/{}/personnel/{}/stand-down",
            l.einsatz, l.anna
        ),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    let (s, j) = platzieren(
        &l.app,
        &l.admin,
        l.einsatz,
        l.anna,
        json!({"unit_id": l.zug2}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_ne!(
        j["grund"], "veraltet",
        "Lebenszyklus, kein Sperrkonflikt: {j}"
    );
    assert_eq!(system_etb_anzahl(&l.app, &l.admin, l.einsatz).await, vorher);
}
