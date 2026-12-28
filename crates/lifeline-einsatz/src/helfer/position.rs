//! Teil von `helfer::position` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::einsatz::spiegel_filter::nicht_gespiegelt;
use crate::error::AppError;
use crate::ortung::{self, Ortungsziel};
use sqlx::SqliteConnection;

/// Löscht die Personenpositionen aller laufenden Helfer der Organisation (ein Schritt der
/// Transaktion), wenn „Auch Personen orten“ oder „Ortung im Einsatz“ ausgeht. Liefert
/// `(einsatz_id, person_id)` für die Live-Ereignisse nach dem Commit. Spiegel bleiben aus
/// (LLH-2392, Review Focus 1): ihre Personen gehören der führenden Instanz, und der
/// Schutz-Trigger brach sonst den ganzen Schalter mit 409 ab.
pub async fn personen_der_org_loeschen(
    conn: &mut SqliteConnection,
    org_id: i64,
) -> Result<Vec<(i64, i64)>, AppError> {
    let personen: Vec<(i64, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT gk.einsatz_id, gk.person_id FROM geraet_kopplung gk \
         JOIN einsatz e ON e.id = gk.einsatz_id \
         WHERE e.org_id = ? AND gk.ansicht = 'helfer' AND gk.person_id IS NOT NULL \
           AND gk.widerrufen_at IS NULL AND gk.laeuft_ab_at > datetime('now') AND {} \
         ORDER BY gk.id",
        nicht_gespiegelt("gk.einsatz_id")
    )))
    .bind(org_id)
    .fetch_all(&mut *conn)
    .await?;
    for (_, pid) in &personen {
        ortung::loesche_position(conn, Ortungsziel::Person(*pid)).await?;
    }
    Ok(personen)
}
