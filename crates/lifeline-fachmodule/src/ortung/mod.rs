//! Positionsbaustein (Helfer-App, Spec `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`,
//! Abschnitt „Ortung der Organisation und Positionsbaustein“): die eine Schreibstelle für
//! automatische Positionen an Einheit, Fahrzeug und Person.
//!
//! - Jede Position trägt ihre Quelle (`position_quelle`) und ihren Zeitpunkt
//!   (`position_aktualisiert_at`, kanonisches Format aus [`crate::zeit`]).
//! - Eine automatische Position, die älter ist als die gespeicherte, wird verworfen. Das gilt nur
//!   hier: die Handwege (`PATCH …/position`) schreiben mit Quelle `manuell` und der Serverzeit
//!   und werden nie verworfen.
//! - Geschrieben wird mit einem einfachen `UPDATE` wie an den Handwegen; an einem gespiegelten
//!   Einsatz bricht der Schutz-Trigger es ab (`einsatz_ist_spiegel`), und das Änderungslog nimmt
//!   die neuen Spalten über das Schema mit.
//! - Das Live-Ereignis löst der Aufrufer nach dem Commit mit [`publiziere`] aus.
//!
//! Fahrzeugortung aus dem Einwurf (LLH-2091, ADR-0103, Entwurf
//! `docs/superpowers/specs/2026-11-24-fjftaovq-fahrzeugortung-design.md`): [`kopplung`] bindet
//! ein Einsatzfahrzeug an eine Kennung eines Einwurf-Zugangs, [`uebernahme`] schreibt deren
//! Position über diesen Baustein mit Quelle `einwurf`.

// Teil in Fach A (LLH-2699, ADR-0204).
pub use lifeline_einsatz::ortung::*;

use crate::app_zustand::AppState;

/// Live-Ereignis der Lagekarte für das Ziel, dasselbe wie an den Handwegen. Nach dem Commit
/// rufen.
pub fn publiziere(state: &AppState, einsatz_id: i64, ziel: Ortungsziel) {
    publiziere_live(&state.live, einsatz_id, ziel);
}

pub mod fern;
pub use lifeline_einsatz::ortung::kopplung;
pub mod uebernahme;
