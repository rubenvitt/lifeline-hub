//! Teil von `lage_zone` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

/// Bezeichnung einer Zone (`label`, LLH-1531): steht wörtlich im System-ETB („Lagezone «…»
/// eingerichtet“) und wird beim Anlegen die Bezeichnung eines neuen Gefahrengebiets
/// ([`crate::gefahr::GEBIET_LABEL_MAX`]). Kurz wie die übrigen Bezeichnungen.
pub const LABEL_MAX: usize = 200;
