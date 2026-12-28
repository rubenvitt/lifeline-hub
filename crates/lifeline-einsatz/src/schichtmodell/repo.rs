//! Teil von `schichtmodell::repo` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen.
//! Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad
//! weiter.

use crate::error::AppError;
use sqlx::SqliteConnection;

/// Einsatzanlage (`einsatz::repo::anlegen_tx`): kopiert ein Modell als Vorgabe an den neuen
/// Einsatz. Rangfolge (LLH-1313, design.md D4): das Modell der Einsatz-Vorlage (`modell_id`),
/// sonst die Vorgabe der Organisation, sonst keins (keine erfundene Zahl). `modell_id` stammt aus
/// einer Vorlage derselben Organisation; die Org-Bedingung bleibt trotzdem im WHERE.
pub async fn copy_vorgabe_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    org_id: i64,
    modell_id: Option<i64>,
    benutzer_id: i64,
) -> Result<(), AppError> {
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO einsatz_schichtmodell (einsatz_id, {WERTE_SPALTEN}, geaendert_von_id) \
         SELECT ?1, {WERTE_SPALTEN}, ?2 FROM schichtmodell \
         WHERE org_id = ?3 AND (id = ?4 OR (?4 IS NULL AND ist_vorgabe = 1))"
    )))
    .bind(einsatz_id)
    .bind(benutzer_id)
    .bind(org_id)
    .bind(modell_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

pub const WERTE_SPALTEN: &str = "bezeichnung, typ, rhythmus_minuten, wechselzeiten, \
     mindestdauer_minuten, vorwarnung_minuten, planungsvorlauf_minuten";
