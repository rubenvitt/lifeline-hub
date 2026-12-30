//! Hilfen für Migrationstests (LLH-2697): eine Datenbank bis zu einer bestimmten Migration
//! aufbauen und mit Grundzeilen füllen. Die Migrationstests des Kerns (`db::tests`) nutzen sie
//! ebenso wie die der Fachmodule im Hub (`crates/lifeline-fachmodule/src/migrationen_tests.rs`), die Fachkonstanten
//! brauchen; dorthin kommt sie über das Feature `testhilfen` (ADR-0204).

use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::SqlitePool;

/// Pool mit genau einer Verbindung auf `ort`, ohne Migrationen.
pub async fn verbinden(ort: SqliteConnectOptions) -> SqlitePool {
    SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(ort.foreign_keys(true))
        .await
        .unwrap()
}

/// Wie [`verbinden`], mit Migrationen bis `bis`.
pub async fn pool_bis(ort: SqliteConnectOptions, bis: i64) -> SqlitePool {
    let pool = verbinden(ort).await;
    migriere_bis(&pool, bis).await;
    pool
}

pub async fn migriere_bis(pool: &SqlitePool, bis: i64) {
    use sqlx::migrate::Migrator;
    use std::borrow::Cow;

    let alle: Vec<_> = sqlx::migrate!("../../migrations").iter().cloned().collect();
    Migrator {
        migrations: Cow::Owned(alle.into_iter().filter(|m| m.version <= bis).collect()),
        ..Migrator::DEFAULT
    }
    .run(pool)
    .await
    .unwrap_or_else(|e| panic!("Migrationen bis {bis}: {e}"));
}

/// Org, Benutzer, Einsatz auf einer Alt-DB; liefert (einsatz, benutzer).
pub async fn bild_grundlage(pool: &SqlitePool) -> (i64, i64) {
    sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(pool)
        .await
        .unwrap();
    let b: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'L', 'l', 'h') RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    let e: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    (e, b)
}

pub fn sha256_hex(daten: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(daten)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Ein Bild im Alt-Schema (Bytes in `karte_hintergrundbild.daten`).
pub async fn altes_bild(
    pool: &SqlitePool,
    einsatz: i64,
    benutzer: i64,
    daten: &[u8],
    ansicht: Option<i64>,
) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO karte_hintergrundbild (einsatz_id, name, daten, mime, groesse, sha256, \
                ecken_json, opazitaet, sichtbar, reihenfolge, ansicht_id, hochgeladen_von) \
             VALUES (?, 'Lageplan.png', ?, 'image/png', ?, ?, '[[0,0],[1,0],[1,1],[0,1]]', 60, 0, \
                (SELECT COUNT(*) FROM karte_hintergrundbild), ?, ?) RETURNING id",
    )
    .bind(einsatz)
    .bind(daten)
    .bind(daten.len() as i64)
    .bind(sha256_hex(daten))
    .bind(ansicht)
    .bind(benutzer)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Ein Konto und eine Mitgliedschaft im Einsatz `e`.
pub async fn mitglied_0363(
    pool: &SqlitePool,
    e: i64,
    name: &str,
    rolle: &str,
    funktion: Option<&str>,
    stelle: Option<&str>,
) -> i64 {
    let b: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, ?1, ?1, 'h') RETURNING id",
    )
    .bind(name)
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle, \
                zugewiesen_at, fuehrungsstelle, fuehrungsfunktion) \
             VALUES (?, ?, ?, '2026-11-20 08:15:00', ?, ?)",
    )
    .bind(e)
    .bind(b)
    .bind(rolle)
    .bind(stelle)
    .bind(funktion)
    .execute(pool)
    .await
    .unwrap();
    b
}

/// Ein Konto der Org 1 ohne Mitgliedschaft.
pub async fn konto_0438(pool: &SqlitePool, name: &str) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, ?1, ?1, 'h') RETURNING id",
    )
    .bind(name)
    .fetch_one(pool)
    .await
    .unwrap()
}
