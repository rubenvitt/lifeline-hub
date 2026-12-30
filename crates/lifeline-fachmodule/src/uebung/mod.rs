//! `uebung` über Fach A (LLH-2699, ADR-0204): gibt das Modul aus `lifeline-einsatz` weiter
//! (`pub use`) und ergänzt den Takt der Regie (LLH-2717), der Meldungen live zustellt und dafür
//! den `AppState` braucht.

pub use lifeline_einsatz::uebung::*;

pub mod sprachmodell;
pub mod takt;
