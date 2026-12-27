//! Zugang ohne Konto zum Dokumenten-Eingang (LLH-2292, ADR-0173): ein Code der QR-Anzeige als
//! `Authorization: Bearer llh_de_…`. Er öffnet allein `GET` und `POST`
//! `/api/external/v1/document-inbox`; jede andere Route verlangt weiter `CurrentUser`.
//!
//! **Der Code steht in keinem Protokoll.** Kein `tracing`-Aufruf hier und in
//! `routes::dokument_eingang_extern` nennt Code oder Hash.

use super::anzeige::{qr_bereit, GUELTIG};
use super::{hash, CODE_PRAEFIX};
use crate::app_zustand::AppState;
use crate::auth::rate_limit::code::{self as fehlversuche, Weg};
use crate::error::AppError;
use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use sqlx::SqlitePool;

/// Ein Code, der gerade annimmt. Geprüft wird zu Beginn der Anfrage: ein Upload, der vor dem
/// Ablauf begann, wird fertig angenommen. Obergrenze der Dateien, Sperre der Anzeige und Zustand
/// des Einsatzes prüft die Ablage noch einmal (`repo::ablegen`).
#[derive(Debug, Clone, Copy)]
pub struct EingangZugriff {
    pub code_id: i64,
    pub anzeige_id: i64,
    pub einsatz_id: i64,
    /// Wer die Anzeige geöffnet hat: das Konto hinter dem Upload (Entwurf, „Konto hinter dem
    /// Upload eines Externen“).
    pub geoeffnet_von: i64,
}

/// Code aus `Authorization: Bearer llh_de_…`; `None` bei jeder anderen Form.
fn code_aus(parts: &Parts) -> Option<&str> {
    parts
        .headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|s| s.starts_with(CODE_PRAEFIX) && s.len() <= 128)
}

async fn gueltiger(pool: &SqlitePool, code: &str) -> Result<Option<EingangZugriff>, AppError> {
    let zeile: Option<(i64, i64, i64, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT c.id, a.id, a.einsatz_id, a.geoeffnet_von_id \
         FROM dokument_eingang_code c \
         JOIN dokument_eingang_anzeige a ON a.id = c.anzeige_id \
         JOIN einsatz e ON e.id = a.einsatz_id \
         WHERE c.hash = ? AND {GUELTIG}"
    )))
    .bind(hash(code))
    .fetch_optional(pool)
    .await?;
    Ok(zeile.map(
        |(code_id, anzeige_id, einsatz_id, geoeffnet_von)| EingangZugriff {
            code_id,
            anzeige_id,
            einsatz_id,
            geoeffnet_von,
        },
    ))
}

async fn bekannt(pool: &SqlitePool, code: &str) -> Result<bool, AppError> {
    Ok(
        sqlx::query_scalar::<_, i64>("SELECT 1 FROM dokument_eingang_code WHERE hash = ?")
            .bind(hash(code))
            .fetch_optional(pool)
            .await?
            .is_some(),
    )
}

/// Prüft in dieser Reihenfolge: TLS (sonst 403), Code (gültig: durch), Sperre der Quelle (429).
/// Alles andere ist 401 ohne Grund (fehlt, unbekannt, abgelaufen, gesperrt, voll, Einsatz zu, Spiegel). Ein
/// fehlender oder unbekannter Code zählt als Fehlversuch der Adresse, ein bekannter, nicht mehr
/// gültiger nicht: sonst sperrte das Ende einer Anzeige die Handys hinter einer gemeinsamen
/// Adresse aus.
impl FromRequestParts<AppState> for EingangZugriff {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        // Schon von der Upload-Schicht je Code bestimmt (`transfer::upload_code`).
        if let Some(z) = parts.extensions.get::<EingangZugriff>() {
            return Ok(*z);
        }
        if !qr_bereit(parts) {
            return Err(AppError::ForbiddenMit("Nur über HTTPS".into()));
        }
        let crate::extract::PeerIp(peer_ip) =
            match crate::extract::PeerIp::from_request_parts(parts, state).await {
                Ok(p) => p,
                Err(never) => match never {},
            };
        // Ein gültiger Code kommt immer durch, auch hinter einer gesperrten Adresse: sonst sperrte
        // Unfug von jemandem, der den Bildschirm sieht, die Handys hinter demselben NAT aus. Die
        // Sperre trifft nur Anfragen ohne gültigen Code (Raten ist bei 32 Zufallsbytes ohnehin
        // aussichtslos).
        let code = code_aus(parts);
        if let Some(c) = code {
            if let Some(z) = gueltiger(&state.pool, c).await? {
                return Ok(z);
            }
        }
        if let Some(ip) = peer_ip {
            if fehlversuche::ist_gesperrt(Weg::DokumentEingang, ip) {
                return Err(AppError::TooManyRequests(
                    "Zu viele ungültige Versuche. Bitte kurz warten.".to_string(),
                ));
            }
        }
        let bekannt = match code {
            Some(c) => bekannt(&state.pool, c).await?,
            None => false,
        };
        if let (Some(ip), false) = (peer_ip, bekannt) {
            fehlversuche::fehlversuch(Weg::DokumentEingang, ip);
        }
        Err(AppError::Unauthorized)
    }
}
