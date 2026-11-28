//! Fahrzeugortung im Einsatz: Koppeln, Trennen, Kandidaten (LLH-2091, Entwurf „Koppeln und
//! Trennen“). Die Routen liegen unter `/api/incidents/{id}/vehicles/{ef_id}/tracking` (ADR-0097).
//! Hier steht weder Kennung noch Koordinate in einer Logzeile (ADR-0023).

use super::einsatz_fahrzeug::sse_fahrzeug;
use crate::app::AppState;
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::EinsatzSchreibzugriff;
use crate::einsatz::modul::Fahrzeuge;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::fahrzeug::disposition_repo;
use crate::fahrzeug::EinsatzFahrzeugAnzeige;
use crate::instanz::spiegel::paket::RemoteTrackingCandidates;
use crate::ortung::fern;
use crate::ortung::kopplung::{self, Kandidat, Kopplung};
use crate::ortung::uebernahme::apply_position_tx;
use crate::public_api::einwurf::ablage::POSITION_KENNUNG_MAX;
use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use utoipa::ToSchema;

/// Die Kopplung eines Fahrzeugs an eine Ortungs-Kennung.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct TrackingResponse {
    pub access_id: String,
    pub access_name: String,
    pub device_id: String,
    pub coupled_at: String,
}

impl From<Kopplung> for TrackingResponse {
    fn from(k: Kopplung) -> Self {
        Self {
            access_id: k.access_id().to_string(),
            access_name: k.zugang_name,
            device_id: k.kennung,
            coupled_at: k.gekoppelt_at,
        }
    }
}

/// Eine Kennung der letzten 24 Stunden, ohne Koordinaten.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct TrackingCandidate {
    pub access_id: String,
    pub access_name: String,
    pub device_id: String,
    pub received_at: String,
    /// Hängt die Kennung schon an einem Fahrzeug (irgendeines Einsatzes)?
    pub coupled: bool,
    /// Kommt die Kennung vom Hub (gespiegelte Org) statt aus der eigenen Ablage? Bleibt für
    /// ältere Oberflächen; der Dialog liest `via`.
    pub via_hub: bool,
    /// Name der gekoppelten Instanz, von der die Kennung kommt (Hub oder direkt gekoppeltes ELW,
    /// LLH-2144); `null` bei der eigenen Ablage.
    pub via: Option<String>,
    /// Die Instanzkopplung dieser Quelle; beim Koppeln als `via_coupling_id` zurückschicken.
    /// `null` bei der eigenen Ablage.
    pub via_coupling_id: Option<i64>,
}

impl From<Kandidat> for TrackingCandidate {
    fn from(k: Kandidat) -> Self {
        Self {
            access_id: k.zugang_id,
            access_name: k.zugang_name,
            device_id: k.kennung,
            received_at: k.empfangen_at,
            coupled: k.gekoppelt,
            via_hub: false,
            via: None,
            via_coupling_id: None,
        }
    }
}

/// Antwort der Kandidatenliste: die Kennungen und ob der Org-Schalter „Ortung im Einsatz“
/// (ADR-0101) an ist. Der Dialog liest so den Schalter, ohne die Org-Einstellungen lesen zu
/// dürfen, und erklärt, warum Koppeln gesperrt ist.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct TrackingCandidates {
    /// Eigener Org-Schalter „Ortung im Einsatz“; aus = Koppeln antwortet 422, nichts wird
    /// übernommen. Der Schalter einer gekoppelten Instanz blendet nur deren Kennungen aus.
    pub tracking_enabled: bool,
    pub candidates: Vec<TrackingCandidate>,
    /// Die Liste einer gekoppelten Instanz ist angefragt, aber noch nicht (frisch) da; der Dialog
    /// fragt erneut.
    pub pending: bool,
    /// Die gekoppelten Instanzen, deren Liste noch aussteht (LLH-2144); die übrigen Quellen sind
    /// schon wählbar. Mit Namen, damit der Dialog sagt, wer nicht antwortet.
    pub pending_sources: Vec<TrackingSource>,
}

/// Eine gekoppelte Instanz als Quelle der Kandidatenliste (LLH-2144).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct TrackingSource {
    /// Die Instanzkopplung (wie `via_coupling_id` der Kandidaten).
    pub via_coupling_id: i64,
    /// Name der gekoppelten Instanz (wie `via`).
    pub via: String,
    /// Der Hub der Org (sonst ein direkt gekoppeltes ELW).
    pub via_hub: bool,
}

/// Body von `PUT …/tracking`.
#[derive(Debug, Deserialize)]
pub struct TrackingRequest {
    pub access_id: String,
    pub device_id: String,
    /// Die Instanzkopplung der Quelle (`via_coupling_id` der Kandidatenliste); ohne: der Hub der
    /// Org, wenn sie einen hat, sonst die eigene Ablage.
    #[serde(default)]
    pub via_coupling_id: Option<i64>,
}

/// GET /api/incidents/{id}/vehicles/{ef_id}/tracking — die Kopplung des Fahrzeugs oder 404.
pub async fn load(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id)): PfadParam<(i64, i64)>,
) -> Result<Json<TrackingResponse>, AppError> {
    let mut conn = state.pool.acquire().await?;
    let k = kopplung::load_kopplung_tx(&mut conn, ctx.einsatz.id, ef_id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(k.into()))
}

/// So alt darf die Kandidatenliste einer gekoppelten Instanz sein, bevor die Oberfläche „wird
/// geladen“ zeigt und eine frische angefragt wird.
const PUFFER_FRISCH: Duration = Duration::from_secs(10);
/// Ältere Listen gelten als fehlend (der Wunsch läuft nach 60 s ab).
const PUFFER_VERFALL: Duration = Duration::from_secs(60);

/// Die Liste der Instanz aus dem Puffer, wenn sie noch nicht verfallen ist, mit ihrem Alter.
fn puffer_liste(
    pool: &sqlx::SqlitePool,
    instanz_kopplung_id: i64,
    org_id: i64,
) -> Option<(Duration, RemoteTrackingCandidates)> {
    fern::cached_candidates(pool, instanz_kopplung_id, org_id)
        .map(|(t, k)| (t.elapsed(), k))
        .filter(|(alter, _)| *alter <= PUFFER_VERFALL)
}

/// GET /api/incidents/{id}/vehicles/{ef_id}/tracking/candidates — Kennungen der letzten 24 h.
/// Die Liste setzt sich aus Quellen zusammen (LLH-2144): die eigene (der Hub der Org, sonst die
/// eigene Ablage) und jede Direktkopplung der Org. Eine Fernquelle kommt aus dem Puffer;
/// `pending_sources` nennt die, deren Liste noch nicht frisch ist.
pub async fn candidates(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, _ef_id)): PfadParam<(i64, i64)>,
) -> Result<Json<TrackingCandidates>, AppError> {
    let org_id = ctx.einsatz.org_id;
    let freigabe = crate::org::einstellungen::ortung_der_org(&state.pool, org_id).await?;
    let quellen = {
        let mut conn = state.pool.acquire().await?;
        kopplung::list_fern_quellen_tx(&mut conn, org_id).await?
    };
    let mut candidates: Vec<TrackingCandidate> = Vec::new();
    if !quellen.iter().any(|q| q.hub) {
        let liste = kopplung::list_kandidaten(&state.pool, org_id, &crate::zeit::jetzt()).await?;
        candidates.extend(liste.into_iter().map(TrackingCandidate::from));
    }
    let mut pending_sources = Vec::new();
    let mut wecken = false;
    for q in &quellen {
        let liste = puffer_liste(&state.pool, q.instanz_kopplung_id, org_id);
        let frisch = liste
            .as_ref()
            .is_some_and(|(alter, _)| *alter <= PUFFER_FRISCH);
        if !frisch {
            fern::wish_candidates(&state.pool, q.instanz_kopplung_id, org_id);
            pending_sources.push(TrackingSource {
                via_coupling_id: q.instanz_kopplung_id,
                via: q.name.clone(),
                via_hub: q.hub,
            });
            wecken = true;
        }
        // Der Schalter der Quelle blendet nur ihre Kennungen aus.
        let Some((_, k)) = liste.filter(|(_, k)| k.tracking_enabled) else {
            continue;
        };
        let gekoppelt: Vec<(String, String)> = sqlx::query_as(
            "SELECT fremder_zugang_id, kennung FROM ortung_kopplung \
             WHERE instanz_kopplung_id = ? AND org_id = ?",
        )
        .bind(q.instanz_kopplung_id)
        .bind(org_id)
        .fetch_all(&state.pool)
        .await?;
        candidates.extend(k.items.into_iter().map(|i| TrackingCandidate {
            coupled: gekoppelt.contains(&(i.access_id.clone(), i.device_id.clone())),
            access_id: i.access_id,
            access_name: i.access_name,
            device_id: i.device_id,
            received_at: i.received_at,
            via_hub: q.hub,
            via: Some(q.name.clone()),
            via_coupling_id: Some(q.instanz_kopplung_id),
        }));
    }
    if wecken {
        // Hilft nur, wo diese Instanz ruft; als gerufene Seite geht der Wunsch mit der nächsten
        // Antwort hinaus.
        crate::instanz::spiegel::takt::wecken();
    }
    Ok(Json(TrackingCandidates {
        tracking_enabled: freigabe.im_einsatz,
        candidates,
        pending: !pending_sources.is_empty(),
        pending_sources,
    }))
}

/// PUT /api/incidents/{id}/vehicles/{ef_id}/tracking — Fahrzeug an eine Kennung koppeln, die
/// vorhandene Position übernehmen, ETB-Eintrag. Ein erneutes PUT ersetzt die Kopplung. Mit
/// ausgeschaltetem Org-Schalter „Ortung im Einsatz“ 422. Mit `via_coupling_id` an eine Kennung
/// dieser gekoppelten Instanz (Hub oder Direktkopplung, sonst 422).
pub async fn couple(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<TrackingRequest>,
) -> Result<Json<EinsatzFahrzeugAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let org_id = ctx.einsatz.org_id;
    if body.device_id.is_empty() || body.device_id.chars().count() > POSITION_KENNUNG_MAX {
        return Err(AppError::Validation(format!(
            "device_id: 1 bis {POSITION_KENNUNG_MAX} Zeichen"
        )));
    }
    let quelle = {
        let mut conn = state.pool.acquire().await?;
        match body.via_coupling_id {
            Some(id) => Some(
                kopplung::load_fern_quelle_tx(&mut conn, org_id, id)
                    .await?
                    .ok_or_else(|| {
                        AppError::UnprocessableEntity(
                            "Über diese Instanzkopplung lässt sich keine Ortung koppeln".into(),
                        )
                    })?,
            ),
            None => kopplung::list_fern_quellen_tx(&mut conn, org_id)
                .await?
                .into_iter()
                .find(|q| q.hub),
        }
    };
    // Über eine gekoppelte Instanz: die Kennung muss in ihrer Liste stehen; der Zugangsname kommt
    // von dort.
    let fern_ziel = match quelle {
        Some(q) => {
            let item = puffer_liste(&state.pool, q.instanz_kopplung_id, org_id)
                .and_then(|(_, k)| {
                    k.items
                        .into_iter()
                        .find(|i| i.access_id == body.access_id && i.device_id == body.device_id)
                })
                .ok_or_else(|| {
                    AppError::UnprocessableEntity("Kennung nicht mehr verfügbar".into())
                })?;
            Some((q.instanz_kopplung_id, item.access_name))
        }
        None => None,
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let (anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let k = match &fern_ziel {
            Some((instanz_kopplung_id, name)) => {
                // Die Position kommt mit dem nächsten Abgleich von der gekoppelten Instanz.
                kopplung::create_fern_kopplung_tx(
                    conn,
                    einsatz_id,
                    ef_id,
                    *instanz_kopplung_id,
                    &body.access_id,
                    name,
                    &body.device_id,
                    ctx.benutzer.id,
                    &jetzt,
                )
                .await?
            }
            None => {
                let k = kopplung::create_kopplung_tx(
                    conn,
                    einsatz_id,
                    ef_id,
                    &body.access_id,
                    &body.device_id,
                    ctx.benutzer.id,
                    &jetzt,
                )
                .await?;
                // Die vorhandene Position der Kennung gleich übernehmen; ein gedrosseltes
                // Ergebnis holt der nächste Fix nach.
                apply_position_tx(conn, k.access_id(), &k.kennung, &jetzt).await?;
                k
            }
        };
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        let text =
            crate::fahrzeug::etb_text_gekoppelt(&anzeige.funkrufname, &k.zugang_name, &k.kennung);
        let etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                .await?;
        Ok((anzeige, etb_id))
    })?;
    if fern_ziel.is_some() {
        crate::instanz::spiegel::takt::wecken();
    }
    state.live.publiziere(einsatz_id, etb_id);
    sse_fahrzeug(&state, einsatz_id, ef_id);
    Ok(Json(anzeige))
}

/// DELETE /api/incidents/{id}/vehicles/{ef_id}/tracking — Kopplung lösen, ETB-Eintrag. Die
/// Position bleibt als letzter Stand stehen. Ohne Kopplung 404.
pub async fn decouple(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        kopplung::delete_kopplung_tx(conn, einsatz_id, ef_id)
            .await?
            .ok_or(AppError::NotFound)?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::fahrzeug::etb_text_getrennt(&anzeige.funkrufname),
        )
        .await
    })?;
    state.live.publiziere(einsatz_id, etb_id);
    sse_fahrzeug(&state, einsatz_id, ef_id);
    Ok(StatusCode::NO_CONTENT)
}
