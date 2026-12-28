//! Teil von `planung::zugriff` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::auth::Benutzer;

/// Ob der Benutzer Planungen lesen und schreiben darf.
pub fn darf_planen(benutzer: &Benutzer) -> bool {
    benutzer.darf_einsatz_anlegen()
}
