//! Routen der Karte einer Planung (LLH-2582, ADR-0181): Flächen, Linien und freie taktische
//! Zeichen unter `/api/plans/{id}/zones` und `/api/plans/{id}/free-symbols`.
//!
//! Gate wie jede Route der Vorplanung (`planung::zugriff`): ohne Planungsrecht 403, eine fremde
//! oder unbekannte Planung 404. Feldfehler 400 vor jedem Zusammenhang (422); eine übernommene
//! Planung 409. Jeder wirksame Schreibweg meldet das Org-Ereignis `planung`. Kein ETB.
//!
//! Die Felder sind englisch (neue Typen, `AGENTS.md`); geprüft wird mit denselben Bausteinen wie
//! an der Lagekarte des Einsatzes ([`crate::lage_zone`], [`pruefe_zeichen_spec`]).

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::Deserialize;

use crate::app::AppState;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::freies_zeichen::pruefung::pruefe_zeichen_spec;
use crate::lage_zone::{self, Kreis};
use crate::planung::karte::{
    self, NeueZone, NeuesZeichen, PlanSymbol, PlanZone, ZonenAenderung, ZEICHEN_LABEL_MAX,
};
use crate::planung::zugriff::PlanungsZugriff;
use crate::routes::support::{
    deserialize_optional_field, optional_max, optional_max_tri, pruefe_koordinate, trimme,
    trimme_tri,
};

/// Nach einem wirksamen Schreibweg: das Org-Ereignis an die Planer.
fn melde(state: &AppState, org_id: i64, planung_id: i64) {
    state.live.publiziere_planung(org_id, planung_id);
}

// ---------------------------------------------------------------------------------------------
// Flächen und Linien
// ---------------------------------------------------------------------------------------------

/// Kreis um einen Punkt: Mitte in WGS84 und Radius in Metern; die Fläche rechnet der Server.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PlanCircle {
    pub center_lat: f64,
    pub center_lon: f64,
    pub radius_m: f64,
}

impl From<PlanCircle> for Kreis {
    fn from(c: PlanCircle) -> Self {
        Kreis {
            mitte_lat: c.center_lat,
            mitte_lon: c.center_lon,
            radius_m: c.radius_m,
        }
    }
}

/// POST-Body einer Zone. Ohne `circle` sind `geometry_type` und `geometry` Pflicht; mit `circle`
/// ist `geometry` verboten und `geometry_type` höchstens `Polygon` (wie an der Lagezone).
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewPlanZone {
    pub kind: String,
    pub geometry_type: Option<String>,
    /// GeoJSON-Geometrie als String.
    pub geometry: Option<String>,
    pub circle: Option<PlanCircle>,
    pub label: Option<String>,
    /// `#rrggbb`; zählt nur an einer freien Skizze.
    pub color: Option<String>,
    pub note: Option<String>,
}

/// Prüft Geometrie oder Kreis wie [`crate::routes::lage_zone`]; liefert Klasse und Geometrie.
fn geometrie_neu(body: &NewPlanZone) -> Result<(&'static str, String, Option<Kreis>), AppError> {
    if let Some(c) = body.circle {
        let k = Kreis::from(c);
        lage_zone::validiere_kreis_neu(&body.kind, body.geometry_type.as_deref(), &k)?;
        if body.geometry.is_some() {
            return Err(AppError::UnprocessableEntity(
                "Kreis und Geometrie schließen sich aus: die Kreisfläche rechnet der Server".into(),
            ));
        }
        return Ok((
            "Polygon",
            lage_zone::kreis_polygon(k.mitte_lat, k.mitte_lon, k.radius_m),
            Some(k),
        ));
    }
    let (Some(geometrie_typ), Some(geometrie)) = (&body.geometry_type, &body.geometry) else {
        return Err(AppError::Validation(
            "geometry_type und geometry fehlen (oder circle angeben)".into(),
        ));
    };
    lage_zone::validiere_neu(&body.kind, geometrie_typ, geometrie)?;
    let klasse = if geometrie_typ == "Polygon" {
        "Polygon"
    } else {
        "LineString"
    };
    Ok((klasse, geometrie.clone(), None))
}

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
    JsonBody(body): JsonBody<NewPlanZone>,
) -> Result<(StatusCode, Json<PlanZone>), AppError> {
    let label = optional_max(body.label.clone(), "Bezeichnung", lage_zone::LABEL_MAX)?;
    let notiz = optional_max(body.note.clone(), "Notiz", lage_zone::NOTIZ_MAX)?;
    let farbe = if body.kind == "freie_skizze" {
        trimme(body.color.clone())
            .map(|f| lage_zone::farbe_normiert(&f))
            .transpose()?
    } else {
        None
    };
    let (geometrie_typ, geometrie, kreis) = geometrie_neu(&body)?;
    let typ = karte::pruefe_typ(&body.kind)?;
    let zone = karte::zone_anlegen(
        &state.pool,
        z.benutzer.org_id,
        z.planung_id,
        z.benutzer.id,
        &NeueZone {
            typ,
            geometrie_typ,
            geometrie,
            label,
            farbe,
            notiz,
            kreis,
        },
    )
    .await?;
    melde(&state, z.benutzer.org_id, z.planung_id);
    Ok((StatusCode::CREATED, Json(zone)))
}

/// PATCH-Body einer Zone: absent = unverändert, `null` oder leer leert `label`, `color`, `note`.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PlanZonePatch {
    pub kind: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub label: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub color: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub note: Option<Option<String>>,
    /// Neuer Radius einer Kreiszone; an einer Zone ohne Kreis 422.
    pub circle_radius_m: Option<f64>,
    /// Neue Mitte einer Kreiszone, nur als Paar mit `circle_center_lon`.
    pub circle_center_lat: Option<f64>,
    pub circle_center_lon: Option<f64>,
    /// Neue Geometrie derselben Klasse (punktweise Bearbeitung); nimmt die Kreisangaben.
    pub geometry: Option<String>,
}

/// PATCH /api/plans/{id}/zones/{zid} — Typ, Bezeichnung, Farbe, Notiz, Kreis oder Geometrie.
pub async fn zone_aendern(
    State(state): State<AppState>,
    z: PlanungsZugriff,
    PfadParam((_id, zid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PlanZonePatch>,
) -> Result<Json<PlanZone>, AppError> {
    // Felder für sich (400), dann der Zusammenhang (422) im Fachmodul.
    if let Some(r) = body.circle_radius_m {
        lage_zone::pruefe_radius(r)?;
    }
    let kreis_mitte = match (body.circle_center_lat, body.circle_center_lon) {
        (Some(lat), Some(lon)) => {
            lage_zone::pruefe_kreis(&Kreis {
                mitte_lat: lat,
                mitte_lon: lon,
                radius_m: 1.0,
            })?;
            Some((lat, lon))
        }
        (None, None) => None,
        _ => {
            return Err(AppError::Validation(
                "circle_center_lat und circle_center_lon nur zusammen".into(),
            ))
        }
    };
    if let Some(g) = &body.geometry {
        lage_zone::pruefe_geometrie_groesse(g, "geometry")?;
    }
    let label = optional_max_tri(body.label.clone(), "Bezeichnung", lage_zone::LABEL_MAX)?;
    let notiz = optional_max_tri(body.note.clone(), "Notiz", lage_zone::NOTIZ_MAX)?;
    let farbe = match trimme_tri(body.color.clone()) {
        Some(Some(f)) => Some(Some(lage_zone::farbe_normiert(&f)?)),
        sonst => sonst,
    };
    let typ = body.kind.as_deref().map(karte::pruefe_typ).transpose()?;
    let zone = karte::zone_aendern(
        &state.pool,
        z.benutzer.org_id,
        z.planung_id,
        zid,
        &ZonenAenderung {
            typ,
            label,
            farbe,
            notiz,
            kreis_radius_m: body.circle_radius_m,
            kreis_mitte,
            geometrie: body.geometry,
        },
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

/// POST-Body eines freien Zeichens.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewPlanSymbol {
    pub lat: f64,
    pub lon: f64,
    /// Kanonische Zeichenbeschreibung, geprüft durch [`pruefe_zeichen_spec`].
    pub symbol_spec: String,
    pub label: Option<String>,
}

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
    JsonBody(body): JsonBody<NewPlanSymbol>,
) -> Result<(StatusCode, Json<PlanSymbol>), AppError> {
    let zeichen_spec = pruefe_zeichen_spec(&body.symbol_spec)?;
    let label = optional_max(body.label.clone(), "Bezeichnung", ZEICHEN_LABEL_MAX)?;
    if !body.lat.is_finite() || !body.lon.is_finite() {
        return Err(AppError::Validation(
            "lat und lon müssen Zahlen sein".into(),
        ));
    }
    pruefe_koordinate(Some(body.lat), Some(body.lon), "lat", "lon")?;
    let zeichen = karte::zeichen_anlegen(
        &state.pool,
        z.benutzer.org_id,
        z.planung_id,
        z.benutzer.id,
        &NeuesZeichen {
            lat: body.lat,
            lon: body.lon,
            zeichen_spec,
            label,
        },
    )
    .await?;
    melde(&state, z.benutzer.org_id, z.planung_id);
    Ok((StatusCode::CREATED, Json(zeichen)))
}

/// PATCH-Body eines freien Zeichens: absent = unverändert, `null` oder leer leert `label`. Der
/// Ort bleibt (wie am Einsatz).
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PlanSymbolPatch {
    pub symbol_spec: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub label: Option<Option<String>>,
}

/// PATCH /api/plans/{id}/free-symbols/{sid} — Beschreibung und/oder Bezeichnung.
pub async fn zeichen_aendern(
    State(state): State<AppState>,
    z: PlanungsZugriff,
    PfadParam((_id, sid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PlanSymbolPatch>,
) -> Result<Json<PlanSymbol>, AppError> {
    let zeichen_spec = body
        .symbol_spec
        .as_deref()
        .map(pruefe_zeichen_spec)
        .transpose()?;
    let label = optional_max_tri(body.label.clone(), "Bezeichnung", ZEICHEN_LABEL_MAX)?;
    let zeichen = karte::zeichen_aendern(
        &state.pool,
        z.benutzer.org_id,
        z.planung_id,
        sid,
        zeichen_spec.as_deref(),
        label.as_ref().map(|l| l.as_deref()),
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
