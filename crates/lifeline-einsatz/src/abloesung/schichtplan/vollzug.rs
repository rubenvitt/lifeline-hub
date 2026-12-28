//! Teil von `abloesung::schichtplan::vollzug` in Fach A (LLH-2699, ADR-0204): nur, was Module hier
//! brauchen. Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben
//! Pfad weiter.

use crate::wire_enum::wire_enum;
use serde::Serialize;
use utoipa::ToSchema;

wire_enum! {
    /// Art eines Wechsels aus dem Plan (`einsatz_plan_wechsel.art`). Wire == `as_str()`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, ToSchema)]
    pub enum WechselArt {
        /// An einem UHS-Block: Kräfte kommen an die UHS und gehen.
        Uhs => "uhs",
        /// Beginn eines Pausenblocks: Pausenstatus.
        PauseBeginn => "pause_beginn",
        /// Ende eines Pausenblocks: der gemerkte Status zurück.
        PauseEnde => "pause_ende",
    }
    try_from = |s| format!("Ungültige Art eines Wechsels: {s}");
}
