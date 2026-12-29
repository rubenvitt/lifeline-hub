//! Konto der Regie (LLH-2717, abgestimmt mit LLH-2718): unter ihm legt die Regie digitale Einlagen
//! als Meldung ab, deren Erfasser es ist. Ein Konto ohne Rolle und Passwortweg wie ein Gerätekonto
//! (`geraet::repo::geraetekonto_anlegen`), je Übung eines, angelegt beim ersten Bedarf. Personen-
//! listen blenden es aus (`geraet::repo::OHNE_GERAETEKONTEN`); am Erfasser erkennt man eine
//! gespielte Meldung.

use sqlx::SqliteConnection;

use super::super::Uebungseinsatz;
use crate::error::AppError;

/// Anzeigename des Kontos: steht als Erfasser an jeder digital eingespielten Meldung.
pub const REGIE_ANZEIGENAME: &str = "Übungsregie · gespielt";

/// Das Konto der Regie der Übung `uebung_id`; beim ersten Aufruf in derselben Transaktion
/// angelegt. Die Übung muss zum geprüften Einsatz gehören (sonst 404).
pub async fn regie_konto(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    uebung_id: i64,
) -> Result<i64, AppError> {
    let zeile: Option<(Option<i64>, i64)> = sqlx::query_as(
        "SELECT u.regie_konto_id, e.org_id FROM uebung u JOIN einsatz e ON e.id = u.einsatz_id \
         WHERE u.id = ? AND u.einsatz_id = ?",
    )
    .bind(uebung_id)
    .bind(uebungseinsatz.einsatz_id())
    .fetch_optional(&mut *conn)
    .await?;
    let Some((konto, org_id)) = zeile else {
        return Err(AppError::NotFound);
    };
    if let Some(id) = konto {
        return Ok(id);
    }
    let id = crate::geraet::repo::geraetekonto_anlegen(conn, org_id, REGIE_ANZEIGENAME).await?;
    sqlx::query("UPDATE uebung SET regie_konto_id = ? WHERE id = ?")
        .bind(id)
        .bind(uebung_id)
        .execute(&mut *conn)
        .await?;
    Ok(id)
}
