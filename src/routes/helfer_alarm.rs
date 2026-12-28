//! Helfer-Alarm der Leitung (LLH-2566, ADR-0176): Erreichbarkeit der Gruppen, Alarm auslösen,
//! Übersicht und beenden. Nur ein Mensch mit dem Recht `incident:helpers` löst aus; ein
//! gespiegelter oder fremd geführter Einsatz alarmiert nicht (409 `incident_not_led_here`).
//! Weder Alarmtext noch Empfänger stehen in einem Log.

use crate::app::AppState;
use crate::einsatz::kontext::{EinsatzKontext, EinsatzLeitungszugriff, EinsatzLesezugriff};
use crate::einsatz::recht::{HelferVerwalten, RechtMarker};
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::helfer::alarm::{self, Erreichbarkeit, HelferAlarmAnzeige};
use crate::helfer::geraet::HelferGeraetZugriff;
use crate::helfer::pager::TEXT_MAX_ZEICHEN;
use crate::helfer::push;
use crate::live::{strom, LiveEvent};
use crate::routes::helfer::HelperPushBody;
use crate::routes::support::optional_max;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use std::convert::Infallible;
use tokio_stream::StreamExt;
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

/// GET /api/incidents/{id}/helper-alarms — die Alarme des Einsatzes, der jüngste zuerst. Mit dem
/// Lese-Gate, damit Empfänger und Antworten nach dem Abschluss in der Nachbereitung sichtbar
/// bleiben; das Recht `incident:helpers` prüft der Rumpf.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<Vec<HelferAlarmAnzeige>>, AppError> {
    ctx.fordere_recht(HelferVerwalten::RECHT)?;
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
    state.live.publiziere_helfer_alarm(einsatz_id, a.alarm_id);
    alarm::zustellen(
        &state.pool,
        &state.live,
        einsatz_id,
        a.alarm_id,
        &a.empfaenger,
    )
    .await;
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
        state.live.publiziere_helfer_alarm(einsatz_id, alarm_id);
        alarm::melde_ende(&state.pool, &state.live, alarm_id).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

// ---------- Am Helfergerät (Geräteschlüssel, ADR-0176) ----------

/// PUT /api/helper-devices/me/push — Push-Anmeldung des Geräts für Alarme (ersetzt eine vorige);
/// 204, 400 bei falschem Feld. Body wie `PUT /api/devices/me/push`.
pub async fn push_anmelden(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
    JsonBody(body): JsonBody<HelperPushBody>,
) -> Result<StatusCode, AppError> {
    let (kennung, token, umgebung, schluessel) = body.pruefen()?;
    push::save_device_registration(
        &state.pool,
        &push::HelferGeraetPush {
            geraet_id: g.geraet_id,
            kennung,
            token,
            umgebung,
            schluessel,
            kritisch: body.critical_alerts,
        },
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// DELETE /api/helper-devices/me/push — meldet die Push-Anmeldung des Geräts ab; 204, auch ohne.
pub async fn push_abmelden(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
) -> Result<StatusCode, AppError> {
    let mut conn = state.pool.acquire().await?;
    push::delete_device_registration(&mut conn, g.geraet_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /api/helper-devices/me/live — Live-Strom des Geräts (SSE, Android-Helfer-App): nur
/// `helfer_alarm` und `helfer_alarm_ende` mit `{"alarm_id": n}` für dieses Gerät, dazu das
/// Lebenszeichen. Schreibt `live_verbunden_at` beim Verbinden und im [`alarm::LIVE_TAKT`] fort und
/// endet, sobald das Gerät nicht mehr freigeschaltet ist. Grenze und Lebensdauer wie die übrigen
/// Ströme (`live::strom`), höchstens [`strom::STROEME_JE_HELFER`] je Gerät.
pub async fn geraet_live(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
) -> Result<Response, AppError> {
    // shortcut: die Zulassung zählt je Benutzer; ein Gerät hat keinen und zählt unter seiner
    // negierten ID (Benutzer-IDs sind positiv). Eigener Schlüsselraum, wenn die Zulassung je Art
    // zählen soll.
    let platz = state
        .live
        .stroeme
        .belegen_bis(-g.geraet_id, strom::STROEME_JE_HELFER)?;
    // Vor dem ersten `await` abonniert: kein Alarm zwischen Verbinden und Abo geht verloren.
    let rx = state.live.abonniere_helfer_alarm();
    alarm::live_melden(&state.pool, g.geraet_id).await?;
    let (pool, live, geraet_id) = (state.pool.clone(), state.live.clone(), g.geraet_id);
    let alarme = futures::StreamExt::then(
        // Ein Rückstand (`Lagged`) beendet den Strom: die App verbindet neu und lädt die offenen
        // Alarme, statt einen verpassten Alarm nie zu sehen.
        tokio_stream::wrappers::BroadcastStream::new(rx)
            .take_while(move |n| match n {
                Err(tokio_stream::wrappers::errors::BroadcastStreamRecvError::Lagged(anzahl)) => {
                    tracing::debug!(
                        geraet_id,
                        anzahl,
                        "Live-Strom des Helfergeräts im Rückstand, beendet"
                    );
                    false
                }
                Ok(_) => true,
            })
            .filter_map(move |n| match n {
                Ok((ereignis, ids, alarm_id)) if ids.contains(&geraet_id) => {
                    Some((ereignis, alarm_id))
                }
                _ => None,
            }),
        move |(ereignis, alarm_id)| {
            let (pool, live) = (pool.clone(), live.clone());
            async move {
                if ereignis == LiveEvent::HelferAlarm {
                    match alarm::markiere_uebergeben(&pool, alarm_id, geraet_id).await {
                        Ok(Some(einsatz_id)) => live.publiziere_helfer_alarm(einsatz_id, alarm_id),
                        Ok(None) => {}
                        Err(e) => {
                            tracing::warn!(alarm_id, fehler = %e, "Übergabe des Alarms nicht vermerkt")
                        }
                    }
                }
                Ok::<_, Infallible>(
                    Event::default()
                        .event(ereignis.as_str())
                        .data(serde_json::json!({ "alarm_id": alarm_id }).to_string()),
                )
            }
        },
    );
    let pool = state.pool.clone();
    let freigeschaltet = async move {
        let mut takt = tokio::time::interval_at(
            tokio::time::Instant::now() + alarm::LIVE_TAKT,
            alarm::LIVE_TAKT,
        );
        loop {
            takt.tick().await;
            match alarm::live_melden(&pool, geraet_id).await {
                Ok(true) => {}
                Ok(false) => return,
                // Ein Lesefehler beendet den Strom nicht; der nächste Takt prüft erneut.
                Err(e) => {
                    tracing::warn!(fehler = %e, "Live-Verbindung des Helfergeräts nicht fortgeschrieben")
                }
            }
        }
    };
    let verbunden = tokio_stream::once(Ok(Event::default().comment("verbunden")))
        .chain(tokio_stream::once(strom::retry_ereignis()));
    let feed = futures::StreamExt::take_until(
        verbunden.chain(strom::mit_heartbeat(alarme, state.live.stroeme.heartbeat())),
        freigeschaltet,
    );
    Ok(Sse::new(strom::begrenzt(
        feed,
        platz,
        state.live.stroeme.lebensdauer(),
    ))
    .keep_alive(KeepAlive::default())
    .into_response())
}

/// Body von `POST /api/helper-devices/me/alarms/{id}/response`.
#[derive(Debug, Deserialize)]
pub struct AntwortBody {
    /// `coming`, `coming_in` oder `not_coming`.
    pub response: String,
    /// 5, 10, 15 oder 30; Pflicht genau bei `coming_in`.
    #[serde(default)]
    pub minutes: Option<i64>,
}

/// GET /api/helper-devices/me/alarms — die offenen Alarme des Geräts; vermerkt, dass es sie sah.
pub async fn geraet_alarme(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
) -> Result<Json<Vec<alarm::HelferGeraetAlarm>>, AppError> {
    let (alarme, neu_gesehen) = alarm::abrufen(&state.pool, g.geraet_id).await?;
    for a in alarme.iter().filter(|a| neu_gesehen.contains(&a.id)) {
        state.live.publiziere_helfer_alarm(a.incident_id, a.id);
    }
    Ok(Json(alarme))
}

/// POST /api/helper-devices/me/alarms/{id}/response — 204. 400 unbekannte Antwort; 404 fremder
/// oder unbekannter Alarm; 409 `alarm_ended`; 422 Minuten fehlen, fehlen nicht erlaubt oder
/// nicht 5, 10, 15, 30. Die Antwort legt keine Kopplung an; `not_coming` beendet eine noch
/// unbestätigte.
pub async fn geraet_antwort(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
    PfadParam(alarm_id): PfadParam<i64>,
    JsonBody(body): JsonBody<AntwortBody>,
) -> Result<StatusCode, AppError> {
    let antwort = alarm::AlarmAntwort::parse(&body.response)
        .ok_or_else(|| AppError::Validation("Unbekannte Antwort".into()))?;
    let minuten = match (antwort, body.minutes) {
        (alarm::AlarmAntwort::ComingIn, Some(m)) if alarm::MINUTEN.contains(&m) => Some(m),
        (alarm::AlarmAntwort::ComingIn, _) => {
            return Err(AppError::UnprocessableEntity(
                "Minuten: 5, 10, 15 oder 30".into(),
            ))
        }
        (_, None) => None,
        (_, Some(_)) => {
            return Err(AppError::UnprocessableEntity(
                "Minuten nur bei coming_in".into(),
            ))
        }
    };
    let (einsatz_id, abgemeldet) = crate::write_retry!(&state.pool, |conn| {
        alarm::antworten_tx(conn, alarm_id, g.geraet_id, antwort, minuten).await
    })?;
    state.live.publiziere_helfer_alarm(einsatz_id, alarm_id);
    if let Some(a) = &abgemeldet {
        crate::routes::helfer::melde_abgemeldet(&state, a);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// POST /api/helper-devices/me/alarms/{id}/delivered — 204; setzt `zugestellt_at` einmal.
pub async fn geraet_zugestellt(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
    PfadParam(alarm_id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    if let Some(einsatz_id) = alarm::zugestellt(&state.pool, alarm_id, g.geraet_id).await? {
        state.live.publiziere_helfer_alarm(einsatz_id, alarm_id);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// POST /api/helper-devices/me/test-alarm — 202; Probealarm an dieses Gerät, nichts gespeichert;
/// 429 bei mehr als einem je Minute.
pub async fn geraet_probe(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
) -> Result<StatusCode, AppError> {
    alarm::probe_senden(&state.pool, &state.live, g.geraet_id).await?;
    Ok(StatusCode::ACCEPTED)
}
