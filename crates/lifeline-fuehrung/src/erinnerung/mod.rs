//! `erinnerung` über Fach A (LLH-2699, ADR-0204): gibt das Modul aus `lifeline-einsatz` weiter
//! (`pub use`) und ergänzt, was Module darüber braucht.

pub use lifeline_einsatz::erinnerung::*;
pub mod benachrichtigung;
pub mod scheduler;
