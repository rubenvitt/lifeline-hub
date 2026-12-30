//! Teil von `ios_push::relais` in Fach A (LLH-2700, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use serde::{Deserialize, Serialize};

/// APNs-Umgebung des Geräte-Tokens.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Umgebung {
    Sandbox,
    Production,
}
