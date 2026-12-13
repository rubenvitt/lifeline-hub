//! Eigene Begriffe der Organisation im Wortkatalog der taktischen Zeichen (LLH-2579), Modul
//! `zeichen_begriff`. Lesen: wer Stammdaten liest (`StammdatenLeser`, jedes Einsatzmitglied der
//! Org, damit die Schnellwahl der Lagekarte sie kennt). Schreiben: Admin wie alle Stammdaten. Live
//! über `stammdaten` (Präfix in `STAMMDATEN_PFADE`).

use crate::app::AppState;
use crate::auth::session::{AdminUser, StammdatenLeser};
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::freies_zeichen::pruefung::pruefe_zeichen_spec;
use crate::routes::support::{hoechstens, optional_max, pflicht_max};
use crate::zeichen_begriff::repo::{self, BegriffDaten};
use crate::zeichen_begriff::{
    ZeichenBegriff, BESCHREIBUNG_MAX, KUERZEL_MAX, NAME_MAX, SUCHWOERTER_MAX, SUCHWORT_MAX,
};
use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::Deserialize;

/// Body für Anlegen und Ersetzen: immer der ganze Begriff.
#[derive(Debug, Deserialize)]
pub struct BegriffBody {
    pub kuerzel: String,
    pub name: String,
    #[serde(default)]
    pub suchwoerter: Vec<String>,
    pub beschreibung: Option<String>,
    pub zeichen_spec: String,
}

struct Normalisiert {
    kuerzel: String,
    name: String,
    suchwoerter: Vec<String>,
    beschreibung: Option<String>,
    zeichen_spec: String,
}

impl Normalisiert {
    fn daten(&self) -> BegriffDaten<'_> {
        BegriffDaten {
            kuerzel: &self.kuerzel,
            name: &self.name,
            suchwoerter: &self.suchwoerter,
            beschreibung: self.beschreibung.as_deref(),
            zeichen_spec: &self.zeichen_spec,
        }
    }
}

/// Suchwörter: getrimmt, leere fallen weg, entdoppelt ohne Rücksicht auf Groß/klein (das erste
/// bleibt), dann gedeckelt.
fn normalisiere_suchwoerter(roh: Vec<String>) -> Result<Vec<String>, AppError> {
    let mut gesehen = std::collections::HashSet::new();
    let mut woerter = Vec::new();
    for w in roh {
        let w = w.trim().to_string();
        if w.is_empty() || !gesehen.insert(w.to_lowercase()) {
            continue;
        }
        hoechstens(&w, "Suchwort", SUCHWORT_MAX)?;
        woerter.push(w);
    }
    if woerter.len() > SUCHWOERTER_MAX {
        return Err(AppError::Validation(format!(
            "Höchstens {SUCHWOERTER_MAX} Suchwörter je Begriff"
        )));
    }
    Ok(woerter)
}

fn normalisiere(body: BegriffBody) -> Result<Normalisiert, AppError> {
    Ok(Normalisiert {
        kuerzel: pflicht_max(&body.kuerzel, "Kürzel", KUERZEL_MAX)?,
        name: pflicht_max(&body.name, "Name", NAME_MAX)?,
        suchwoerter: normalisiere_suchwoerter(body.suchwoerter)?,
        beschreibung: optional_max(body.beschreibung, "Beschreibung", BESCHREIBUNG_MAX)?,
        zeichen_spec: pruefe_zeichen_spec(&body.zeichen_spec)?,
    })
}

/// GET /api/symbol-terms — alle Begriffe der eigenen Org, nach Kürzel.
pub async fn liste(
    State(state): State<AppState>,
    StammdatenLeser(benutzer): StammdatenLeser,
) -> Result<Json<Vec<ZeichenBegriff>>, AppError> {
    Ok(Json(repo::liste(&state.pool, benutzer.org_id).await?))
}

/// POST /api/symbol-terms — Admin. Legt einen Begriff an.
pub async fn anlegen(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    JsonBody(body): JsonBody<BegriffBody>,
) -> Result<(StatusCode, Json<ZeichenBegriff>), AppError> {
    let n = normalisiere(body)?;
    let b = repo::anlegen(&state.pool, benutzer.org_id, n.daten()).await?;
    Ok((StatusCode::CREATED, Json(b)))
}

/// PUT /api/symbol-terms/{id} — Admin. Ersetzt alle Felder eines Begriffs.
pub async fn ersetzen(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    PfadParam(id): PfadParam<i64>,
    JsonBody(body): JsonBody<BegriffBody>,
) -> Result<Json<ZeichenBegriff>, AppError> {
    let n = normalisiere(body)?;
    let b = repo::ersetzen(&state.pool, benutzer.org_id, id, n.daten()).await?;
    Ok(Json(b))
}

/// DELETE /api/symbol-terms/{id} — Admin. Löscht einen Begriff; gesetzte Zeichen bleiben.
pub async fn loeschen(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    repo::loeschen(&state.pool, benutzer.org_id, id).await?;
    Ok(StatusCode::NO_CONTENT)
}
