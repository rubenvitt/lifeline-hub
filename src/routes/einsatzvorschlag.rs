//! Einsatzvorschläge aus Alarmmeldungen lesen und entscheiden (LLH-1192, Design-Doc
//! `docs/superpowers/specs/2026-12-24-sbpvrbkj-alarmuebernahme-design.md`, D7 und D8).
//!
//! Lesen und entscheiden darf, wer Einsätze anlegen darf (System-Admin, org-weite Führungskraft),
//! nur in der eigenen Org. Für alle anderen gibt es die Vorschläge nicht (404), damit eine fremde
//! Kennung nichts verrät. Angenommen wird über `POST /api/incidents` mit
//! `einsatzvorschlag_id` ([`annehmen`]): Die Felder des Einsatzes kommen aus dem Formular, also
//! aus der Hand des Menschen.

use std::net::IpAddr;

use axum::extract::State;
use axum::Json;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::alarmuebernahme::repo::{self, Einsatzvorschlag, VerlaufEintrag};
use crate::app::AppState;
use crate::auth::admin_audit::{self, AdminAktion, AdminEintrag, Ziel};
use crate::auth::session::CurrentUser;
use crate::auth::Benutzer;
use crate::benachrichtigung::repo::Zeile as BenachrichtigungZeile;
use crate::einsatz::modul::Nachforderungen;
use crate::error::AppError;
use crate::extract::{JsonBody, PeerIp, PfadParam};

/// Die offenen Einsatzvorschläge der Org, jüngste Meldung zuerst.
#[derive(Debug, Serialize, ToSchema)]
pub struct EinsatzvorschlagListe {
    pub items: Vec<Einsatzvorschlag>,
    /// Gesetzt, wenn diese Instanz sich für die Org bei einem Hub meldet: Dort kommen die Alarme
    /// an (LLH-1679, ADR-0202).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub am_hub: Option<EinsatzvorschlaegeAmHub>,
}

/// Die Vorschläge am Hub, wie der gekoppelte ELW sie kennt: nur ihre Zahl.
#[derive(Debug, Serialize, ToSchema)]
pub struct EinsatzvorschlaegeAmHub {
    /// Name des Hubs.
    pub name: String,
    /// Adresse des Hubs, unter der die Kopplung ihn erreicht.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub adresse: Option<String>,
    /// Offene Vorschläge ohne Probealarme aus der letzten Meldeantwort; fehlt, solange der Hub sie
    /// nicht nannte.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offen: Option<i64>,
}

/// Ein Vorschlag mit dem Verlauf seiner Meldungen (ohne deren Inhalt).
#[derive(Debug, Serialize, ToSchema)]
pub struct EinsatzvorschlagDetail {
    pub vorschlag: Einsatzvorschlag,
    pub verlauf: Vec<VerlaufEintrag>,
}

/// Body von „Verknüpfen“.
#[derive(Debug, Deserialize, ToSchema)]
pub struct EinsatzvorschlagVerknuepfen {
    pub einsatz_id: i64,
}

/// Wer Vorschläge sieht und entscheidet; sonst gibt es sie nicht (404).
fn pruefe_recht(benutzer: &Benutzer) -> Result<(), AppError> {
    if benutzer.darf_einsatz_anlegen() {
        Ok(())
    } else {
        Err(AppError::NotFound)
    }
}

/// Ziel in der Admin-Spur: Kennung, Quelle und Einsatznummer, nie der Meldungstext.
fn ziel_text(v: &Einsatzvorschlag) -> String {
    let mut teile = vec![format!("Einsatzvorschlag {}", v.id), v.source.name.clone()];
    if let Some(nr) = &v.einsatznummer {
        teile.push(format!("Einsatznummer {nr}"));
    }
    if v.is_test {
        teile.push("Probe".into());
    }
    teile.join(" · ")
}

/// Nach dem Commit einer Entscheidung: Admin-Spur, Liste neu, Hinweise quittiert.
async fn nach_entscheidung(
    state: &AppState,
    benutzer: &Benutzer,
    peer_ip: Option<IpAddr>,
    aktion: AdminAktion,
    v: &Einsatzvorschlag,
    quittiert: &[BenachrichtigungZeile],
) {
    let ziel = ziel_text(v);
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion,
            akteur: benutzer,
            ziel: Ziel::Einsatzvorschlag(&ziel),
            angaben: None,
            peer_ip,
        },
    )
    .await;
    state.live.publiziere_einsatzvorschlaege(benutzer.org_id);
    crate::benachrichtigung::quittiert_zustellen_adapter(&state.live, benutzer.org_id, quittiert);
}

/// GET /api/incident-suggestions — die offenen Vorschläge der eigenen Org; am gekoppelten ELW
/// dazu die Zahl am Hub (LLH-1679).
pub async fn liste(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<EinsatzvorschlagListe>, AppError> {
    pruefe_recht(&benutzer)?;
    let jetzt = crate::zeit::jetzt();
    let am_hub = {
        let mut conn = state.pool.acquire().await?;
        crate::public_api::zugang::hub_vorschlaege_fuer_org(&mut conn, benutzer.org_id).await?
    }
    .map(|(name, adresse, offen)| EinsatzvorschlaegeAmHub {
        name,
        adresse,
        offen,
    });
    Ok(Json(EinsatzvorschlagListe {
        items: repo::offene(&state.pool, benutzer.org_id, &jetzt).await?,
        am_hub,
    }))
}

/// GET /api/incident-suggestions/{id} — ein Vorschlag der eigenen Org in jedem Zustand, mit
/// Verlauf.
pub async fn einzeln(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<Json<EinsatzvorschlagDetail>, AppError> {
    pruefe_recht(&benutzer)?;
    let jetzt = crate::zeit::jetzt();
    let vorschlag = {
        let mut conn = state.pool.acquire().await?;
        repo::laden(&mut conn, benutzer.org_id, id, &jetzt)
            .await?
            .ok_or(AppError::NotFound)?
    };
    Ok(Json(EinsatzvorschlagDetail {
        verlauf: repo::verlauf(&state.pool, id).await?,
        vorschlag,
    }))
}

/// POST /api/incident-suggestions/{id}/link — mit einem laufenden Einsatz der Org verknüpfen.
/// Nicht mehr offen oder abgelaufen: 409. Admin-Spur `einsatzvorschlag_verknuepft`.
pub async fn verknuepfen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<i64>,
    JsonBody(body): JsonBody<EinsatzvorschlagVerknuepfen>,
) -> Result<Json<Einsatzvorschlag>, AppError> {
    pruefe_recht(&benutzer)?;
    let (org_id, von) = (benutzer.org_id, benutzer.id);
    let (v, entschieden) = crate::write_retry!(&state.pool, |conn| {
        let jetzt = crate::zeit::jetzt();
        let v = repo::offen_laden_tx(&mut *conn, org_id, id, &jetzt).await?;
        let entschieden =
            repo::verknuepfen_tx(&mut *conn, &v, org_id, body.einsatz_id, von, &jetzt).await?;
        let v = repo::laden(&mut *conn, org_id, id, &jetzt)
            .await?
            .ok_or(AppError::NotFound)?;
        Ok((v, entschieden))
    })?;
    crate::routes::etb_verteilen(&state, body.einsatz_id, entschieden.etb_id);
    let quittiert = entschieden.quittiert;
    nach_entscheidung(
        &state,
        &benutzer,
        peer_ip,
        AdminAktion::EinsatzvorschlagVerknuepft,
        &v,
        &quittiert,
    )
    .await;
    Ok(Json(v))
}

/// POST /api/incident-suggestions/{id}/discard — verwerfen. Nicht mehr offen oder abgelaufen:
/// 409. Admin-Spur `einsatzvorschlag_verworfen`.
pub async fn verwerfen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<i64>,
) -> Result<Json<Einsatzvorschlag>, AppError> {
    pruefe_recht(&benutzer)?;
    let (org_id, von) = (benutzer.org_id, benutzer.id);
    let (v, quittiert) = crate::write_retry!(&state.pool, |conn| {
        let jetzt = crate::zeit::jetzt();
        let v = repo::offen_laden_tx(&mut *conn, org_id, id, &jetzt).await?;
        let quittiert = repo::verwerfen_tx(&mut *conn, &v, von, &jetzt).await?;
        let v = repo::laden(&mut *conn, org_id, id, &jetzt)
            .await?
            .ok_or(AppError::NotFound)?;
        Ok((v, quittiert))
    })?;
    nach_entscheidung(
        &state,
        &benutzer,
        peer_ip,
        AdminAktion::EinsatzvorschlagVerworfen,
        &v,
        &quittiert,
    )
    .await;
    Ok(Json(v))
}

/// Legt den Einsatz an und nimmt damit den Vorschlag an, in einer Transaktion (Design-Doc D7).
/// Aufgerufen von `POST /api/incidents`, nachdem das Formular geprüft ist; Liste der Einsätze
/// und Hinweis „Neuer Einsatz“ schickt der Aufrufer. Admin-Spur `einsatzvorschlag_angenommen`.
pub(crate) async fn annehmen(
    state: &AppState,
    benutzer: &Benutzer,
    peer_ip: Option<IpAddr>,
    vorschlag_id: i64,
    daten: crate::einsatz::repo::NeuerEinsatzDaten<'_>,
    mitglieder: &[(i64, crate::einsatz::repo::RollenZuweisung)],
) -> Result<crate::einsatz::Einsatz, AppError> {
    pruefe_recht(benutzer)?;
    let (org_id, von) = (benutzer.org_id, benutzer.id);
    let (einsatz_id, v, entschieden) = crate::write_retry!(&state.pool, |conn| {
        let jetzt = chrono::Utc::now();
        let jetzt_text = crate::zeit::formatiere_utc(jetzt);
        let v = repo::offen_laden_tx(&mut *conn, org_id, vorschlag_id, &jetzt_text).await?;
        let einsatz_id = crate::einsatz::repo::anlegen_tx(&mut *conn, &daten, von, jetzt).await?;
        crate::einsatz::repo::mitglieder_aufnehmen_tx(&mut *conn, einsatz_id, mitglieder).await?;
        let entschieden = repo::annehmen_tx(&mut *conn, &v, einsatz_id, von, &jetzt_text).await?;
        Ok((einsatz_id, v, entschieden))
    })?;
    crate::routes::etb_verteilen(state, einsatz_id, entschieden.etb_id);
    let quittiert = entschieden.quittiert;
    nach_entscheidung(
        state,
        benutzer,
        peer_ip,
        AdminAktion::EinsatzvorschlagAngenommen,
        &v,
        &quittiert,
    )
    .await;
    crate::einsatz::repo::laden(&state.pool, einsatz_id).await
}

/// Die Personalverfügbarkeit eines Divera-Adapters (LLH-2739): nur Zahlen.
#[derive(Debug, Serialize, ToSchema)]
pub struct DiveraVerfuegbarkeitEintrag {
    pub adapter_id: String,
    /// Name des Adapters, wie der Admin ihn vergab.
    pub name: String,
    pub verfuegbarkeit: crate::alarmuebernahme::divera::zaehlung::Personalverfuegbarkeit,
}

/// Antwort von `GET /api/availability`.
#[derive(Debug, Serialize, ToSchema)]
pub struct DiveraVerfuegbarkeitListe {
    pub items: Vec<DiveraVerfuegbarkeitEintrag>,
}

/// GET /api/availability — die anonyme Personalverfügbarkeit aus Divera, je Adapter mit
/// eingeschalteter Zählung (LLH-2739). Sehen darf sie, wer Einsätze anlegen darf.
pub async fn verfuegbarkeit(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<DiveraVerfuegbarkeitListe>, AppError> {
    pruefe_recht(&benutzer)?;
    let adapter = {
        let mut conn = state.pool.acquire().await?;
        crate::adapter::repo::list_in_org(&mut conn, benutzer.org_id).await?
    };
    let items = adapter
        .into_iter()
        .filter(|a| a.art == crate::adapter::arten::divera::CODE)
        .filter(|a| {
            serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(
                &a.einstellungen_json,
            )
            .is_ok_and(|e| crate::adapter::arten::divera::zaehlt(&e))
        })
        .filter_map(|a| {
            let stand = crate::adapter::arten::divera::DiveraStand::lesen(a.art_stand.as_deref());
            Some(DiveraVerfuegbarkeitEintrag {
                verfuegbarkeit: stand.verfuegbarkeit?,
                adapter_id: a.id,
                name: a.name,
            })
        })
        .collect();
    Ok(Json(DiveraVerfuegbarkeitListe { items }))
}

/// GET /api/incidents/{id}/alarm-responses — die Rückmeldungen der Alarme, die zu diesem Einsatz
/// gehören (LLH-2739): je Alarm Zahlen je Status, keine Namen. Gehört zum Block „Erwartet“ und
/// folgt daher dem Lesen der Nachforderungen.
pub async fn alarm_rueckmeldungen(
    State(state): State<AppState>,
    ctx: crate::einsatz::kontext::EinsatzLesezugriff<Nachforderungen>,
) -> Result<Json<Vec<repo::AlarmRueckmeldungen>>, AppError> {
    Ok(Json(
        repo::rueckmeldungen_im_einsatz(&state.pool, ctx.einsatz.org_id, ctx.einsatz.id).await?,
    ))
}
