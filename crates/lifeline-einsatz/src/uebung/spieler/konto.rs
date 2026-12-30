//! Konten und interne Kopplungen der gespielten Stellen (LLH-2718, ADR-0205).
//!
//! Jede Rolle einer Übung bekommt beim ersten Gebrauch ein eigenes Konto (`uebung_rolle.konto_id`,
//! Anzeigename „UHS 1 · gespielt“). Es ist ein Gerätekonto: ohne Rolle, ohne Anmeldeweg, in keiner
//! Personen- oder Kontenliste (`geraet::repo::OHNE_GERAETEKONTEN`). Alles, was die Stelle
//! schreibt, trägt es als Verfasser; daran erkennt das Lesen die Marke „gespielt“
//! ([`super::gespielt_von_sql`]), auch für Folgedaten wie den ETB-Eintrag einer Meldung und am Hub
//! über den Spiegel.
//!
//! UHS- und Einheiten-Rollen mit Stelle bekommen zusätzlich eine interne Gerätekopplung
//! (`geraet_kopplung.uebung_rolle_id`): UHS-Rolle → Ansicht `uhs-laptop` an ihrer UHS, Einheiten-
//! Rolle → Ansicht `einheit` an ihrer Einheit. Unter ihr schreibt die Stelle, mit genau deren
//! Routen und Rechten. Die Leitstelle bekommt die nur interne Ansicht `leitstelle` ohne Stelle
//! (LLH-2721): sie liest die Nachforderungen und setzt nur deren Stand.

use sqlx::SqliteConnection;

use super::super::Uebungseinsatz;
use crate::error::AppError;
use crate::geraet::Funktionsansicht;

/// Anzeigename des Kontos der Regie: steht als Erfasser an jeder digital eingespielten Meldung
/// (LLH-2717).
pub const REGIE_ANZEIGENAME: &str = "Übungsregie · gespielt";

/// Anzeigename des Kontos einer Rolle: „UHS 1 · gespielt“.
pub fn anzeigename(rolle: &str) -> String {
    format!("{rolle} · gespielt")
}

/// Bezeichnung der internen Kopplung, wie sie an der Kopplungsspur steht.
const BEZEICHNUNG: &str = "Gespielte Stelle";

/// Eine Spielerkopplung läuft nicht ab; sie endet mit der Übung ([`widerrufen`]).
const LAEUFT_NIE_AB: &str = "9999-12-31 23:59:59";

/// Das Konto der Rolle `rolle_id` einer nicht beendeten Übung dieses Einsatzes; legt es beim
/// ersten Aufruf an. Fremde oder unbekannte Rolle 404. Für Einlagen der Regie (LLH-2717), die
/// im Namen einer Rolle eingespielt werden, und für den Takt.
pub async fn konto_der_rolle(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    rolle_id: i64,
) -> Result<i64, AppError> {
    let zeile: Option<(Option<i64>, String, i64)> = sqlx::query_as(
        "SELECT ur.konto_id, ur.rolle, e.org_id FROM uebung_rolle ur \
         JOIN uebung u ON u.id = ur.uebung_id JOIN einsatz e ON e.id = u.einsatz_id \
         WHERE ur.id = ? AND u.einsatz_id = ? AND u.zustand <> 'beendet'",
    )
    .bind(rolle_id)
    .bind(uebungseinsatz.einsatz_id())
    .fetch_optional(&mut *conn)
    .await?;
    let Some((konto, rolle, org_id)) = zeile else {
        return Err(AppError::NotFound);
    };
    if let Some(konto) = konto {
        return Ok(konto);
    }
    let konto =
        crate::geraet::repo::geraetekonto_anlegen(&mut *conn, org_id, &anzeigename(&rolle)).await?;
    sqlx::query("UPDATE uebung_rolle SET konto_id = ? WHERE id = ? AND konto_id IS NULL")
        .bind(konto)
        .bind(rolle_id)
        .execute(&mut *conn)
        .await?;
    Ok(konto)
}

/// Die offene interne Kopplung der Rolle; legt sie beim ersten Aufruf an. `None` für eine UHS-
/// oder Einheiten-Rolle ohne Stelle (die UHS ist entfallen). Die einzige Stelle, an der eine
/// Kopplung der nur internen Ansicht `leitstelle` entsteht (LLH-2721).
pub(super) async fn kopplung_der_rolle(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    rolle_id: i64,
) -> Result<Option<i64>, AppError> {
    let konto = konto_der_rolle(&mut *conn, uebungseinsatz, rolle_id).await?;
    let offen: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE uebung_rolle_id = ? AND widerrufen_at IS NULL",
    )
    .bind(rolle_id)
    .fetch_optional(&mut *conn)
    .await?;
    if offen.is_some() {
        return Ok(offen);
    }
    let (art, uhs_id, einheit_id): (String, Option<i64>, Option<i64>) =
        sqlx::query_as("SELECT art, uhs_id, einheit_id FROM uebung_rolle WHERE id = ?")
            .bind(rolle_id)
            .fetch_one(&mut *conn)
            .await?;
    let ansicht = match (art.as_str(), uhs_id, einheit_id) {
        ("uhs", Some(_), _) => Funktionsansicht::UhsLaptop,
        ("einheit", _, Some(_)) => Funktionsansicht::Einheit,
        ("leitstelle", _, _) => Funktionsansicht::Leitstelle,
        _ => return Ok(None),
    };
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung \
           (einsatz_id, benutzer_id, ansicht, uhs_id, einheit_id, bezeichnung, erstellt_von, \
            laeuft_ab_at, uebung_rolle_id) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(uebungseinsatz.einsatz_id())
    .bind(konto)
    .bind(ansicht.as_str())
    .bind(uhs_id)
    .bind(einheit_id)
    .bind(BEZEICHNUNG)
    .bind(konto)
    .bind(LAEUFT_NIE_AB)
    .bind(rolle_id)
    .fetch_one(&mut *conn)
    .await?;
    Ok(Some(id))
}

/// Widerruft die internen Kopplungen der Übung (beim Beenden, `uebung::repo::beenden`). Ohne
/// Prüfpunkt wie das Beenden selbst. Die Konten bleiben: Ihr Name steht an allem, was die
/// Stellen geschrieben haben.
pub(crate) async fn widerrufen(
    conn: &mut SqliteConnection,
    uebung_id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE geraet_kopplung SET widerrufen_at = datetime('now') \
         WHERE widerrufen_at IS NULL \
           AND uebung_rolle_id IN (SELECT id FROM uebung_rolle WHERE uebung_id = ?)",
    )
    .bind(uebung_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Das Konto der Regie der Übung `uebung_id` (LLH-2717): unter ihm legt die Regie digitale
/// Einlagen als Meldung ab. Je Übung eines, beim ersten Aufruf in derselben Transaktion angelegt;
/// die Übung muss zum geprüften Einsatz gehören (sonst 404).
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
