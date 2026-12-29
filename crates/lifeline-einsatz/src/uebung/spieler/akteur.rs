//! Schreibweg der gespielten Stellen (LLH-2718, ADR-0205): eine Handlung geht als Anfrage durch
//! den echten Router, wie die Spiegel-Anträge (`instanz::spiegel::antrag`). Die Extension
//! [`SpielerAkteur`] ersetzt das Cookie; `CurrentUser` löst sie über [`aufloesen`] zur internen
//! Kopplung auf und prüft danach die Routenliste der Ansicht wie bei jedem Gerät. So gelten
//! Routenliste, Stellenbindung, Rechte, Live-Ereignisse, ETB-Automatik und Idempotenz genau wie
//! am Tablet. Von außen lässt sich die Extension nicht setzen.

use axum::http::{header, Request, StatusCode};
use axum::Router;
use serde_json::Value;
use sqlx::SqlitePool;
use tower::ServiceExt;

use super::modell::{Ergebnis, Handlung};
use crate::auth::session::SpielerAkteur;
use crate::auth::Benutzer;
use crate::error::AppError;
use crate::geraet::GeraetKontext;

/// Größte Antwort, die der Rahmen liest; größere zählen als leer.
const ANTWORT_BYTES_MAX: usize = 1024 * 1024;

/// Konto und Gerätekontext der internen Kopplung, wenn die Stelle gerade spielen darf: die
/// Kopplung gehört zu einer gespielten Rolle einer nicht beendeten Übung, deren Einsatz den
/// Trainingsmodus trägt (`uebung::check_uebungseinsatz`), und gilt noch. Sonst 403: die Stelle
/// schweigt, auch wenn die Übungsleitung sie inzwischen besetzt hat oder die Einsatzart nicht
/// mehr Übung ist.
pub(crate) async fn aufloesen(
    pool: &SqlitePool,
    kopplung_id: i64,
) -> Result<(Benutzer, GeraetKontext), AppError> {
    let zeile: Option<(i64, i64, bool)> = sqlx::query_as(
        "SELECT k.benutzer_id, u.einsatz_id, ur.gespielt = 1 AND u.zustand <> 'beendet' \
         FROM geraet_kopplung k \
         JOIN uebung_rolle ur ON ur.id = k.uebung_rolle_id \
         JOIN uebung u ON u.id = ur.uebung_id \
         WHERE k.id = ?",
    )
    .bind(kopplung_id)
    .fetch_optional(pool)
    .await?;
    let Some((benutzer_id, einsatz_id, spielt)) = zeile else {
        return Err(AppError::Forbidden);
    };
    if !spielt {
        return Err(AppError::Forbidden);
    }
    {
        let mut conn = pool.acquire().await?;
        match crate::uebung::check_uebungseinsatz(&mut conn, einsatz_id).await {
            Ok(_) => {}
            Err(e @ (AppError::Database(_) | AppError::Internal(_))) => return Err(e),
            Err(_) => return Err(AppError::Forbidden),
        }
    }
    let geraet = crate::geraet::repo::kontext_wenn_gueltig(pool, kopplung_id)
        .await?
        .ok_or(AppError::Forbidden)?;
    let benutzer = sqlx::query_as::<_, Benutzer>(
        "SELECT b.id, b.org_id, b.anzeigename, b.benutzername, b.passwort_hash, \
                b.system_rolle, b.org_rolle, b.aktiv, b.erstellt_at, b.neue_oberflaeche, b.konto_kennung \
         FROM benutzer b WHERE b.id = ? AND b.aktiv = 1",
    )
    .bind(benutzer_id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::Forbidden)?;
    Ok((benutzer, geraet))
}

/// Schickt eine Handlung unter der Kopplung `kopplung_id` durch den Router. Ohne Kopplung (eine
/// Rolle ohne Geräteansicht) antwortet der Rahmen selbst mit 403, ohne Anfrage.
pub async fn ausfuehren(router: &Router, kopplung_id: Option<i64>, h: &Handlung) -> Ergebnis {
    let Some(kopplung_id) = kopplung_id else {
        return Ergebnis {
            status: StatusCode::FORBIDDEN,
            rumpf: Value::Null,
        };
    };
    let rumpf = match &h.rumpf {
        Some(v) => axum::body::Body::from(v.to_string()),
        None => axum::body::Body::empty(),
    };
    let anfrage = Request::builder()
        .method(h.methode.clone())
        .uri(&h.pfad)
        .header(header::CONTENT_TYPE, "application/json")
        .body(rumpf);
    let mut anfrage = match anfrage {
        Ok(a) => a,
        Err(_) => {
            return Ergebnis {
                status: StatusCode::BAD_REQUEST,
                rumpf: Value::Null,
            }
        }
    };
    anfrage
        .extensions_mut()
        .insert(SpielerAkteur::neu(kopplung_id));
    let antwort = match router.clone().oneshot(anfrage).await {
        Ok(a) => a,
        Err(never) => match never {},
    };
    let status = antwort.status();
    let bytes = axum::body::to_bytes(antwort.into_body(), ANTWORT_BYTES_MAX)
        .await
        .unwrap_or_default();
    Ergebnis {
        status,
        rumpf: serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    }
}
