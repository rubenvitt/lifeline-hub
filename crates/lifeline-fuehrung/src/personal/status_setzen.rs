//! Status einer Einsatzkraft setzen samt ETB, Zeitachse und Live-Meldung (LLH-2698): von der
//! Route `PATCH …/personnel/{id}` und der Statusfolge der Helfer-App (`helfer::status_folgt`)
//! gemeinsam genutzt, deshalb unter der Web-Schicht.

use crate::app_zustand::AppState;
use crate::einsatz::einstellungen::etb_startwert;
use crate::error::AppError;
use crate::live::LiveEvent;
use crate::personal::disposition_repo::{self, DispositionPatch};
use crate::personal::EinsatzPersonalAnzeige;
use crate::zeitachse::repo as zeitachse_repo;

/// SSE-Notify: die Disposition einer Einsatzkraft hat sich geändert (Tag `personal`).
/// Eigenes Tag seit F01/LFH-227: `person` trägt BETROFFENE Personen (Modul `personen`),
/// hier geht es um disponiertes Personal (Modul `personal`) — die ID-Räume sind disjunkt,
/// und nur getrennte Tags lassen sich getrennt gaten.
pub fn sse_personal(state: &AppState, einsatz_id: i64, ep_id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Personal, "personal_id", ep_id);
}

/// Der Statuswechsel einer Person in der Transaktion, nachdem `update_tx` geschrieben hat:
/// Zeitachse (LFH-552), das gemerkte Ereignis für „Rückgängig“ (LLH-1986) und der System-ETB.
/// Ohne Wechsel nichts. Geteilt von [`update`] und [`status_setzen_intern`].
#[allow(clippy::too_many_arguments)]
pub async fn status_wechsel_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    ep_id: i64,
    startwert: i64,
    jetzt: &str,
    vorher: &EinsatzPersonalAnzeige,
    nachher: &EinsatzPersonalAnzeige,
) -> Result<Option<i64>, AppError> {
    let mut etb_id = None;
    if vorher.status_id != nachher.status_id {
        // LFH-552: ein markierter Status schreibt die Zeitachse mit; ein Verstoß gegen die
        // Perioden-Regeln wird verschluckt, der Statuswechsel gelingt immer.
        if let Some(sid) = nachher.status_id {
            // Das Ereignis merkt sich die Zeile für „Rückgängig“ (LLH-1986).
            if let Some(ereignis) = zeitachse_repo::aus_personalstatus_id_tx(
                conn,
                einsatz_id,
                benutzer_id,
                ep_id,
                sid,
                jetzt,
            )
            .await?
            {
                disposition_repo::merke_status_ereignis_tx(conn, einsatz_id, ep_id, ereignis)
                    .await?;
            }
        }
        let alt = vorher.status_label.as_deref().unwrap_or("—");
        let neu = nachher.status_label.as_deref().unwrap_or("—");
        etb_id = Some(
            crate::etb::system_audit_tx(
                conn,
                einsatz_id,
                benutzer_id,
                startwert,
                &format!("Person «{}»: Status «{}» → «{}»", nachher.name, alt, neu),
            )
            .await?,
        );
    }
    Ok(etb_id)
}

/// Setzt den Status einer Person ohne weitere Angaben, mit allem, was [`update`] bei einem
/// Wechsel tut (ETB, Zeitachse, Live-Meldung). Für die Statusfolge der Helfer-App (LLH-2154,
/// `helfer::status_folgt`). Liefert, ob sich der Status geändert hat.
pub async fn status_setzen_intern(
    state: &AppState,
    einsatz_id: i64,
    ep_id: i64,
    status_id: i64,
    benutzer_id: i64,
) -> Result<bool, AppError> {
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let keine = crate::feld_cas::ExpectedValues::new();
    let (geaendert, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        let patch = DispositionPatch {
            status_id: Some(status_id),
            staerke_position: None,
            bemerkung: None,
            einsatzfunktion: None,
            name: None,
            funktion: None,
            traegerorganisation: None,
            gesetzt_von: Some(benutzer_id),
            gesetzt_at: Some(&jetzt),
        };
        disposition_repo::update_tx(conn, einsatz_id, ep_id, patch, &keine).await?;
        let nachher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        let etb_id = status_wechsel_tx(
            conn,
            einsatz_id,
            benutzer_id,
            ep_id,
            startwert,
            &jetzt,
            &vorher,
            &nachher,
        )
        .await?;
        Ok((vorher.status_id != nachher.status_id, etb_id))
    })?;
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    if geaendert {
        sse_personal(state, einsatz_id, ep_id);
    }
    Ok(geaendert)
}
