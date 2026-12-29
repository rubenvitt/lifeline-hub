//! Teil von `einheit::mitglied_repo` in Fach A (LLH-2700, ADR-0204): nur, was Module hier brauchen.
//! Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad
//! weiter.

use crate::error::AppError;
use crate::staerke::{Staerke, StaerkePosition};
use sqlx::{SqliteConnection, SqlitePool};
use std::collections::HashMap;

/// Die Einheiten, deren Anzeige eine Dispositionszeile trägt: als Mitglied oder als Führer. Wer
/// die Zeile löscht, fragt vorher; das Ereignis `einheit` muss der Aufrufer melden, `personal`
/// erreicht Einheiten-Leser ohne Personalrecht nicht (LLH-1178).
pub async fn load_betroffene_einheiten_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ep_id: i64,
) -> Result<Vec<i64>, AppError> {
    let ids = sqlx::query_scalar(
        "SELECT id FROM einsatz_einheit WHERE einsatz_id = ? AND aufgeloest_at IS NULL \
         AND (fuehrer_id = ? OR id = (SELECT einheit_id FROM einsatz_personal WHERE id = ?)) \
         ORDER BY id",
    )
    .bind(einsatz_id)
    .bind(ep_id)
    .bind(ep_id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(ids)
}

/// Eigene Ist-Stärke ALLER Einheiten eines Einsatzes in EINER Abfrage (kein N+1,
/// LFH-225/F23), gruppiert je `einheit_id`. Gleiche Auflösung/Filterung wie
/// `ist_staerke`; Einheiten ohne aktives Personal fehlen in der Map — der Aufrufer
/// setzt dafür `0/0/0`.
pub async fn ist_staerke_map(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<HashMap<i64, Staerke>, AppError> {
    let zeilen: Vec<(i64, Option<String>)> = sqlx::query_as(
        "SELECT ep.einheit_id, COALESCE(ep.staerke_position, p.staerke_position) \
         FROM einsatz_personal ep LEFT JOIN personal p ON p.id = ep.personal_id \
         WHERE ep.beendet_at IS NULL \
           AND ep.einheit_id IN (SELECT id FROM einsatz_einheit \
                                 WHERE einsatz_id = ? AND aufgeloest_at IS NULL)",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut positionen: HashMap<i64, Vec<Option<StaerkePosition>>> = HashMap::new();
    for (einheit_id, position) in zeilen {
        positionen
            .entry(einheit_id)
            .or_default()
            .push(position.as_deref().and_then(StaerkePosition::parse));
    }
    Ok(positionen
        .into_iter()
        .map(|(einheit_id, ps)| (einheit_id, Staerke::from_positions(ps.into_iter())))
        .collect())
}
