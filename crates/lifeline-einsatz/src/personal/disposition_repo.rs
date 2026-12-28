//! Teil von `personal::disposition_repo` in Fach A (LLH-2699, ADR-0204): nur, was Module hier
//! brauchen. Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben
//! Pfad weiter.

use crate::error::AppError;
use sqlx::SqliteConnection;

/// Der 409 an einer beendeten Kraft (Lebenszyklus), je Endzustand.
pub fn beendet_conflict(beendet_als: &str) -> AppError {
    AppError::Conflict(match beendet_als {
        "storniert" => "Die Person ist storniert; erst erneut disponieren".into(),
        _ => "Die Person ist aus dem Einsatz entlassen; erst erneut disponieren".into(),
    })
}

/// Wie [`require_aktiv_tx`] für Schreibwege anderer Module, die die Zugehörigkeit zum Einsatz
/// selbst prüfen (mit eigenem Statuscode) oder nur einen Pool haben: eine unbekannte Kraft ist
/// hier kein Fehler, eine beendete der 409 aus [`beendet_conflict`] (design.md D6).
pub async fn require_nicht_beendet(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
    ep_id: i64,
) -> Result<(), AppError> {
    let ende: Option<Option<String>> = sqlx::query_scalar(
        "SELECT beendet_als FROM einsatz_personal \
         WHERE id = ? AND einsatz_id = ? AND beendet_at IS NOT NULL",
    )
    .bind(ep_id)
    .bind(einsatz_id)
    .fetch_optional(executor)
    .await?;
    match ende.flatten() {
        None => Ok(()),
        Some(als) => Err(beendet_conflict(&als)),
    }
}

/// Jeder Schreibweg an einer Kraft fragt zuerst hier (design.md D6): `NotFound`, wenn die Zeile
/// nicht zum Einsatz gehört, `Conflict` (Lebenszyklus, `src/AGENTS.md`), wenn sie entlassen oder
/// storniert ist. Nur das erneute Disponieren, die Rücknahme der Entlassung
/// (`personal::ruecknahme`, LLH-1922) und die Berichtigung der Zeitachse einer entlassenen Person
/// ([`lebenszustand_tx`], LLH-1263) schreiben an einer beendeten Kraft.
pub async fn require_aktiv_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ep_id: i64,
) -> Result<(), AppError> {
    match lebenszustand_tx(conn, einsatz_id, ep_id).await? {
        None => Ok(()),
        Some(als) => Err(beendet_conflict(als.as_str())),
    }
}

/// Endzustand der Person (`None` = aktiv), `NotFound`, wenn die Zeile nicht zum Einsatz gehört.
/// Für den einen Weg, der an einer entlassenen Person schreibt, ohne sie zu reaktivieren: die
/// Berichtigung ihrer Zeitachse (LLH-1263, `routes::zeitachse`).
pub async fn lebenszustand_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ep_id: i64,
) -> Result<Option<crate::entlassung::BeendetAls>, AppError> {
    let ende: Option<Option<String>> = sqlx::query_scalar(
        "SELECT beendet_als FROM einsatz_personal WHERE id = ? AND einsatz_id = ?",
    )
    .bind(ep_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    ende.ok_or(AppError::NotFound)?
        .map(|als| {
            crate::entlassung::BeendetAls::parse(&als)
                .ok_or_else(|| AppError::Internal(format!("Unbekannter Endzustand '{als}'")))
        })
        .transpose()
}
