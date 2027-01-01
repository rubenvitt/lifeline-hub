//! LLH-2745: Flächen, Zeichen und Orte der Lagekarte überschreiben sich nicht still, wenn zwei
//! gleichzeitig ändern. Jeder Kartenweg nimmt `erwartet` (Feld-CAS wie LLH-1945): weicht ein
//! Altwert ab, 409 mit `grund: "veraltet"` und nichts wird geschrieben; ein Altwert ohne Änderung
//! desselben Felds und eine halbe Koordinate (beim Kreis: ein halber Kreis) sind 422; ohne
//! `erwartet` wird wie bisher ohne Vergleich geschrieben. Planung und Skizze nehmen dasselbe als
//! `expected` mit ihren englischen Feldnamen.

use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::common;
use common::{anfrage_json, einsatz_anlegen, karten_ansicht_anlegen, login_cookie, setup_mit_pool};

const POLY: &str =
    r#"{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}"#;
const POLY_2: &str =
    r#"{"type":"Polygon","coordinates":[[[8.6,50.1],[8.8,50.1],[8.8,50.3],[8.6,50.1]]]}"#;

/// Ausgabe von `serializeAnySpec` aus `@einsatzzeichen/core` (wie `tests/freies_zeichen.rs`).
const STELLE_SANITAET: &str =
    r#"{"v":1,"spec":{"bodyMarks":["medical-service"],"kind":"post","organization":"feuerwehr"}}"#;
const DREHLEITER: &str =
    r#"{"v":1,"freestanding":{"kind":"pictogram","pictogram":"capability.rescue-aerial-ladder"}}"#;

async fn admin(app: &axum::Router) -> String {
    login_cookie(app, "admin", "startpw12").await
}

async fn post(app: &axum::Router, cookie: &str, pfad: &str, body: Value) -> Value {
    let (s, v) = anfrage_json(app, "POST", pfad, cookie, Some(&body)).await;
    assert_eq!(s, StatusCode::CREATED, "{pfad}: {v}");
    v
}

async fn patch(app: &axum::Router, cookie: &str, pfad: &str, body: Value) -> (StatusCode, Value) {
    anfrage_json(app, "PATCH", pfad, cookie, Some(&body)).await
}

fn ist_veraltet(s: StatusCode, j: &Value, was: &str) {
    assert_eq!(s, StatusCode::CONFLICT, "{was}: {j}");
    assert_eq!(j["grund"], "veraltet", "{was}: {j}");
}

/// Gemeinsamer Ablauf der Ortswege (UHS, Schaden, Tier, BR, Sammelstelle): Konflikt beim
/// Verschieben und beim Entfernen der Verortung, eine andere Angabe dazwischen ohne 409, 422 für
/// Altwert ohne Änderung und halbe Koordinate, 400 für ein fremdes Feld in `erwartet`, ohne
/// `erwartet` ohne Vergleich. `anderes` ändert eine andere Angabe des Objekts.
async fn check_ort_cas(
    app: &axum::Router,
    admin: &str,
    uri: &str,
    (lat, lon): (&str, &str),
    anderes: Value,
) {
    let ort = |a: Value, b: Value| {
        let mut v = json!({});
        v[lat] = a;
        v[lon] = b;
        v
    };
    let mit = |mut body: Value, erwartet: Value| {
        body["erwartet"] = erwartet;
        body
    };
    // Unverortet gesehen: das erste Verorten mit `null` als Altwert geht durch.
    let (s, j) = patch(
        app,
        admin,
        uri,
        mit(ort(json!(50.0), json!(8.0)), ort(Value::Null, Value::Null)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{uri}: {j}");
    // A verschiebt (ohne Altwert, wie bisher).
    let (s, j) = patch(app, admin, uri, ort(json!(51.0), json!(9.0))).await;
    assert_eq!(s, StatusCode::OK, "{uri}: {j}");

    // B verschiebt auf seinem alten Stand → 409, nichts überschrieben.
    let (s, j) = patch(
        app,
        admin,
        uri,
        mit(ort(json!(52.0), json!(10.0)), ort(json!(50.0), json!(8.0))),
    )
    .await;
    ist_veraltet(s, &j, uri);
    // B entfernt die Verortung auf seinem alten Stand → ebenso 409.
    let (s, j) = patch(
        app,
        admin,
        uri,
        mit(ort(Value::Null, Value::Null), ort(json!(50.0), json!(8.0))),
    )
    .await;
    ist_veraltet(s, &j, uri);

    // Eine andere Angabe ist kein Konflikt des Orts.
    let (s, j) = patch(app, admin, uri, anderes.clone()).await;
    assert_eq!(s, StatusCode::OK, "{uri}: {j}");
    assert_eq!(j[lat].as_f64(), Some(51.0), "{uri}: A bleibt stehen: {j}");

    // Mit dem aktuellen Paar gehen Verschieben und Entfernen durch.
    let (s, j) = patch(
        app,
        admin,
        uri,
        mit(ort(json!(52.0), json!(10.0)), ort(json!(51.0), json!(9.0))),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{uri}: {j}");
    assert_eq!(j[lat].as_f64(), Some(52.0), "{uri}: {j}");
    let (s, j) = patch(
        app,
        admin,
        uri,
        mit(ort(Value::Null, Value::Null), ort(json!(52.0), json!(10.0))),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{uri}: {j}");
    assert!(j[lat].is_null(), "{uri}: {j}");

    // 422: Altwert ohne Änderung des Orts, halbe Koordinate im Altwert.
    let mut halb = json!({});
    halb[lat] = Value::Null;
    for body in [
        mit(anderes.clone(), ort(Value::Null, Value::Null)),
        mit(ort(json!(53.0), json!(11.0)), halb),
    ] {
        let (s, j) = patch(app, admin, uri, body.clone()).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{uri} {body}: {j}");
    }
    // 400: `erwartet` nennt ein Feld, das dieser Weg nicht vergleicht.
    let mut fremd = ort(Value::Null, Value::Null);
    fremd["bezeichnung"] = json!("X");
    let (s, j) = patch(app, admin, uri, mit(ort(json!(53.0), json!(11.0)), fremd)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{uri}: {j}");

    // Ohne `erwartet` ohne Vergleich.
    let (s, j) = patch(app, admin, uri, ort(json!(53.0), json!(11.0))).await;
    assert_eq!(s, StatusCode::OK, "{uri}: {j}");
    assert_eq!(j[lat].as_f64(), Some(53.0), "{uri}: {j}");
}

#[tokio::test]
async fn orte_pruefen_auf_zwischenzeitliche_aenderung() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let e = einsatz_anlegen(&app, &admin).await;
    let basis = format!("/api/incidents/{e}");

    let uhs = post(
        &app,
        &admin,
        &format!("{basis}/uhs"),
        json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"}),
    )
    .await;
    let schaden = post(
        &app,
        &admin,
        &format!("{basis}/damages"),
        json!({"typ": "sachschaden", "ausmass": "gering", "ort": "Hauptstr. 1"}),
    )
    .await;
    let tier = post(
        &app,
        &admin,
        &format!("{basis}/animals"),
        json!({"spezies": "hund", "rufname": "Rex"}),
    )
    .await;
    let br = post(
        &app,
        &admin,
        &format!("{basis}/staging-areas"),
        json!({"bezeichnung": "BR Nord"}),
    )
    .await;
    let bezirk = post(
        &app,
        &admin,
        &format!("{basis}/evacuation/districts"),
        json!({"bezeichnung": "Uferstraße", "plan_personen": 40, "plan_erhebung": "gezaehlt"}),
    )
    .await;

    for (uri, spalten, anderes) in [
        (
            format!("{basis}/uhs/{}", uhs["id"]),
            ("lat", "lon"),
            json!({"notiz": "Zelt 2"}),
        ),
        (
            format!("{basis}/damages/{}", schaden["id"]),
            ("lat", "lon"),
            json!({"beschreibung": "Keller voll"}),
        ),
        (
            format!("{basis}/animals/{}", tier["id"]),
            ("antreff_lat", "antreff_lon"),
            json!({"notiz": "scheu"}),
        ),
        (
            format!("{basis}/staging-areas/{}", br["id"]),
            ("lat", "lon"),
            json!({"notiz": "Zufahrt Süd"}),
        ),
        (
            format!("{basis}/evacuation/districts/{}", bezirk["id"]),
            ("sammelstelle_lat", "sammelstelle_lon"),
            json!({"notiz": "Schule"}),
        ),
    ] {
        check_ort_cas(&app, &admin, &uri, spalten, anderes).await;
    }
}

/// Der Zeilenvergleich des Formulars (`basis_geaendert_at`) bleibt neben dem Ortsvergleich: ein
/// Kartenweg mit Altwert des Orts stößt nicht an einer Formularänderung dazwischen an.
#[tokio::test]
async fn ortsvergleich_laesst_den_formularstand_stehen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let e = einsatz_anlegen(&app, &admin).await;
    let uhs = post(
        &app,
        &admin,
        &format!("/api/incidents/{e}/uhs"),
        json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"}),
    )
    .await;
    let uri = format!("/api/incidents/{e}/uhs/{}", uhs["id"]);
    let stand = uhs["geaendert_at"].clone();
    // Das Formular ändert die Notiz; danach verortet die Karte mit dem gesehenen Ort.
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"notiz": "Zelt 2", "basis_geaendert_at": stand}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"lat": 50.0, "lon": 8.0, "erwartet": {"lat": null, "lon": null}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["notiz"], "Zelt 2", "{j}");
}

/// LLH-2746: Eine Koordinate mit voller Auflösung, die nicht über JSON in die Datenbank kam, geht
/// als Altwert aus der eigenen Antwort des Servers ohne 409 durch.
#[tokio::test]
async fn altwert_aus_der_eigenen_antwort_ist_nie_veraltet() {
    let (app, pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let e = einsatz_anlegen(&app, &admin).await;
    let uhs = post(
        &app,
        &admin,
        &format!("/api/incidents/{e}/uhs"),
        json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"}),
    )
    .await;
    let uri = format!("/api/incidents/{e}/uhs/{}", uhs["id"]);
    sqlx::query("UPDATE uhs SET lat = ?, lon = ? WHERE id = ?")
        .bind(52.312485167055044_f64)
        .bind(9.832763899086155_f64)
        .bind(uhs["id"].as_i64())
        .execute(&pool)
        .await
        .unwrap();
    let (s, gesehen) = anfrage_json(&app, "GET", &uri, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{gesehen}");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({
            "lat": 50.0,
            "lon": 8.0,
            "erwartet": {"lat": gesehen["lat"], "lon": gesehen["lon"]},
        }),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["lat"].as_f64(), Some(50.0), "{j}");
}

/// Zeilenstand und Ortsvergleich zusammen (Schaden und Tier zählen die Platzhalter mit dem Stand
/// weiter): beide stimmen → 200, einer ist überholt → 409.
#[tokio::test]
async fn zeilenstand_und_ortsvergleich_zusammen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let e = einsatz_anlegen(&app, &admin).await;
    let basis = format!("/api/incidents/{e}");
    let schaden = post(
        &app,
        &admin,
        &format!("{basis}/damages"),
        json!({"typ": "sachschaden", "ausmass": "gering", "ort": "Hauptstr. 1"}),
    )
    .await;
    let tier = post(
        &app,
        &admin,
        &format!("{basis}/animals"),
        json!({"spezies": "hund", "rufname": "Rex"}),
    )
    .await;
    for (uri, stand, (lat, lon)) in [
        (
            format!("{basis}/damages/{}", schaden["id"]),
            schaden["geaendert_at"].clone(),
            ("lat", "lon"),
        ),
        (
            format!("{basis}/animals/{}", tier["id"]),
            tier["geaendert_at"].clone(),
            ("antreff_lat", "antreff_lon"),
        ),
    ] {
        assert!(stand.is_string(), "{uri}: {stand}");
        // Stand richtig, Ort überholt → 409.
        let (s, j) = patch(
            &app,
            &admin,
            &uri,
            json!({lat: 50.0, lon: 8.0, "basis_geaendert_at": stand,
                   "erwartet": {lat: 49.0, lon: 7.0}}),
        )
        .await;
        ist_veraltet(s, &j, &uri);
        // Ort richtig, Stand überholt → 409.
        let (s, j) = patch(
            &app,
            &admin,
            &uri,
            json!({lat: 50.0, lon: 8.0, "basis_geaendert_at": "2000-01-01T00:00:00Z",
                   "erwartet": {lat: null, lon: null}}),
        )
        .await;
        assert_eq!(s, StatusCode::CONFLICT, "{uri}: {j}");
        // Beides richtig → 200 mit dem neuen Ort.
        let (s, j) = patch(
            &app,
            &admin,
            &uri,
            json!({lat: 50.0, lon: 8.0, "basis_geaendert_at": stand,
                   "erwartet": {lat: null, lon: null}}),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{uri}: {j}");
        assert_eq!(j[lat], 50.0, "{uri}: {j}");
    }
}

#[tokio::test]
async fn flaeche_der_lagekarte_prueft_auf_zwischenzeitliche_aenderung() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let e = einsatz_anlegen(&app, &admin).await;
    let zone = post(
        &app,
        &admin,
        &format!("/api/incidents/{e}/zones"),
        json!({"typ": "absperrbereich", "geometrie_typ": "Polygon", "geometrie": POLY, "label": "Festplatz"}),
    )
    .await;
    let uri = format!("/api/incidents/{e}/zones/{}", zone["id"]);

    // A benennt um und ändert die Notiz (ohne Altwert, wie bisher).
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"label": "Festwiese", "notiz": "Zufahrt frei"}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");

    // B benennt auf seinem alten Stand um → 409, A bleibt stehen.
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"label": "Bühne", "erwartet": {"label": "Festplatz"}}),
    )
    .await;
    ist_veraltet(s, &j, "label");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"notiz": "frei", "erwartet": {"notiz": null}}),
    )
    .await;
    ist_veraltet(s, &j, "notiz");
    // Ein unbekannter Altwert-Name fällt nicht still weg, sondern wird abgewiesen.
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"label": "Bühne", "erwartet": {"name": "Festwiese"}}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{j}");

    // Eine andere Angabe (Typ) ist kein Konflikt der Bezeichnung.
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"typ": "sperrgebiet", "erwartet": {"typ": "absperrbereich"}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["label"], "Festwiese", "{j}");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"typ": "absperrbereich", "erwartet": {"typ": "absperrbereich"}}),
    )
    .await;
    ist_veraltet(s, &j, "typ");

    // Die Geometrie als Ganzes: A zieht einen Punkt, B auf altem Stand → 409.
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"geometrie": POLY_2, "erwartet": {"geometrie": POLY}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"geometrie": POLY, "erwartet": {"geometrie": POLY}}),
    )
    .await;
    ist_veraltet(s, &j, "geometrie");
    assert_eq!(
        anfrage_json(
            &app,
            "GET",
            &format!("/api/incidents/{e}/zones"),
            &admin,
            None
        )
        .await
        .1[0]["geometrie"],
        POLY_2,
        "nichts überschrieben"
    );

    // Ansicht: freigegeben gesehen, inzwischen verschoben → 409.
    let ansicht = karten_ansicht_anlegen(&app, &admin, e, "Nord").await;
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"ansicht_id": ansicht, "erwartet": {"ansicht_id": null}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"ansicht_id": null, "erwartet": {"ansicht_id": null}}),
    )
    .await;
    ist_veraltet(s, &j, "ansicht_id");

    // Mit dem aktuellen Stand geht es durch; der Altwert zählt getrimmt.
    let (s, j) = patch(&app, &admin, &uri, json!({"label": "Bühne", "notiz": null, "erwartet": {"label": " Festwiese ", "notiz": "Zufahrt frei"}})).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["label"], "Bühne", "{j}");

    // 422: Altwert ohne Änderung desselben Felds.
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"notiz": "x", "erwartet": {"label": "Bühne"}}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{j}");

    // Ohne `erwartet` ohne Vergleich.
    let (s, j) = patch(&app, &admin, &uri, json!({"label": "Rampe"})).await;
    assert_eq!(s, StatusCode::OK, "{j}");
}

#[tokio::test]
async fn kreis_der_lagekarte_vergleicht_mitte_und_radius_zusammen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let e = einsatz_anlegen(&app, &admin).await;
    let zone = post(
        &app,
        &admin,
        &format!("/api/incidents/{e}/zones"),
        json!({"typ": "absperrbereich",
               "kreis": {"mitte_lat": 50.1, "mitte_lon": 8.6, "radius_m": 100.0}}),
    )
    .await;
    let uri = format!("/api/incidents/{e}/zones/{}", zone["id"]);
    let gesehen = json!({"kreis_mitte_lat": 50.1, "kreis_mitte_lon": 8.6, "kreis_radius_m": 100.0});

    // A zieht den Radius auf 200 m.
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"kreis_radius_m": 200.0, "erwartet": gesehen}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    // B verschiebt die Mitte auf dem alten Kreis → 409, der Radius von A bleibt.
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"kreis_mitte_lat": 50.2, "kreis_mitte_lon": 8.7, "erwartet": gesehen}),
    )
    .await;
    ist_veraltet(s, &j, "kreis");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"kreis_mitte_lat": 50.2, "kreis_mitte_lon": 8.7,
               "erwartet": {"kreis_mitte_lat": 50.1, "kreis_mitte_lon": 8.6, "kreis_radius_m": 200.0}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["kreis_radius_m"].as_f64(), Some(200.0), "{j}");
    assert_eq!(j["kreis_mitte_lat"].as_f64(), Some(50.2), "{j}");

    // 422: halber Kreis, Kreis ohne Kreisänderung.
    for body in [
        json!({"kreis_radius_m": 300.0, "erwartet": {"kreis_radius_m": 200.0}}),
        json!({"kreis_radius_m": 300.0, "erwartet": {"kreis_mitte_lat": 50.2, "kreis_mitte_lon": 8.7}}),
        json!({"label": "Nord", "erwartet": {"kreis_mitte_lat": 50.2, "kreis_mitte_lon": 8.7, "kreis_radius_m": 200.0}}),
    ] {
        let (s, j) = patch(&app, &admin, &uri, body.clone()).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{body}: {j}");
    }
}

#[tokio::test]
async fn freies_zeichen_prueft_auf_zwischenzeitliche_aenderung() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let e = einsatz_anlegen(&app, &admin).await;
    let z = post(
        &app,
        &admin,
        &format!("/api/incidents/{e}/free-symbols"),
        json!({"lat": 50.1, "lon": 8.6, "zeichen_spec": STELLE_SANITAET, "label": "UHS 1"}),
    )
    .await;
    let uri = format!("/api/incidents/{e}/free-symbols/{}", z["id"]);

    let (s, j) = patch(&app, &admin, &uri, json!({"label": "UHS Nord"})).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"label": "UHS Süd", "erwartet": {"label": "UHS 1"}}),
    )
    .await;
    ist_veraltet(s, &j, "label");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"label": "UHS Süd", "erwartet": {"bezeichnung": "UHS Nord"}}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{j}");
    // Die Form ist eine andere Angabe.
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"zeichen_spec": DREHLEITER, "erwartet": {"zeichen_spec": STELLE_SANITAET}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["label"], "UHS Nord", "{j}");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"zeichen_spec": STELLE_SANITAET, "erwartet": {"zeichen_spec": STELLE_SANITAET}}),
    )
    .await;
    ist_veraltet(s, &j, "zeichen_spec");
    // Ansicht.
    let ansicht = karten_ansicht_anlegen(&app, &admin, e, "Nord").await;
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"ansicht_id": ansicht, "erwartet": {"ansicht_id": null}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"ansicht_id": null, "erwartet": {"ansicht_id": null}}),
    )
    .await;
    ist_veraltet(s, &j, "ansicht_id");
    // 422 und ohne Vergleich.
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"label": "X", "erwartet": {"ansicht_id": ansicht}}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{j}");
    let (s, j) = patch(
        &app,
        &admin,
        &uri,
        json!({"label": null, "erwartet": {"label": "UHS Nord"}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert!(j["label"].is_null(), "{j}");
}

/// Planung und Skizze: dieselben Regeln mit `expected` und den englischen Feldnamen.
#[tokio::test]
async fn zeichnungen_von_planung_und_skizze_pruefen_auf_zwischenzeitliche_aenderung() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let plan = post(
        &app,
        &admin,
        "/api/plans",
        json!({"bezeichnung": "Konzert", "von": "2027-03-13 08:00:00", "bis": "2027-03-13 23:00:00"}),
    )
    .await;
    let skizze = post(&app, &admin, "/api/sketches", json!({"name": "Aufbau"})).await;
    for basis in [
        format!("/api/plans/{}", plan["kopf"]["id"]),
        format!("/api/sketches/{}", skizze["id"]),
    ] {
        let flaeche = post(
            &app,
            &admin,
            &format!("{basis}/zones"),
            json!({"kind": "absperrbereich", "geometry_type": "Polygon", "geometry": POLY, "label": "Festplatz"}),
        )
        .await;
        let kreis = post(
            &app,
            &admin,
            &format!("{basis}/zones"),
            json!({"kind": "freie_skizze", "circle": {"center_lat": 50.1, "center_lon": 8.6, "radius_m": 150.0}}),
        )
        .await;
        let zeichen = post(
            &app,
            &admin,
            &format!("{basis}/free-symbols"),
            json!({"lat": 50.1, "lon": 8.6, "symbol_spec": STELLE_SANITAET, "label": "UHS 1"}),
        )
        .await;
        let f = format!("{basis}/zones/{}", flaeche["id"]);
        let k = format!("{basis}/zones/{}", kreis["id"]);
        let z = format!("{basis}/free-symbols/{}", zeichen["id"]);

        let (s, j) = patch(&app, &admin, &f, json!({"label": "Festwiese"})).await;
        assert_eq!(s, StatusCode::OK, "{basis}: {j}");
        let (s, j) = patch(
            &app,
            &admin,
            &f,
            json!({"label": "Bühne", "expected": {"label": "Festplatz"}}),
        )
        .await;
        ist_veraltet(s, &j, &basis);
        let (s, j) = patch(
            &app,
            &admin,
            &f,
            json!({"note": "frei", "expected": {"note": null}}),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{basis}: {j}");
        assert_eq!(j["label"], "Festwiese", "{basis}: {j}");
        let (s, j) = patch(
            &app,
            &admin,
            &f,
            json!({"geometry": POLY_2, "expected": {"geometry": POLY_2}}),
        )
        .await;
        ist_veraltet(s, &j, &basis);

        let gesehen =
            json!({"circle_center_lat": 50.1, "circle_center_lon": 8.6, "circle_radius_m": 150.0});
        let (s, j) = patch(
            &app,
            &admin,
            &k,
            json!({"circle_radius_m": 200.0, "expected": gesehen}),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{basis}: {j}");
        let (s, j) = patch(
            &app,
            &admin,
            &k,
            json!({"circle_radius_m": 250.0, "expected": gesehen}),
        )
        .await;
        ist_veraltet(s, &j, &basis);
        let (s, j) = patch(
            &app,
            &admin,
            &k,
            json!({"circle_radius_m": 250.0, "expected": {"circle_radius_m": 200.0}}),
        )
        .await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{basis}: {j}");

        let (s, j) = patch(&app, &admin, &z, json!({"label": "UHS Nord"})).await;
        assert_eq!(s, StatusCode::OK, "{basis}: {j}");
        let (s, j) = patch(
            &app,
            &admin,
            &z,
            json!({"label": "UHS Süd", "expected": {"label": "UHS 1"}}),
        )
        .await;
        ist_veraltet(s, &j, &basis);
        let (s, j) = patch(
            &app,
            &admin,
            &z,
            json!({"symbol_spec": DREHLEITER, "expected": {"symbol_spec": STELLE_SANITAET}}),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{basis}: {j}");
        let (s, j) = patch(
            &app,
            &admin,
            &z,
            json!({"label": "X", "expected": {"symbol_spec": DREHLEITER}}),
        )
        .await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{basis}: {j}");
        // Ein fremdes Feld in `expected` ist ein Feldfehler.
        let (s, j) = patch(
            &app,
            &admin,
            &z,
            json!({"label": "X", "expected": {"lat": 50.1}}),
        )
        .await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{basis}: {j}");
    }
}
