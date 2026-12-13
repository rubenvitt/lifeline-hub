//! Karte der Planung (LLH-2582, ADR-0181): Flächen, Linien und freie taktische Zeichen an einer
//! Planung zeichnen, mit Grenzen und Rechten; die Übernahme bringt sie auf die Lagekarte des
//! neuen Einsatzes, die Kopie nimmt sie mit, das Löschen der Planung räumt sie. Entwurf:
//! `docs/superpowers/specs/2026-12-12-v9e7fa32-zeichnen-an-planungen-design.md` (Freigabe Ruben
//! 12.12.2026).

use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::common;
use common::*;

const PFAD: &str = "/api/plans";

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

async fn get(app: &axum::Router, cookie: &str, pfad: &str) -> Value {
    let (s, v) = anfrage(app, "GET", pfad, cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{pfad}: {v}");
    v
}

/// Eine leere Planung am 13.03.2027.
async fn planung(app: &axum::Router, cookie: &str, name: &str) -> i64 {
    let (s, plan) = post(
        app,
        cookie,
        PFAD,
        json!({"bezeichnung": name, "von": "2027-03-13 08:00:00", "bis": "2027-03-13 23:00:00"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    plan["kopf"]["id"].as_i64().unwrap()
}

/// Übernimmt mit dem Stand einer frischen Vorschau (LLH-1610).
async fn uebernehmen(app: &axum::Router, cookie: &str, p: i64) -> (StatusCode, Value) {
    let body = json!({"ziel": {"art": "neu"}});
    let (s, v) = post(app, cookie, &format!("{PFAD}/{p}/transfer/preview"), body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let stand = v["stand"].as_i64().expect("stand");
    post(
        app,
        cookie,
        &format!("{PFAD}/{p}/transfer"),
        json!({"ziel": {"art": "neu"}, "stand": stand}),
    )
    .await
}

async fn zeichne(app: &axum::Router, cookie: &str, p: i64) -> (i64, i64, i64) {
    let zonen = format!("{PFAD}/{p}/zones");
    let (s, flaeche) = post(
        app,
        cookie,
        &zonen,
        json!({"kind": "absperrbereich", "geometry_type": "Polygon", "geometry": FLAECHE,
               "label": " Festplatz ", "note": "Zufahrt frei halten"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{flaeche}");
    let (s, kreis) = post(
        app,
        cookie,
        &zonen,
        json!({"kind": "freie_skizze", "circle": {"center_lat": 52.375, "center_lon": 9.735,
               "radius_m": 150.0}, "color": "#AA3300"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{kreis}");
    let (s, zeichen) = post(
        app,
        cookie,
        &format!("{PFAD}/{p}/free-symbols"),
        json!({"lat": 52.376, "lon": 9.736, "symbol_spec": STELLE_SANITAET, "label": "UHS 1"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{zeichen}");
    (
        flaeche["id"].as_i64().unwrap(),
        kreis["id"].as_i64().unwrap(),
        zeichen["id"].as_i64().unwrap(),
    )
}

#[tokio::test]
async fn zeichnen_aendern_loeschen_mit_grenzen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let p = planung(&app, &admin, "Konzert").await;
    let (flaeche, kreis, zeichen) = zeichne(&app, &admin, p).await;

    // Was gezeichnet ist, bleibt gespeichert.
    let zonen = get(&app, &admin, &format!("{PFAD}/{p}/zones")).await;
    let zonen = zonen.as_array().unwrap();
    assert_eq!(zonen.len(), 2);
    assert_eq!(zonen[0]["kind"], "absperrbereich");
    assert_eq!(zonen[0]["label"], "Festplatz");
    assert_eq!(zonen[0]["note"], "Zufahrt frei halten");
    assert_eq!(zonen[0]["geometry"], FLAECHE);
    assert!(zonen[0]["color"].is_null(), "Farbe nur an der Skizze");
    assert_eq!(zonen[1]["kind"], "freie_skizze");
    assert_eq!(zonen[1]["geometry_type"], "Polygon");
    assert_eq!(zonen[1]["color"], "#aa3300");
    assert_eq!(zonen[1]["circle_radius_m"], 150.0);
    let symbole = get(&app, &admin, &format!("{PFAD}/{p}/free-symbols")).await;
    assert_eq!(symbole[0]["symbol_spec"], STELLE_SANITAET);
    assert_eq!(symbole[0]["label"], "UHS 1");

    // Ändern: Radius, Typ, Bezeichnung leeren; Zeichen umbenennen.
    let (s, v) = patch(
        &app,
        &admin,
        &format!("{PFAD}/{p}/zones/{kreis}"),
        json!({"circle_radius_m": 300.0}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["circle_radius_m"], 300.0);
    assert_ne!(
        v["geometry"], zonen[1]["geometry"],
        "Kreisfläche neu gerechnet"
    );
    let (s, v) = patch(
        &app,
        &admin,
        &format!("{PFAD}/{p}/zones/{flaeche}"),
        json!({"kind": "sperrgebiet", "label": null}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["kind"], "sperrgebiet");
    assert!(v["label"].is_null());
    let (s, v) = patch(
        &app,
        &admin,
        &format!("{PFAD}/{p}/free-symbols/{zeichen}"),
        json!({"label": "UHS Nord"}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["label"], "UHS Nord");
    assert_eq!(v["symbol_spec"], STELLE_SANITAET);

    // Feldfehler 400.
    let zonen_pfad = format!("{PFAD}/{p}/zones");
    for body in [
        json!({"kind": "unbekannt", "geometry_type": "Polygon", "geometry": FLAECHE}),
        json!({"kind": "absperrbereich", "geometry_type": "Polygon", "geometry": FLAECHE,
               "label": "x".repeat(201)}),
        json!({"kind": "freie_skizze", "geometry_type": "LineString", "geometry": LINIE,
               "color": "rot"}),
        json!({"kind": "absperrbereich"}),
    ] {
        let (s, v) = post(&app, &admin, &zonen_pfad, body.clone()).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{body}: {v}");
    }
    let (s, v) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/free-symbols"),
        json!({"lat": 52.0, "lon": 9.0, "symbol_spec": "kein json"}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");

    // Zusammenhang 422: Typen nur im Einsatz, falsche Klasse, Ort außerhalb.
    for body in [
        json!({"kind": "gefahrengebiet", "geometry_type": "Polygon", "geometry": FLAECHE}),
        json!({"kind": "evakuierungsbezirk", "geometry_type": "Polygon", "geometry": FLAECHE}),
        json!({"kind": "absperrbereich", "geometry_type": "LineString", "geometry": LINIE}),
    ] {
        let (s, v) = post(&app, &admin, &zonen_pfad, body.clone()).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{body}: {v}");
    }
    let (s, v) = patch(
        &app,
        &admin,
        &format!("{PFAD}/{p}/zones/{flaeche}"),
        json!({"circle_radius_m": 50.0}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "kein Kreis: {v}");
    let (s, v) = patch(
        &app,
        &admin,
        &format!("{PFAD}/{p}/zones/{flaeche}"),
        json!({"kind": "gefahrengebiet"}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let (s, v) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/free-symbols"),
        json!({"lat": 95.0, "lon": 9.0, "symbol_spec": STELLE_SANITAET}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");

    // Löschen; ein zweites Mal 404.
    for pfad in [
        format!("{PFAD}/{p}/zones/{flaeche}"),
        format!("{PFAD}/{p}/free-symbols/{zeichen}"),
    ] {
        let (s, _) = anfrage(&app, "DELETE", &pfad, &admin, None).await;
        assert_eq!(s, StatusCode::NO_CONTENT, "{pfad}");
        let (s, _) = anfrage(&app, "DELETE", &pfad, &admin, None).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{pfad}");
    }
    assert_eq!(
        get(&app, &admin, &format!("{PFAD}/{p}/zones"))
            .await
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[tokio::test]
async fn rechte_und_fremde_planung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let p = planung(&app, &admin, "Konzert").await;
    let (flaeche, _, _) = zeichne(&app, &admin, p).await;
    let neu = json!({"kind": "sperrgebiet", "geometry_type": "Polygon", "geometry": FLAECHE});

    // Ohne Recht zu planen 403, auch lesend; eine fremde Planung 404.
    benutzer_anlegen(&app, &admin, "beobachter", "keine").await;
    let beob = login_cookie(&app, "beobachter", "beobachterpw1").await;
    let (s, _) = anfrage(&app, "GET", &format!("{PFAD}/{p}/zones"), &beob, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = post(&app, &beob, &format!("{PFAD}/{p}/zones"), neu.clone()).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    fremde_org_anlegen(&pool, "Andere", "fremd", "fremdpw12", "fuehrungskraft").await;
    let fremd = login_cookie(&app, "fremd", "fremdpw12").await;
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("{PFAD}/{p}/free-symbols"),
        &fremd,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("{PFAD}/{p}/zones/{flaeche}"),
        &fremd,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);

    // Eine Zone einer anderen Planung ist hier unbekannt.
    let q = planung(&app, &admin, "Markt").await;
    let (s, _) = patch(
        &app,
        &admin,
        &format!("{PFAD}/{q}/zones/{flaeche}"),
        json!({"label": "fremd"}),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn hoechstens_500_zonen_je_planung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let p = planung(&app, &admin, "Konzert").await;
    sqlx::query(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500) \
         INSERT INTO planung_zone (planung_id, typ, geometrie_typ, geometrie, erstellt_von) \
         SELECT ?, 'absperrgrenze', 'LineString', ?, 1 FROM n",
    )
    .bind(p)
    .bind(LINIE)
    .execute(&pool)
    .await
    .unwrap();
    let (s, v) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/zones"),
        json!({"kind": "absperrgrenze", "geometry_type": "LineString", "geometry": LINIE}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
}

/// Akzeptanzkriterium: nach der Übernahme liegt das Gezeichnete auf der Lagekarte des neuen
/// Einsatzes; die Vorschau zählt es, das ETB nennt es, die Planung ist danach schreibgeschützt.
#[tokio::test]
async fn uebernahme_bringt_die_zeichnungen_auf_die_lagekarte() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let p = planung(&app, &admin, "Konzert").await;
    let (flaeche, _, _) = zeichne(&app, &admin, p).await;

    let (s, vorschau) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/transfer/preview"),
        json!({"ziel": {"art": "neu"}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{vorschau}");
    assert_eq!(vorschau["zaehlung"]["zonen_neu"], 2, "{vorschau}");
    assert_eq!(vorschau["zaehlung"]["zeichen_neu"], 1);

    // Wer nach der Vorschau zeichnet, ändert den Stand (LLH-1610): 409.
    let stand = vorschau["stand"].as_i64().unwrap();
    let (s, _) = patch(
        &app,
        &admin,
        &format!("{PFAD}/{p}/zones/{flaeche}"),
        json!({"label": "Festplatz Süd"}),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, v) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/transfer"),
        json!({"ziel": {"art": "neu"}, "stand": stand}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");

    let (s, ergebnis) = uebernehmen(&app, &admin, p).await;
    assert_eq!(s, StatusCode::OK, "{ergebnis}");
    assert_eq!(ergebnis["zaehlung"]["zonen_neu"], 2);
    let einsatz = ergebnis["einsatz_id"].as_i64().unwrap();

    let zonen = get(&app, &admin, &format!("/api/incidents/{einsatz}/zones")).await;
    let zonen = zonen.as_array().unwrap();
    assert_eq!(zonen.len(), 2, "{zonen:?}");
    assert_eq!(zonen[0]["typ"], "absperrbereich");
    assert_eq!(zonen[0]["label"], "Festplatz Süd");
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
    assert_eq!(zeichen[0]["label"], "UHS 1");
    assert!(
        system_etb_inhalte(&app, &admin, einsatz)
            .await
            .iter()
            .any(|t| t.starts_with("Planung „Konzert“ übernommen:")
                && t.contains("2 Zonen neu")
                && t.contains("1 freies Zeichen neu")),
        "ETB nennt die Zeichnungen"
    );

    // Übernommen: die Karte der Planung ist schreibgeschützt, lesen geht weiter.
    let (s, _) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/zones"),
        json!({"kind": "absperrgrenze", "geometry_type": "LineString", "geometry": LINIE}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("{PFAD}/{p}/zones/{flaeche}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(
        get(&app, &admin, &format!("{PFAD}/{p}/zones"))
            .await
            .as_array()
            .unwrap()
            .len(),
        2
    );
}

#[tokio::test]
async fn kopie_nimmt_die_zeichnungen_mit_und_loeschen_raeumt_sie() {
    let (app, pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let p = planung(&app, &admin, "Konzert").await;
    zeichne(&app, &admin, p).await;

    let (s, kopie) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/copy"),
        json!({"bezeichnung": "Konzert 2028", "erster_tag": "2028-03-11"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{kopie}");
    let k = kopie["kopf"]["id"].as_i64().unwrap();
    let quelle = get(&app, &admin, &format!("{PFAD}/{p}/zones")).await;
    let ziel = get(&app, &admin, &format!("{PFAD}/{k}/zones")).await;
    assert_eq!(ziel.as_array().unwrap().len(), 2);
    for (a, b) in quelle
        .as_array()
        .unwrap()
        .iter()
        .zip(ziel.as_array().unwrap())
    {
        assert_ne!(a["id"], b["id"]);
        assert_eq!(b["plan_id"], k);
        for feld in [
            "kind",
            "geometry",
            "label",
            "color",
            "note",
            "circle_radius_m",
        ] {
            assert_eq!(a[feld], b[feld], "{feld}");
        }
    }
    let zeichen = get(&app, &admin, &format!("{PFAD}/{k}/free-symbols")).await;
    assert_eq!(zeichen[0]["label"], "UHS 1");

    // Das Löschen der Planung nimmt ihre Zeichnungen mit, die der Kopie bleiben.
    let (s, _) = anfrage(&app, "DELETE", &format!("{PFAD}/{p}"), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (zonen, zeichen): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM planung_zone), (SELECT COUNT(*) FROM planung_zeichen)",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((zonen, zeichen), (2, 1));
}
