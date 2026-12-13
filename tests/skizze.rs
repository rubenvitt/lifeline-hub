//! Skizzen an der Karte ohne Einsatz (LLH-2583, ADR-0182): ablegen, öffnen, weiter zeichnen,
//! teilen, löschen, mit Rechten und Grenzen; die Übernahme kopiert die Zeichnungen auf die
//! Lagekarte eines laufenden Einsatzes oder an die Karte einer Planung. Entwurf:
//! `docs/superpowers/specs/2026-12-13-ip9tsoln-skizzen-karte-ohne-einsatz-design.md` (Freigabe
//! Ruben 13.12.2026).

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};
use tower::ServiceExt;

use crate::common;
use common::*;

const PFAD: &str = "/api/sketches";

/// Ausgabe von `serializeAnySpec` aus `@einsatzzeichen/core` (wie `tests/freies_zeichen.rs`).
const STELLE_SANITAET: &str =
    r#"{"v":1,"spec":{"bodyMarks":["medical-service"],"kind":"post","organization":"feuerwehr"}}"#;

const FLAECHE: &str =
    r#"{"type":"Polygon","coordinates":[[[9.73,52.37],[9.74,52.37],[9.74,52.38],[9.73,52.37]]]}"#;
const LINIE: &str = r#"{"type":"LineString","coordinates":[[9.73,52.37],[9.74,52.38]]}"#;

async fn admin(app: &axum::Router) -> String {
    login_cookie(app, "admin", "startpw12").await
}

async fn post(app: &axum::Router, cookie: &str, pfad: &str, body: Value) -> (StatusCode, Value) {
    anfrage_json(app, "POST", pfad, cookie, Some(&body)).await
}

async fn patch(app: &axum::Router, cookie: &str, pfad: &str, body: Value) -> (StatusCode, Value) {
    anfrage_json(app, "PATCH", pfad, cookie, Some(&body)).await
}

async fn delete(app: &axum::Router, cookie: &str, pfad: &str) -> StatusCode {
    anfrage(app, "DELETE", pfad, cookie, None).await.0
}

async fn status(app: &axum::Router, cookie: &str, pfad: &str) -> StatusCode {
    anfrage(app, "GET", pfad, cookie, None).await.0
}

async fn get(app: &axum::Router, cookie: &str, pfad: &str) -> Value {
    let (s, v) = anfrage(app, "GET", pfad, cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{pfad}: {v}");
    v
}

/// Der Inhalt, den die Karte ohne Einsatz beim „Ablegen“ mitschickt: eine Fläche, ein Kreis, ein
/// freies Zeichen.
fn inhalt(name: &str) -> Value {
    json!({
        "name": name,
        "zones": [
            {"kind": "absperrbereich", "geometry_type": "Polygon", "geometry": FLAECHE,
             "label": " Festplatz ", "note": "Zufahrt frei halten"},
            {"kind": "freie_skizze", "circle": {"center_lat": 52.375, "center_lon": 9.735,
             "radius_m": 150.0}, "color": "#AA3300"}
        ],
        "symbols": [
            {"lat": 52.376, "lon": 9.736, "symbol_spec": STELLE_SANITAET, "label": "UHS 1"}
        ]
    })
}

async fn ablegen(app: &axum::Router, cookie: &str, name: &str) -> i64 {
    let (s, v) = post(app, cookie, PFAD, inhalt(name)).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

fn namen(liste: &Value) -> Vec<String> {
    liste
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["name"].as_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn ablegen_oeffnen_weiter_zeichnen_loeschen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;

    let (s, skizze) = post(&app, &admin, PFAD, inhalt(" Stadtfest Aufbau ")).await;
    assert_eq!(s, StatusCode::CREATED, "{skizze}");
    let id = skizze["id"].as_i64().unwrap();
    assert_eq!(skizze["name"], "Stadtfest Aufbau");
    assert_eq!(skizze["shared"], false);
    assert_eq!(skizze["is_own"], true);
    assert_eq!(skizze["can_delete"], true);
    assert_eq!(skizze["zone_count"], 2);
    assert_eq!(skizze["symbol_count"], 1);

    assert_eq!(namen(&get(&app, &admin, PFAD).await), ["Stadtfest Aufbau"]);
    let zonen = get(&app, &admin, &format!("{PFAD}/{id}/zones")).await;
    let zonen = zonen.as_array().unwrap();
    assert_eq!(zonen.len(), 2);
    assert_eq!(zonen[0]["sketch_id"], id);
    assert_eq!(zonen[0]["kind"], "absperrbereich");
    assert_eq!(zonen[0]["label"], "Festplatz");
    assert_eq!(zonen[0]["geometry"], FLAECHE);
    assert_eq!(zonen[1]["kind"], "freie_skizze");
    assert_eq!(zonen[1]["color"], "#aa3300");
    assert_eq!(zonen[1]["circle_radius_m"], 150.0);
    let zeichen = get(&app, &admin, &format!("{PFAD}/{id}/free-symbols")).await;
    assert_eq!(zeichen[0]["symbol_spec"], STELLE_SANITAET);
    assert_eq!(zeichen[0]["label"], "UHS 1");
    let zeichen_id = zeichen[0]["id"].as_i64().unwrap();

    // Nach dem Ablegen speichert jede Änderung sofort.
    let (s, linie) = post(
        &app,
        &admin,
        &format!("{PFAD}/{id}/zones"),
        json!({"kind": "absperrgrenze", "geometry_type": "LineString", "geometry": LINIE}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{linie}");
    let linie = linie["id"].as_i64().unwrap();
    let (s, v) = patch(
        &app,
        &admin,
        &format!("{PFAD}/{id}/zones/{linie}"),
        json!({"label": "Bauzaun"}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["label"], "Bauzaun");
    let (s, v) = patch(
        &app,
        &admin,
        &format!("{PFAD}/{id}/free-symbols/{zeichen_id}"),
        json!({"label": null}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["label"].is_null());
    assert_eq!(
        get(&app, &admin, &format!("{PFAD}/{id}")).await["zone_count"],
        3
    );
    assert_eq!(
        delete(&app, &admin, &format!("{PFAD}/{id}/zones/{linie}")).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        delete(
            &app,
            &admin,
            &format!("{PFAD}/{id}/free-symbols/{zeichen_id}")
        )
        .await,
        StatusCode::NO_CONTENT
    );

    // Umbenennen; leeren geht nicht.
    let (s, v) = patch(
        &app,
        &admin,
        &format!("{PFAD}/{id}"),
        json!({"name": "Aufbau"}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["name"], "Aufbau");
    assert_eq!(v["symbol_count"], 0);
    let (s, _) = patch(&app, &admin, &format!("{PFAD}/{id}"), json!({"name": "  "})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = patch(&app, &admin, &format!("{PFAD}/{id}"), json!({"name": null})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    // Ohne Zeichnung ablegen geht auch (leere Karte mit Namen).
    let (s, leer) = post(&app, &admin, PFAD, json!({"name": "Leer"})).await;
    assert_eq!(s, StatusCode::CREATED, "{leer}");
    assert_eq!(leer["zone_count"], 0);

    assert_eq!(
        delete(&app, &admin, &format!("{PFAD}/{id}")).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        status(&app, &admin, &format!("{PFAD}/{id}")).await,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        status(&app, &admin, &format!("{PFAD}/{id}/zones")).await,
        StatusCode::NOT_FOUND
    );
    assert_eq!(namen(&get(&app, &admin, PFAD).await), ["Leer"]);
}

#[tokio::test]
async fn feldfehler_und_grenzen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;

    // Name Pflicht und höchstens 200 Zeichen.
    let (s, _) = post(&app, &admin, PFAD, json!({"name": " "})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = post(&app, &admin, PFAD, json!({"name": "x".repeat(201)})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = post(&app, &admin, PFAD, json!({"name": "A", "fremd": 1})).await;
    assert!(s.is_client_error(), "{s}");

    // Gefahrengebiet gibt es nur im Einsatz; nichts wird angelegt.
    let mut body = inhalt("Gefahr");
    body["zones"][0]["kind"] = json!("gefahrengebiet");
    let (s, v) = post(&app, &admin, PFAD, body).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert!(get(&app, &admin, PFAD).await.as_array().unwrap().is_empty());

    // Ein Zeichen außerhalb von WGS84 ist ein Feldfehler, ebenso eine Linie als Fläche.
    let mut body = inhalt("Ort");
    body["symbols"][0]["lat"] = json!(91.0);
    let (s, _) = post(&app, &admin, PFAD, body).await;
    assert!(s.is_client_error(), "{s}");
    let mut body = inhalt("Linie");
    body["zones"][0]["geometry"] = json!(LINIE);
    let (s, _) = post(&app, &admin, PFAD, body).await;
    assert!(s.is_client_error(), "{s}");

    // Mehr als 500 Flächen und Linien je Skizze: 400 vor jeder Einzelprüfung.
    let zone = json!({"kind": "sperrgebiet", "geometry_type": "Polygon", "geometry": FLAECHE});
    let zonen: Vec<Value> = (0..501).map(|_| zone.clone()).collect();
    let (s, v) = post(&app, &admin, PFAD, json!({"name": "Viel", "zones": zonen})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    assert!(v.to_string().contains("höchstens 500"), "{v}");

    // Eine Zone einer anderen Skizze ist hier unbekannt.
    let a = ablegen(&app, &admin, "A").await;
    let b = ablegen(&app, &admin, "B").await;
    let zone_b = get(&app, &admin, &format!("{PFAD}/{b}/zones")).await[0]["id"]
        .as_i64()
        .unwrap();
    assert_eq!(
        delete(&app, &admin, &format!("{PFAD}/{a}/zones/{zone_b}")).await,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn eigene_bleiben_privat_geteilte_liest_die_organisation() {
    let (app, pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    benutzer_anlegen(&app, &admin, "zugfuehrer", "fuehrungskraft").await;
    let zf = login_cookie(&app, "zugfuehrer", "zugfuehrerpw1").await;
    benutzer_anlegen(&app, &admin, "beobachter", "keine").await;
    let beob = login_cookie(&app, "beobachter", "beobachterpw1").await;
    fremde_org_anlegen(&pool, "Andere", "fremd", "fremdpw12", "fuehrungskraft").await;
    let fremd = login_cookie(&app, "fremd", "fremdpw12").await;

    // Jedes Konto darf Skizzen ablegen, auch ohne Rolle.
    ablegen(&app, &beob, "Eigene Notiz").await;
    let id = ablegen(&app, &zf, "Absperrung Ost").await;
    let pfad = format!("{PFAD}/{id}");

    // Privat: nur der Ersteller sieht sie, auch der Admin nicht.
    assert_eq!(namen(&get(&app, &admin, PFAD).await), Vec::<String>::new());
    assert_eq!(namen(&get(&app, &beob, PFAD).await), ["Eigene Notiz"]);
    assert_eq!(status(&app, &admin, &pfad).await, StatusCode::NOT_FOUND);
    assert_eq!(delete(&app, &admin, &pfad).await, StatusCode::NOT_FOUND);

    // Für die Organisation geteilt: alle lesen, nur der Ersteller ändert.
    let (s, v) = patch(&app, &zf, &pfad, json!({"shared": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["shared"], true);
    let gelesen = get(&app, &beob, &pfad).await;
    assert_eq!(gelesen["is_own"], false);
    assert_eq!(gelesen["can_delete"], false);
    assert_eq!(gelesen["created_by_name"], "zugfuehrer");
    assert_eq!(
        namen(&get(&app, &beob, PFAD).await).len(),
        2,
        "eigene und geteilte"
    );
    assert_eq!(
        get(&app, &admin, &format!("{pfad}/zones"))
            .await
            .as_array()
            .unwrap()
            .len(),
        2
    );
    let (s, _) = patch(&app, &admin, &pfad, json!({"name": "Übernommen"})).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = patch(&app, &admin, &pfad, json!({"shared": false})).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = post(
        &app,
        &admin,
        &format!("{pfad}/zones"),
        json!({"kind": "absperrgrenze", "geometry_type": "LineString", "geometry": LINIE}),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let zone = get(&app, &admin, &format!("{pfad}/zones")).await[0]["id"]
        .as_i64()
        .unwrap();
    assert_eq!(
        delete(&app, &admin, &format!("{pfad}/zones/{zone}")).await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(delete(&app, &beob, &pfad).await, StatusCode::FORBIDDEN);

    // Eine andere Organisation sieht nichts.
    assert_eq!(status(&app, &fremd, &pfad).await, StatusCode::NOT_FOUND);
    assert!(get(&app, &fremd, PFAD).await.as_array().unwrap().is_empty());

    // Nicht mehr geteilt: wieder privat.
    let (s, _) = patch(&app, &zf, &pfad, json!({"shared": false})).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(status(&app, &beob, &pfad).await, StatusCode::NOT_FOUND);

    // Eine geteilte Skizze darf auch der Admin löschen.
    patch(&app, &zf, &pfad, json!({"shared": true})).await;
    assert_eq!(get(&app, &admin, &pfad).await["can_delete"], true);
    assert_eq!(delete(&app, &admin, &pfad).await, StatusCode::NO_CONTENT);
    assert!(namen(&get(&app, &zf, PFAD).await).is_empty());
}

#[tokio::test]
async fn geraetesitzung_wird_abgewiesen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let id = ablegen(&app, &admin, "Am Hub").await;
    patch(
        &app,
        &admin,
        &format!("{PFAD}/{id}"),
        json!({"shared": true}),
    )
    .await;

    let (s, v) = post(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/devices"),
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let code = v["code"]["code"].as_str().unwrap().to_string();
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/devices/pair")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(json!({ "code": code }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let geraet = resp.headers()[header::SET_COOKIE]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string();
    let _ = to_bytes(resp.into_body(), usize::MAX).await.unwrap();

    assert_eq!(status(&app, &geraet, PFAD).await, StatusCode::FORBIDDEN);
    assert_eq!(
        status(&app, &geraet, &format!("{PFAD}/{id}")).await,
        StatusCode::FORBIDDEN
    );
    let (s, _) = post(&app, &geraet, PFAD, inhalt("Vom Gerät")).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = post(
        &app,
        &geraet,
        &format!("/api/incidents/{einsatz}/sketches/{id}/transfer"),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn uebernahme_in_einen_laufenden_einsatz() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let id = ablegen(&app, &admin, "Festplatz").await;
    let uebernahme = format!("/api/incidents/{einsatz}/sketches/{id}/transfer");

    let (s, v) = post(&app, &admin, &uebernahme, json!({})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v, json!({"zones": 2, "symbols": 1}));

    let zonen = get(&app, &admin, &format!("/api/incidents/{einsatz}/zones")).await;
    let zonen = zonen.as_array().unwrap();
    assert_eq!(zonen.len(), 2, "{zonen:?}");
    assert_eq!(zonen[0]["typ"], "absperrbereich");
    assert_eq!(zonen[0]["label"], "Festplatz");
    assert_eq!(zonen[0]["notiz"], "Zufahrt frei halten");
    assert_eq!(zonen[0]["geometrie"], FLAECHE);
    assert_eq!(zonen[1]["typ"], "freie_skizze");
    assert_eq!(zonen[1]["farbe"], "#aa3300");
    assert_eq!(zonen[1]["kreis_radius_m"], 150.0);
    let zeichen = get(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/free-symbols"),
    )
    .await;
    assert_eq!(zeichen.as_array().unwrap().len(), 1);
    assert_eq!(zeichen[0]["zeichen_spec"], STELLE_SANITAET);
    assert!(
        system_etb_inhalte(&app, &admin, einsatz)
            .await
            .iter()
            .any(|t| t
                == "Skizze „Festplatz“ auf die Lagekarte übernommen: 2 Zonen, 1 freies Zeichen"),
        "ETB nennt Skizze und Anzahl"
    );

    // Die Skizze bleibt, wie sie war; eine zweite Übernahme legt noch einmal an.
    assert_eq!(
        get(&app, &admin, &format!("{PFAD}/{id}")).await["zone_count"],
        2
    );
    let (s, _) = post(&app, &admin, &uebernahme, json!({})).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        get(&app, &admin, &format!("/api/incidents/{einsatz}/zones"))
            .await
            .as_array()
            .unwrap()
            .len(),
        4
    );

    // Leer 422; eine unbekannte oder fremde private Skizze 404.
    let (s, leer) = post(&app, &admin, PFAD, json!({"name": "Leer"})).await;
    assert_eq!(s, StatusCode::CREATED);
    let leer = leer["id"].as_i64().unwrap();
    let (s, _) = post(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/sketches/{leer}/transfer"),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    benutzer_anlegen(&app, &admin, "zugfuehrer", "fuehrungskraft").await;
    let zf = login_cookie(&app, "zugfuehrer", "zugfuehrerpw1").await;
    let privat = ablegen(&app, &zf, "Privat").await;
    let (s, _) = post(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/sketches/{privat}/transfer"),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    // Geteilt übernimmt sie jeder, der die Lagekarte schreiben darf.
    patch(
        &app,
        &zf,
        &format!("{PFAD}/{privat}"),
        json!({"shared": true}),
    )
    .await;
    let (s, v) = post(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/sketches/{privat}/transfer"),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    // Ohne Schreibrecht an der Lagekarte keine Übernahme.
    benutzer_anlegen(&app, &admin, "beobachter", "keine").await;
    let beob = login_cookie(&app, "beobachter", "beobachterpw1").await;
    let eigene = ablegen(&app, &beob, "Beobachtet").await;
    let (s, _) = post(
        &app,
        &beob,
        &format!("/api/incidents/{einsatz}/sketches/{eigene}/transfer"),
        json!({}),
    )
    .await;
    assert!(
        matches!(s, StatusCode::FORBIDDEN | StatusCode::NOT_FOUND),
        "{s}"
    );
}

/// Eine leere Planung am 13.03.2027.
async fn planung(app: &axum::Router, cookie: &str, name: &str) -> i64 {
    let (s, plan) = post(
        app,
        cookie,
        "/api/plans",
        json!({"bezeichnung": name, "von": "2027-03-13 08:00:00", "bis": "2027-03-13 23:00:00"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    plan["kopf"]["id"].as_i64().unwrap()
}

#[tokio::test]
async fn uebernahme_in_eine_planung() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let p = planung(&app, &admin, "Konzert").await;
    let id = ablegen(&app, &admin, "Festplatz").await;
    let uebernahme = format!("/api/plans/{p}/sketches/{id}/transfer");

    let (s, v) = post(&app, &admin, &uebernahme, json!({})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v, json!({"zones": 2, "symbols": 1}));
    let zonen = get(&app, &admin, &format!("/api/plans/{p}/zones")).await;
    let zonen = zonen.as_array().unwrap();
    assert_eq!(zonen.len(), 2);
    assert_eq!(zonen[0]["kind"], "absperrbereich");
    assert_eq!(zonen[0]["label"], "Festplatz");
    assert_eq!(zonen[1]["color"], "#aa3300");
    let zeichen = get(&app, &admin, &format!("/api/plans/{p}/free-symbols")).await;
    assert_eq!(zeichen[0]["label"], "UHS 1");
    assert_eq!(
        get(&app, &admin, &format!("{PFAD}/{id}")).await["zone_count"],
        2
    );

    // Ohne Recht zu planen 403.
    benutzer_anlegen(&app, &admin, "beobachter", "keine").await;
    let beob = login_cookie(&app, "beobachter", "beobachterpw1").await;
    let eigene = ablegen(&app, &beob, "Beobachtet").await;
    let (s, _) = post(
        &app,
        &beob,
        &format!("/api/plans/{p}/sketches/{eigene}/transfer"),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    // Eine übernommene Planung nimmt nichts mehr an.
    let (s, v) = post(
        &app,
        &admin,
        &format!("/api/plans/{p}/transfer/preview"),
        json!({"ziel": {"art": "neu"}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let stand = v["stand"].as_i64().unwrap();
    let (s, v) = post(
        &app,
        &admin,
        &format!("/api/plans/{p}/transfer"),
        json!({"ziel": {"art": "neu"}, "stand": stand}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, _) = post(&app, &admin, &uebernahme, json!({})).await;
    assert_eq!(s, StatusCode::CONFLICT);
}
