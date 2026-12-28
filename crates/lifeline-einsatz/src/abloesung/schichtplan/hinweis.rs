//! Teil von `abloesung::schichtplan::hinweis` in Fach A (LLH-2699, ADR-0204): nur, was Module hier
//! brauchen. Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben
//! Pfad weiter.

use super::wechselpunkte::BlockGrenzen;
use super::Posten;
use crate::error::AppError;
use sqlx::SqliteConnection;

/// Die Blöcke des Plans eines Einsatzes, soweit die Wechselpunkte sie brauchen.
pub async fn grenzen_laden(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Vec<BlockGrenzen>, AppError> {
    let zeilen: Vec<(i64, String, Option<i64>, Option<i64>, String, String)> = sqlx::query_as(
        "SELECT id, posten_art, einheit_id, uhs_id, von, bis FROM einsatz_planschicht \
         WHERE einsatz_id = ?",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(zeilen
        .into_iter()
        .filter_map(|(id, art, einheit, uhs, von, bis)| {
            Some(BlockGrenzen {
                id,
                posten: Posten::aus_spalten(&art, einheit, uhs)?,
                von: crate::zeit::parse_utc(&von)?,
                bis: crate::zeit::parse_utc(&bis)?,
            })
        })
        .collect())
}
