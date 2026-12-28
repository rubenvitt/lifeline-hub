//! Drehbuch des Trainingsmodus (LLH-2716, Teil 2 von 11; Entwurf
//! `docs/superpowers/specs/2026-12-28-ddnwvlyz-uebung-drehbuch-design.md`).
//!
//! Ein Drehbuch gehört der Organisation: Kopf, Besetzung (Rollen mit Rollenart und Werten des
//! Ablaufmodells) und Einlagen. Es ist ein JSON-Dokument im Dateiformat [`format`]; Datei,
//! Speicher und Verteilung an gekoppelte Instanzen tragen dasselbe Dokument. Lesen und Schreiben
//! in den Stammdaten dürfen System-Admin und Führungskraft der Org (Übende sollen es nicht vorher
//! lesen). Beim Vorbereiten einer Übung legt [`crate::uebung::repo::vorbereiten`] eine Abschrift
//! in die Übung; Rollen und Einlagen bekommen dort eigene Zeilen.

pub mod format;
pub mod repo;

use serde::Serialize;
use utoipa::ToSchema;

pub use format::{Drehbuch, Einlageweg, Reaktion, Rollenart};

/// Höchstzahl Drehbücher je Organisation.
pub const DREHBUECHER_JE_ORG_MAX: i64 = 200;

/// Eine Rolle in der Übersicht eines Drehbuchs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct DrehbuchRolleKopf {
    pub role: String,
    pub kind: Rollenart,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub suggest: Option<String>,
}

/// Übersicht eines Drehbuchs ohne Einlagen: Liste in den Stammdaten und Auswahl beim Vorbereiten.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct DrehbuchKopf {
    pub id: i64,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub cast: Vec<DrehbuchRolleKopf>,
    /// Zahl der Einlagen.
    pub inject_count: usize,
    /// Übungszeit der letzten Einlage in Millisekunden.
    pub duration_ms: i64,
}

impl DrehbuchKopf {
    pub fn aus(id: i64, d: &Drehbuch) -> Self {
        DrehbuchKopf {
            id,
            title: d.title.clone(),
            description: d.description.clone(),
            cast: d
                .cast
                .iter()
                .map(|r| DrehbuchRolleKopf {
                    role: r.role.clone(),
                    kind: r.kind,
                    suggest: r.suggest.clone(),
                })
                .collect(),
            inject_count: d.injects.len(),
            duration_ms: d.dauer_ms(),
        }
    }
}

/// Ein Drehbuch mit seiner id, wie es der Editor liest und schreibt.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct GespeichertesDrehbuch {
    pub id: i64,
    pub script: Drehbuch,
}

#[cfg(test)]
mod tests;
