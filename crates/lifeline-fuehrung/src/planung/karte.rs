//! Karte der Planung (LLH-2582, ADR-0181): Flächen, Linien und freie taktische Zeichen, die schon
//! vor dem Einsatz an einer Planung gezeichnet werden. Die Übernahme legt sie auf der Lagekarte
//! des neuen Einsatzes an (`lage_zone`, `freies_zeichen`), die Kopie nimmt sie mit, die Löschfrist
//! der Planung räumt sie (CASCADE).
//!
//! **Eigene Tabellen, dieselben Prüfungen.** `planung_zone` und `planung_zeichen` hängen nur an der
//! Planung; Typ × Geometrie, Stützpunkte, Kreis, Farbe, Grenzen und Schreibwege kommen aus dem
//! Kern der Zeichnungen ohne Einsatz ([`crate::zeichnung`], den auch die Skizzen der Karte ohne
//! Einsatz nutzen, LLH-2583). Nur reine Zeichnung (Entscheidung Ruben, 12.12.2026):
//! Gefahrengebiet und Evakuierungsbezirk gibt es nur im Einsatz (422).
//!
//! Jeder Schreibweg prüft in seiner Transaktion, dass die Planung nicht übernommen ist (409), und
//! zählt ihren Stand hoch (LLH-1610). Kein ETB: es gibt keinen Einsatz.

use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

use crate::abloesung::schichtplan::uebernahme::{PaketZeichen, PaketZone};
use crate::error::AppError;
use crate::lage_zone::LageZoneTyp;
use crate::write_retry;
use crate::zeichnung::{self, Ablage, ZeichenZeile, ZonenZeile};

pub use crate::zeichnung::{
    pruefe_typ, NeueZone, NeuesZeichen, ZonenAenderung, ZEICHEN_LABEL_MAX, ZEICHEN_MAX, ZONEN_MAX,
};

/// Ob es den Zonentyp an einer Planung gibt: nur reine Zeichnung, ohne Matrix und Bezirk.
pub fn typ_in_planung(typ: LageZoneTyp) -> bool {
    zeichnung::typ_ohne_einsatz(typ)
}

/// Eine Fläche oder Linie der Planung.
// Kein `Eq`: die Kreisangaben sind Gleitkommazahlen.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct PlanZone {
    pub id: i64,
    pub plan_id: i64,
    #[schema(value_type = LageZoneTyp)]
    pub kind: LageZoneTyp,
    /// `Polygon` oder `LineString`.
    pub geometry_type: String,
    /// GeoJSON-Geometrie als Text, wie an der Lagezone.
    pub geometry: String,
    pub label: Option<String>,
    /// `#rrggbb`, nur an einer freien Skizze.
    pub color: Option<String>,
    pub note: Option<String>,
    /// Kreis um einen Punkt: alle drei gesetzt oder alle leer (wie an der Lagezone).
    pub circle_center_lat: Option<f64>,
    pub circle_center_lon: Option<f64>,
    pub circle_radius_m: Option<f64>,
    pub created_at: String,
    pub updated_at: String,
}

/// Ein freies taktisches Zeichen der Planung.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct PlanSymbol {
    pub id: i64,
    pub plan_id: i64,
    pub lat: f64,
    pub lon: f64,
    /// Kanonische Zeichenbeschreibung (`serializeAnySpec`), wie am freien Zeichen des Einsatzes.
    pub symbol_spec: String,
    pub label: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl From<ZonenZeile> for PlanZone {
    fn from(z: ZonenZeile) -> Self {
        PlanZone {
            id: z.id,
            plan_id: z.besitzer_id,
            kind: z.typ,
            geometry_type: z.geometrie_typ,
            geometry: z.geometrie,
            label: z.label,
            color: z.farbe,
            note: z.notiz,
            circle_center_lat: z.kreis_mitte_lat,
            circle_center_lon: z.kreis_mitte_lon,
            circle_radius_m: z.kreis_radius_m,
            created_at: z.erstellt_at,
            updated_at: z.geaendert_at,
        }
    }
}

impl From<ZeichenZeile> for PlanSymbol {
    fn from(z: ZeichenZeile) -> Self {
        PlanSymbol {
            id: z.id,
            plan_id: z.besitzer_id,
            lat: z.lat,
            lon: z.lon,
            symbol_spec: z.zeichen_spec,
            label: z.label,
            created_at: z.erstellt_at,
            updated_at: z.geaendert_at,
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Lesen
// ---------------------------------------------------------------------------------------------

/// Alle Flächen und Linien der Planung, älteste zuerst. Den Zugriff prüft der Aufrufer.
pub async fn zonen(pool: &SqlitePool, planung_id: i64) -> Result<Vec<PlanZone>, AppError> {
    let mut conn = pool.acquire().await?;
    Ok(zeichnung::zonen_tx(&mut conn, Ablage::Planung(planung_id))
        .await?
        .into_iter()
        .map(PlanZone::from)
        .collect())
}

/// Alle freien Zeichen der Planung, älteste zuerst. Den Zugriff prüft der Aufrufer.
pub async fn zeichen(pool: &SqlitePool, planung_id: i64) -> Result<Vec<PlanSymbol>, AppError> {
    let mut conn = pool.acquire().await?;
    Ok(
        zeichnung::zeichen_tx(&mut conn, Ablage::Planung(planung_id))
            .await?
            .into_iter()
            .map(PlanSymbol::from)
            .collect(),
    )
}

// ---------------------------------------------------------------------------------------------
// Schreiben: jede Transaktion prüft zuerst `schreibbar_tx` (fremd 404, übernommen 409)
// ---------------------------------------------------------------------------------------------

/// Legt eine Zone an. Fremd oder unbekannt 404, übernommen 409, voll 422.
pub async fn zone_anlegen(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    benutzer_id: i64,
    neu: &NeueZone,
) -> Result<PlanZone, AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        let z =
            zeichnung::zone_anlegen_tx(conn, Ablage::Planung(planung_id), benutzer_id, neu).await?;
        Ok(PlanZone::from(z))
    })
}

/// Ändert eine Zone. Unbekannt 404, übernommen 409, Widerspruch zum Bestand 422.
pub async fn zone_aendern(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    id: i64,
    aenderung: &ZonenAenderung,
) -> Result<PlanZone, AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        let z =
            zeichnung::zone_aendern_tx(conn, Ablage::Planung(planung_id), id, aenderung).await?;
        Ok(PlanZone::from(z))
    })
}

/// Löscht eine Zone. Unbekannt 404, übernommen 409.
pub async fn zone_loeschen(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    id: i64,
) -> Result<(), AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        zeichnung::zone_loeschen_tx(conn, Ablage::Planung(planung_id), id).await
    })
}

/// Legt ein freies Zeichen an. Fremd oder unbekannt 404, übernommen 409, voll 422.
pub async fn zeichen_anlegen(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    benutzer_id: i64,
    neu: &NeuesZeichen,
) -> Result<PlanSymbol, AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        let z = zeichnung::zeichen_anlegen_tx(conn, Ablage::Planung(planung_id), benutzer_id, neu)
            .await?;
        Ok(PlanSymbol::from(z))
    })
}

/// Ändert Beschreibung und/oder Bezeichnung eines Zeichens; der Ort bleibt (wie am Einsatz).
/// Unbekannt 404, übernommen 409.
pub async fn zeichen_aendern(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    id: i64,
    zeichen_spec: Option<&str>,
    label: Option<Option<&str>>,
    erwartet: &zeichnung::ZeichenAltwerte,
) -> Result<PlanSymbol, AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        let z = zeichnung::zeichen_aendern_tx(
            conn,
            Ablage::Planung(planung_id),
            id,
            zeichen_spec,
            label,
            erwartet,
        )
        .await?;
        Ok(PlanSymbol::from(z))
    })
}

/// Löscht ein freies Zeichen. Unbekannt 404, übernommen 409.
pub async fn zeichen_loeschen(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    id: i64,
) -> Result<(), AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        zeichnung::zeichen_loeschen_tx(conn, Ablage::Planung(planung_id), id).await
    })
}

// ---------------------------------------------------------------------------------------------
// Übernahme und Kopie
// ---------------------------------------------------------------------------------------------

/// Die Zeichnungen der Planung, wie die Übernahme sie in den Einsatz bringt.
pub(crate) async fn paket_tx(
    conn: &mut SqliteConnection,
    planung_id: i64,
) -> Result<(Vec<PaketZone>, Vec<PaketZeichen>), AppError> {
    zeichnung::paket_tx(conn, Ablage::Planung(planung_id)).await
}

/// Kopiert die Zeichnungen einer Planung an eine andere (Kopie, LLH-2299): Orte bleiben, wer
/// kopiert, gilt als Urheber.
pub(crate) async fn kopieren_tx(
    conn: &mut SqliteConnection,
    von: i64,
    nach: i64,
    benutzer_id: i64,
) -> Result<(), AppError> {
    zeichnung::kopieren_tx(
        conn,
        Ablage::Planung(von),
        Ablage::Planung(nach),
        benutzer_id,
    )
    .await
    .map(|_| ())
}
