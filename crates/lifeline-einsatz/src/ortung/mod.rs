//! Teil von `ortung` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use crate::live::{LiveEvent, LiveHub};
use crate::wire_enum::wire_enum;
use chrono::{DateTime, TimeDelta, Utc};
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use utoipa::ToSchema;

pub mod kopplung;
pub mod uebernahme;

/// Wo eine Position landet: Kennung der Zeile in `einsatz_einheit`, `einsatz_fahrzeug` oder
/// `einsatz_personal`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ortungsziel {
    Einheit(i64),
    Fahrzeug(i64),
    Person(i64),
}

impl Ortungsziel {
    fn tabelle(self) -> &'static str {
        match self {
            Self::Einheit(_) => "einsatz_einheit",
            Self::Fahrzeug(_) => "einsatz_fahrzeug",
            Self::Person(_) => "einsatz_personal",
        }
    }

    fn id(self) -> i64 {
        match self {
            Self::Einheit(id) | Self::Fahrzeug(id) | Self::Person(id) => id,
        }
    }
}

/// Wie weit die Uhr eines Geräts vorgehen darf, bevor sein Zeitpunkt der Serverzeit weicht.
pub const VORLAUF: TimeDelta = TimeDelta::seconds(60);

/// Liest einen Zeitpunkt als RFC 3339 (mit Versatz) oder im kanonischen Format (UTC).
pub fn lies_zeitpunkt(s: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(s)
        .map(|t| t.with_timezone(&Utc))
        .ok()
        .or_else(|| crate::zeit::parse_utc(s))
}

/// Klemmt den Zeitpunkt eines Geräts: mehr als 60 s in der Zukunft (gemessen an `jetzt`) wird
/// `jetzt`, sonst bleibt er unverändert. Ein unlesbarer Gerätezeitpunkt wird ebenfalls `jetzt`.
pub fn klemme_zeitpunkt(geraet: &str, jetzt: &str) -> String {
    match (lies_zeitpunkt(geraet), lies_zeitpunkt(jetzt)) {
        (Some(g), Some(j)) if g - j <= VORLAUF => geraet.to_string(),
        (Some(_), None) => geraet.to_string(),
        _ => jetzt.to_string(),
    }
}

/// Schreibt eine Position an das Ziel. `true` = geschrieben, `false` = älter als die gespeicherte
/// und verworfen (gleich alt wird geschrieben). Verworfen wird nur eine automatische Quelle; mit
/// `Manuell` gilt die Position immer, wie an den Handwegen.
///
/// - `zeitpunkt` als RFC 3339 oder kanonisch; unlesbar → `Validation` (400). Gespeichert wird
///   er kanonisch, damit die Textsortierung der Spalte stimmt.
/// - Koordinate außerhalb des Bereichs → `UnprocessableEntity` (422, `pruefe_koordinate`).
/// - Fremdes Ziel → `NotFound`; beendetes oder aufgelöstes Ziel → `Conflict` (LLH-1079).
pub async fn schreibe_position(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ziel: Ortungsziel,
    lat: f64,
    lon: f64,
    zeitpunkt: &str,
    quelle: Positionsquelle,
) -> Result<bool, AppError> {
    crate::routen_support::pruefe_koordinate(Some(lat), Some(lon), "lat", "lon")?;
    let zeitpunkt = lies_zeitpunkt(zeitpunkt)
        .map(crate::zeit::formatiere_utc)
        .ok_or_else(|| AppError::Validation("Ungültiger Zeitpunkt der Position".into()))?;
    match ziel {
        Ortungsziel::Einheit(id) => {
            crate::einheit::repo::require_aktiv_tx(conn, einsatz_id, id).await?
        }
        Ortungsziel::Fahrzeug(id) => {
            crate::fahrzeug::disposition_repo::require_aktiv_tx(conn, einsatz_id, id).await?
        }
        Ortungsziel::Person(id) => {
            crate::personal::disposition_repo::require_aktiv_tx(conn, einsatz_id, id).await?
        }
    }
    let sql = format!(
        "UPDATE {} SET lat = ?, lon = ?, position_quelle = ?, position_aktualisiert_at = ? \
         WHERE id = ? AND einsatz_id = ? \
           AND (? OR position_aktualisiert_at IS NULL OR position_aktualisiert_at <= ?)",
        ziel.tabelle()
    );
    let betroffen = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(lat)
        .bind(lon)
        .bind(quelle.as_str())
        .bind(&zeitpunkt)
        .bind(ziel.id())
        .bind(einsatz_id)
        .bind(quelle == Positionsquelle::Manuell)
        .bind(&zeitpunkt)
        .execute(&mut *conn)
        .await?
        .rows_affected();
    Ok(betroffen > 0)
}

/// Löscht die Position am Ziel (`lat`/`lon` auf NULL); Quelle und Zeitpunkt bleiben als Hinweis,
/// woher die letzte Position kam. Kein Fehler, wenn die Zeile fehlt.
pub async fn loesche_position(
    conn: &mut SqliteConnection,
    ziel: Ortungsziel,
) -> Result<(), AppError> {
    let sql = format!(
        "UPDATE {} SET lat = NULL, lon = NULL WHERE id = ?",
        ziel.tabelle()
    );
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(ziel.id())
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Wie [`publiziere`], für Wege ohne `AppState`, etwa den Stammdaten-Abgleich am Spiegel
/// (LLH-2162, `instanz::melden`). Dieselben Ereignisse wie `sse_einheit`, `sse_fahrzeug` und
/// `sse_personal` an den Handwegen.
pub fn publiziere_live(live: &LiveHub, einsatz_id: i64, ziel: Ortungsziel) {
    let (ereignis, feld) = match ziel {
        Ortungsziel::Einheit(_) => (LiveEvent::Einheit, "einheit_id"),
        Ortungsziel::Fahrzeug(_) => (LiveEvent::Fahrzeug, "fahrzeug_id"),
        Ortungsziel::Person(_) => (LiveEvent::Personal, "personal_id"),
    };
    live.publiziere_objekt(einsatz_id, ereignis, feld, ziel.id());
}

wire_enum! {
    /// Woher eine Position stammt; Wire- und Spaltenwert (`position_quelle`, CHECK in Migration
    /// 0377) `manuell`, `einwurf`, `helfer`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
    pub enum Positionsquelle {
        /// Von Hand auf der Lagekarte gesetzt.
        Manuell => "manuell",
        /// Über den Einwurf (LLH-1654/LLH-2091).
        Einwurf => "einwurf",
        /// Von der Helfer-App gesendet.
        Helfer => "helfer",
    }
}
