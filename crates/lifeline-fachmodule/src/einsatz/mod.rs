//! `einsatz` über Fach A (LLH-2699, ADR-0204): gibt das Modul aus `lifeline-einsatz` weiter
//! (`pub use`) und ergänzt, was Module darüber braucht.

pub use lifeline_einsatz::einsatz::*;
pub mod abschluss;
pub mod archiv;
pub mod ausfall;
pub mod fuehrungsstelle;
pub mod purge_scheduler;
#[cfg(test)]
mod schwaerzung_tests;
pub mod zaehler;
