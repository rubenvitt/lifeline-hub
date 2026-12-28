//! `bereitstellungsraum` über Fach B (LLH-2700, ADR-0204): gibt das Modul aus `lifeline-fuehrung`
//! weiter (`pub use`) und ergänzt, was Module darüber braucht.

pub use lifeline_fuehrung::bereitstellungsraum::*;
pub mod eintreffen;
pub mod stamm_treffer;
