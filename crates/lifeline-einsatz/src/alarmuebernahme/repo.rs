//! Teil von `alarmuebernahme::repo` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen.
//! Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad
//! weiter.

use crate::error::AppError;
use sqlx::SqlitePool;

/// Die Org und das Test-Kennzeichen eines Vorschlags (für Hinweise); `None`, wenn es ihn nicht
/// (mehr) gibt.
pub async fn org_von(pool: &SqlitePool, id: i64) -> Result<Option<i64>, AppError> {
    Ok(
        sqlx::query_scalar("SELECT org_id FROM einsatzvorschlag WHERE id = ?")
            .bind(id)
            .fetch_optional(pool)
            .await?,
    )
}
