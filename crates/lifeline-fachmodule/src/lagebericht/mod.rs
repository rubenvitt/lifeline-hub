//! `lagebericht` über Fach B (LLH-2700, ADR-0204): gibt das Modul aus `lifeline-fuehrung` weiter
//! (`pub use`) und ergänzt, was Module darüber braucht.

pub use lifeline_fuehrung::lagebericht::*;
pub mod vorformulieren;
