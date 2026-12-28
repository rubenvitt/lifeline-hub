//! Teil von `drohne::repo` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use sqlx::SqliteConnection;

/// Räumt alle Zuschaltungen eines Einsatzes ab (Abschluss, Spiegel) und nennt die betroffenen
/// Adapter, damit der Aufrufer nach dem Commit den Store nachführt. Ein abgeschlossener Einsatz
/// hält keine Quelle mehr; wird er wieder geöffnet, beginnt er ohne Zuschaltung.
pub async fn delete_for_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Vec<String>, AppError> {
    Ok(
        sqlx::query_scalar("DELETE FROM adapter_einsatz WHERE einsatz_id = ? RETURNING adapter_id")
            .bind(einsatz_id)
            .fetch_all(conn)
            .await?,
    )
}
