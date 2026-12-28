//! Teil von `helfer::einladung` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use sqlx::SqliteConnection;

/// Widerruft jede noch nicht abgelaufene Einladung des Einsatzes. Wiederöffnen und Spiegel rufen
/// das (LLH-2197, GER-04): der Abschluss beendet eine Einladung nur über die Prüfung „Einsatz
/// aktiv“, und mit dem Rückweg nach `aktiv` nähme der alte QR sonst wieder Anmeldungen an.
pub async fn widerrufe_offene(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE helfer_einladung SET widerrufen_at = datetime('now') \
         WHERE einsatz_id = ? AND widerrufen_at IS NULL AND laeuft_ab_at > datetime('now')",
    )
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}
