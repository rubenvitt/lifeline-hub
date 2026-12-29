//! Übung und Übungsuhr steuern (LLH-2715, ADR-0205). Jede Route trägt das Recht „Übung leiten“
//! (`EinsatzLeitungszugriff<UebungLeiten>`, Geräte nie). Alle Wechsel außer Beenden laufen durch
//! den Prüfpunkt `uebung::check_uebungseinsatz` in der Schreibtransaktion. Gelesen wird die Uhr
//! über den Einsatzkopf (`EinsatzAnzeige.exercise`); jeder Wechsel meldet ihn neu.

use axum::extract::{Path, State};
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
use crate::uebung::besetzung::{self, RollenZuordnung, UebungBesetzung};
use crate::uebung::drehbuch::{repo as drehbuch_repo, DrehbuchKopf};
use crate::uebung::{self, repo, UebungAnzeige, UebungEnde};

/// Höchste Übungszeit, auf die gesprungen werden darf: 30 Tage.
pub const UEBUNGSZEIT_MAX_MS: i64 = 30 * 24 * 60 * 60 * 1000;

/// Body von `POST …/exercise/jump`: die neue Übungszeit, nur vorwärts.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExerciseJump {
    pub exercise_time_ms: i64,
}

/// Body von `POST …/exercise` (LLH-2716, optional): ein Drehbuch der Org und die Zuordnung seiner
/// Rollen zu den Stellen des Einsatzes. Ohne Body eine Übung ohne Drehbuch.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExercisePrepare {
    pub script_id: i64,
    #[serde(default)]
    pub cast: Vec<RollenZuordnung>,
}

/// Body von `PUT …/exercise/cast/{nr}/played` (LLH-2718): `true` = die App spielt die Stelle,
/// `false` = Menschen besetzen sie.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExercisePlayed {
    pub played: bool,
}

/// Body von `PUT …/exercise/cast`: die neue Zuordnung, solange die Übung vorbereitet ist.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExerciseCast {
    pub cast: Vec<RollenZuordnung>,
}

/// POST /api/incidents/{id}/exercise — Übung vorbereiten (Uhr bei T+0, steht), optional mit
/// Drehbuch und Zuordnung (LLH-2716).
pub async fn vorbereiten(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    body: Option<JsonBody<ExercisePrepare>>,
) -> Result<(StatusCode, Json<UebungAnzeige>), AppError> {
    let id = ctx.einsatz.id;
    let benutzer_id = ctx.benutzer.id;
    // Das Drehbuch gehört der Org des Einsatzes; ein fremdes ist unbekannt (422, nicht 404, weil
    // der Einsatz selbst gefunden ist).
    let drehbuch = match &body {
        Some(JsonBody(b)) => {
            match drehbuch_repo::laden(&state.pool, ctx.einsatz.org_id, b.script_id).await {
                Ok(d) => Some((d.script, b.cast.clone())),
                Err(AppError::NotFound) => {
                    return Err(AppError::UnprocessableEntity("Unbekanntes Drehbuch".into()))
                }
                Err(e) => return Err(e),
            }
        }
        None => None,
    };
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        let mit = drehbuch.as_ref().map(|(d, z)| (d, z.as_slice()));
        repo::vorbereiten(conn, &merkmal, Some(benutzer_id), mit).await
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

/// GET /api/incidents/{id}/exercise/scripts — Auswahl der Drehbücher der Org beim Vorbereiten
/// (LLH-2716): nur Kopf, Rollen und Zähler, keine Einlagen.
pub async fn drehbuecher(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<Json<Vec<DrehbuchKopf>>, AppError> {
    Ok(Json(
        drehbuch_repo::liste(&state.pool, ctx.einsatz.org_id).await?,
    ))
}

/// GET /api/incidents/{id}/exercise/cast — Drehbuch und Besetzung der offenen Übung (LLH-2716);
/// 404 ohne offene Übung.
pub async fn besetzung_lesen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<Json<UebungBesetzung>, AppError> {
    let mut conn = state.pool.acquire().await?;
    besetzung::laden(&mut conn, ctx.einsatz.id)
        .await?
        .map(Json)
        .ok_or(AppError::NotFound)
}

/// PUT /api/incidents/{id}/exercise/cast — Zuordnung der Rollen ändern, solange die Übung
/// vorbereitet ist (LLH-2716).
pub async fn besetzung_aendern(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    JsonBody(body): JsonBody<ExerciseCast>,
) -> Result<Json<UebungBesetzung>, AppError> {
    let id = ctx.einsatz.id;
    let b = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        besetzung::zuordnung_aendern(conn, &merkmal, &body.cast).await
    })?;
    // Wer die Übung sonst noch leitet, sieht die neue Zuordnung über den Kopf (`einsatz`).
    kopf_geaendert(&state, id).await;
    Ok(Json(b))
}

/// PUT /api/incidents/{id}/exercise/cast/{nr}/played — eine Stelle gespielt oder besetzt
/// (LLH-2718), auch während die Übung läuft. Ein ETB-Eintrag hält den Wechsel fest; keine offene
/// Übung 422, unbekannte Rolle 404.
pub async fn gespielt_setzen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    Path((_, nr)): Path<(i64, i64)>,
    JsonBody(body): JsonBody<ExercisePlayed>,
) -> Result<Json<UebungBesetzung>, AppError> {
    let id = ctx.einsatz.id;
    let von = ctx.benutzer.id;
    let (etb_id, b) = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        let etb_id =
            uebung::spieler::gespielt_setzen(conn, &merkmal, nr, body.played, Utc::now(), von)
                .await?;
        let b = besetzung::laden(conn, id)
            .await?
            .ok_or_else(|| AppError::Internal("Übung nach dem Umschalten verschwunden".into()))?;
        Ok::<_, AppError>((etb_id, b))
    })?;
    if let Some(etb_id) = etb_id {
        state.live.publiziere(id, etb_id);
    }
    kopf_geaendert(&state, id).await;
    Ok(Json(b))
}
