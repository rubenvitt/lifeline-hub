//! Helfer-Alarm der Leitung (LLH-2566, ADR-0176): Erreichbarkeit der Gruppen, Alarm auslösen,
//! Übersicht und beenden. Nur ein Mensch mit dem Recht `incident:helpers` löst aus; ein
//! gespiegelter oder fremd geführter Einsatz alarmiert nicht (409 `incident_not_led_here`).
//! Weder Alarmtext noch Empfänger stehen in einem Log.

use crate::app::AppState;
use crate::einsatz::kontext::{EinsatzKontext, EinsatzLeitungszugriff};
use crate::einsatz::recht::HelferVerwalten;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::helfer::alarm::{self, Erreichbarkeit, HelferAlarmAnzeige};
use crate::helfer::pager::TEXT_MAX_ZEICHEN;
use crate::routes::support::optional_max;
use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Body von `POST /api/incidents/{id}/helper-alarms`.
#[derive(Debug, Deserialize)]
pub struct AlarmBody {
    pub group_ids: Vec<i64>,
    pub text: Option<String>,
}

/// Antwort auf das Auslösen.
#[derive(Debug, Serialize, ToSchema)]
pub struct AlarmAusgeloest {
    pub id: i64,
    /// Geräte, an die der Alarm ging.
    pub devices: usize,
    /// Davon erreichbar.
    pub reachable: usize,
}

fn nur_fuehrende_instanz(ctx: &EinsatzKontext) -> Result<(), AppError> {
    if ctx.einsatz.spiegel.spiegel_ist || ctx.einsatz.fuehrung.fuehrung_fremd {
        return Err(AppError::ConflictGrund {
            meldung: "Dieser Einsatz wird von einer anderen Instanz geführt; dort alarmieren."
                .into(),
            grund: "incident_not_led_here",
        });
    }
    Ok(())
}

/// GET /api/incidents/{id}/helper-alarms/reachability — je Gruppe die Geräte, die ein Alarm
/// träfe, und die erreichbaren davon.
pub async fn erreichbarkeit(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
) -> Result<Json<Vec<Erreichbarkeit>>, AppError> {
    Ok(Json(
        alarm::erreichbarkeit(&state.pool, ctx.einsatz.org_id, ctx.einsatz.id).await?,
    ))
}

/// GET /api/incidents/{id}/helper-alarms — die Alarme des Einsatzes, der jüngste zuerst.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
) -> Result<Json<Vec<HelferAlarmAnzeige>>, AppError> {
    Ok(Json(alarm::liste(&state.pool, ctx.einsatz.id).await?))
}

/// POST /api/incidents/{id}/helper-alarms — alarmiert die Gruppen. 400 Text zu lang; 404 Gruppe
/// fremd oder unbekannt; 409 `incident_not_led_here`; 422 ohne Gruppe.
pub async fn ausloesen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
    JsonBody(body): JsonBody<AlarmBody>,
) -> Result<(StatusCode, Json<AlarmAusgeloest>), AppError> {
    nur_fuehrende_instanz(&ctx)?;
    ctx.fordere_aktiv()?;
    let text = optional_max(body.text, "Text", TEXT_MAX_ZEICHEN)?;
    if body.group_ids.is_empty() {
        return Err(AppError::UnprocessableEntity(
            "Mindestens eine Gruppe wählen".into(),
        ));
    }
    let (einsatz_id, org_id, von) = (ctx.einsatz.id, ctx.einsatz.org_id, ctx.benutzer.id);
    let a = crate::write_retry!(&state.pool, |conn| {
        alarm::ausloesen_tx(
            conn,
            einsatz_id,
            org_id,
            von,
            &body.group_ids,
            text.as_deref(),
        )
        .await
    })?;
    state.live.publiziere(einsatz_id, a.etb_id);
    // Die Zustellung (`alarm::zustellen`) hängt Task 4 hier an.
    Ok((
        StatusCode::CREATED,
        Json(AlarmAusgeloest {
            id: a.alarm_id,
            devices: a.empfaenger.len(),
            reachable: a.empfaenger.iter().filter(|(_, e)| *e).count(),
        }),
    ))
}

/// POST /api/incidents/{id}/helper-alarms/{alarm_id}/end — beendet den Alarm; ein zweites Mal
/// ändert nichts. 404 unbekannt.
pub async fn beenden(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
    PfadParam((_eid, alarm_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    nur_fuehrende_instanz(&ctx)?;
    let (einsatz_id, von) = (ctx.einsatz.id, ctx.benutzer.id);
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        let da: Option<i64> =
            sqlx::query_scalar("SELECT id FROM helfer_alarm WHERE id = ? AND einsatz_id = ?")
                .bind(alarm_id)
                .bind(einsatz_id)
                .fetch_optional(&mut *conn)
                .await?;
        if da.is_none() {
            return Err(AppError::NotFound);
        }
        alarm::beenden_tx(conn, alarm_id, einsatz_id, "ended", Some(von)).await
    })?;
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    Ok(StatusCode::NO_CONTENT)
}
