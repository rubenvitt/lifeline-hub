//! Handstatus einer Einheit setzen samt ETB, Zeitachse und Live-Meldungen (LLH-2698), für die
//! Route und die Statusfolge der Helfer-App.

use crate::app_zustand::AppState;
use crate::benachrichtigung::{BenachrichtigungBezugTyp, Bezug};
use crate::einsatz::einstellungen::etb_startwert;
use crate::error::AppError;
use crate::feld_cas::{self, ExpectedValues};
use crate::live::LiveEvent;
use crate::personal::status_setzen::sse_personal;
use crate::status_ruecknahme::HandStatusRuecknahmeBeleg;

/// SSE-Notify (Lage-Karte): Einheit hat sich geändert. Frontend filtert per Event-Name.
pub fn sse_einheit(state: &AppState, einsatz_id: i64, einheit_id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Einheit, "einheit_id", einheit_id);
}

/// Setzt den Handstatus einer Einheit ohne Fahrzeug (Prüfungen von Einsatz, Einheit und Katalog
/// beim Aufrufer): System-ETB, Zeitachse, Live-Meldungen und „wieder verfügbar“. Geteilt von
/// [`status_setzen`] und der Statusfolge der Helfer-App (LLH-2154, `helfer::status_folgt`).
/// `erwartet` prüft den gesehenen Status in derselben Transaktion; wer keinen sah, lässt es leer.
/// Liefert den Beleg für „Rückgängig“ bei einem echten Wechsel.
pub async fn handstatus_setzen(
    state: &AppState,
    einsatz_id: i64,
    eid: i64,
    status_id: Option<i64>,
    erwartet: &ExpectedValues<'_>,
    benutzer_id: i64,
) -> Result<Option<HandStatusRuecknahmeBeleg>, AppError> {
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let crate::einheit::handstatus::HandstatusGeschrieben {
        beruehrt,
        wieder_verfuegbar,
        etb_id,
        beleg,
    } = crate::write_retry!(&state.pool, |conn| {
        feld_cas::check_zeile_tx(conn, "einsatz_einheit", einsatz_id, eid, erwartet).await?;
        crate::einheit::handstatus::setzen_tx(
            conn,
            einsatz_id,
            eid,
            status_id,
            benutzer_id,
            startwert,
            &jetzt,
        )
        .await
    })?;
    crate::routen_support::etb_verteilen(state, einsatz_id, etb_id);
    sse_einheit(state, einsatz_id, eid);
    // Der Fan-out hat die Zeitachse dieser Personen geschrieben; ihre Leser mit nur
    // Personalrecht erreicht `einheit` nicht (LLH-1185).
    for ep_id in &beruehrt.personen {
        sse_personal(&state.live, einsatz_id, *ep_id);
    }
    // Eintreffen oder Entlassung der Einheit hat ihre Schicht berührt (LLH-1128), Alarmierung
    // oder Eintreffen einer geplanten ablösenden Einheit ist ein Hinweis (LLH-1131).
    crate::abloesung::live::publish_kopplung(
        &state.pool,
        &state.live,
        einsatz_id,
        &beruehrt.abloesung,
        &beruehrt.hinweise,
    )
    .await;
    // Nur der Handstatus meldet für die Einheit (design.md D11): ihr aus Fahrzeugen abgeleiteter
    // Status meldet nicht noch einmal, das tut schon das Fahrzeug.
    if wieder_verfuegbar {
        crate::fahrzeug::status_setzen::wieder_verfuegbar_melden(
            state,
            einsatz_id,
            Bezug::neu(BenachrichtigungBezugTyp::Einheit, eid),
            benutzer_id,
        )
        .await;
    }
    Ok(beleg)
}
