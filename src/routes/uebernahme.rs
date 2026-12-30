//! HTTP-Routen von „Ich übernehme das“ (Spec Lebenslinie, Regel 21), Fachlogik in
//! [`crate::uebernahme`].
//!
//! GET  /api/incidents/{id}/takeovers              — laufende Übernahmen, soweit das Konto das
//!                                                   Modul des Bezugs lesen darf
//! POST /api/incidents/{id}/takeovers              — übernehmen, 15 Minuten; 409, wenn schon eine
//!                                                   läuft
//! POST /api/incidents/{id}/takeovers/{uid}/extend — „Noch dran“: 15, 30 oder 60 Minuten ab jetzt
//! POST /api/incidents/{id}/takeovers/{uid}/return — zurückgeben
//!
//! Ohne Modul am Gate, weil der Bezug das Modul bestimmt: jeder Schreibweg verlangt danach das
//! Schreibrecht an genau diesem Modul. Gekoppelte Geräte erreichen die Routen nicht (keine
//! Routenliste): eine Übernahme nennt einen Menschen mit seiner Stelle.

use crate::app::AppState;
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzKontext, EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::recht::EinsatzRecht;
use crate::error::AppError;
use crate::etb::system_audit_tx;
use crate::extract::{JsonBody, PfadParam};
use crate::fuehrung::Fuehrungsfunktion;
use crate::uebernahme::{self, repo, UebernahmeAnzeige, UebernahmeBezugTyp, VERLAENGERUNG_MINUTEN};
use crate::zeit::jetzt;
use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::Deserialize;

/// GET /api/incidents/{id}/takeovers — die laufenden Übernahmen, älteste zuerst.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<Vec<UebernahmeAnzeige>>, AppError> {
    let mut lesbar = Vec::new();
    for typ in UebernahmeBezugTyp::ALLE {
        // Leseweg: Übernahmen eines nicht lesbaren Moduls fehlen in der Antwort.
        if ctx.darf_modul(&state.pool, typ.modul_key()).await? {
            lesbar.push(typ);
        }
    }
    let laufende = repo::list_laufende(&state.pool, ctx.einsatz.id, &jetzt()).await?;
    Ok(Json(
        laufende
            .into_iter()
            .filter(|u| lesbar.contains(&u.bezug_typ))
            .map(|u| u.into_anzeige(ctx.benutzer.id))
            .collect(),
    ))
}

#[derive(Debug, Deserialize)]
pub struct UebernehmenReq {
    pub reference_type: String,
    pub reference_id: i64,
}

/// POST /api/incidents/{id}/takeovers — übernehmen. 400 (unbekannter Bezugstyp), 403 (kein
/// Schreibrecht am Modul), 404 (Bezug nicht in diesem Einsatz), 409 mit Stelle und Uhrzeit (läuft
/// schon, auch die eigene).
pub async fn uebernehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff,
    JsonBody(req): JsonBody<UebernehmenReq>,
) -> Result<(StatusCode, Json<UebernahmeAnzeige>), AppError> {
    let typ = UebernahmeBezugTyp::parse(&req.reference_type).ok_or_else(|| {
        AppError::Validation(
            "Unbekannter Bezug (erlaubt: meldung, auftrag, abloesung, person)".into(),
        )
    })?;
    ctx.fordere_schreibzugriff(&state.pool, typ.modul_key())
        .await?;
    let (einsatz_id, benutzer_id) = (ctx.einsatz.id, ctx.benutzer.id);
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (u, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let bezug = repo::load_bezeichnung_tx(conn, einsatz_id, typ, req.reference_id).await?;
        let u = repo::start_tx(
            conn,
            einsatz_id,
            typ,
            req.reference_id,
            benutzer_id,
            &jetzt(),
        )
        .await?;
        let text = uebernahme::etb_text_uebernommen(&u.stelle, &bezug);
        let etb_id = system_audit_tx(conn, einsatz_id, benutzer_id, startwert, &text).await?;
        Ok((u, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    typ.publish(&state.live, einsatz_id, u.bezug_id);
    Ok((StatusCode::CREATED, Json(u.into_anzeige(benutzer_id))))
}

#[derive(Debug, Deserialize)]
pub struct VerlaengernReq {
    /// 15, 30 oder 60, ab jetzt.
    pub minutes: i64,
}

/// POST /api/incidents/{id}/takeovers/{uid}/extend — „Noch dran“, nur wer übernommen hat. 409,
/// wenn die Übernahme abgelaufen oder beendet ist.
pub async fn verlaengern(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff,
    PfadParam((_eid, uid)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<VerlaengernReq>,
) -> Result<Json<UebernahmeAnzeige>, AppError> {
    let minuten = req.minutes;
    if !VERLAENGERUNG_MINUTEN.contains(&minuten) {
        return Err(AppError::Validation(
            "Verlängern geht um 15, 30 oder 60 Minuten".into(),
        ));
    }
    let bisher = load_schreibbar(&state, &ctx, uid).await?;
    let (einsatz_id, benutzer_id) = (ctx.einsatz.id, ctx.benutzer.id);
    if bisher.benutzer_id != benutzer_id {
        return Err(AppError::ForbiddenMit(
            "Verlängern kann nur, wer übernommen hat".into(),
        ));
    }
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (u, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let u = repo::extend_tx(conn, einsatz_id, uid, minuten, &jetzt()).await?;
        let bezug = repo::load_bezeichnung_tx(conn, einsatz_id, u.bezug_typ, u.bezug_id).await?;
        let text = uebernahme::etb_text_verlaengert(&u.stelle, &bezug, minuten);
        let etb_id = system_audit_tx(conn, einsatz_id, benutzer_id, startwert, &text).await?;
        Ok((u, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    u.bezug_typ.publish(&state.live, einsatz_id, u.bezug_id);
    Ok(Json(u.into_anzeige(benutzer_id)))
}

/// POST /api/incidents/{id}/takeovers/{uid}/return — zurückgeben: wer übernommen hat oder die
/// Einsatzleitung. 409, wenn die Übernahme abgelaufen oder beendet ist.
pub async fn zurueckgeben(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff,
    PfadParam((_eid, uid)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let bisher = load_schreibbar(&state, &ctx, uid).await?;
    let (einsatz_id, benutzer_id) = (ctx.einsatz.id, ctx.benutzer.id);
    let eigene = bisher.benutzer_id == benutzer_id;
    let darf_verwalten = ctx.rechte.hat_einsatzrecht(EinsatzRecht::Members);
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (u, etb_id) = crate::write_retry!(&state.pool, |conn| {
        // Die eigene Übernahme gibt die Stelle zurück, die sie begonnen hat, auch wenn das Konto
        // inzwischen eine andere Funktion trägt.
        let stelle = if eigene {
            bisher.stelle.clone()
        } else {
            repo::load_stelle_tx(conn, einsatz_id, benutzer_id).await?
        };
        // Einsatzleitung ist, wer Mitglieder verwaltet oder die Funktion EL trägt.
        if !eigene && !darf_verwalten && Some(stelle.as_str()) != Fuehrungsfunktion::El.kuerzel() {
            return Err(AppError::ForbiddenMit(
                "Zurückgeben kann nur, wer übernommen hat, oder die Einsatzleitung".into(),
            ));
        }
        let u = repo::return_tx(conn, einsatz_id, uid, &jetzt()).await?;
        let bezug = repo::load_bezeichnung_tx(conn, einsatz_id, u.bezug_typ, u.bezug_id).await?;
        let text = uebernahme::etb_text_zurueckgegeben(
            &stelle,
            &bezug,
            (!eigene).then_some(u.stelle.as_str()),
        );
        let etb_id = system_audit_tx(conn, einsatz_id, benutzer_id, startwert, &text).await?;
        Ok((u, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    u.bezug_typ.publish(&state.live, einsatz_id, u.bezug_id);
    Ok(StatusCode::NO_CONTENT)
}

/// Lädt die Übernahme dieses Einsatzes (fremd: 404) und verlangt das Schreibrecht am Modul ihres
/// Bezugs (403).
async fn load_schreibbar(
    state: &AppState,
    ctx: &EinsatzKontext,
    uid: i64,
) -> Result<repo::Uebernahme, AppError> {
    let u = repo::load(&state.pool, ctx.einsatz.id, uid).await?;
    ctx.fordere_schreibzugriff(&state.pool, u.bezug_typ.modul_key())
        .await?;
    Ok(u)
}
