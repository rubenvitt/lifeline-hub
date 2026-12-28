//! Teil von `dokument::eingang::anzeige` in Fach A (LLH-2699, ADR-0204): nur, was Module hier
//! brauchen. Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben
//! Pfad weiter.

use crate::error::AppError;
use sqlx::SqliteConnection;

/// Sperrt jede noch nicht gesperrte Anzeige des Einsatzes, ohne ETB-Eintrag: Abschluss,
/// Wiederöffnen und Übergang zum Spiegel schreiben ihren eigenen. `von` fehlt am Spiegel, wo der
/// Abgleich sperrt.
pub async fn sperre_offene_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    von: Option<i64>,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE dokument_eingang_anzeige SET gesperrt = 1, \
           beendet_at = COALESCE(beendet_at, datetime('now')), \
           beendet_von_id = COALESCE(beendet_von_id, ?) \
         WHERE einsatz_id = ? AND gesperrt = 0",
    )
    .bind(von)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}
