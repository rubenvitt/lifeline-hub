//! Übung und Übungsuhr steuern (LLH-2715, ADR-0205). Jede Route trägt das Recht „Übung leiten“
//! (`EinsatzLeitungszugriff<UebungLeiten>`, Geräte nie). Alle Wechsel außer Beenden laufen durch
//! den Prüfpunkt `uebung::check_uebungseinsatz` in der Schreibtransaktion. Gelesen wird die Uhr
//! über den Einsatzkopf (`EinsatzAnzeige.exercise`); jeder Wechsel meldet ihn neu.

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use chrono::Utc;
use serde::Deserialize;
use utoipa::ToSchema;

use crate::app::AppState;
use crate::einsatz::kontext::EinsatzLeitungszugriff;
use crate::einsatz::recht::UebungLeiten;
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::routes::einsatz::kopf_geaendert;
use crate::uebung::{self, repo, UebungAnzeige, UebungEnde};

/// Höchste Übungszeit, auf die gesprungen werden darf: 30 Tage.
pub const UEBUNGSZEIT_MAX_MS: i64 = 30 * 24 * 60 * 60 * 1000;

/// Body von `POST …/exercise/jump`: die neue Übungszeit, nur vorwärts.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExerciseJump {
    pub exercise_time_ms: i64,
}

/// POST /api/incidents/{id}/exercise — Übung vorbereiten (Uhr bei T+0, steht).
pub async fn vorbereiten(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<(StatusCode, Json<UebungAnzeige>), AppError> {
    let id = ctx.einsatz.id;
    let benutzer_id = ctx.benutzer.id;
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        repo::vorbereiten(conn, &merkmal, Some(benutzer_id)).await
    })?;
    kopf_geaendert(&state, id).await;
    Ok((StatusCode::CREATED, Json(anzeige)))
}

/// POST /api/incidents/{id}/exercise/start — die vorbereitete Übung starten.
pub async fn starten(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<Json<UebungAnzeige>, AppError> {
    let id = ctx.einsatz.id;
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        repo::starten(conn, &merkmal, Utc::now()).await
    })?;
    kopf_geaendert(&state, id).await;
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/exercise/pause — die Uhr anhalten.
pub async fn anhalten(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<Json<UebungAnzeige>, AppError> {
    let id = ctx.einsatz.id;
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        repo::anhalten(conn, &merkmal, Utc::now()).await
    })?;
    kopf_geaendert(&state, id).await;
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/exercise/resume — die angehaltene Uhr fortsetzen.
pub async fn fortsetzen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<Json<UebungAnzeige>, AppError> {
    let id = ctx.einsatz.id;
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        repo::fortsetzen(conn, &merkmal, Utc::now()).await
    })?;
    kopf_geaendert(&state, id).await;
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/exercise/jump — auf eine Übungszeit springen (nur vorwärts).
pub async fn springen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    JsonBody(body): JsonBody<ExerciseJump>,
) -> Result<Json<UebungAnzeige>, AppError> {
    if !(0..=UEBUNGSZEIT_MAX_MS).contains(&body.exercise_time_ms) {
        return Err(AppError::Validation(format!(
            "Die Übungszeit liegt zwischen 0 und {} Stunden",
            UEBUNGSZEIT_MAX_MS / 3_600_000
        )));
    }
    let id = ctx.einsatz.id;
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        repo::springen(conn, &merkmal, body.exercise_time_ms, Utc::now()).await
    })?;
    kopf_geaendert(&state, id).await;
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/exercise/end — die offene Übung beenden. Geht ohne Prüfpunkt, auch
/// bei ausgeschaltetem Trainingsmodus oder geänderter Einsatzart; am Spiegel 409 wie jeder
/// Schreibweg dort. Ohne offene Übung 422.
pub async fn beenden(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<StatusCode, AppError> {
    let id = ctx.einsatz.id;
    if ctx.einsatz.spiegel.spiegel_ist {
        return Err(AppError::Conflict(
            "Den Einsatz führt eine andere Instanz".into(),
        ));
    }
    let beendet = crate::write_retry!(&state.pool, |conn| {
        repo::beenden(conn, id, UebungEnde::Manuell, Utc::now()).await
    })?;
    if !beendet {
        return Err(AppError::UnprocessableEntity(
            "Keine offene Übung; Beenden geht nicht".into(),
        ));
    }
    kopf_geaendert(&state, id).await;
    Ok(StatusCode::NO_CONTENT)
}
