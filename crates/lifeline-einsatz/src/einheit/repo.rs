//! Teil von `einheit::repo` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use sqlx::SqliteConnection;

/// Jeder Schreibweg an einer Einheit fragt zuerst hier (LLH-1079, design.md D6): `NotFound`,
/// wenn sie nicht zum Einsatz gehört, `Conflict` (Lebenszyklus), wenn sie aufgelöst ist. Eine
/// aufgelöste Einheit wird nicht wieder aktiv (design.md D5).
pub async fn require_aktiv_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
) -> Result<(), AppError> {
    let aufgeloest: Option<Option<String>> = sqlx::query_scalar(
        "SELECT aufgeloest_at FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
    )
    .bind(id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    match aufgeloest.ok_or(AppError::NotFound)? {
        None => Ok(()),
        Some(_) => Err(aufgeloest_conflict()),
    }
}

/// Der 409 an einer aufgelösten Einheit (Lebenszyklus, `src/AGENTS.md`).
pub fn aufgeloest_conflict() -> AppError {
    AppError::Conflict("Die Einheit ist aufgelöst".into())
}
