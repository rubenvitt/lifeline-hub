//! Teil von `kraefte_disposition` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen.
//! Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad
//! weiter.

/// Grund: die ID ist unbekannt oder gehört einer anderen Organisation.
pub const GRUND_UNBEKANNT: &str = "unbekannt";

/// IDs als JSON-Array für `json_each(?)`.
pub fn ids_json(ids: &[i64]) -> String {
    serde_json::to_string(ids).expect("Zahlenliste ist serialisierbar")
}
