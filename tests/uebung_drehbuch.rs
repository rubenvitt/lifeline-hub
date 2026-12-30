//! Drehbuch des Trainingsmodus (LLH-2716, ADR-0205): Datei-Austausch zwischen Organisationen,
//! Rechte, Vorbereiten einer Übung mit Drehbuch und Zuordnung der Rollen.

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};
use tower::ServiceExt;

use crate::common::{
    anfrage, anfrage_json, benutzer_anlegen, einheit_bilden, fremde_org_anlegen, login_cookie,
    rolle_setzen, setup_mit_pool_und_live,
};

/// Ein Drehbuch mit einer UHS-, einer Einheiten- und der Leitstellen-Rolle, Felder bewusst nicht
/// in kanonischer Reihenfolge und Einlagen unsortiert.
fn beispiel(titel: &str) -> Value {
    json!({
        "version": 1,
        "format": "lifeline-hub/drehbuch",
        "title": titel,
        "seed": 4711,
        "injects": [
            {
                "text": "Streife 1 an Einsatzleitung: Person gestürzt, ansprechbar.",
                "from": { "role": "Streife 1" },
                "channel": "funk",
                "at_ms": 240000,
                "expect": ["meldung", "etb", "meldung"]
            },
            {
                "at_ms": 0,
                "channel": "telefon",
                "from": { "name": "Veranstalter" },
                "text": "Der Einlass ist offen.",
                "note": "Nur vorlesen"
            }
        ],
        "cast": [
            { "role": "UHS 1", "kind": "uhs", "suggest": "UHS Festplatz" },
            { "role": "Streife 1", "kind": "einheit", "model": { "tempo": 2 } },
            { "role": "Leitstelle", "kind": "leitstelle" }
        ]
    })
}

async fn datei(app: &axum::Router, cookie: &str, id: i64) -> (StatusCode, String, Vec<u8>) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/exercise-scripts/{id}/file"))
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let anhang = resp
        .headers()
        .get(header::CONTENT_DISPOSITION)
        .map(|v| v.to_str().unwrap().to_string())
        .unwrap_or_default();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (status, anhang, bytes.to_vec())
}

async fn anlegen(app: &axum::Router, cookie: &str, body: &str) -> (StatusCode, Value) {
    anfrage(app, "POST", "/api/exercise-scripts", cookie, Some(body)).await
}

async fn uebungseinsatz(app: &axum::Router, cookie: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        "/api/incidents",
        cookie,
        Some(&json!({"bezeichnung": "ÜBUNG – Sanitätsdienst Stadtfest", "einsatzart": "uebung"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

async fn uhs_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": name})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

async fn vorbereiten(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    body: &Value,
) -> (StatusCode, Value) {
    anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/exercise"),
        cookie,
        Some(body),
    )
    .await
}

/// Abnahme: Ein ausgelesenes Drehbuch liest eine andere Organisation unverändert ein.
#[tokio::test]
async fn auslesen_einlesen_ueber_organisationen_ist_bytegleich() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, a) = anlegen(&app, &admin, &beispiel("Stadtfest Nachmittag").to_string()).await;
    assert_eq!(s, StatusCode::CREATED, "{a}");
    let id_a = a["id"].as_i64().unwrap();
    // Kanonisch: Einlagen nach Zeit, Reaktionen sortiert und ohne Doppel.
    assert_eq!(a["script"]["injects"][0]["at_ms"], 0);
    assert_eq!(
        a["script"]["injects"][1]["expect"],
        json!(["etb", "meldung"])
    );

    let (s, anhang, bytes_a) = datei(&app, &admin, id_a).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        anhang,
        "attachment; filename=\"drehbuch-stadtfest-nachmittag.json\""
    );
    let text = String::from_utf8(bytes_a.clone()).unwrap();
    assert!(
        !text.contains("\"id\""),
        "die Datei trägt keine ids: {text}"
    );

    fremde_org_anlegen(
        &pool,
        "Kreisverband B",
        "fk_b",
        "fkbpw1234",
        "fuehrungskraft",
    )
    .await;
    let b = login_cookie(&app, "fk_b", "fkbpw1234").await;
    let (s, v) = anlegen(&app, &b, &text).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, _, bytes_b) = datei(&app, &b, v["id"].as_i64().unwrap()).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(bytes_b, bytes_a, "bytegleich über Organisationen hinweg");

    // Org B sieht die Drehbücher von A nicht.
    let (s, liste) = anfrage(&app, "GET", "/api/exercise-scripts", &b, None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(liste.as_array().unwrap().len(), 1);
    assert_eq!(datei(&app, &b, id_a).await.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn pruefung_titel_und_version() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    assert_eq!(
        anlegen(&app, &admin, &beispiel("Probe").to_string())
            .await
            .0,
        StatusCode::CREATED
    );
    let (s, v) = anlegen(&app, &admin, &beispiel("PROBE").to_string()).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    let mut neuer = beispiel("Später");
    neuer["version"] = json!(2);
    let (s, v) = anlegen(&app, &admin, &neuer.to_string()).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let mut kaputt = beispiel("Kaputt");
    kaputt["injects"][0]["from"] = json!({"role": "Unbekannt"});
    let (s, v) = anlegen(&app, &admin, &kaputt.to_string()).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
}

/// Stammdaten-Routen nur für Admin und Führungskraft; wer die Übung leitet, sieht nur die
/// Auswahlliste ohne Einlagen.
#[tokio::test]
async fn rechte_stammdaten_und_auswahlliste() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, v) = anlegen(&app, &admin, &beispiel("Probe").to_string()).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let id = v["id"].as_i64().unwrap();
    let einsatz = uebungseinsatz(&app, &admin).await;
    let mitglied = benutzer_anlegen(&app, &admin, "mitglied", "keine").await;
    rolle_setzen(&app, &admin, einsatz, mitglied, "einsatzleitung").await;
    let m = login_cookie(&app, "mitglied", "mitgliedpw1").await;
    for (methode, pfad) in [
        ("GET", "/api/exercise-scripts".to_string()),
        ("GET", format!("/api/exercise-scripts/{id}")),
        ("GET", format!("/api/exercise-scripts/{id}/file")),
        ("DELETE", format!("/api/exercise-scripts/{id}")),
    ] {
        let (s, v) = anfrage(&app, methode, &pfad, &m, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{methode} {pfad}: {v}");
    }
    let (s, v) = anlegen(&app, &m, &beispiel("Fremd").to_string()).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");

    let (s, auswahl) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/exercise/scripts"),
        &m,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{auswahl}");
    assert_eq!(auswahl[0]["title"], "Probe");
    assert_eq!(auswahl[0]["inject_count"], 2);
    assert_eq!(auswahl[0]["duration_ms"], 240_000);
    assert!(auswahl[0].get("injects").is_none(), "{auswahl}");
}

#[tokio::test]
async fn vorbereiten_mit_drehbuch_legt_abschrift_rollen_und_einlagen_an() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, v) = anlegen(&app, &admin, &beispiel("Probe").to_string()).await;
    let script = v["id"].as_i64().unwrap();
    let einsatz = uebungseinsatz(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Festplatz").await;
    let streife = einheit_bilden(&app, &admin, einsatz, "Streife 1").await;

    // Fehlende, doppelte und falsche Zuordnungen weist der Server ab und legt nichts an.
    for cast in [
        json!([{"role": "UHS 1", "uhs_id": uhs}]),
        json!([{"role": "UHS 1", "uhs_id": uhs}, {"role": "uhs 1", "uhs_id": uhs},
               {"role": "Streife 1", "unit_id": streife}]),
        json!([{"role": "UHS 1", "unit_id": streife}, {"role": "Streife 1", "unit_id": streife}]),
        json!([{"role": "UHS 1", "uhs_id": uhs}, {"role": "Streife 1", "unit_id": streife},
               {"role": "Leitstelle", "unit_id": streife}]),
        json!([{"role": "UHS 1", "uhs_id": uhs + 1000}, {"role": "Streife 1", "unit_id": streife}]),
        json!([{"role": "Gibt es nicht", "uhs_id": uhs}]),
    ] {
        let (s, v) = vorbereiten(
            &app,
            &admin,
            einsatz,
            &json!({"script_id": script, "cast": cast}),
        )
        .await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{cast}: {v}");
    }
    let (s, v) = vorbereiten(
        &app,
        &admin,
        einsatz,
        &json!({"script_id": 999_999, "cast": []}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let offen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM uebung WHERE einsatz_id = ?")
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(offen, 0, "nichts angelegt");

    let cast = json!([{"role": "uhs 1", "uhs_id": uhs}, {"role": "Streife 1", "unit_id": streife}]);
    let (s, v) = vorbereiten(
        &app,
        &admin,
        einsatz,
        &json!({"script_id": script, "cast": cast}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, b) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/exercise/cast"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{b}");
    assert_eq!(b["script_title"], "Probe");
    assert_eq!(b["inject_count"], 2);
    assert_eq!(
        b["cast"],
        json!([
            {"nr": 1, "role": "UHS 1", "kind": "uhs", "uhs_id": uhs, "played": true, "facts": []},
            {"nr": 2, "role": "Streife 1", "kind": "einheit", "unit_id": streife, "played": true, "facts": []},
            {"nr": 3, "role": "Leitstelle", "kind": "leitstelle", "played": true, "facts": []},
        ])
    );
    let einlagen: Vec<(i64, i64, String, Option<String>, Option<String>, String)> = sqlx::query_as(
        "SELECT e.nr, e.zeit_ms, e.weg, e.absender_rolle, e.absender_name, e.erwartet \
         FROM uebung_einlage e JOIN uebung u ON u.id = e.uebung_id \
         WHERE u.einsatz_id = ? ORDER BY e.nr",
    )
    .bind(einsatz)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        einlagen,
        vec![
            (
                1,
                0,
                "telefon".into(),
                None,
                Some("Veranstalter".into()),
                "[]".into()
            ),
            (
                2,
                240_000,
                "funk".into(),
                Some("Streife 1".into()),
                None,
                "[\"etb\",\"meldung\"]".into()
            ),
        ]
    );

    // Späteres Bearbeiten des Drehbuchs ändert die Übung nicht.
    let mut neu = beispiel("Probe geändert");
    neu["injects"] = json!([]);
    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/exercise-scripts/{script}"),
        &admin,
        Some(&neu.to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (_, b) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/exercise/cast"),
        &admin,
        None,
    )
    .await;
    assert_eq!(b["script_title"], "Probe");
    assert_eq!(b["inject_count"], 2);
    // Auch Löschen nicht.
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/exercise-scripts/{script}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (_, b) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/exercise/cast"),
        &admin,
        None,
    )
    .await;
    assert_eq!(b["script_title"], "Probe");
}

/// Zuordnung ändern geht, solange die Übung vorbereitet ist; danach 422.
#[tokio::test]
async fn zuordnung_aendern_nur_vorbereitet() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, v) = anlegen(&app, &admin, &beispiel("Probe").to_string()).await;
    let script = v["id"].as_i64().unwrap();
    let einsatz = uebungseinsatz(&app, &admin).await;
    let uhs1 = uhs_anlegen(&app, &admin, einsatz, "UHS Festplatz").await;
    let uhs2 = uhs_anlegen(&app, &admin, einsatz, "UHS Marktplatz").await;
    let streife = einheit_bilden(&app, &admin, einsatz, "Streife 1").await;
    let cast = |uhs: i64| json!({"cast": [{"role": "UHS 1", "uhs_id": uhs}, {"role": "Streife 1", "unit_id": streife}]});
    let mut erst = cast(uhs1);
    erst["script_id"] = json!(script);
    assert_eq!(
        vorbereiten(&app, &admin, einsatz, &erst).await.0,
        StatusCode::CREATED
    );

    let pfad = format!("/api/incidents/{einsatz}/exercise/cast");
    let (s, v) = anfrage_json(&app, "PUT", &pfad, &admin, Some(&cast(uhs2))).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["cast"][0]["uhs_id"], uhs2);
    let (s, v) = anfrage_json(&app, "PUT", &pfad, &admin, Some(&json!({"cast": []}))).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");

    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/exercise/start"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, v) = anfrage_json(&app, "PUT", &pfad, &admin, Some(&cast(uhs1))).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
}

/// Realeinsatz: auch mit Drehbuch kein Schreibweg (Prüfpunkt ADR-0205).
#[tokio::test]
async fn realeinsatz_mit_drehbuch_422() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, v) = anlegen(&app, &admin, &beispiel("Probe").to_string()).await;
    let script = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/incidents",
        &admin,
        Some(&json!({"bezeichnung": "Realeinsatz", "einsatzart": "realeinsatz"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let real = v["id"].as_i64().unwrap();
    let uhs = uhs_anlegen(&app, &admin, real, "UHS Festplatz").await;
    let streife = einheit_bilden(&app, &admin, real, "Streife 1").await;
    let body = json!({"script_id": script, "cast": [{"role": "UHS 1", "uhs_id": uhs}, {"role": "Streife 1", "unit_id": streife}]});
    let (s, v) = vorbereiten(&app, &admin, real, &body).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{real}/exercise/cast"),
        &admin,
        Some(&json!({"cast": []})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let rollen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM uebung_rolle")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(rollen, 0);
}
