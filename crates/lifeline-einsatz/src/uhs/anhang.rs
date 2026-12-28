//! Teil von `uhs::anhang` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::anhang::erfassung::ErfassungsAblage;

/// Deskriptor des UHS-Linkers für den Kern.
pub const UHS_ABLAGE: ErfassungsAblage = ErfassungsAblage {
    linker: "uhs_anhang",
    besitzer_spalte: "uhs_id",
    besitzer_tabelle: "uhs",
    storniert_meldung: "Unfallhilfsstelle ist storniert",
};
