//! Teil von `helfer::push` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use sqlx::SqliteConnection;

/// Löscht die Anmeldung der Kopplung (Abmelden, Token ungültig, Ende der Kopplung). Dasselbe wie
/// `loeschen::<HelferPushAnmeldung>` ohne Token in `lifeline-fachmodule`, wo Halter und Versand
/// liegen (LLH-2699, ADR-0204).
pub async fn delete_registration(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<(), AppError> {
    sqlx::query("DELETE FROM helfer_push_anmeldung WHERE kopplung_id = ?")
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}
