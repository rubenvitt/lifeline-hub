//! Teil von `public_api::einwurf::ablage` in Fach A (LLH-2699, ADR-0204): nur, was Module hier
//! brauchen. Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben
//! Pfad weiter.

/// Höchstlänge der Kennung einer Position in Zeichen.
pub const POSITION_KENNUNG_MAX: usize = 128;
