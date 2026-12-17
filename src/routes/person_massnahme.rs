//! Maßnahmen am Patienten (LLH-1324, Change `y18v58dt-pat-kern`, Spec `personen-massnahmen`,
//! design.md D1/D5–D7):
//! - `POST /api/incidents/{id}/persons/{pid}/interventions` — erfassen,
//! - `POST /api/incidents/{id}/persons/{pid}/interventions/{mid}/void` — genau einmal aufheben.
//!
//! Beide schreiben **kein ETB** und melden nur das `person`-Ereignis (Einsatz und Person).

use crate::app::AppState;
use crate::einsatz::kontext::{EinsatzSchreibfreigabe, EinsatzSchreibzugriff};
use crate::einsatz::modul::Personen;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::geraet::stelle;
use crate::person::massnahme_repo::{self, MassnahmeAnzeige, MassnahmeArt};
use crate::person::repo;
use crate::routes::einsatz_person::{fordere_angetroffen, replay_an_person, sse_person};
use crate::routes::support::parse_enum;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct MassnahmeBody {
    pub art: String,
    /// Durchführung; fehlt = Erfassung (jetzt). Offline vorgemerkt die Zeit am Gerät.
    #[serde(default)]
    pub zeitpunkt_at: Option<String>,
    /// Namentliche Bestätigung am Gerät (LFH-1046): Kennung in `einsatz_personal`.
    #[serde(default)]
    pub bestaetigt_personal_id: Option<i64>,
    /// Erfassung am Gerät (LLH-2466): `zeitpunkt_at` ist hier die Durchführung, nicht die
    /// Erfassung. Wird nicht gespeichert; eine inzwischen entlassene Kraft bestätigt weiter, wenn
    /// sie zur Durchführung **oder** zu dieser Zeit eingesetzt war ([`erfassung_am_geraet`]).
    #[serde(default)]
    pub erfasst_at: Option<String>,
    /// Idempotenzschlüssel der Offline-Queue (LLH-1138).
    #[serde(default)]
    pub client_id: Option<String>,
}

/// Schreibberechtigt + aktiv, am UHS-Gerät nur an Personen der eigenen UHS (fremd 404). Ohne Netz
/// vormerkbar: ein Replay derselben `client_id` kommt vor dem Aktiv-Gate zurück (Muster
/// `einsatz_person::notiz`). Unbekannte Maßnahme 400, storniert 409, vermisst/abgemeldet 422.
pub async fn erfassen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibfreigabe<Personen>,
    headers: HeaderMap,
    PfadParam((_eid, person_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<MassnahmeBody>,
) -> Result<(StatusCode, Json<MassnahmeAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    stelle::fordere_person(&state.pool, ctx.geraet.as_ref(), person_id).await?;
    crate::routes::support::fordere_offline_queue_benutzer(&headers, &ctx.benutzer)?;
    let client_id = crate::routes::support::parse_client_id(body.client_id.as_deref())?;
    if let Some(cid) = client_id.as_deref() {
        if let Some(replay) = massnahme_repo::nach_client_id(&state.pool, einsatz_id, cid).await? {
            return Ok((
                StatusCode::CREATED,
                Json(replay_an_person(replay, person_id, |m| m.person_id)?),
            ));
        }
    }
    ctx.fordere_aktiv()?;
    let art = parse_enum(MassnahmeArt::parse, &body.art, "Unbekannte Maßnahme")?;
    let person = repo::laden(&state.pool, einsatz_id, person_id).await?;
    // Darf vor der Registrierung liegen (Tourniquet am Fundort) und vor dem Einsatzbeginn
    // (LLH-2423: die Rückfrage stellt das Paneel); abgewiesen wird nur die Zukunft.
    let zeitpunkt_at = crate::routes::support::durchfuehrungszeitpunkt(
        body.zeitpunkt_at.as_deref(),
        chrono::Utc::now(),
    )?;
    // Die Erfassung am Gerät; ohne Angabe (vorgemerkt vor LLH-2466) gilt nur die Durchführung.
    let erfasst_at = erfassung_am_geraet(body.erfasst_at.as_deref(), chrono::Utc::now())?;
    fordere_angetroffen(&person, "keine Maßnahme")?;
    // Zur Durchführung oder zur Erfassung (D7, LLH-2466): eine danach entlassene Kraft bestätigt
    // weiter, auch wenn die Durchführung vor ihrer Einsatzzeit liegt (vor der Alarmzeit).
    let zeiten: Vec<&str> = std::iter::once(zeitpunkt_at.as_str())
        .chain(erfasst_at.as_deref())
        .collect();
    let bestaetigung = crate::geraet::bestaetigung::aufloesen(
        &state.pool,
        ctx.geraet.as_ref(),
        einsatz_id,
        body.bestaetigt_personal_id,
        &zeiten,
    )
    .await?;
    let massnahme = massnahme_repo::anlegen(
        &state.pool,
        einsatz_id,
        person_id,
        &massnahme_repo::NeueMassnahme {
            art,
            zeitpunkt_at: &zeitpunkt_at,
            client_id: client_id.as_deref(),
            bestaetigung: bestaetigung.as_ref(),
        },
        ctx.benutzer.id,
    )
    .await?;
    // Ein gleichzeitiger Replay kam in der Transaktion zurück; er gilt nur an seiner Person.
    let massnahme = replay_an_person(massnahme, person_id, |m| m.person_id)?;
    // BEWUSST kein ETB (Spec `personen-massnahmen`, „Maßnahmen bleiben aus ETB und Live-Kanal
    // heraus“).
    sse_person(&state, einsatz_id, person_id);
    Ok((StatusCode::CREATED, Json(massnahme)))
}

/// Die Erfassung am Gerät (LLH-2466): unlesbar 400, eine Zukunft wird auf `jetzt` gekappt statt
/// abgewiesen. Die Zeit entscheidet nur, ob eine inzwischen entlassene Kraft noch bestätigt; „jetzt“
/// ist dafür die strengere Prüfung, und eine vorgehende Geräteuhr soll die Maßnahme nicht
/// aufhalten. Leer oder fehlend: `None`.
fn erfassung_am_geraet(
    eingabe: Option<&str>,
    jetzt: chrono::DateTime<chrono::Utc>,
) -> Result<Option<String>, AppError> {
    let Some(roh) = eingabe.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let zeit = crate::etb::normalisiere_zeit(roh)?;
    let t = crate::zeit::parse(&zeit)
        .ok_or_else(|| AppError::Validation(format!("Ungültiger Zeitpunkt '{zeit}'")))?
        .and_utc();
    Ok(Some(crate::zeit::formatiere_utc(t.min(jetzt))))
}

/// Hebt eine Maßnahme genau einmal auf (D1): das bedingte UPDATE entscheidet, ein zweites, auch
/// ein gleichzeitiges Aufheben ist 409. Fremde oder unbekannte Maßnahme 404, storniert 409.
pub async fn aufheben(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personen>,
    PfadParam((_eid, person_id, massnahme_id)): PfadParam<(i64, i64, i64)>,
) -> Result<Json<MassnahmeAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    stelle::fordere_person(&state.pool, ctx.geraet.as_ref(), person_id).await?;
    let person = repo::laden(&state.pool, einsatz_id, person_id).await?;
    if person.storniert_at.is_some() {
        return Err(AppError::Conflict(
            "An einer stornierten Person wird nichts aufgehoben".into(),
        ));
    }
    let massnahme = massnahme_repo::aufheben(
        &state.pool,
        einsatz_id,
        person_id,
        massnahme_id,
        ctx.benutzer.id,
    )
    .await?;
    sse_person(&state, einsatz_id, person_id);
    Ok(Json(massnahme))
}
