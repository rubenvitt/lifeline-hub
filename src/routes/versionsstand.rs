//! HTTP-Routen für den Versionsstand der Instanz (Spec `versionsstand`).
//!
//! GET  /api/release-notes          — laufende Version, Vorgänger, Lesestand.
//! POST /api/release-notes/read  — markiert die laufende Version als gelesen.
//!
//! Beide verlangen eine Sitzung (`CurrentUser`); anonym gibt es nichts zu lesen und nichts zu
//! ändern. Laufende und zuletzt gestartete Version gelten für die Instanz, der Lesestand für die
//! angemeldete Person (LLH-2286). Gekoppelte Geräte erreichen beide Routen nicht
//! (`geraet::darf_route`).

use crate::app::AppState;
use crate::auth::session::CurrentUser;
use crate::error::AppError;
use crate::versionsstand::{
    anzeige_fuer_person, nach_start, repo, Versionsstand, VersionsstandAnzeige,
};
use axum::extract::State;
use axum::Json;

/// Die Version, die dieser Server trägt. Dieselbe Quelle wie beim Start (`main.rs`).
pub const LAUFENDE_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Der Stand der Instanz. Ohne Zeile (nur in Tests vor dem Start denkbar) der Stand, den der
/// Start schriebe, ohne ihn zu speichern.
async fn stand_der_instanz(state: &AppState) -> Result<Versionsstand, AppError> {
    Ok(match repo::laden(&state.pool).await? {
        Some(stand) => stand,
        None => nach_start(None, LAUFENDE_VERSION),
    })
}

/// GET /api/release-notes — der Stand der Instanz mit dem Lesestand der angemeldeten Person.
pub async fn lesen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<VersionsstandAnzeige>, AppError> {
    let stand = stand_der_instanz(&state).await?;
    let eigener = repo::lesestand_laden(&state.pool, benutzer.id).await?;
    Ok(Json(anzeige_fuer_person(stand, eigener)))
}

/// POST /api/release-notes/read — setzt den Lesestand der angemeldeten Person auf die laufende
/// Version. Der Stand der Instanz und der anderer Personen bleibt unberührt.
pub async fn gelesen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<VersionsstandAnzeige>, AppError> {
    let stand = stand_der_instanz(&state).await?;
    repo::lesestand_setzen(&state.pool, benutzer.id, LAUFENDE_VERSION).await?;
    Ok(Json(anzeige_fuer_person(
        stand,
        Some(LAUFENDE_VERSION.to_owned()),
    )))
}
