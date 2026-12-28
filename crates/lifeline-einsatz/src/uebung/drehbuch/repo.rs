//! Drehbücher der Organisation lesen und schreiben (LLH-2716). Gespeichert wird die kanonische
//! Form ([`Drehbuch::speicherform`]); die Spalte `bezeichnung` ist der Titel und je Org eindeutig.

use sqlx::SqlitePool;

use super::format::{self, Drehbuch, STARTWERT_MAX};
use super::{DrehbuchKopf, GespeichertesDrehbuch, DREHBUECHER_JE_ORG_MAX};
use crate::error::AppError;

fn titel_konflikt<T>(e: sqlx::Error) -> Result<T, AppError> {
    if let sqlx::Error::Database(db) = &e {
        if db.is_unique_violation() {
            return Err(AppError::Conflict(
                "Ein Drehbuch mit diesem Titel gibt es schon".into(),
            ));
        }
    }
    Err(e.into())
}

/// Liest die gespeicherte Spalte. Sie schreibt nur dieses Modul (und die Übernahme vom Hub mit
/// demselben Text); ein unlesbarer Wert ist ein interner Fehler, keiner der Eingabe.
pub fn aus_speicher(inhalt: &str) -> Result<Drehbuch, AppError> {
    format::einlesen(inhalt.as_bytes())
        .map_err(|e| AppError::Internal(format!("Gespeichertes Drehbuch unlesbar: {e}")))
}

/// Setzt einen fehlenden Startwert. Er hängt an der Uhrzeit der Anlage und bleibt danach fest,
/// weil die kanonische Form ihn immer mitschreibt.
pub fn mit_startwert(mut d: Drehbuch) -> Drehbuch {
    if d.seed.is_none() {
        let jetzt = chrono::Utc::now().timestamp_millis().unsigned_abs();
        d.seed = Some(jetzt & STARTWERT_MAX);
    }
    d
}

/// Ein Drehbuch der Org; 404 bei fremder oder unbekannter id.
pub async fn laden(
    pool: &SqlitePool,
    org_id: i64,
    id: i64,
) -> Result<GespeichertesDrehbuch, AppError> {
    let inhalt: Option<String> =
        sqlx::query_scalar("SELECT inhalt FROM uebung_drehbuch WHERE id = ? AND org_id = ?")
            .bind(id)
            .bind(org_id)
            .fetch_optional(pool)
            .await?;
    let inhalt = inhalt.ok_or(AppError::NotFound)?;
    Ok(GespeichertesDrehbuch {
        id,
        script: aus_speicher(&inhalt)?,
    })
}

/// Alle Drehbücher der Org als Übersicht, nach Titel.
pub async fn liste(pool: &SqlitePool, org_id: i64) -> Result<Vec<DrehbuchKopf>, AppError> {
    let zeilen: Vec<(i64, String)> = sqlx::query_as(
        "SELECT id, inhalt FROM uebung_drehbuch WHERE org_id = ? ORDER BY bezeichnung, id",
    )
    .bind(org_id)
    .fetch_all(pool)
    .await?;
    zeilen
        .into_iter()
        .map(|(id, inhalt)| Ok(DrehbuchKopf::aus(id, &aus_speicher(&inhalt)?)))
        .collect()
}

/// Legt ein geprüftes (normalisiertes) Drehbuch an: 409 bei gleichem Titel, 422 über
/// [`DREHBUECHER_JE_ORG_MAX`]. Ein fehlender Startwert wird gesetzt.
pub async fn anlegen(
    pool: &SqlitePool,
    org_id: i64,
    d: Drehbuch,
) -> Result<GespeichertesDrehbuch, AppError> {
    let d = mit_startwert(d);
    let id = anlegen_tx(pool, org_id, &d).await?;
    Ok(GespeichertesDrehbuch { id, script: d })
}

/// Wie [`anlegen`], auf einer Verbindung oder Transaktion (Demo-Import); der Startwert muss
/// gesetzt sein ([`mit_startwert`]). Zählen und Schreiben in einer Anweisung.
pub async fn anlegen_tx<'e, E>(executor: E, org_id: i64, d: &Drehbuch) -> Result<i64, AppError>
where
    E: sqlx::SqliteExecutor<'e>,
{
    debug_assert!(d.seed.is_some(), "Startwert vor dem Speichern setzen");
    let ergebnis = sqlx::query_scalar::<_, i64>(
        "INSERT INTO uebung_drehbuch (org_id, bezeichnung, inhalt) \
         SELECT ?1, ?2, ?3 \
         WHERE (SELECT COUNT(*) FROM uebung_drehbuch WHERE org_id = ?1) < ?4 \
         RETURNING id",
    )
    .bind(org_id)
    .bind(&d.title)
    .bind(d.speicherform())
    .bind(DREHBUECHER_JE_ORG_MAX)
    .fetch_optional(executor)
    .await;
    match ergebnis {
        Ok(Some(id)) => Ok(id),
        Ok(None) => Err(AppError::UnprocessableEntity(format!(
            "Höchstens {DREHBUECHER_JE_ORG_MAX} Drehbücher je Organisation"
        ))),
        Err(e) => titel_konflikt(e),
    }
}

/// Ersetzt ein Drehbuch als Ganzes: 404 bei fremder oder unbekannter id, 409 bei gleichem Titel
/// oder an einem Drehbuch vom Hub (Schutz-Trigger). Ein fehlender Startwert wird gesetzt.
pub async fn ersetzen(
    pool: &SqlitePool,
    org_id: i64,
    id: i64,
    d: Drehbuch,
) -> Result<GespeichertesDrehbuch, AppError> {
    let d = mit_startwert(d);
    let ergebnis = sqlx::query(
        "UPDATE uebung_drehbuch SET bezeichnung = ?1, inhalt = ?2, geaendert_at = datetime('now') \
         WHERE id = ?3 AND org_id = ?4",
    )
    .bind(&d.title)
    .bind(d.speicherform())
    .bind(id)
    .bind(org_id)
    .execute(pool)
    .await;
    let resultat = match ergebnis {
        Ok(r) => r,
        Err(e) => return titel_konflikt(e),
    };
    if resultat.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(GespeichertesDrehbuch { id, script: d })
}

/// Löscht ein Drehbuch; 404 bei fremder oder unbekannter id. Übungen behalten ihre Abschrift.
pub async fn loeschen(pool: &SqlitePool, org_id: i64, id: i64) -> Result<(), AppError> {
    let resultat = sqlx::query("DELETE FROM uebung_drehbuch WHERE id = ? AND org_id = ?")
        .bind(id)
        .bind(org_id)
        .execute(pool)
        .await?;
    if resultat.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}
