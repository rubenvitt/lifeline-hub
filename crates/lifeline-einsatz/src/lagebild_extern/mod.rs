//! Teil von `lagebild_extern` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use sqlx::SqliteConnection;

/// Widerruft jede Freigabe des Einsatzes, die noch wirken könnte (nicht widerrufen, nicht
/// abgelaufen), und liefert ihre Empfänger. Wiederöffnen und Spiegel rufen das (LLH-2197, GER-04):
/// der Abschluss beendet einen Link nur über den Status, und mit dem Rückweg nach `aktiv` lebte er
/// sonst wieder auf (Anwenderdoku `lagebild-extern`, „Gültigkeit“; wie die Gerätekopplung, Spec
/// `einsatz-abschluss`, „Kopplung bleibt beendet“). `von` fehlt am Spiegel, wo der Abgleich
/// widerruft.
pub async fn widerrufe_offene_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    von: Option<i64>,
) -> Result<Vec<String>, AppError> {
    Ok(sqlx::query_scalar(
        "UPDATE lagebild_freigabe SET widerrufen_at = datetime('now'), widerrufen_von = ? \
         WHERE einsatz_id = ? AND widerrufen_at IS NULL \
           AND (gueltig_bis IS NULL OR gueltig_bis > datetime('now')) \
         RETURNING empfaenger",
    )
    .bind(von)
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?)
}
