//! LLH-2459: Speicherbelegung des Einsatzes — Aufteilung nach Ablage und die Route
//! `GET /api/incidents/{id}/storage`.
//!
//! Entwurf: `docs/superpowers/specs/2026-12-05-zxsgyyag-speicherbelegung-einsatz-design.md`.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use tower::ServiceExt;

use crate::common;
use common::{einsatz_anlegen, login_cookie, multipart_post, png_bytes, setup_mit_pool, MINI_JPEG};
use lifeline_hub::speicher_belegung::{load_areas, load_largest, StorageArea};

const GRENZE: &str = "LLHSPEICHERBELEGUNG";

/// Ein ungebundener Upload über die generische Route; liefert die ID des Anhangs.
async fn hochladen(app: &axum::Router, cookie: &str, einsatz: i64, daten: &[u8]) -> i64 {
    let mut body = format!(
        "--{GRENZE}\r\nContent-Disposition: form-data; name=\"datei\"; \
         filename=\"foto.jpg\"\r\nContent-Type: application/octet-stream\r\n\r\n"
    )
    .into_bytes();
    body.extend_from_slice(daten);
    body.extend_from_slice(format!("\r\n--{GRENZE}--\r\n").as_bytes());
    let antwort = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{einsatz}/attachments"))
                .header(header::COOKIE, cookie)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={GRENZE}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(antwort.status(), StatusCode::CREATED);
    let bytes = axum::body::to_bytes(antwort.into_body(), usize::MAX)
        .await
        .unwrap();
    serde_json::from_slice::<serde_json::Value>(&bytes).unwrap()[0]["id"]
        .as_i64()
        .unwrap()
}

/// Ein Kartenhintergrund mit `bytes` Bytes, direkt in der Datenbank.
async fn kartenbild(pool: &sqlx::SqlitePool, einsatz: i64, name: &str, bytes: usize) {
    let bild: i64 = sqlx::query_scalar(
        "INSERT INTO karte_hintergrundbild \
            (einsatz_id, name, mime, groesse, sha256, ecken_json, hochgeladen_von) \
         VALUES (?, ?, 'image/png', ?, 'abc', '[]', \
            (SELECT id FROM benutzer WHERE benutzername = 'admin')) RETURNING id",
    )
    .bind(einsatz)
    .bind(name)
    .bind(bytes as i64)
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO karte_hintergrundbild_daten (bild_id, daten) VALUES (?, ?)")
        .bind(bild)
        .bind(vec![0u8; bytes])
        .execute(pool)
        .await
        .unwrap();
}

/// Eine Fremdebene mit Daten und einem Stand, direkt in der Datenbank.
async fn fremdebene(pool: &sqlx::SqlitePool, einsatz: i64, geojson: &[u8]) {
    let ebene: i64 = sqlx::query_scalar(
        "INSERT INTO karte_fremdebene \
            (einsatz_id, name, quelle, farbe, angelegt_von, erstellt_at, geaendert_at) \
         VALUES (?, 'Ebene', 'datei', '#ff0000', \
            (SELECT id FROM benutzer WHERE benutzername = 'admin'), \
            '2026-11-30T12:00:00Z', '2026-11-30T12:00:00Z') RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO karte_fremdebene_daten (ebene_id, geojson, sha256, objekte, verworfen) \
         VALUES (?, ?, 'abc', 1, 0)",
    )
    .bind(ebene)
    .bind(geojson)
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO karte_fremdebene_stand (einsatz_id, sha256, geojson, objekte, verworfen) \
         VALUES (?, 'abc', ?, 1, 0)",
    )
    .bind(einsatz)
    .bind(geojson)
    .execute(pool)
    .await
    .unwrap();
}

/// Eine UHS über die Route; liefert ihre ID.
async fn uhs_anlegen(app: &axum::Router, cookie: &str, einsatz: i64) -> i64 {
    let (s, v) = common::anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        cookie,
        Some(r#"{"typ":"behandlungsplatz","bezeichnung":"UHS Nord"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "UHS anlegen: {v}");
    v["id"].as_i64().unwrap()
}

/// Eine Chat-Nachricht im ersten Kanal mit dem Anhang `aid`; liefert die ID der Nachricht.
async fn chat_mit_anhang(app: &axum::Router, cookie: &str, einsatz: i64, aid: i64) -> i64 {
    let (s, kanaele) = common::anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let kanal = kanaele[0]["id"].as_i64().unwrap();
    let (s, v) = common::anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kanal}/messages"),
        cookie,
        Some(&format!(r#"{{"inhalt":"Foto","anhang_ids":[{aid}]}}"#)),
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    v["id"].as_i64().unwrap()
}

fn bytes_von(
    areas: &[lifeline_hub::speicher_belegung::StorageAreaUsage],
    area: StorageArea,
) -> i64 {
    areas
        .iter()
        .find(|a| a.area == area)
        .map(|a| a.bytes)
        .unwrap_or(0)
}

/// Jede Datei zählt in genau einer Ablage: die Summe ist die Belegung, die den Hinweis auslöst.
/// Ein anderer Einsatz zählt nicht mit.
#[tokio::test]
async fn summe_der_ablagen_ist_die_belegung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;

    hochladen(&app, &admin, einsatz, MINI_JPEG).await;
    kartenbild(&pool, einsatz, "lageplan.png", 500).await;
    fremdebene(
        &pool,
        einsatz,
        br#"{"type":"FeatureCollection","features":[]}"#,
    )
    .await;
    common::schaden_anhang(&pool, einsatz).await;
    common::person_anhang(&pool, einsatz).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz).await;
    let (s, v) =
        common::plan_hochladen(&app, einsatz, uhs, &admin, "halle.png", &png_bytes(40, 30)).await;
    assert!(s.is_success(), "{s} {v}");
    hochladen(&app, &admin, anderer, MINI_JPEG).await;
    kartenbild(&pool, anderer, "fremd.png", 900).await;

    let areas = load_areas(&pool, einsatz).await.unwrap();
    let summe: i64 = areas.iter().map(|a| a.bytes).sum();
    assert_eq!(
        summe,
        lifeline_hub::speicher::einsatz_belegt(&pool, einsatz)
            .await
            .unwrap()
    );
    assert_eq!(bytes_von(&areas, StorageArea::MapBackgrounds), 500);
    assert_eq!(bytes_von(&areas, StorageArea::Damages), 3);
    assert_eq!(
        bytes_von(&areas, StorageArea::Persons),
        MINI_JPEG.len() as i64
    );
    assert_eq!(
        bytes_von(&areas, StorageArea::Unassigned),
        MINI_JPEG.len() as i64
    );
    assert!(bytes_von(&areas, StorageArea::ForeignLayers) > 0);
    assert!(bytes_von(&areas, StorageArea::LayerSnapshots) > 0);
    assert!(bytes_von(&areas, StorageArea::UhsPlans) > 0);
    // Absteigend nach Größe.
    assert!(areas.windows(2).all(|w| w[0].bytes >= w[1].bytes));
}

#[tokio::test]
async fn ungebundener_upload_ist_unassigned() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    hochladen(&app, &admin, einsatz, MINI_JPEG).await;

    let areas = load_areas(&pool, einsatz).await.unwrap();
    assert_eq!(areas.len(), 1);
    assert_eq!(areas[0].area, StorageArea::Unassigned);
    assert_eq!(areas[0].bytes, MINI_JPEG.len() as i64);
    assert_eq!(areas[0].files, 1);
}

/// Weich Entferntes bleibt gespeichert und zählt als `removed`, nicht mehr in seiner Ablage.
#[tokio::test]
async fn weich_entfernte_datei_zaehlt_als_removed() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = common::schaden_anhang(&pool, einsatz).await;
    sqlx::query(
        "UPDATE einsatz_schaden_anhang SET geloescht_at = datetime('now'), \
            geloescht_von_id = (SELECT id FROM benutzer WHERE benutzername = 'admin') \
         WHERE anhang_id = ?",
    )
    .bind(aid)
    .execute(&pool)
    .await
    .unwrap();

    let areas = load_areas(&pool, einsatz).await.unwrap();
    assert_eq!(bytes_von(&areas, StorageArea::Damages), 0);
    assert_eq!(bytes_von(&areas, StorageArea::Removed), 3);
    assert!(load_largest(&pool, einsatz, 10).await.unwrap().is_empty());
}

#[tokio::test]
async fn leerer_einsatz_hat_keine_ablagen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    assert!(load_areas(&pool, einsatz).await.unwrap().is_empty());
    assert!(load_largest(&pool, einsatz, 10).await.unwrap().is_empty());
}

/// Die größten Dateien absteigend, ohne Unzugeordnetes und Lagestände; Namen, Besitzer und Zeit
/// im Wire-Format.
#[tokio::test]
async fn groesste_dateien_absteigend_mit_namen_und_besitzer() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    hochladen(&app, &admin, einsatz, MINI_JPEG).await;
    kartenbild(&pool, einsatz, "gross.png", 5000).await;
    fremdebene(&pool, einsatz, &[b' '; 2000]).await;
    common::person_anhang(&pool, einsatz).await;

    let dateien = load_largest(&pool, einsatz, 10).await.unwrap();
    let arten: Vec<_> = dateien.iter().map(|d| d.area).collect();
    assert_eq!(
        arten,
        vec![
            StorageArea::MapBackgrounds,
            StorageArea::ForeignLayers,
            StorageArea::Persons
        ]
    );
    assert_eq!(dateien[0].name, "gross.png");
    assert_eq!(dateien[1].name, "Ebene");
    assert_eq!(
        dateien[1].created_at.as_deref(),
        Some("2026-11-30 12:00:00")
    );
    assert_eq!(dateien[2].name, "verletzung.jpg");
    let person: i64 = sqlx::query_scalar("SELECT person_id FROM einsatz_person_anhang")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(dateien[2].owner_id, Some(person));
    assert!(!dateien[2].is_storniert);
    assert_eq!(load_largest(&pool, einsatz, 1).await.unwrap().len(), 1);
}

// ── Route `GET /api/incidents/{id}/storage` (Task 2) ──────────────────────────────────────────

async fn belegung(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
) -> (StatusCode, serde_json::Value) {
    common::anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/storage"),
        cookie,
        None,
    )
    .await
}

#[tokio::test]
async fn storage_liefert_belegung_und_grenze() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    kartenbild(&pool, einsatz, "lageplan.png", 700).await;

    let (s, v) = belegung(&app, &admin, einsatz).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        v["used_bytes"].as_i64().unwrap(),
        lifeline_hub::speicher::einsatz_belegt(&pool, einsatz)
            .await
            .unwrap()
    );
    assert_eq!(
        v["notice_threshold_bytes"].as_i64(),
        Some(2048 * 1024 * 1024)
    );
    assert!(v["mirror_of"].is_null());
    assert_eq!(v["areas"][0]["area"], "map_backgrounds");
    assert_eq!(v["areas"][0]["files"], 1);
    assert_eq!(v["largest_files"][0]["area"], "map_backgrounds");
    assert_eq!(v["largest_files"][0]["name"], "lageplan.png");
    assert_eq!(v["largest_files"][0]["bytes"], 700);
}

/// Ohne Leserecht auf das Modul bleiben Größe und Ablage, Name und Besitzer fallen weg.
#[tokio::test]
async fn ohne_modulrecht_kein_name() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    common::person_anhang(&pool, einsatz).await;
    // Ausblenden sperrt nicht, die benötigte Rolle schon: „Personen“ nur für System-Admins.
    sqlx::query(
        "INSERT INTO einsatz_modul_override (einsatz_id, modul_key, benoetigte_rolle) \
         VALUES (?, 'personen', 'admin')",
    )
    .bind(einsatz)
    .execute(&pool)
    .await
    .unwrap();
    let helfer = common::benutzer_anlegen(&app, &admin, "helfer", "keine").await;
    common::rolle_setzen(&app, &admin, einsatz, helfer, "fuehrungspersonal").await;
    let helfer = login_cookie(&app, "helfer", "helferpw1").await;

    let (s, v) = belegung(&app, &helfer, einsatz).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let datei = &v["largest_files"][0];
    assert_eq!(datei["area"], "persons");
    assert!(datei["name"].is_null(), "{datei}");
    assert!(datei["owner_id"].is_null(), "{datei}");
    assert_eq!(datei["bytes"].as_i64(), Some(MINI_JPEG.len() as i64));
}

/// Chat-Dateien zeigen nie einen Namen: wer sie sehen darf, regelt der Kanal, nicht das Modul.
#[tokio::test]
async fn chat_datei_ohne_namen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = hochladen(&app, &admin, einsatz, MINI_JPEG).await;
    chat_mit_anhang(&app, &admin, einsatz, aid).await;

    let (s, v) = belegung(&app, &admin, einsatz).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let datei = &v["largest_files"][0];
    assert_eq!(datei["area"], "chat");
    assert!(datei["name"].is_null(), "{datei}");
}

#[tokio::test]
async fn fremder_ohne_lesezugriff_403() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    common::benutzer_anlegen(&app, &admin, "fremd", "keine").await;
    let fremd = login_cookie(&app, "fremd", "fremdpw1").await;

    let (s, _) = belegung(&app, &fremd, einsatz).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

/// Am Spiegel gilt die Grenze der führenden Instanz: keine Grenze, dafür ihr Name.
#[tokio::test]
async fn am_spiegel_ohne_grenze_mit_fuehrender_instanz() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    kartenbild(&pool, einsatz, "lageplan.png", 300).await;
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
        "INSERT INTO spiegel_uebernahme (id) VALUES (1); \
         INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung) VALUES ({einsatz}, 'fremd/{einsatz}'); \
         DELETE FROM spiegel_uebernahme"
    )))
    .execute(&pool)
    .await
    .unwrap();

    let (s, v) = belegung(&app, &admin, einsatz).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["notice_threshold_bytes"].is_null(), "{v}");
    assert!(v["mirror_of"].is_string(), "{v}");
    assert_eq!(v["used_bytes"], 300);
}

// ── Nachträge aus dem Abschluss-Review ────────────────────────────────────────────────────────

/// Die Frage „trägt eine Chat-Nachricht diesen Anhang?“ läuft je Datei; ohne Index auf
/// `anhang_id` durchsucht sie die ganze Tabelle aller Einsätze (Migration 0427).
#[tokio::test]
async fn chat_anhang_wird_ueber_index_gefunden() {
    let (_app, pool) = setup_mit_pool().await;
    let plan: Vec<String> =
        sqlx::query("EXPLAIN QUERY PLAN SELECT 1 FROM chat_nachricht_anhang WHERE anhang_id = 1")
            .fetch_all(&pool)
            .await
            .unwrap()
            .iter()
            .map(|z| sqlx::Row::get::<String, _>(z, "detail"))
            .collect();
    assert!(
        plan.iter()
            .any(|z| z.contains("idx_chat_nachricht_anhang_anhang")),
        "{plan:?}"
    );
}

/// Eine gelöschte Chat-Nachricht (Grabstein) gibt ihre Datei nicht frei: sie zählt als
/// `removed`, nicht als `chat` und nicht als unzugeordnet.
#[tokio::test]
async fn datei_einer_geloeschten_chat_nachricht_zaehlt_als_removed() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = hochladen(&app, &admin, einsatz, MINI_JPEG).await;
    let nachricht = chat_mit_anhang(&app, &admin, einsatz, aid).await;
    sqlx::query("UPDATE chat_nachricht SET geloescht_at = datetime('now') WHERE id = ?")
        .bind(nachricht)
        .execute(&pool)
        .await
        .unwrap();

    let areas = load_areas(&pool, einsatz).await.unwrap();
    assert_eq!(bytes_von(&areas, StorageArea::Chat), 0);
    assert_eq!(bytes_von(&areas, StorageArea::Unassigned), 0);
    assert_eq!(
        bytes_von(&areas, StorageArea::Removed),
        MINI_JPEG.len() as i64
    );
}

/// Über die echte Löschroute entfernt: das Dokument verlässt „Dokumente“, die Datei bleibt
/// gespeichert und zählt als `removed`; die Summe bleibt die Belegung.
#[tokio::test]
async fn entferntes_dokument_bleibt_belegt() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, v) = multipart_post(
        &app,
        &format!("/api/incidents/{einsatz}/documents"),
        &admin,
        Some(("lage.jpg", MINI_JPEG)),
        &[("titel", "Lagefoto"), ("kategorie", "lagekarte_plan")],
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let dokument = v["id"].as_i64().unwrap();
    assert_eq!(
        bytes_von(
            &load_areas(&pool, einsatz).await.unwrap(),
            StorageArea::Documents
        ),
        MINI_JPEG.len() as i64
    );

    let (s, v) = common::anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/documents/{dokument}"),
        &admin,
        None,
    )
    .await;
    assert!(s.is_success(), "{s} {v}");

    let areas = load_areas(&pool, einsatz).await.unwrap();
    assert_eq!(bytes_von(&areas, StorageArea::Documents), 0);
    assert_eq!(
        bytes_von(&areas, StorageArea::Removed),
        MINI_JPEG.len() as i64
    );
    assert_eq!(
        areas.iter().map(|a| a.bytes).sum::<i64>(),
        lifeline_hub::speicher::einsatz_belegt(&pool, einsatz)
            .await
            .unwrap()
    );
}

/// Ein Plan zählt als `uhs_plans` und führt zu seiner UHS.
#[tokio::test]
async fn uhs_plan_hat_eigene_ablage() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz).await;
    let bild = png_bytes(40, 30);
    let (s, v) = common::plan_hochladen(&app, einsatz, uhs, &admin, "halle.png", &bild).await;
    assert!(s.is_success(), "{s} {v}");

    let (s, v) = belegung(&app, &admin, einsatz).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["areas"][0]["area"], "uhs_plans");
    let datei = &v["largest_files"][0];
    assert_eq!(datei["area"], "uhs_plans");
    assert_eq!(datei["name"], "Plan: UHS Nord");
    assert_eq!(datei["owner_id"].as_i64(), Some(uhs));
}

/// Ein stornierter Besitzer ist kein Sprungziel mehr: Name und Größe bleiben, `owner_id` fällt weg.
#[tokio::test]
async fn stornierter_besitzer_ohne_sprung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    common::schaden_anhang(&pool, einsatz).await;
    sqlx::query("UPDATE einsatz_schaden SET storniert_at = datetime('now') WHERE einsatz_id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();

    let (s, v) = belegung(&app, &admin, einsatz).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let datei = &v["largest_files"][0];
    assert_eq!(datei["area"], "damages");
    assert_eq!(datei["name"], "dach.jpg");
    assert!(datei["owner_id"].is_null(), "{datei}");
}
