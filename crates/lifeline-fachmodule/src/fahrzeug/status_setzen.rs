//! Status eines Fahrzeugs setzen samt ETB, Zeitachse und Live-Meldungen (LLH-2698), für die
//! Route und die Statusfolge der Helfer-App.

use crate::app_zustand::AppState;
use crate::benachrichtigung::{
    self, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
};
use crate::einsatz::einstellungen::etb_startwert;
use crate::error::AppError;
use crate::fahrzeug::disposition_repo::{self, FahrzeugPatch};
use crate::fahrzeug::EinsatzFahrzeugAnzeige;
use crate::fuehrung::Fuehrungsfunktion;
use crate::katalog::StatusKategorie;
use crate::live::{LiveEvent, LiveHub};
use crate::personal::status_setzen::sse_personal;
use sqlx::SqlitePool;

/// SSE-Notify (Lage-Karte): Fahrzeug-Disposition hat sich geändert.
pub fn sse_fahrzeug(state: &AppState, einsatz_id: i64, ef_id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Fahrzeug, "fahrzeug_id", ef_id);
}

/// Meldet nach dem Commit, dass ein Fahrzeug oder eine Einheit mit Handstatus wieder verfügbar
/// ist (Spec `benachrichtigungen`, „Einheit oder Fahrzeug wieder verfügbar“, design.md D11): an
/// EL und S3, ohne den Auslöser. Ob der Wechsel zählt, entscheidet der Aufrufer mit
/// [`StatusKategorie::wird_wieder_verfuegbar`] auf dem Vor- und Nachzustand seiner Transaktion.
pub async fn wieder_verfuegbar_melden(
    state: &AppState,
    einsatz_id: i64,
    bezug: Bezug,
    ausloeser: i64,
) {
    wieder_verfuegbar_melden_mit(&state.pool, &state.live, einsatz_id, bezug, ausloeser).await;
}

/// [`wieder_verfuegbar_melden`] ohne [`AppState`], für Wege, die nur Pool und Live-Hub haben
/// (Übernahme eines Adapters nach dem Commit, LLH-2670).
pub async fn wieder_verfuegbar_melden_mit(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    bezug: Bezug,
    ausloeser: i64,
) {
    benachrichtigung::melden(
        pool,
        live,
        Anlass::neu(einsatz_id, BenachrichtigungArt::WiederVerfuegbar, bezug)
            .von(ausloeser)
            .an(Adressat::Funktion(Fuehrungsfunktion::El))
            .an(Adressat::Funktion(Fuehrungsfunktion::S3)),
    )
    .await;
}

/// Der Statuswechsel eines Fahrzeugs in der Transaktion, nachdem `update_tx` geschrieben hat:
/// Zeitachse der Einheit (LFH-552), das gemerkte Ereignis für „Rückgängig“ (D8) und der
/// System-ETB. Ohne Wechsel nichts. Geteilt von [`update`] und [`status_setzen_intern`].
#[allow(clippy::too_many_arguments)]
pub async fn status_wechsel_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    ef_id: i64,
    startwert: i64,
    jetzt: &str,
    vorher: &EinsatzFahrzeugAnzeige,
    nachher: &EinsatzFahrzeugAnzeige,
) -> Result<(crate::zeitachse::repo::Beruehrt, Option<i64>), AppError> {
    let beruehrt =
        status_wechsel_ohne_etb_tx(conn, einsatz_id, benutzer_id, ef_id, jetzt, vorher, nachher)
            .await?;
    let mut etb_id = None;
    if vorher.status_id != nachher.status_id {
        etb_id = Some(
            crate::etb::system_audit_tx(
                conn,
                einsatz_id,
                benutzer_id,
                startwert,
                &crate::fahrzeug::etb_text_status_wechsel(
                    &nachher.funkrufname,
                    vorher.status_label.as_deref(),
                    nachher.status_label.as_deref(),
                ),
            )
            .await?,
        );
    }
    Ok((beruehrt, etb_id))
}

/// [`status_wechsel_tx`] ohne den System-ETB: für den Sammelweg einer Einheit (LLH-2693), der
/// einen Eintrag für alle Fahrzeuge schreibt.
pub async fn status_wechsel_ohne_etb_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    ef_id: i64,
    jetzt: &str,
    vorher: &EinsatzFahrzeugAnzeige,
    nachher: &EinsatzFahrzeugAnzeige,
) -> Result<crate::zeitachse::repo::Beruehrt, AppError> {
    let mut beruehrt = crate::zeitachse::repo::Beruehrt::default();
    if vorher.status_id == nachher.status_id {
        return Ok(beruehrt);
    }
    // LFH-552: ein markierter Status wirkt über die Einheit des Fahrzeugs auf deren Zeitachse
    // (erstes Fahrzeug bzw. alle für die Entlassung) und per Fan-out auf die ihrer Personen;
    // deren Leser erreicht nach dem Commit `personal`.
    if let Some(sid) = nachher.status_id {
        if let Some((_, id, b)) = crate::zeitachse::repo::aus_fahrzeugstatus_tx(
            conn,
            einsatz_id,
            benutzer_id,
            ef_id,
            sid,
            jetzt,
        )
        .await?
        {
            beruehrt = b;
            // Für „Rückgängig“: der Server merkt sich das Ereignis (D8).
            disposition_repo::merke_status_ereignis_tx(conn, einsatz_id, ef_id, id).await?;
        }
    }
    Ok(beruehrt)
}

/// Setzt den Status eines Fahrzeugs ohne weitere Angaben, mit allem, was [`update`] bei einem
/// Wechsel tut (ETB, Zeitachse, Live-Meldungen, „wieder verfügbar“). Für die Statusfolge der
/// Helfer-App (LLH-2154, `helfer::status_folgt`); ein entlassenes Fahrzeug → 409 wie dort.
/// Liefert, ob sich der Status geändert hat.
pub async fn status_setzen_intern(
    state: &AppState,
    einsatz_id: i64,
    ef_id: i64,
    status_id: i64,
    benutzer_id: i64,
) -> Result<bool, AppError> {
    status_setzen_mit(
        &state.pool,
        &state.live,
        einsatz_id,
        ef_id,
        status_id,
        benutzer_id,
    )
    .await
}

/// [`status_setzen_intern`] ohne [`AppState`]: für die Übernahme des FMS-Status aus Divera nach
/// dem Commit eines Adapterlaufs (LLH-2670, `fahrzeug::divera`), die nur Pool und Live-Hub hat.
pub async fn status_setzen_mit(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    ef_id: i64,
    status_id: i64,
    benutzer_id: i64,
) -> Result<bool, AppError> {
    let startwert = etb_startwert(pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let keine = crate::feld_cas::ExpectedValues::new();
    let (vorher, nachher, beruehrt, etb_id) = crate::write_retry!(pool, |conn| {
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        let patch = FahrzeugPatch {
            status_id: Some(status_id),
            gesetzt_von: Some(benutzer_id),
            bemerkung: None,
            funkrufname: None,
            fahrzeugtyp: None,
            kennzeichen: None,
            traegerorganisation: None,
            opta: None,
        };
        disposition_repo::update_tx(conn, einsatz_id, ef_id, patch, &keine).await?;
        let nachher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        let (beruehrt, etb_id) = status_wechsel_tx(
            conn,
            einsatz_id,
            benutzer_id,
            ef_id,
            startwert,
            &jetzt,
            &vorher,
            &nachher,
        )
        .await?;
        Ok((vorher, nachher, beruehrt, etb_id))
    })?;
    if vorher.status_id == nachher.status_id {
        return Ok(false);
    }
    if let Some(etb_id) = etb_id {
        live.publiziere(einsatz_id, etb_id);
    }
    live.publiziere_objekt(einsatz_id, LiveEvent::Fahrzeug, "fahrzeug_id", ef_id);
    if let Some(einheit_id) = nachher.einheit_id {
        live.publiziere_objekt(einsatz_id, LiveEvent::Einheit, "einheit_id", einheit_id);
    }
    for ep_id in &beruehrt.personen {
        sse_personal(live, einsatz_id, *ep_id);
    }
    crate::abloesung::live::publish_kopplung(
        pool,
        live,
        einsatz_id,
        &beruehrt.abloesung,
        &beruehrt.hinweise,
    )
    .await;
    if StatusKategorie::wird_wieder_verfuegbar(vorher.status_kategorie, nachher.status_kategorie) {
        wieder_verfuegbar_melden_mit(
            pool,
            live,
            einsatz_id,
            Bezug::neu(BenachrichtigungBezugTyp::Fahrzeug, ef_id),
            benutzer_id,
        )
        .await;
    }
    Ok(true)
}
