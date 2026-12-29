//! Teil von `helfer::pager` in Fach A (LLH-2700, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fuehrung` und gibt diesen Teil unter demselben Pfad weiter.

use serde::Serialize;

/// Der Klartext eines Auftrags für den Mitteilungsdienst der Helfer-App. Kurze Feldnamen wie
/// `ios_push::inhalt::Klartext`; Testvektor in `src-tauri/faelle/helfer-auftrag.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PagerKlartext {
    pub v: u8,
    /// Anzeigename dieser Instanz.
    pub s: String,
    pub art: &'static str,
    /// Einsatz.
    pub e: i64,
    /// Auftrag.
    pub t: i64,
    pub titel: String,
    pub text: String,
    /// Stufe einer Erinnerung (1, 2); fehlt beim ersten Push.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub w: Option<u8>,
}
