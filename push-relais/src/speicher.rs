use anyhow::Result;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::Rng;
use sha2::{Digest, Sha256};
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions},
    SqlitePool,
};
use std::{str::FromStr, time::Duration};
use subtle::ConstantTimeEq;

pub struct Zugang {
    pub server_id: String,
    pub geheimnis: String,
}

/// Wann ein Zugang verfällt (LLH-2209, ADR-0130). Gesperrte verfallen nie.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fristen {
    /// Ohne jede Sendung: ab `erstellt_at`.
    pub ohne_sendung: Duration,
    /// Mit Sendung: ab der letzten (`zuletzt_at`).
    pub nach_letzter_sendung: Duration,
}

impl Default for Fristen {
    fn default() -> Self {
        Self {
            ohne_sendung: Duration::from_secs(7 * 86_400),
            nach_letzter_sendung: Duration::from_secs(365 * 86_400),
        }
    }
}

/// Bedingung „verfallen“ über einer Zeile von `server`; bindet die Modifikatoren aus
/// [`modifikatoren`]. Die Zeiten liegen als `YYYY-MM-DDTHH:MM:SSZ` (UTC, feste Breite) vor; die
/// Grenze entsteht mit `strftime` im selben Format, so stimmt der Textvergleich mit der Zeit
/// überein. `zuletzt_at < …` ist bei NULL nie wahr. Ein Makro, damit die Abfragen feste Texte
/// bleiben.
macro_rules! verfallen {
    () => {
        "gesperrt_at IS NULL AND ( \
         (zuletzt_at IS NULL AND erstellt_at < strftime('%Y-%m-%dT%H:%M:%SZ','now',?)) \
         OR zuletzt_at < strftime('%Y-%m-%dT%H:%M:%SZ','now',?))"
    };
}

/// SQLite-Modifikatoren der Fristen, in der Reihenfolge von `verfallen!()`.
fn modifikatoren(fristen: &Fristen) -> [String; 2] {
    [fristen.ohne_sendung, fristen.nach_letzter_sendung]
        .map(|d| format!("-{} seconds", d.as_secs()))
}

/// Löscht alle verfallenen Zugänge (beim Registrieren und beim Start); liefert ihre Zahl.
pub async fn verfallene_loeschen(pool: &SqlitePool, fristen: &Fristen) -> Result<u64> {
    let [ohne, nach] = modifikatoren(fristen);
    Ok(
        sqlx::query(concat!("DELETE FROM server WHERE ", verfallen!()))
            .bind(ohne)
            .bind(nach)
            .execute(pool)
            .await?
            .rows_affected(),
    )
}

/// Löscht den Zugang, wenn er verfallen ist; `true`, wenn er es war. Der Sendeaufruf behandelt
/// ihn dann wie unbekannt.
pub async fn verfallenen_zugang_loeschen(
    pool: &SqlitePool,
    server_id: &str,
    fristen: &Fristen,
) -> Result<bool> {
    let [ohne, nach] = modifikatoren(fristen);
    Ok(sqlx::query(concat!(
        "DELETE FROM server WHERE id = ? AND ",
        verfallen!()
    ))
    .bind(server_id)
    .bind(ohne)
    .bind(nach)
    .execute(pool)
    .await?
    .rows_affected()
        > 0)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pruefung {
    Gueltig,
    Unbekannt,
    Gesperrt,
}

/// Öffnet (und legt bei Bedarf an) die Datenbank und führt die Migrationen aus.
pub async fn oeffnen(pfad: &str) -> Result<SqlitePool> {
    let optionen = if pfad == ":memory:" {
        SqliteConnectOptions::from_str("sqlite::memory:")?
    } else {
        SqliteConnectOptions::new()
            .filename(pfad)
            .create_if_missing(true)
    };
    // In-Memory-DB gehört genau einer Verbindung.
    let max = if pfad == ":memory:" { 1 } else { 5 };
    let pool = SqlitePoolOptions::new()
        .max_connections(max)
        .connect_with(optionen)
        .await?;
    sqlx::migrate!("./migrations").run(&pool).await?;
    Ok(pool)
}

fn zufall_base64url() -> String {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

fn hash_hex(geheimnis: &str) -> String {
    let digest = Sha256::digest(geheimnis.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

pub async fn registrieren(
    pool: &SqlitePool,
    kontakt: Option<&str>,
    version: &str,
) -> Result<Zugang> {
    let server_id = zufall_base64url();
    let geheimnis = zufall_base64url();
    // Zeit als RFC 3339 in UTC, von SQLite gesetzt.
    sqlx::query(
        "INSERT INTO server (id, geheimnis_hash, kontakt, version, erstellt_at) \
         VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now'))",
    )
    .bind(&server_id)
    .bind(hash_hex(&geheimnis))
    .bind(kontakt)
    .bind(version)
    .execute(pool)
    .await?;
    Ok(Zugang {
        server_id,
        geheimnis,
    })
}

pub async fn pruefen(pool: &SqlitePool, server_id: &str, geheimnis: &str) -> Result<Pruefung> {
    let zeile: Option<(String, Option<String>)> =
        sqlx::query_as("SELECT geheimnis_hash, gesperrt_at FROM server WHERE id = ?")
            .bind(server_id)
            .fetch_optional(pool)
            .await?;
    let Some((gespeichert, gesperrt)) = zeile else {
        return Ok(Pruefung::Unbekannt);
    };
    let gleich: bool = gespeichert
        .as_bytes()
        .ct_eq(hash_hex(geheimnis).as_bytes())
        .into();
    if !gleich {
        return Ok(Pruefung::Unbekannt);
    }
    Ok(if gesperrt.is_some() {
        Pruefung::Gesperrt
    } else {
        Pruefung::Gueltig
    })
}

/// `true`, wenn der Server existiert.
pub async fn sperren(pool: &SqlitePool, server_id: &str) -> Result<bool> {
    Ok(sqlx::query(
        "UPDATE server SET gesperrt_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?",
    )
    .bind(server_id)
    .execute(pool)
    .await?
    .rows_affected()
        > 0)
}

/// `true`, wenn der Server existiert.
pub async fn entsperren(pool: &SqlitePool, server_id: &str) -> Result<bool> {
    Ok(
        sqlx::query("UPDATE server SET gesperrt_at = NULL WHERE id = ?")
            .bind(server_id)
            .execute(pool)
            .await?
            .rows_affected()
            > 0,
    )
}
