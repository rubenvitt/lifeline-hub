//! Ablage, Liste, Übernahme und Verwerfen des Dokumenten-Eingangs (LLH-2292).
//!
//! Jeder Schreibweg legt seinen ETB-Eintrag in derselben Transaktion an (`etb::system_audit_tx`).
//! Kein ETB-Text nennt Dateiname, Titel, Name, Stelle oder Hinweis: diese Werte werden geschwärzt,
//! der ETB-Text nicht (LFH-752, `src/AGENTS.md`, „Aufbewahrung“).

use super::{DocumentInboxItem, InboxOrigin, InboxStatus, DATEIEN_JE_CODE};
use crate::dokument::repo::{ablegen_auf_anhang_tx, AblageAufAnhang};
use crate::error::AppError;
use sqlx::{FromRow, SqliteConnection, SqlitePool};

/// Herkunft einer Datei über die QR-Anzeige: Anzeige und Code, über den sie kam.
#[derive(Debug, Clone, Copy)]
pub struct UeberCode {
    pub anzeige_id: i64,
    pub code_id: i64,
}

/// Eingabe für [`ablegen`] — vom Handler validiert und geprüft (`anhang::pruefe_vor_persist`).
pub struct NeuerEingang<'a> {
    pub herkunft: InboxOrigin,
    /// Wer ablegt; bei einem Externen die Person, die die Anzeige geöffnet hat.
    pub abgelegt_von: i64,
    /// Name und Stelle des Absenders, nur bei [`InboxOrigin::External`].
    pub absender: Option<(&'a str, &'a str)>,
    /// Nur bei [`InboxOrigin::External`].
    pub ueber_code: Option<UeberCode>,
    pub hinweis: Option<&'a str>,
    pub dateiname: &'a str,
    pub mime: &'a str,
    pub daten: &'a [u8],
}

/// Laufende ETB-Nummer eines Eintrags.
async fn lfd_nr(conn: &mut SqliteConnection, etb_id: i64) -> Result<i64, AppError> {
    Ok(
        sqlx::query_scalar("SELECT lfd_nr FROM etb_eintrag WHERE id = ?")
            .bind(etb_id)
            .fetch_one(&mut *conn)
            .await?,
    )
}

/// Legt Anhang, Eingang und ETB-Eintrag in EINER Transaktion an. Kommt die Datei über einen Code,
/// zählt derselbe Befehl dessen `uploads` hoch; ist der Code voll ([`DATEIEN_JE_CODE`]), die
/// Anzeige inzwischen gesperrt oder der Einsatz nicht mehr aktiv, legt er nichts an und liefert
/// 401 wie jeder Code, der nicht annimmt. Liefert `(eingang_id, etb_id)`.
pub async fn ablegen(
    pool: &SqlitePool,
    einsatz_id: i64,
    eingang: &NeuerEingang<'_>,
) -> Result<(i64, i64), AppError> {
    let etb_startwert = crate::einsatz::einstellungen::etb_startwert(pool, einsatz_id).await?;
    crate::write_retry!(pool, |conn| {
        let inhalt = match eingang.ueber_code {
            Some(c) => {
                // Sperre der Anzeige und Zustand des Einsatzes zählen auch für einen Upload, der
                // vorher begann; der Ablauf des Codes nicht (`anzeige::ANZEIGE_NIMMT_AN`).
                let gezaehlt = sqlx::query(sqlx::AssertSqlSafe(format!(
                    "UPDATE dokument_eingang_code SET uploads = uploads + 1 \
                     WHERE id = ? AND uploads < ? AND EXISTS ( \
                       SELECT 1 FROM dokument_eingang_anzeige a \
                       JOIN einsatz e ON e.id = a.einsatz_id \
                       WHERE a.id = dokument_eingang_code.anzeige_id AND {} )",
                    super::anzeige::ANZEIGE_NIMMT_AN
                )))
                .bind(c.code_id)
                .bind(DATEIEN_JE_CODE)
                .execute(&mut *conn)
                .await?
                .rows_affected();
                if gezaehlt == 0 {
                    return Err(AppError::Unauthorized);
                }
                let oeffnen: i64 = sqlx::query_scalar(
                    "SELECT e.lfd_nr FROM dokument_eingang_anzeige a \
                     JOIN etb_eintrag e ON e.id = a.etb_eintrag_id WHERE a.id = ?",
                )
                .bind(c.anzeige_id)
                .fetch_one(&mut *conn)
                .await?;
                format!("Dokument von extern in den Eingang gelegt (QR-Anzeige ETB {oeffnen})")
            }
            None => "Dokument in den Eingang gelegt".to_string(),
        };
        let anhang_id = crate::anhang::repo::anlegen_tx(
            conn,
            einsatz_id,
            eingang.abgelegt_von,
            eingang.dateiname,
            eingang.mime,
            eingang.daten,
        )
        .await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            eingang.abgelegt_von,
            etb_startwert,
            &inhalt,
        )
        .await?;
        let (name, stelle) = eingang.absender.unzip();
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO dokument_eingang \
               (einsatz_id, anhang_id, herkunft, abgelegt_von_id, absender_name, absender_stelle, \
                eingang_anzeige_id, hinweis, etb_eintrag_id) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(einsatz_id)
        .bind(anhang_id)
        .bind(eingang.herkunft.db_wert())
        .bind(eingang.abgelegt_von)
        .bind(name)
        .bind(stelle)
        .bind(eingang.ueber_code.map(|c| c.anzeige_id))
        .bind(eingang.hinweis)
        .bind(etb_id)
        .fetch_one(&mut *conn)
        .await?;
        Ok((id, etb_id))
    })
}

#[derive(FromRow)]
struct Zeile {
    id: i64,
    herkunft: String,
    abgelegt_von_id: i64,
    abgelegt_von_name: Option<String>,
    absender_name: Option<String>,
    absender_stelle: Option<String>,
    hinweis: Option<String>,
    dateiname: Option<String>,
    mime: Option<String>,
    groesse: Option<i64>,
    eingegangen_at: String,
    status: String,
    erledigt_at: Option<String>,
    erledigt_von_name: Option<String>,
    dokument_id: Option<i64>,
}

impl TryFrom<Zeile> for DocumentInboxItem {
    type Error = AppError;
    fn try_from(z: Zeile) -> Result<Self, AppError> {
        Ok(DocumentInboxItem {
            id: z.id,
            origin: InboxOrigin::aus_db(&z.herkunft).ok_or_else(|| {
                AppError::Internal(format!("Unbekannte Herkunft in DB: {}", z.herkunft))
            })?,
            filed_by_id: z.abgelegt_von_id,
            filed_by_name: z.abgelegt_von_name,
            sender_name: z.absender_name,
            sender_unit: z.absender_stelle,
            note: z.hinweis,
            file_name: z.dateiname,
            mime: z.mime,
            size: z.groesse,
            received_at: z.eingegangen_at,
            status: InboxStatus::aus_db(&z.status).ok_or_else(|| {
                AppError::Internal(format!("Unbekannter Stand in DB: {}", z.status))
            })?,
            resolved_at: z.erledigt_at,
            resolved_by_name: z.erledigt_von_name,
            document_id: z.dokument_id,
        })
    }
}

/// Der Eingang eines Einsatzes: offene zuerst (älteste oben), dann die in den letzten 24 Stunden
/// erledigten (jüngste oben). `nur_von` beschränkt auf die eigenen Ablagen einer Person der
/// Mitarbeit; Externe über den Code zählen dort nicht, auch wenn die Person ihn gezeigt hätte.
pub async fn liste(
    pool: &SqlitePool,
    einsatz_id: i64,
    nur_von: Option<i64>,
) -> Result<Vec<DocumentInboxItem>, AppError> {
    let zeilen: Vec<Zeile> = sqlx::query_as(
        "SELECT e.id, e.herkunft, e.abgelegt_von_id, b.anzeigename AS abgelegt_von_name, \
                e.absender_name, e.absender_stelle, e.hinweis, \
                a.dateiname, a.mime, a.groesse, e.eingegangen_at, e.status, e.erledigt_at, \
                w.anzeigename AS erledigt_von_name, e.dokument_id \
         FROM dokument_eingang e \
         LEFT JOIN einsatz_dokument d ON d.id = e.dokument_id \
         LEFT JOIN anhang a ON a.id = COALESCE(e.anhang_id, d.anhang_id) \
         LEFT JOIN benutzer b ON b.id = e.abgelegt_von_id \
         LEFT JOIN benutzer w ON w.id = e.erledigt_von_id \
         WHERE e.einsatz_id = ? \
           AND (e.status = 'offen' OR e.erledigt_at > datetime('now', '-24 hours')) \
           AND (? IS NULL OR (e.abgelegt_von_id = ? AND e.herkunft = 'mitarbeit')) \
         ORDER BY e.status <> 'offen', \
                  CASE WHEN e.status = 'offen' THEN e.eingegangen_at END ASC, \
                  e.erledigt_at DESC, e.id",
    )
    .bind(einsatz_id)
    .bind(nur_von)
    .bind(nur_von)
    .fetch_all(pool)
    .await?;
    zeilen
        .into_iter()
        .map(DocumentInboxItem::try_from)
        .collect()
}

/// `anhang_id` eines Eingangs dieses Einsatzes, der seine Datei noch trägt (offen oder
/// verworfen). Fremd, unbekannt, übernommen (die Datei liegt beim Dokument) oder für
/// `nur_von` nicht der eigene → `NotFound`.
pub async fn anhang_id(
    pool: &SqlitePool,
    einsatz_id: i64,
    eingang_id: i64,
    nur_von: Option<i64>,
) -> Result<i64, AppError> {
    sqlx::query_scalar(
        "SELECT anhang_id FROM dokument_eingang \
         WHERE id = ? AND einsatz_id = ? AND anhang_id IS NOT NULL \
           AND (? IS NULL OR (abgelegt_von_id = ? AND herkunft = 'mitarbeit'))",
    )
    .bind(eingang_id)
    .bind(einsatz_id)
    .bind(nur_von)
    .bind(nur_von)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)
}

fn schon_erledigt() -> AppError {
    AppError::Conflict("Der Eingang ist schon erledigt".into())
}

/// Liest einen offenen Eingang in der Transaktion: `(anhang_id, lfd_nr seines ETB-Eintrags)`.
/// Fremd oder unbekannt → `NotFound`, nicht mehr offen → 409.
async fn offener_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    eingang_id: i64,
) -> Result<(i64, i64), AppError> {
    let (status, anhang_id, etb_id): (String, Option<i64>, i64) = sqlx::query_as(
        "SELECT status, anhang_id, etb_eintrag_id FROM dokument_eingang \
         WHERE id = ? AND einsatz_id = ?",
    )
    .bind(eingang_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)?;
    let (Some(anhang_id), true) = (anhang_id, status == InboxStatus::Open.db_wert()) else {
        return Err(schon_erledigt());
    };
    Ok((anhang_id, lfd_nr(conn, etb_id).await?))
}

/// Übernimmt einen offenen Eingang in die Dokumente, in EINER Transaktion: der Eingang gibt seine
/// Datei ab (`anhang_id` NULL, eine Datei hat genau einen Modul-Linker) und das neue Dokument
/// bindet sie, ohne Kopie. Liefert `(dokument_id, etb_id)`. Zwei gleichzeitige Übernahmen: die
/// zweite sieht den erledigten Eingang und bekommt 409.
pub async fn uebernehmen(
    pool: &SqlitePool,
    einsatz_id: i64,
    eingang_id: i64,
    benutzer_id: i64,
    ablage: &AblageAufAnhang<'_>,
) -> Result<(i64, i64), AppError> {
    let etb_startwert = crate::einsatz::einstellungen::etb_startwert(pool, einsatz_id).await?;
    crate::write_retry!(pool, |conn| {
        let (anhang_id, eingang_nr) = offener_tx(conn, einsatz_id, eingang_id).await?;
        let abgegeben = sqlx::query(
            "UPDATE dokument_eingang SET anhang_id = NULL, status = 'uebernommen', \
               erledigt_at = datetime('now'), erledigt_von_id = ? \
             WHERE id = ? AND status = 'offen'",
        )
        .bind(benutzer_id)
        .bind(eingang_id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
        if abgegeben == 0 {
            return Err(schon_erledigt());
        }
        let inhalt = format!(
            "Dokument abgelegt ({}) aus dem Eingang (ETB {eingang_nr})",
            ablage.kategorie.label()
        );
        let (dokument_id, etb_id) = ablegen_auf_anhang_tx(
            conn,
            einsatz_id,
            benutzer_id,
            etb_startwert,
            anhang_id,
            ablage,
            &inhalt,
        )
        .await?;
        sqlx::query(
            "UPDATE dokument_eingang SET dokument_id = ?, erledigt_etb_eintrag_id = ? WHERE id = ?",
        )
        .bind(dokument_id)
        .bind(etb_id)
        .bind(eingang_id)
        .execute(&mut *conn)
        .await?;
        Ok((dokument_id, etb_id))
    })
}

/// Verwirft einen offenen Eingang. Die Datei bleibt bis zur Schwärzung (wie ein entferntes
/// Dokument). Liefert die ETB-id; nicht mehr offen → 409.
pub async fn verwerfen(
    pool: &SqlitePool,
    einsatz_id: i64,
    eingang_id: i64,
    benutzer_id: i64,
) -> Result<i64, AppError> {
    let etb_startwert = crate::einsatz::einstellungen::etb_startwert(pool, einsatz_id).await?;
    crate::write_retry!(pool, |conn| {
        let (_, eingang_nr) = offener_tx(conn, einsatz_id, eingang_id).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            benutzer_id,
            etb_startwert,
            &format!("Eingang verworfen (ETB {eingang_nr})"),
        )
        .await?;
        let verworfen = sqlx::query(
            "UPDATE dokument_eingang SET status = 'verworfen', erledigt_at = datetime('now'), \
               erledigt_von_id = ?, erledigt_etb_eintrag_id = ? \
             WHERE id = ? AND status = 'offen'",
        )
        .bind(benutzer_id)
        .bind(etb_id)
        .bind(eingang_id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
        if verworfen == 0 {
            return Err(schon_erledigt());
        }
        Ok(etb_id)
    })
}
