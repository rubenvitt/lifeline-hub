//! `fahrzeug` über Fach A (LLH-2699, ADR-0204): gibt das Modul aus `lifeline-einsatz` weiter
//! (`pub use`) und ergänzt, was Module darüber braucht.

pub use lifeline_einsatz::fahrzeug::*;
pub mod disposition_repo;
pub mod divera;
pub mod status_setzen;
