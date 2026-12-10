//! Callback des Threema Gateways (LLH-2159, Design-Doc
//! `docs/superpowers/specs/2026-12-10-mitzg8hv-threema-empfangsbestaetigung-design.md`,
//! ADR-0176).
//!
//! `POST /api/integrations/{adapter_id}/threema-callback`, ohne Sitzung: Das Gateway schickt
//! jede eingehende Nachricht an die URL, die der Betreiber im Adminbereich von Threema
//! eingetragen hat. Die Kennung im Pfad bestimmt Anbindung und Org; geglaubt wird erst nach der
//! MAC mit ihrem Secret. Ausgewertet werden nur Zustellbestätigungen (empfangen, gelesen); jede
//! andere Nachricht, auch eine Antwort, wird mit 200 angenommen und verworfen, nichts davon
//! gespeichert oder geloggt. Kein Netz: der Schlüssel des Absenders ist der beim Versand
//! gemerkte.
//!
//! Antworten: 200 angenommen; 400 Formular (vor jedem Datenbankzugriff) oder Entschlüsseln
//! kaputt; 401 MAC oder Gateway-ID falsch; 404 Anbindung unbekannt, Absender ohne gemerkten
//! Schlüssel oder keine passende Nachrichten-ID. Alles außer 200 wiederholt das Gateway dreimal
//! im Abstand von 5 Minuten; das deckt eine Bestätigung, die vor dem Ergebnis des Laufs ankommt.

use std::collections::HashMap;

use age::secrecy::ExposeSecret;
use axum::body::Bytes;
use axum::extract::State;
use axum::http::StatusCode;
use chrono::Utc;

use crate::adapter::threema::callback::{parse_bestaetigung, parse_formular, Status};
use crate::adapter::threema::krypto::{
    entschluesseln, parse_oeffentlich_hex, parse_privater_schluessel,
};
use crate::adapter::threema_art::{PLATZ_PRIVAT, PLATZ_SECRET};
use crate::app::AppState;
use crate::ausgang::repo;
use crate::error::AppError;
use crate::extract::PfadParam;
use crate::live::LiveEvent;
use crate::log_drossel::SammelzeileJe;
use crate::write_retry;

/// Höchstgröße des Formulars (`box` hat höchstens 15 624 Hex-Zeichen).
pub const THREEMA_CALLBACK_BODY_MAX: usize = 32 * 1024;

/// Abgelehnte Callbacks, gedrosselt je Status und ohne Wert aus der Anfrage: Eine falsche MAC
/// (401) geht so nicht unter den erwarteten 404 einer zu früh gekommenen Bestätigung unter.
static ABGELEHNT: SammelzeileJe = SammelzeileJe::neu();

fn abgelehnt(status: StatusCode) -> StatusCode {
    if let Some(f) = ABGELEHNT.zaehlen(status.as_str()) {
        tracing::info!(
            anzahl = f.anzahl,
            seit_s = f.seit_s,
            status = status.as_u16(),
            "Threema-Callback abgelehnt"
        );
    }
    status
}

pub async fn receive(
    State(state): State<AppState>,
    PfadParam(adapter_id): PfadParam<String>,
    body: Bytes,
) -> Result<StatusCode, AppError> {
    // Erst die Form, dann Datenbank und Geheimnisse: Unsinn kostet so nichts.
    let felder: HashMap<String, String> = form_urlencoded::parse(&body).into_owned().collect();
    let Some(formular) = parse_formular(&felder) else {
        return Ok(abgelehnt(StatusCode::BAD_REQUEST));
    };
    let Some((org_id, zugang)) =
        crate::adapter::lauf::zugang_fuer_callback(&state.pool, &state.adapter, &adapter_id)
            .await?
    else {
        return Ok(abgelehnt(StatusCode::NOT_FOUND));
    };
    let (Some(gateway_id), Some(secret)) = (
        zugang.einstellung("gateway_id"),
        zugang.geheimnisse.get(PLATZ_SECRET),
    ) else {
        return Ok(abgelehnt(StatusCode::NOT_FOUND));
    };
    if !formular.is_mac_gueltig(secret.expose_secret())
        || !formular.felder.to.eq_ignore_ascii_case(gateway_id)
    {
        return Ok(abgelehnt(StatusCode::UNAUTHORIZED));
    }
    let f = formular.felder;
    let Some(Ok(privat)) = zugang
        .geheimnisse
        .get(PLATZ_PRIVAT)
        .map(|p| parse_privater_schluessel(p.expose_secret()))
    else {
        return Ok(abgelehnt(StatusCode::NOT_FOUND));
    };
    let Some(absender) = repo::load_threema_schluessel(&state.pool, org_id, &f.from)
        .await?
        .as_deref()
        .and_then(parse_oeffentlich_hex)
    else {
        return Ok(abgelehnt(StatusCode::NOT_FOUND));
    };
    let Ok((typ, nutzlast)) = entschluesseln(&f.nonce, &f.box_, &absender, &privat) else {
        return Ok(abgelehnt(StatusCode::BAD_REQUEST));
    };
    let Some(b) = parse_bestaetigung(typ, &nutzlast) else {
        return Ok(StatusCode::OK);
    };
    let gelesen = b.status == Status::Gelesen;
    let jetzt = Utc::now();
    let einsaetze = write_retry!(&state.pool, |conn| {
        repo::save_bestaetigung_tx(conn, org_id, &f.from, &b.ids, gelesen, jetzt).await
    })?;
    if einsaetze.is_empty() {
        return Ok(abgelehnt(StatusCode::NOT_FOUND));
    }
    for e in einsaetze {
        state.live.publiziere_einsatz(e, LiveEvent::Ausgang);
    }
    Ok(StatusCode::OK)
}
