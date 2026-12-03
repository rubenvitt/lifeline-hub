//! Das ELW verarbeitet die Meldungen, die der Hub im Abgleich zustellt (LLH-2392, ADR-0153).
//!
//! Noch ohne Wirkung: Jede Meldung wird quittiert und verworfen. Die Quittungen gehen mit der
//! nächsten Runde des Abgleichs an den Hub (`helfer_meldung_quittungen`), der sie dann aus seinem
//! Ausgang löscht.

use super::HelferMeldung;
use crate::error::AppError;
use crate::instanz::repo::KopplungZeile;
use sqlx::SqlitePool;

/// Verarbeitet die Meldungen einer Antwort des Hubs und liefert die Kennungen der Meldungen, die
/// das ELW quittiert. Außerhalb der Schreibtransaktion des Abgleichs; `router` führt später
/// Schritte über die eigenen Routen aus, wie `spiegel::antrag::ausfuehren`.
pub async fn verarbeite_meldungen(
    _pool: &SqlitePool,
    _router: Option<&axum::Router>,
    _kopplung: &KopplungZeile,
    meldungen: &[HelferMeldung],
) -> Result<Vec<i64>, AppError> {
    // Eine unbekannte Art (neuerer Hub) wird quittiert und verworfen, sonst stellte der Hub sie
    // 24 h lang jede Runde neu zu.
    let unbekannt = meldungen.iter().filter(|m| m.art().is_none()).count();
    if unbekannt > 0 {
        tracing::debug!(
            unbekannt,
            "Vermittlung: Meldungen unbekannter Art verworfen"
        );
    }
    Ok(meldungen.iter().map(|m| m.id).collect())
}
