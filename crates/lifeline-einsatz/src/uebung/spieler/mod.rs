//! Gespielte Stellen des Trainingsmodus (Teil 4, LLH-2718). Bis dieser Teil steht, liegen hier nur
//! das Konto der Regie ([`konto`], gebraucht von den digitalen Einlagen, LLH-2717) und die Stelle,
//! an der der Takt der Regie (`uebung::takt`) die gespielten Stellen je Übung aufruft ([`takt`]).

pub mod konto;

use chrono::{DateTime, Utc};
use sqlx::SqlitePool;

use crate::error::AppError;

/// Ein Schritt der gespielten Stellen einer laufenden Übung, je Takt der Regie nach deren
/// Einlagen. Noch leer: Teil 4 (LLH-2718) setzt hier seinen Rahmen ein.
pub async fn takt(
    _pool: &SqlitePool,
    _router: &axum::Router,
    _uebung_id: i64,
    _jetzt: DateTime<Utc>,
) -> Result<(), AppError> {
    Ok(())
}
