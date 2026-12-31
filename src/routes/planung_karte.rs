//! Routen der Karte einer Planung (LLH-2582, ADR-0181): Flächen, Linien und freie taktische
//! Zeichen unter `/api/plans/{id}/zones` und `/api/plans/{id}/free-symbols`.
//!
//! Gate wie jede Route der Vorplanung (`planung::zugriff`): ohne Planungsrecht 403, eine fremde
//! oder unbekannte Planung 404. Feldfehler 400 vor jedem Zusammenhang (422); eine übernommene
//! Planung 409. Jeder wirksame Schreibweg meldet das Org-Ereignis `planung`. Kein ETB.
//!
//! Bodies und Feldprüfung teilt die Planung mit den Skizzen der Karte ohne Einsatz
//! ([`crate::routes::zeichnung`], LLH-2583).

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;

use crate::app::AppState;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::planung::karte::{self, PlanSymbol, PlanZone};
use crate::planung::zugriff::PlanungsZugriff;
use crate::routes::zeichnung::{
    neue_zone, neues_zeichen, zeichen_aenderung, zonen_aenderung, DrawingSymbolPatch,
    DrawingZonePatch, NewDrawingSymbol, NewDrawingZone,
};

/// Nach einem wirksamen Schreibweg: das Org-Ereignis an die Planer.
fn melde(state: &AppState, org_id: i64, planung_id: i64) {
    state.live.publiziere_planung(org_id, planung_id);
}

// ---------------------------------------------------------------------------------------------
// Flächen und Linien
// ---------------------------------------------------------------------------------------------

/// GET /api/plans/{id}/zones — die Flächen und Linien der Planung, in Anlagereihenfolge.
pub async fn zonen(
    State(state): State<AppState>,
    z: PlanungsZugriff,
) -> Result<Json<Vec<PlanZone>>, AppError> {
    Ok(Json(karte::zonen(&state.pool, z.planung_id).await?))
}

/// POST /api/plans/{id}/zones (201). Gefahrengebiet und Evakuierungsbezirk gibt es nur im Einsatz
/// (422); höchstens [`karte::ZONEN_MAX`] je Planung (422).
pub async fn zone_anlegen(
    State(state): State<AppState>,
    z: PlanungsZugriff,
    JsonBody(body): JsonBody<NewDrawingZone>,
) -> Result<(StatusCode, Json<PlanZone>), AppError> {
    let neu = neue_zone(&body)?;
    let zone = karte::zone_anlegen(
        &state.pool,
        z.benutzer.org_id,
        z.planung_id,
        z.benutzer.id,
        &neu,
    )
    .await?;
    melde(&state, z.benutzer.org_id, z.planung_id);
    Ok((StatusCode::CREATED, Json(zone)))
}

/// PATCH /api/plans/{id}/zones/{zid} — Typ, Bezeichnung, Farbe, Notiz, Kreis oder Geometrie.
pub async fn zone_aendern(
    State(state): State<AppState>,
    z: PlanungsZugriff,
    PfadParam((_id, zid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<DrawingZonePatch>,
) -> Result<Json<PlanZone>, AppError> {
    let aenderung = zonen_aenderung(body)?;
    let zone = karte::zone_aendern(
        &state.pool,
        z.benutzer.org_id,
        z.planung_id,
        zid,
        &aenderung,
    )
    .await?;
    melde(&state, z.benutzer.org_id, z.planung_id);
    Ok(Json(zone))
}

/// DELETE /api/plans/{id}/zones/{zid} (204).
pub async fn zone_loeschen(
    State(state): State<AppState>,
    z: PlanungsZugriff,
    PfadParam((_id, zid)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    karte::zone_loeschen(&state.pool, z.benutzer.org_id, z.planung_id, zid).await?;
    melde(&state, z.benutzer.org_id, z.planung_id);
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------------------------
// Freie taktische Zeichen
// ---------------------------------------------------------------------------------------------

/// GET /api/plans/{id}/free-symbols — die freien Zeichen der Planung.
pub async fn zeichen(
    State(state): State<AppState>,
    z: PlanungsZugriff,
) -> Result<Json<Vec<PlanSymbol>>, AppError> {
    Ok(Json(karte::zeichen(&state.pool, z.planung_id).await?))
}

/// POST /api/plans/{id}/free-symbols (201). Ort in WGS84 (422 außerhalb), höchstens
/// [`karte::ZEICHEN_MAX`] je Planung (422).
pub async fn zeichen_anlegen(
    State(state): State<AppState>,
    z: PlanungsZugriff,
    JsonBody(body): JsonBody<NewDrawingSymbol>,
) -> Result<(StatusCode, Json<PlanSymbol>), AppError> {
    let neu = neues_zeichen(&body)?;
    let zeichen = karte::zeichen_anlegen(
        &state.pool,
        z.benutzer.org_id,
        z.planung_id,
        z.benutzer.id,
        &neu,
    )
    .await?;
    melde(&state, z.benutzer.org_id, z.planung_id);
    Ok((StatusCode::CREATED, Json(zeichen)))
}

/// PATCH /api/plans/{id}/free-symbols/{sid} — Beschreibung und/oder Bezeichnung.
pub async fn zeichen_aendern(
    State(state): State<AppState>,
    z: PlanungsZugriff,
    PfadParam((_id, sid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<DrawingSymbolPatch>,
) -> Result<Json<PlanSymbol>, AppError> {
    let (zeichen_spec, label, erwartet) = zeichen_aenderung(body)?;
    let zeichen = karte::zeichen_aendern(
        &state.pool,
        z.benutzer.org_id,
        z.planung_id,
        sid,
        zeichen_spec.as_deref(),
        label.as_ref().map(|l| l.as_deref()),
        &erwartet,
    )
    .await?;
    melde(&state, z.benutzer.org_id, z.planung_id);
    Ok(Json(zeichen))
}

/// DELETE /api/plans/{id}/free-symbols/{sid} (204).
pub async fn zeichen_loeschen(
    State(state): State<AppState>,
    z: PlanungsZugriff,
    PfadParam((_id, sid)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    karte::zeichen_loeschen(&state.pool, z.benutzer.org_id, z.planung_id, sid).await?;
    melde(&state, z.benutzer.org_id, z.planung_id);
    Ok(StatusCode::NO_CONTENT)
}
