//! Teil von `ios_push::repo` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use sqlx::SqliteConnection;

/// Löscht die Anmeldungen, die an diesen Sitzungen hängen (Abmelden eines Geräts per
/// „Sitzungen beenden“). Ein bloßer Sitzungsablauf löscht nichts: dort setzt die DB
/// `session_token_hash` auf NULL.
pub async fn loeschen_fuer_sitzungen(
    conn: &mut SqliteConnection,
    token_hashes: &[String],
) -> Result<(), AppError> {
    if token_hashes.is_empty() {
        return Ok(());
    }
    let liste = serde_json::to_string(token_hashes).expect("Textliste serialisierbar");
    sqlx::query(
        "DELETE FROM ios_push_anmeldung \
         WHERE session_token_hash IN (SELECT value FROM json_each(?))",
    )
    .bind(liste)
    .execute(conn)
    .await?;
    Ok(())
}

/// Löscht alle Anmeldungen eines Nutzers.
pub async fn loeschen_fuer_benutzer(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
) -> Result<(), AppError> {
    sqlx::query("DELETE FROM ios_push_anmeldung WHERE benutzer_id = ?")
        .bind(benutzer_id)
        .execute(conn)
        .await?;
    Ok(())
}

/// Löscht alle Anmeldungen eines Nutzers außer denen an der Sitzung `behaltener_hash` („alle
/// anderen Sitzungen beenden“: das eigene Gerät pusht weiter). Auch Anmeldungen ohne Sitzung
/// (abgelaufen, `session_token_hash` NULL) gehen mit: gerade das verlorene Gerät hat oft keine
/// gültige Sitzung mehr. `None` löscht alle des Nutzers.
pub async fn loeschen_fuer_benutzer_ausser(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
    behaltener_hash: Option<&str>,
) -> Result<(), AppError> {
    sqlx::query(
        "DELETE FROM ios_push_anmeldung \
         WHERE benutzer_id = ? AND (? IS NULL OR session_token_hash IS NOT ?)",
    )
    .bind(benutzer_id)
    .bind(behaltener_hash)
    .bind(behaltener_hash)
    .execute(conn)
    .await?;
    Ok(())
}
