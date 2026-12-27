//! QR-Anzeige für Externe (LLH-2292, ADR-0173): wechselnde Codes, gespeichert nur als SHA-256.
//!
//! Lebenslauf einer Anzeige (Entwurf, „Gültigkeit eines Codes“):
//! - **Öffnen** legt immer eine neue Anzeige an (ETB-Eintrag); sie wird nie wieder aufgenommen.
//! - **Neue Codes** holt nur, wer die Anzeige geöffnet hat, und nur, solange sie nicht beendet
//!   ist und ihr jüngster Code gilt.
//! - **Schließen** beendet die Anzeige; der zuletzt gezeigte Code gilt bis zu seinem Ablauf.
//! - **Sperren** beendet die Anzeige und macht alle ihre Codes sofort ungültig.
//! - **Von selbst** endet sie, wenn ihr jüngster Code abgelaufen ist; das wird beim Lesen
//!   berechnet und schreibt nichts.
//!
//! Abschluss, Wiederöffnen und Übergang zum Spiegel sperren alle offenen Anzeigen
//! ([`sperre_offene_tx`]). Anzeige und Codes gelten nur an dieser Instanz und werden nicht
//! gespiegelt.

use super::{hash, neuer_code, InboxDisplayCode, CODE_GUELTIG_MINUTEN, CODE_TAKT_SEKUNDEN};
use crate::error::AppError;
use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use sqlx::{SqliteConnection, SqlitePool};

/// Anzeige `a` und Einsatz `e` nehmen an: Anzeige nicht gesperrt, Einsatz aktiv und an dieser
/// Instanz geführt (kein Spiegel). Als Makro, damit [`GUELTIG`] und [`ANZEIGE_NIMMT_AN`] ein Text
/// sind (`concat!` nimmt nur Literale).
macro_rules! anzeige_nimmt_an {
    () => {
        "a.gesperrt = 0 \
         AND e.status = 'aktiv' AND e.geloescht_at IS NULL \
         AND NOT EXISTS (SELECT 1 FROM einsatz_spiegel s WHERE s.einsatz_id = e.id)"
    };
}

/// Ohne Ablauf und Zähler: was die Ablage beim Schreiben noch einmal prüft (`repo::ablegen`).
/// Ein Upload, der vor dem Sperren der Anzeige oder dem Abschluss des Einsatzes begann, wird so
/// nicht mehr angenommen („sofort“, ADR-0173); nur der Ablauf des Codes bleibt nachsichtig.
pub(super) const ANZEIGE_NIMMT_AN: &str = anzeige_nimmt_an!();

/// Bedingung eines Codes, der annimmt; erwartet die Aliasse `c` (Code), `a` (Anzeige) und `e`
/// (Einsatz). Nicht abgelaufen, nicht voll ([`super::DATEIEN_JE_CODE`], gehalten im Test unten)
/// und [`ANZEIGE_NIMMT_AN`].
pub(super) const GUELTIG: &str = concat!(
    "c.gueltig_bis > datetime('now') AND c.uploads < 20 AND ",
    anzeige_nimmt_an!()
);

/// Der jüngste Code der Anzeige `a` gilt noch (Ablauf, nicht Zähler).
const LEBT: &str = "EXISTS (SELECT 1 FROM dokument_eingang_code c \
     WHERE c.anzeige_id = a.id AND c.gueltig_bis > datetime('now'))";

/// Ob die Instanz Uploads von Externen annehmen kann: TLS für diese Anfrage nachgewiesen
/// (`--tls` oder `X-Forwarded-Proto: https` von einem vertrauten Proxy) oder der Schalter
/// `--dokument-eingang-allow-http` gesetzt. Ohne das ist „QR-Code für Externe“ gesperrt.
#[derive(Debug, Clone, Copy)]
pub struct QrBereit(pub bool);

impl<S: Send + Sync> FromRequestParts<S> for QrBereit {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        Ok(QrBereit(qr_bereit(parts)))
    }
}

/// Siehe [`QrBereit`]; auch der Extractor der externen Routen fragt das.
pub fn qr_bereit(parts: &Parts) -> bool {
    let transport = parts
        .extensions
        .get::<crate::public_api::einwurf::Transport>()
        .copied()
        .unwrap_or_default();
    transport.dokument_eingang_allow_http
        || crate::extract::is_tls_nachgewiesen(
            transport.tls,
            crate::extract::gegenstelle(parts),
            &parts.headers,
            crate::extract::vertraute_proxys(),
        )
}

/// Legt einen neuen Code der Anzeige an.
async fn code_anlegen_tx(
    conn: &mut SqliteConnection,
    anzeige_id: i64,
) -> Result<InboxDisplayCode, AppError> {
    let code = neuer_code();
    let valid_until: String = sqlx::query_scalar(
        "INSERT INTO dokument_eingang_code (anzeige_id, hash, gueltig_bis) \
         VALUES (?, ?, datetime('now', ?)) RETURNING gueltig_bis",
    )
    .bind(anzeige_id)
    .bind(hash(&code))
    .bind(format!("+{CODE_GUELTIG_MINUTEN} minutes"))
    .fetch_one(&mut *conn)
    .await?;
    Ok(InboxDisplayCode {
        display_id: anzeige_id,
        code,
        valid_until,
        renew_in_seconds: CODE_TAKT_SEKUNDEN,
    })
}

/// Öffnet eine neue Anzeige samt erstem Code. Liefert den Code und die ETB-id des Öffnens.
pub async fn oeffnen(
    pool: &SqlitePool,
    einsatz_id: i64,
    benutzer_id: i64,
) -> Result<(InboxDisplayCode, i64), AppError> {
    let etb_startwert = crate::einsatz::einstellungen::etb_startwert(pool, einsatz_id).await?;
    crate::write_retry!(pool, |conn| {
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            benutzer_id,
            etb_startwert,
            "QR-Eingang für Externe geöffnet",
        )
        .await?;
        let anzeige_id: i64 = sqlx::query_scalar(
            "INSERT INTO dokument_eingang_anzeige (einsatz_id, geoeffnet_von_id, etb_eintrag_id) \
             VALUES (?, ?, ?) RETURNING id",
        )
        .bind(einsatz_id)
        .bind(benutzer_id)
        .bind(etb_id)
        .fetch_one(&mut *conn)
        .await?;
        Ok((code_anlegen_tx(conn, anzeige_id).await?, etb_id))
    })
}

fn beendet() -> AppError {
    AppError::Conflict("Die Anzeige ist beendet".into())
}

/// Der nächste Code einer offenen Anzeige. Nur wer sie geöffnet hat (sonst 403); beendet,
/// gesperrt oder jüngster Code abgelaufen → 409; fremd oder unbekannt → 404.
pub async fn code_erneuern(
    pool: &SqlitePool,
    einsatz_id: i64,
    anzeige_id: i64,
    benutzer_id: i64,
) -> Result<InboxDisplayCode, AppError> {
    crate::write_retry!(pool, |conn| {
        let (von, offen): (i64, bool) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT a.geoeffnet_von_id, (a.beendet_at IS NULL AND a.gesperrt = 0 AND {LEBT}) \
             FROM dokument_eingang_anzeige a WHERE a.id = ? AND a.einsatz_id = ?"
        )))
        .bind(anzeige_id)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(AppError::NotFound)?;
        if von != benutzer_id {
            return Err(AppError::ForbiddenMit(
                "Neue Codes holt nur, wer die Anzeige geöffnet hat".into(),
            ));
        }
        if !offen {
            return Err(beendet());
        }
        code_anlegen_tx(conn, anzeige_id).await
    })
}

/// Schließt eine Anzeige: kein neuer Code mehr, der jüngste gilt bis zu seinem Ablauf. Liefert die
/// ETB-id, oder `None`, wenn die Anzeige schon beendet war oder von selbst endete (dann kein
/// Eintrag). Fremd oder unbekannt → 404.
pub async fn schliessen(
    pool: &SqlitePool,
    einsatz_id: i64,
    anzeige_id: i64,
    benutzer_id: i64,
) -> Result<Option<i64>, AppError> {
    let etb_startwert = crate::einsatz::einstellungen::etb_startwert(pool, einsatz_id).await?;
    let stil = crate::zeitdarstellung::zeitstil_laden(pool, einsatz_id)
        .await?
        .mit_stellen();
    crate::write_retry!(pool, |conn| {
        let bis: Option<Option<String>> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT CASE WHEN a.beendet_at IS NULL AND a.gesperrt = 0 AND {LEBT} THEN \
               (SELECT MAX(c.gueltig_bis) FROM dokument_eingang_code c WHERE c.anzeige_id = a.id) \
             END \
             FROM dokument_eingang_anzeige a WHERE a.id = ? AND a.einsatz_id = ?"
        )))
        .bind(anzeige_id)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?;
        let Some(bis) = bis.ok_or(AppError::NotFound)? else {
            beende_tx(conn, anzeige_id, benutzer_id, false).await?;
            return Ok(None);
        };
        beende_tx(conn, anzeige_id, benutzer_id, false).await?;
        let uhrzeit = crate::zeit::parse_utc(&bis)
            .map(|t| stil.uhrzeit(t))
            .unwrap_or(bis);
        crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            benutzer_id,
            etb_startwert,
            &format!("QR-Eingang für Externe geschlossen, letzter Code gilt bis {uhrzeit}"),
        )
        .await
        .map(Some)
    })
}

/// Sperrt eine Anzeige: sie endet, und alle ihre Codes nehmen sofort nichts mehr an. Liefert die
/// ETB-id, oder `None`, wenn kein Code der Anzeige mehr galt (dann kein Eintrag). Fremd oder
/// unbekannt → 404.
pub async fn sperren(
    pool: &SqlitePool,
    einsatz_id: i64,
    anzeige_id: i64,
    benutzer_id: i64,
) -> Result<Option<i64>, AppError> {
    let etb_startwert = crate::einsatz::einstellungen::etb_startwert(pool, einsatz_id).await?;
    crate::write_retry!(pool, |conn| {
        let wirkung: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT a.gesperrt = 0 AND {LEBT} \
             FROM dokument_eingang_anzeige a WHERE a.id = ? AND a.einsatz_id = ?"
        )))
        .bind(anzeige_id)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(AppError::NotFound)?;
        beende_tx(conn, anzeige_id, benutzer_id, true).await?;
        if !wirkung {
            return Ok(None);
        }
        crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            benutzer_id,
            etb_startwert,
            "QR-Eingang für Externe gesperrt",
        )
        .await
        .map(Some)
    })
}

/// Beendet eine Anzeige (Zeitpunkt und Person bleiben vom ersten Ende); `sperren` setzt zusätzlich
/// die Sperre ihrer Codes.
async fn beende_tx(
    conn: &mut SqliteConnection,
    anzeige_id: i64,
    von: i64,
    sperren: bool,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE dokument_eingang_anzeige SET \
           beendet_at = COALESCE(beendet_at, datetime('now')), \
           beendet_von_id = COALESCE(beendet_von_id, ?), \
           gesperrt = MAX(gesperrt, ?) \
         WHERE id = ?",
    )
    .bind(von)
    .bind(sperren)
    .bind(anzeige_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Sperrt jede noch nicht gesperrte Anzeige des Einsatzes, ohne ETB-Eintrag: Abschluss,
/// Wiederöffnen und Übergang zum Spiegel schreiben ihren eigenen. `von` fehlt am Spiegel, wo der
/// Abgleich sperrt.
pub async fn sperre_offene_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    von: Option<i64>,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE dokument_eingang_anzeige SET gesperrt = 1, \
           beendet_at = COALESCE(beendet_at, datetime('now')), \
           beendet_von_id = COALESCE(beendet_von_id, ?) \
         WHERE einsatz_id = ? AND gesperrt = 0",
    )
    .bind(von)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

#[cfg(test)]
mod grenze_tests {
    use super::*;

    #[test]
    fn gueltig_zaehlt_bis_zur_dateigrenze_je_code() {
        assert!(GUELTIG.contains(&format!("c.uploads < {} ", super::super::DATEIEN_JE_CODE)));
        assert!(GUELTIG.ends_with(ANZEIGE_NIMMT_AN));
    }
}
