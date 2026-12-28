//! Teil von `abloesung::repo` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

pub mod fristen;
pub mod lesen;

pub use fristen::*;
pub use lesen::*;
