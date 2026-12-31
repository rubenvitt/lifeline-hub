//! Routen der Skizzen (LLH-2583, ADR-0182): `/api/sketches` für die Karte ohne Einsatz, dazu die
//! Übernahme in einen Einsatz (`/api/incidents/{id}/sketches/{sid}/transfer`) und in eine Planung
//! (`/api/plans/{id}/sketches/{sid}/transfer`).
//!
//! Gate [`crate::skizze::zugriff`]: jedes angemeldete Konto, keine Gerätesitzung (403). Eine
//! Skizze, die das Konto nicht lesen darf, ist 404; eine fremde geteilte ändern 403. Feldfehler
//! 400 vor jedem Zusammenhang (422). Bodies und Feldprüfung der Zeichnungen teilt die Skizze mit
//! der Planung ([`crate::routes::zeichnung`]). Kein Org-Ereignis: eine geteilte Skizze lesen
//! andere beim Öffnen frisch.

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::Deserialize;

use crate::app::AppState;
use crate::einsatz::kontext::EinsatzSchreibzugriff;
use crate::einsatz::modul::Lagekarte;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::planung::zugriff::PlanungsZugriff;
use crate::routes::support::{optional_max_tri, pflicht_max};
use crate::routes::zeichnung::{
    neue_zone, neues_zeichen, zeichen_aenderung, zonen_aenderung, DrawingSymbolPatch,
    DrawingZonePatch, NewDrawingSymbol, NewDrawingZone,
};
use crate::skizze::zugriff::{lesbar, SkizzenKonto, SkizzenZugriff};
use crate::skizze::{repo, Sketch, SketchSymbol, SketchTransferResult, SketchZone, NAME_MAX};
use crate::zeichnung::{ZEICHEN_MAX, ZONEN_MAX};

// ---------------------------------------------------------------------------------------------
// Skizzen
// ---------------------------------------------------------------------------------------------

/// GET /api/sketches — eigene und geteilte Skizzen der Organisation, zuletzt geänderte zuerst.
pub async fn liste(
    State(state): State<AppState>,
    SkizzenKonto(benutzer): SkizzenKonto,
) -> Result<Json<Vec<Sketch>>, AppError> {
    Ok(Json(repo::liste(&state.pool, &benutzer).await?))
}

/// POST-Body „Ablegen“: Name und alles, was auf der Karte ohne Einsatz gezeichnet ist.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewSketch {
    pub name: String,
    #[serde(default)]
    pub zones: Vec<NewDrawingZone>,
    #[serde(default)]
    pub symbols: Vec<NewDrawingSymbol>,
}

/// POST /api/sketches (201) — legt eine Skizze mit Inhalt an. Name Pflicht (400); mehr als
/// [`ZONEN_MAX`] Zonen oder [`ZEICHEN_MAX`] Zeichen 400 vor jeder Einzelprüfung; je Konto
/// höchstens `SKIZZEN_MAX` Skizzen (422).
pub async fn anlegen(
    State(state): State<AppState>,
    SkizzenKonto(benutzer): SkizzenKonto,
    JsonBody(body): JsonBody<NewSketch>,
) -> Result<(StatusCode, Json<Sketch>), AppError> {
    let name = pflicht_max(&body.name, "Name", NAME_MAX)?;
    if body.zones.len() as i64 > ZONEN_MAX {
        return Err(AppError::Validation(format!(
            "Eine Skizze hat höchstens {ZONEN_MAX} Flächen und Linien"
        )));
    }
    if body.symbols.len() as i64 > ZEICHEN_MAX {
        return Err(AppError::Validation(format!(
            "Eine Skizze hat höchstens {ZEICHEN_MAX} freie Zeichen"
        )));
    }
    let zonen = body
        .zones
        .iter()
        .map(neue_zone)
        .collect::<Result<Vec<_>, _>>()?;
    let zeichen = body
        .symbols
        .iter()
        .map(neues_zeichen)
        .collect::<Result<Vec<_>, _>>()?;
    let skizze = repo::anlegen(&state.pool, &benutzer, &name, &zonen, &zeichen).await?;
    Ok((StatusCode::CREATED, Json(skizze)))
}

/// GET /api/sketches/{id}
pub async fn laden(
    State(state): State<AppState>,
    z: SkizzenZugriff,
) -> Result<Json<Sketch>, AppError> {
    Ok(Json(
        repo::laden(&state.pool, &z.benutzer, z.skizze.id).await?,
    ))
}

/// PATCH-Body einer Skizze: absent = unverändert. Der Name lässt sich nicht leeren.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SketchPatch {
    #[serde(
        default,
        deserialize_with = "crate::routes::support::deserialize_optional_field"
    )]
    pub name: Option<Option<String>>,
    pub shared: Option<bool>,
}

/// PATCH /api/sketches/{id} — umbenennen, teilen, nicht mehr teilen. Nur der Ersteller (403).
pub async fn aendern(
    State(state): State<AppState>,
    z: SkizzenZugriff,
    JsonBody(body): JsonBody<SketchPatch>,
) -> Result<Json<Sketch>, AppError> {
    let name = match optional_max_tri(body.name, "Name", NAME_MAX)? {
        Some(None) => return Err(AppError::Validation("Name darf nicht leer sein".into())),
        Some(Some(n)) => Some(n),
        None => None,
    };
    z.skizze.fordere_eigen(&z.benutzer)?;
    Ok(Json(
        repo::aendern(
            &state.pool,
            &z.benutzer,
            z.skizze.id,
            name.as_deref(),
            body.shared,
        )
        .await?,
    ))
}

/// DELETE /api/sketches/{id} (204) — der Ersteller; an einer geteilten Skizze auch der Admin.
pub async fn loeschen(
    State(state): State<AppState>,
    z: SkizzenZugriff,
) -> Result<StatusCode, AppError> {
    if !z.skizze.darf_loeschen(&z.benutzer) {
        return Err(AppError::Forbidden);
    }
    repo::loeschen(&state.pool, z.skizze.id).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------------------------
// Flächen und Linien
// ---------------------------------------------------------------------------------------------

/// GET /api/sketches/{id}/zones — die Flächen und Linien der Skizze, in Anlagereihenfolge.
pub async fn zonen(
    State(state): State<AppState>,
    z: SkizzenZugriff,
) -> Result<Json<Vec<SketchZone>>, AppError> {
    Ok(Json(repo::zonen(&state.pool, z.skizze.id).await?))
}

/// POST /api/sketches/{id}/zones (201). Gefahrengebiet und Evakuierungsbezirk gibt es nur im
/// Einsatz (422); höchstens [`ZONEN_MAX`] je Skizze (422).
pub async fn zone_anlegen(
    State(state): State<AppState>,
    z: SkizzenZugriff,
    JsonBody(body): JsonBody<NewDrawingZone>,
) -> Result<(StatusCode, Json<SketchZone>), AppError> {
    let neu = neue_zone(&body)?;
    z.skizze.fordere_eigen(&z.benutzer)?;
    let zone = repo::zone_anlegen(&state.pool, z.skizze.id, z.benutzer.id, &neu).await?;
    Ok((StatusCode::CREATED, Json(zone)))
}

/// PATCH /api/sketches/{id}/zones/{zid} — Typ, Bezeichnung, Farbe, Notiz, Kreis oder Geometrie.
pub async fn zone_aendern(
    State(state): State<AppState>,
    z: SkizzenZugriff,
    PfadParam((_id, zid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<DrawingZonePatch>,
) -> Result<Json<SketchZone>, AppError> {
    let aenderung = zonen_aenderung(body)?;
    z.skizze.fordere_eigen(&z.benutzer)?;
    Ok(Json(
        repo::zone_aendern(&state.pool, z.skizze.id, z.benutzer.id, zid, &aenderung).await?,
    ))
}

/// DELETE /api/sketches/{id}/zones/{zid} (204).
pub async fn zone_loeschen(
    State(state): State<AppState>,
    z: SkizzenZugriff,
    PfadParam((_id, zid)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    z.skizze.fordere_eigen(&z.benutzer)?;
    repo::zone_loeschen(&state.pool, z.skizze.id, z.benutzer.id, zid).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------------------------
// Freie taktische Zeichen
// ---------------------------------------------------------------------------------------------

/// GET /api/sketches/{id}/free-symbols — die freien Zeichen der Skizze.
pub async fn zeichen(
    State(state): State<AppState>,
    z: SkizzenZugriff,
) -> Result<Json<Vec<SketchSymbol>>, AppError> {
    Ok(Json(repo::zeichen(&state.pool, z.skizze.id).await?))
}

/// POST /api/sketches/{id}/free-symbols (201). Ort in WGS84 (422 außerhalb), höchstens
/// [`ZEICHEN_MAX`] je Skizze (422).
pub async fn zeichen_anlegen(
    State(state): State<AppState>,
    z: SkizzenZugriff,
    JsonBody(body): JsonBody<NewDrawingSymbol>,
) -> Result<(StatusCode, Json<SketchSymbol>), AppError> {
    let neu = neues_zeichen(&body)?;
    z.skizze.fordere_eigen(&z.benutzer)?;
    let zeichen = repo::zeichen_anlegen(&state.pool, z.skizze.id, z.benutzer.id, &neu).await?;
    Ok((StatusCode::CREATED, Json(zeichen)))
}

/// PATCH /api/sketches/{id}/free-symbols/{sid} — Beschreibung und/oder Bezeichnung.
pub async fn zeichen_aendern(
    State(state): State<AppState>,
    z: SkizzenZugriff,
    PfadParam((_id, sid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<DrawingSymbolPatch>,
) -> Result<Json<SketchSymbol>, AppError> {
    let (zeichen_spec, label, erwartet) = zeichen_aenderung(body)?;
    z.skizze.fordere_eigen(&z.benutzer)?;
    Ok(Json(
        repo::zeichen_aendern(
            &state.pool,
            z.skizze.id,
            z.benutzer.id,
            sid,
            zeichen_spec.as_deref(),
            label.as_ref().map(|l| l.as_deref()),
            &erwartet,
        )
        .await?,
    ))
}

/// DELETE /api/sketches/{id}/free-symbols/{sid} (204).
pub async fn zeichen_loeschen(
    State(state): State<AppState>,
    z: SkizzenZugriff,
    PfadParam((_id, sid)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    z.skizze.fordere_eigen(&z.benutzer)?;
    repo::zeichen_loeschen(&state.pool, z.skizze.id, z.benutzer.id, sid).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------------------------
// Übernahme
// ---------------------------------------------------------------------------------------------

/// POST /api/incidents/{id}/sketches/{sid}/transfer — kopiert die Zeichnungen auf die Lagekarte
/// des Einsatzes (alle Ansichten), mit einem ETB-Eintrag. Gate wie das Zeichnen auf der
/// Lagekarte (`EinsatzSchreibzugriff<Lagekarte>`, abgeschlossen 409); die Skizze muss das Konto
/// lesen dürfen (404), eine Gerätesitzung übernimmt nicht (403); leer 422.
pub async fn in_einsatz(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lagekarte>,
    PfadParam((_id, sid)): PfadParam<(i64, i64)>,
) -> Result<Json<SketchTransferResult>, AppError> {
    if ctx.geraet.is_some() {
        return Err(AppError::Forbidden);
    }
    let einsatz_id = ctx.einsatz.id;
    let skizze = lesbar(&state.pool, &ctx.benutzer, sid).await?;
    let aus = repo::in_einsatz(
        &state.pool,
        einsatz_id,
        skizze.id,
        &skizze.name,
        ctx.benutzer.id,
    )
    .await?;
    super::etb_verteilen(&state, einsatz_id, [aus.etb_id]);
    for id in &aus.zone_ids {
        super::lage_zone::sse_zone(&state, einsatz_id, *id);
    }
    for id in &aus.zeichen_ids {
        super::freies_zeichen::sse_zeichen(&state, einsatz_id, *id);
    }
    Ok(Json(SketchTransferResult {
        zones: aus.zone_ids.len() as i64,
        symbols: aus.zeichen_ids.len() as i64,
    }))
}

/// POST /api/plans/{id}/sketches/{sid}/transfer — kopiert die Zeichnungen an die Karte der
/// Planung. Gate der Vorplanung (`PlanungsZugriff`), übernommene Planung 409, Grenzen der Planung
/// 422; die Skizze muss das Konto lesen dürfen (404); leer 422.
pub async fn in_planung(
    State(state): State<AppState>,
    z: PlanungsZugriff,
    PfadParam((_id, sid)): PfadParam<(i64, i64)>,
) -> Result<Json<SketchTransferResult>, AppError> {
    let skizze = lesbar(&state.pool, &z.benutzer, sid).await?;
    let ergebnis = repo::in_planung(
        &state.pool,
        z.benutzer.org_id,
        z.planung_id,
        skizze.id,
        z.benutzer.id,
    )
    .await?;
    state
        .live
        .publiziere_planung(z.benutzer.org_id, z.planung_id);
    Ok(Json(ergebnis))
}
