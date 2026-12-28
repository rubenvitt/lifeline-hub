//! Teil von `public_api::freigabe` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen.
//! Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad
//! weiter.

use sqlx::SqliteConnection;

/// Löscht alle Freigaben eines Einsatzes (beim Abschluss, in dessen Transaktion).
pub async fn delete_fuer_einsatz_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM maschinenzugang_freigabe WHERE einsatz_id = ?")
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}
