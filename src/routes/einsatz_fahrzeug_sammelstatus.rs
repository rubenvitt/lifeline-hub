//! Status mehrerer Fahrzeuge einer Einheit in einem Schritt (LLH-2693): Setzen mit dem gesehenen
//! Status je Fahrzeug und Teilerfolg, Rücknahme mit den Belegen ebenso. Je Fahrzeug geschieht
//! dasselbe wie auf dem Einzelweg (`einsatz_fahrzeug::update`, `…::status_zuruecknehmen`):
//! Zeitachse der Einheit, gemerktes Ereignis, „wieder verfügbar“, Live-Meldungen. Anders ist nur
//! der ETB: ein Sammeleintrag für alle Fahrzeuge statt einem je Fahrzeug.

use super::einsatz_personal::sse_personal;
use crate::app::AppState;
use crate::benachrichtigung::{BenachrichtigungBezugTyp, Bezug};
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::EinsatzSchreibzugriff;
use crate::einsatz::modul::Fahrzeuge;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::fahrzeug::disposition_repo::{self, FahrzeugPatch};
use crate::fahrzeug::status_repo;
use crate::fahrzeug::status_setzen::{
    sse_fahrzeug, status_wechsel_ohne_etb_tx, wieder_verfuegbar_melden,
};
use crate::fahrzeug::{EinsatzFahrzeugAnzeige, FahrzeugPatchAntwort, StatusRuecknahmeBeleg};
use crate::katalog::StatusKategorie;
use crate::kraefte_disposition::SAMMEL_MAX;
use crate::routes::support::deserialize_optional_field;
use crate::zeitachse::repo::Beruehrt;
use axum::extract::State;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use utoipa::ToSchema;

/// Ein Fahrzeug im Body von [`setzen`]: die Einsatzzeile und der Status, den die Person gesehen
/// hat (`null` = ohne Status). Der gesehene Status ist Pflicht: ohne ihn ließe sich ein
/// inzwischen geänderter Status nicht erkennen.
#[derive(Debug, Deserialize)]
pub struct SammelStatusFahrzeug {
    pub ef_id: i64,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub erwartet_status_id: Option<Option<i64>>,
}

#[derive(Debug, Deserialize)]
pub struct SammelStatusBody {
    pub status_id: i64,
    pub fahrzeuge: Vec<SammelStatusFahrzeug>,
}

crate::wire_enum::wire_enum! {
    /// Warum der Sammelweg ein Fahrzeug nicht angefasst hat.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum NichtGeaendertGrund {
        /// Inzwischen anders gesetzt, als die Person es sah (oder nicht mehr in der Einheit).
        Veraltet => "veraltet",
        /// Stand schon auf dem Zielstatus.
        Unveraendert => "unveraendert",
        /// Nur bei der Rücknahme: andere Person oder Rücknahmefrist vorbei.
        Frist => "frist",
    }
}

/// Ein Fahrzeug, das der Sammelweg nicht angefasst hat, mit dem Stand, der jetzt gilt.
#[derive(Debug, Serialize, ToSchema)]
pub struct NichtGeaendert {
    pub ef_id: i64,
    pub funkrufname: String,
    pub grund: NichtGeaendertGrund,
    pub status_id: Option<i64>,
    pub status_label: Option<String>,
}

impl NichtGeaendert {
    fn aus(anzeige: &EinsatzFahrzeugAnzeige, grund: NichtGeaendertGrund) -> Self {
        Self {
            ef_id: anzeige.id,
            funkrufname: anzeige.funkrufname.clone(),
            grund,
            status_id: anzeige.status_id,
            status_label: anzeige.status_label.clone(),
        }
    }
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SammelStatusAntwort {
    /// Die gesetzten Fahrzeuge wie beim Status-PATCH, je mit Beleg für die Rücknahme.
    pub gesetzt: Vec<FahrzeugPatchAntwort>,
    pub uebersprungen: Vec<NichtGeaendert>,
}

/// Ein Beleg im Body von [`zuruecknehmen`]: der Beleg aus `gesetzt[].status_ruecknahme` mit der
/// Einsatzzeile dazu.
#[derive(Debug, Deserialize)]
pub struct SammelBeleg {
    pub ef_id: i64,
    #[serde(flatten)]
    pub beleg: StatusRuecknahmeBeleg,
}

#[derive(Debug, Deserialize)]
pub struct SammelRuecknahmeBody {
    pub belege: Vec<SammelBeleg>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SammelRuecknahmeAntwort {
    pub zurueckgenommen: Vec<EinsatzFahrzeugAnzeige>,
    pub nicht_zurueckgenommen: Vec<NichtGeaendert>,
}

/// Leere Liste, zu viele oder doppelte Fahrzeuge → 400, vor jedem Lesen.
fn pruefe_liste(ef_ids: impl ExactSizeIterator<Item = i64>) -> Result<(), AppError> {
    if ef_ids.len() == 0 {
        return Err(AppError::Validation(
            "Mindestens ein Fahrzeug wählen".into(),
        ));
    }
    if ef_ids.len() > SAMMEL_MAX {
        return Err(AppError::Validation(format!(
            "Höchstens {SAMMEL_MAX} Fahrzeuge in einem Schritt"
        )));
    }
    let mut gesehen = HashSet::new();
    for id in ef_ids {
        if !gesehen.insert(id) {
            return Err(AppError::Validation(
                "Ein Fahrzeug steht doppelt in der Liste".into(),
            ));
        }
    }
    Ok(())
}

/// Liest jedes genannte Fahrzeug in der Transaktion. Fehlt eines im Einsatz, ist es entlassen
/// oder gehört es nicht zur Einheit → 422 mit den Funkrufnamen, und nichts wird geschrieben.
async fn lade_fahrzeuge_der_einheit_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    eid: i64,
    ef_ids: &[i64],
) -> Result<Vec<EinsatzFahrzeugAnzeige>, AppError> {
    let mut anzeigen = Vec::with_capacity(ef_ids.len());
    let mut fremd = Vec::new();
    for &ef_id in ef_ids {
        match disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await {
            Ok(a) if a.beendet_at.is_none() && a.einheit_id == Some(eid) => anzeigen.push(a),
            Ok(a) => fremd.push(format!("«{}»", a.funkrufname)),
            Err(AppError::NotFound) => fremd.push(format!("Nr. {ef_id}")),
            Err(e) => return Err(e),
        }
    }
    if !fremd.is_empty() {
        return Err(AppError::UnprocessableEntity(format!(
            "Nicht aktiv in dieser Einheit: {}",
            fremd.join(", ")
        )));
    }
    Ok(anzeigen)
}

/// Sammelt, was die Schreibvorgänge der einzelnen Fahrzeuge berührt haben.
fn vereine(gesamt: &mut Beruehrt, b: Beruehrt) {
    for p in b.personen {
        if !gesamt.personen.contains(&p) {
            gesamt.personen.push(p);
        }
    }
    gesamt.abloesung.extend(b.abloesung);
    gesamt.hinweise.extend(b.hinweise);
}

/// Live-Meldungen nach dem Commit, für Setzen und Rücknahme gleich.
async fn melde(
    state: &AppState,
    einsatz_id: i64,
    eid: i64,
    etb_id: Option<i64>,
    ef_ids: &[i64],
    beruehrt: &Beruehrt,
) {
    super::etb_verteilen(state, einsatz_id, etb_id);
    if ef_ids.is_empty() {
        return;
    }
    for &ef_id in ef_ids {
        sse_fahrzeug(state, einsatz_id, ef_id);
    }
    // Die Einheit zeigt den Status ihrer Fahrzeuge und leitet ihren eigenen daraus ab (LFH-609).
    super::einsatz_einheit::sse_einheit(state, einsatz_id, eid);
    for ep_id in &beruehrt.personen {
        sse_personal(&state.live, einsatz_id, *ep_id);
    }
    super::abloesung::publish_kopplung(
        &state.pool,
        &state.live,
        einsatz_id,
        &beruehrt.abloesung,
        &beruehrt.hinweise,
    )
    .await;
}

/// POST /api/incidents/{id}/units/{eid}/vehicles/status — mehrere Fahrzeuge einer Einheit auf
/// denselben Status (LLH-2693). Reihenfolge: 400 (Liste, gesehener Status fehlt, unbekannter
/// Status) → 404/409 (Einheit) → 422 (ein Fahrzeug nicht aktiv in der Einheit, nichts
/// geschrieben). Danach Teilerfolg: Ein Fahrzeug, dessen Status nicht mehr der gesehene ist,
/// bleibt unberührt und steht unter `uebersprungen` (`veraltet`), eines, das schon so steht,
/// ebenfalls (`unveraendert`). Die übrigen werden gesetzt, je mit Beleg für die Rücknahme. Ein
/// ETB-Sammeleintrag, wenn sich etwas geändert hat.
pub async fn setzen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_id, eid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<SammelStatusBody>,
) -> Result<Json<SammelStatusAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    pruefe_liste(body.fahrzeuge.iter().map(|f| f.ef_id))?;
    let mut erwartet = Vec::with_capacity(body.fahrzeuge.len());
    for f in &body.fahrzeuge {
        erwartet.push(f.erwartet_status_id.ok_or_else(|| {
            AppError::Validation(
                "Je Fahrzeug fehlt der gesehene Status (erwartet_status_id)".into(),
            )
        })?);
    }
    if !status_repo::ist_in_org(&state.pool, ctx.einsatz.org_id, body.status_id).await? {
        return Err(AppError::Validation("Unbekannter Status".into()));
    }
    let einheit = super::einsatz_einheit::einheit_name(&state, einsatz_id, eid).await?;
    let ef_ids: Vec<i64> = body.fahrzeuge.iter().map(|f| f.ef_id).collect();
    let status_id = body.status_id;
    let benutzer_id = ctx.benutzer.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();

    let (gesetzt, uebersprungen, beruehrt, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let anzeigen = lade_fahrzeuge_der_einheit_tx(conn, einsatz_id, eid, &ef_ids).await?;
        let mut gesetzt: Vec<(EinsatzFahrzeugAnzeige, EinsatzFahrzeugAnzeige)> = Vec::new();
        let mut uebersprungen = Vec::new();
        let mut beruehrt = Beruehrt::default();
        for (vorher, gesehen) in anzeigen.into_iter().zip(erwartet.iter().copied()) {
            if vorher.status_id != gesehen {
                uebersprungen.push(NichtGeaendert::aus(&vorher, NichtGeaendertGrund::Veraltet));
                continue;
            }
            if vorher.status_id == Some(status_id) {
                uebersprungen.push(NichtGeaendert::aus(
                    &vorher,
                    NichtGeaendertGrund::Unveraendert,
                ));
                continue;
            }
            let mut altwerte = crate::feld_cas::ExpectedValues::new();
            altwerte.push(
                "status_id",
                Some(crate::feld_cas::ExpectedValue::Integer(gesehen)),
            );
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
            disposition_repo::update_tx(conn, einsatz_id, vorher.id, patch, &altwerte).await?;
            let nachher =
                disposition_repo::load_anzeige_tx(conn, einsatz_id, vorher.id, true).await?;
            let b = status_wechsel_ohne_etb_tx(
                conn,
                einsatz_id,
                benutzer_id,
                vorher.id,
                &jetzt,
                &vorher,
                &nachher,
            )
            .await?;
            vereine(&mut beruehrt, b);
            gesetzt.push((vorher, nachher));
        }
        let etb_id = match gesetzt.first() {
            Some((_, erstes)) => {
                let liste: Vec<(&str, Option<&str>)> = gesetzt
                    .iter()
                    .map(|(v, n)| (n.funkrufname.as_str(), v.status_label.as_deref()))
                    .collect();
                let text = crate::fahrzeug::etb_text_status_sammel(
                    &einheit,
                    erstes.status_label.as_deref(),
                    &liste,
                );
                Some(
                    crate::etb::system_audit_tx(conn, einsatz_id, benutzer_id, startwert, &text)
                        .await?,
                )
            }
            None => None,
        };
        Ok((gesetzt, uebersprungen, beruehrt, etb_id))
    })?;

    let gesetzte_ids: Vec<i64> = gesetzt.iter().map(|(_, n)| n.id).collect();
    melde(&state, einsatz_id, eid, etb_id, &gesetzte_ids, &beruehrt).await;
    // „Wieder verfügbar“ je Fahrzeug, wie beim Einzelweg; Vor- und Nachzustand aus der
    // Transaktion.
    for (vorher, nachher) in &gesetzt {
        if StatusKategorie::wird_wieder_verfuegbar(
            vorher.status_kategorie,
            nachher.status_kategorie,
        ) {
            wieder_verfuegbar_melden(
                &state,
                einsatz_id,
                Bezug::neu(BenachrichtigungBezugTyp::Fahrzeug, nachher.id),
                benutzer_id,
            )
            .await;
        }
    }
    let gesetzt = gesetzt
        .into_iter()
        .map(|(vorher, nachher)| {
            let status_ruecknahme = match (nachher.status_id, &nachher.status_seit) {
                (Some(status_id), Some(status_seit)) => Some(StatusRuecknahmeBeleg {
                    vorher_status_id: vorher.status_id,
                    status_id,
                    status_seit: status_seit.clone(),
                }),
                _ => None,
            };
            FahrzeugPatchAntwort {
                fahrzeug: nachher,
                status_ruecknahme,
            }
        })
        .collect();
    Ok(Json(SammelStatusAntwort {
        gesetzt,
        uebersprungen,
    }))
}

/// POST /api/incidents/{id}/units/{eid}/vehicles/status/undo — die Belege aus [`setzen`]
/// zurücknehmen (LLH-2693). Je Fahrzeug derselbe Riegel wie auf dem Einzelweg: Steht der Status
/// nicht mehr oder ist das Fahrzeug inzwischen nicht mehr aktiv in der Einheit, bleibt es mit
/// `veraltet` unter `nicht_zurueckgenommen`; eine andere Person oder eine abgelaufene Frist ist
/// `frist`. Die übrigen kommen zurück. Trägt die Zeitachse das Streichen eines Ereignisses nicht,
/// scheitert die ganze Rücknahme mit 409 wie beim Einzelweg. Ein ETB-Sammeleintrag, keine
/// Benachrichtigung.
pub async fn zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_id, eid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<SammelRuecknahmeBody>,
) -> Result<Json<SammelRuecknahmeAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    pruefe_liste(body.belege.iter().map(|b| b.ef_id))?;
    let einheit = super::einsatz_einheit::einheit_name(&state, einsatz_id, eid).await?;
    let benutzer_id = ctx.benutzer.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();

    let (zurueck, nicht, beruehrt, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let mut offen = Vec::new();
        let mut nicht = Vec::new();
        for b in &body.belege {
            let vorher =
                match disposition_repo::load_anzeige_tx(conn, einsatz_id, b.ef_id, true).await {
                    Ok(a) => a,
                    Err(AppError::NotFound) => {
                        return Err(AppError::UnprocessableEntity(format!(
                            "Fahrzeug Nr. {} gehört nicht zum Einsatz",
                            b.ef_id
                        )))
                    }
                    Err(e) => return Err(e),
                };
            if vorher.beendet_at.is_some() || vorher.einheit_id != Some(eid) {
                nicht.push(NichtGeaendert::aus(&vorher, NichtGeaendertGrund::Veraltet));
                continue;
            }
            match disposition_repo::status_ruecknahme_pruefen_tx(
                conn,
                einsatz_id,
                b.ef_id,
                benutzer_id,
                &jetzt,
                &b.beleg,
            )
            .await
            {
                Ok(()) => offen.push((b, vorher)),
                Err(AppError::Veraltet) => {
                    nicht.push(NichtGeaendert::aus(&vorher, NichtGeaendertGrund::Veraltet))
                }
                Err(AppError::Conflict(_)) => {
                    nicht.push(NichtGeaendert::aus(&vorher, NichtGeaendertGrund::Frist))
                }
                Err(e) => return Err(e),
            }
        }
        let mut zurueck: Vec<(EinsatzFahrzeugAnzeige, EinsatzFahrzeugAnzeige)> = Vec::new();
        let mut beruehrt = Beruehrt::default();
        for (b, vorher) in offen {
            let ergebnis = disposition_repo::status_zuruecknehmen_tx(
                conn,
                einsatz_id,
                b.ef_id,
                benutzer_id,
                &jetzt,
                &b.beleg,
            )
            .await?;
            vereine(&mut beruehrt, ergebnis.beruehrt);
            let nachher =
                disposition_repo::load_anzeige_tx(conn, einsatz_id, b.ef_id, true).await?;
            zurueck.push((vorher, nachher));
        }
        let etb_id = if zurueck.is_empty() {
            None
        } else {
            let liste: Vec<(&str, Option<&str>, Option<&str>)> = zurueck
                .iter()
                .map(|(v, n)| {
                    (
                        n.funkrufname.as_str(),
                        v.status_label.as_deref(),
                        n.status_label.as_deref(),
                    )
                })
                .collect();
            let text = crate::fahrzeug::etb_text_status_sammel_zurueckgenommen(&einheit, &liste);
            Some(
                crate::etb::system_audit_tx(conn, einsatz_id, benutzer_id, startwert, &text)
                    .await?,
            )
        };
        Ok((zurueck, nicht, beruehrt, etb_id))
    })?;

    let ids: Vec<i64> = zurueck.iter().map(|(_, n)| n.id).collect();
    melde(&state, einsatz_id, eid, etb_id, &ids, &beruehrt).await;
    Ok(Json(SammelRuecknahmeAntwort {
        zurueckgenommen: zurueck.into_iter().map(|(_, n)| n).collect(),
        nicht_zurueckgenommen: nicht,
    }))
}
