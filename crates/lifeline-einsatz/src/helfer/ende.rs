//! Teil von `helfer::ende` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::einsatz::spiegel_filter::nicht_gespiegelt;
use crate::error::AppError;
use crate::ortung::{self, Ortungsziel};
use sqlx::SqliteConnection;

/// Bedingung „keine andere offene Helfer-Kopplung hält dieselbe Person“ (Alias `gk`).
pub const KEINE_ANDERE_OFFENE: &str = "NOT EXISTS (SELECT 1 FROM geraet_kopplung o \
     WHERE o.ansicht = 'helfer' AND o.person_id = gk.person_id AND o.id <> gk.id \
       AND o.widerrufen_at IS NULL AND o.laeuft_ab_at > datetime('now'))";

/// Löscht die Position der Person einer (eben beendeten) Helfer-Kopplung. Liefert die Person,
/// wenn gelöscht wurde; eine andere Ansicht, eine Kopplung ohne Person, ein Spiegel oder eine
/// Person, die eine andere offene Helfer-Kopplung noch ortet, ergeben `None`.
pub async fn beende_ortung(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<Option<i64>, AppError> {
    let person: Option<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT gk.person_id FROM geraet_kopplung gk \
         WHERE gk.id = ? AND gk.ansicht = 'helfer' AND gk.person_id IS NOT NULL \
           AND {} AND {KEINE_ANDERE_OFFENE}",
        nicht_gespiegelt("gk.einsatz_id")
    )))
    .bind(kopplung_id)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(pid) = person {
        ortung::loesche_position(conn, Ortungsziel::Person(pid)).await?;
    }
    Ok(person)
}

/// Löscht beim Abschluss die Positionen aller Personen, die eine nicht widerrufene
/// Helfer-Kopplung des Einsatzes ortet. Liefert die Personen.
pub async fn beende_ortung_im_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Vec<i64>, AppError> {
    let personen: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT gk.person_id FROM geraet_kopplung gk \
         WHERE gk.einsatz_id = ? AND gk.ansicht = 'helfer' AND gk.person_id IS NOT NULL \
           AND gk.widerrufen_at IS NULL AND {}",
        nicht_gespiegelt("gk.einsatz_id")
    )))
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    for pid in &personen {
        ortung::loesche_position(conn, Ortungsziel::Person(*pid)).await?;
    }
    Ok(personen)
}

/// Leert beim Abschluss das Telefon jeder Helfer-Kopplung des Einsatzes (LLH-2453): mit dem
/// Einsatz endet jede, über den Status, in derselben Transaktion.
pub async fn leere_telefon_im_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE geraet_kopplung SET telefon = NULL \
         WHERE einsatz_id = ? AND ansicht = 'helfer' AND telefon IS NOT NULL",
    )
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}
