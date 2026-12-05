//! LLH-2459: Speicherbelegung des Einsatzes — Aufteilung nach Ablage und die Route
//! `GET /api/incidents/{id}/storage`.
//!
//! Entwurf: `docs/superpowers/specs/2026-12-05-zxsgyyag-speicherbelegung-einsatz-design.md`.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use tower::ServiceExt;

use crate::common;
use common::{einsatz_anlegen, login_cookie, setup_mit_pool, MINI_JPEG};
use lifeline_hub::speicher_belegung::{load_areas, load_largest, StorageArea};

const GRENZE: &str = "LLHSPEICHERBELEGUNG";

/// Ein ungebundener Upload über die generische Route; liefert die Antwort als JSON.
async fn hochladen(app: &axum::Router, cookie: &str, einsatz: i64, daten: &[u8]) {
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

fn bytes_von(areas: &[lifeline_hub::speicher_belegung::StorageAreaUsage], area: StorageArea) -> i64 {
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
    fremdebene(&pool, einsatz, br#"{"type":"FeatureCollection","features":[]}"#).await;
    common::schaden_anhang(&pool, einsatz).await;
    common::person_anhang(&pool, einsatz).await;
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
    assert_eq!(bytes_von(&areas, StorageArea::Persons), MINI_JPEG.len() as i64);
    assert_eq!(bytes_von(&areas, StorageArea::Unassigned), MINI_JPEG.len() as i64);
    assert!(bytes_von(&areas, StorageArea::ForeignLayers) > 0);
    assert!(bytes_von(&areas, StorageArea::LayerSnapshots) > 0);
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
    assert_eq!(dateien[1].created_at.as_deref(), Some("2026-11-30 12:00:00"));
    assert_eq!(dateien[2].name, "verletzung.jpg");
    let person: i64 = sqlx::query_scalar("SELECT person_id FROM einsatz_person_anhang")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(dateien[2].owner_id, Some(person));
    assert!(!dateien[2].is_storniert);
    assert_eq!(load_largest(&pool, einsatz, 1).await.unwrap().len(), 1);
}
