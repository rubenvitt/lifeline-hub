//! Teil von `helfer::alarm` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use sqlx::SqliteConnection;

/// Der ETB-Eintrag zum Ende eines Alarms mit den Zählungen der Antworten (Spec „Ende“).
pub async fn etb_ende_tx(
    conn: &mut SqliteConnection,
    alarm_id: i64,
    einsatz_id: i64,
    von: i64,
) -> Result<i64, AppError> {
    let (komme, nicht, offen): (i64, i64, i64) = sqlx::query_as(
        "SELECT COALESCE(SUM(antwort IN ('coming', 'coming_in')), 0), \
                COALESCE(SUM(antwort = 'not_coming'), 0), COALESCE(SUM(antwort IS NULL), 0) \
         FROM helfer_alarm_empfaenger WHERE alarm_id = ?",
    )
    .bind(alarm_id)
    .fetch_one(&mut *conn)
    .await?;
    let text =
        format!("Helfer-Alarm beendet: {komme} kommen, {nicht} kommen nicht, {offen} ohne Antwort");
    let startwert = crate::einsatz::einstellungen::laden_oder_default(&mut *conn, einsatz_id)
        .await?
        .etb_startwert();
    crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, &text).await
}

/// Beendet alle offenen Alarme des Einsatzes (Einsatzabschluss, Führungswechsel); liefert die
/// beendeten Alarme und die Kennungen der ETB-Einträge. Einen Eintrag je Alarm gibt es nur mit
/// `etb_von` (Einsatzabschluss). Beim Führungswechsel nicht: ein Eintrag nach `bekannt_bis` würde
/// zur Bruchstelle und ginge beim Neuaufbau des Spiegels verloren (wie die Fahrzeug-Kopplungen in
/// `instanz::spiegel::fuehrung::werde_spiegel`).
pub async fn beende_alle_im_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    grund: &str,
    etb_von: Option<i64>,
) -> Result<(Vec<i64>, Vec<i64>), AppError> {
    let ids: Vec<i64> = sqlx::query_scalar(
        "UPDATE helfer_alarm SET beendet_at = ?, beendet_grund = ? \
         WHERE einsatz_id = ? AND beendet_at IS NULL RETURNING id",
    )
    .bind(crate::zeit::jetzt())
    .bind(grund)
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut etb_ids = Vec::new();
    if let Some(von) = etb_von {
        for &id in &ids {
            etb_ids.push(etb_ende_tx(conn, id, einsatz_id, von).await?);
        }
    }
    Ok((ids, etb_ids))
}
