//! Skizzen der Karte ohne Einsatz (LLH-2583, ADR-0182, Entwurf
//! `docs/superpowers/specs/2026-12-13-ip9tsoln-skizzen-karte-ohne-einsatz-design.md`).
//!
//! Eine **Skizze** ist eine benannte Zeichnung eines Kontos auf `/karte`: Flächen und Linien der
//! reinen Zeichnung und freie taktische Zeichen, wie an einer Planung. Gespeichert über den Kern
//! [`crate::zeichnung`] in `skizze_zone` und `skizze_zeichen`.
//!
//! Entscheidungen Ruben (13.12.2026): eigene Skizzen sind privat; geteilt (`geteilt`) liest sie
//! die ganze Organisation. Ändern nur der Ersteller, löschen der Ersteller und an einer geteilten
//! Skizze der Admin. Übernehmen lässt sie sich in einen laufenden Einsatz und in eine Planung,
//! beides als Kopie. Keine Frist: eine Skizze bleibt, bis jemand sie löscht.

use serde::Serialize;
use utoipa::ToSchema;

use crate::lage_zone::LageZoneTyp;
use crate::zeichnung::{ZeichenZeile, ZonenZeile};

pub mod repo;
pub mod zugriff;

/// Länge des Namens einer Skizze (400 darüber), wie die Bezeichnung einer Planung.
pub const NAME_MAX: usize = 200;
/// Höchstzahl der Skizzen je Konto (422 darüber).
pub const SKIZZEN_MAX: i64 = 200;

/// Eine Skizze, wie die Liste und die Seite sie zeigen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema, sqlx::FromRow)]
pub struct Sketch {
    pub id: i64,
    pub name: String,
    /// Für die ganze Organisation lesbar; sonst sieht sie nur der Ersteller.
    pub shared: bool,
    /// Das angemeldete Konto hat sie angelegt: nur dann ändern, teilen und übernehmen bleibt
    /// allen, die sie lesen.
    pub is_own: bool,
    /// Anzeigename des Erstellers.
    pub created_by_name: String,
    /// Löschen darf der Ersteller, an einer geteilten Skizze auch der Admin.
    pub can_delete: bool,
    pub zone_count: i64,
    pub symbol_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// Eine Fläche oder Linie einer Skizze (Form wie `PlanZone`).
// Kein `Eq`: die Kreisangaben sind Gleitkommazahlen.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct SketchZone {
    pub id: i64,
    pub sketch_id: i64,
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

/// Ein freies taktisches Zeichen einer Skizze (Form wie `PlanSymbol`).
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct SketchSymbol {
    pub id: i64,
    pub sketch_id: i64,
    pub lat: f64,
    pub lon: f64,
    /// Kanonische Zeichenbeschreibung (`serializeAnySpec`), wie am freien Zeichen des Einsatzes.
    pub symbol_spec: String,
    pub label: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Was eine Übernahme kopiert hat: so viele Zonen und freie Zeichen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
pub struct SketchTransferResult {
    pub zones: i64,
    pub symbols: i64,
}

impl From<ZonenZeile> for SketchZone {
    fn from(z: ZonenZeile) -> Self {
        SketchZone {
            id: z.id,
            sketch_id: z.besitzer_id,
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

impl From<ZeichenZeile> for SketchSymbol {
    fn from(z: ZeichenZeile) -> Self {
        SketchSymbol {
            id: z.id,
            sketch_id: z.besitzer_id,
            lat: z.lat,
            lon: z.lon,
            symbol_spec: z.zeichen_spec,
            label: z.label,
            created_at: z.erstellt_at,
            updated_at: z.geaendert_at,
        }
    }
}
