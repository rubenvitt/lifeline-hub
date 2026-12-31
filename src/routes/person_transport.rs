//! `POST /api/incidents/{id}/persons/{pid}/transport` — Transportstand festlegen (LLH-1325,
//! Change `y18v58dt-pat-kern`, Spec `personen-transport`, design.md D2/D5–D7).

use crate::app::AppState;
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::EinsatzSchreibfreigabe;
use crate::einsatz::modul::Personen;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::geraet::stelle;
use crate::person::transport_repo::{
    self, Fachrichtung, TransportAnzeige, TransportArt, TransportPrioritaet,
};
use crate::person::{registrier_anzeige, repo};
use crate::routes::einsatz_person::{fordere_angetroffen, replay_an_person, sse_person};
use crate::routes::support::parse_enum_opt;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::Deserialize;

/// Ein voller Stand: jedes Feld einzeln leer, alle leer heben den Transport auf.
#[derive(Debug, Deserialize)]
pub struct TransportBody {
    #[serde(default)]
    pub prioritaet: Option<String>,
    #[serde(default)]
    pub art: Option<String>,
    #[serde(default)]
    pub fachrichtung: Option<String>,
    /// Rückmeldeindikation des PZC (LLH-2550), eine Nummer der Liste `pzc_liste`.
    #[serde(default)]
    pub pzc_indikation: Option<String>,
    /// Behandlungsdringlichkeit des PZC: 1, 2 oder 3.
    #[serde(default)]
    pub pzc_dringlichkeit: Option<i64>,
    /// Kennung der PZC-Liste der Indikation; fehlt = die Liste, die im Einsatz gilt.
    #[serde(default)]
    pub pzc_liste: Option<String>,
    /// Die Dringlichkeit ist der unveränderte Vorschlag aus der Sichtung.
    #[serde(default)]
    pub pzc_dringlichkeit_aus_sk: Option<bool>,
    /// Zielklinik (LLH-2552), die Zuweisung der Leitstelle als Text; leer heißt keine.
    #[serde(default)]
    pub zielklinik: Option<String>,
    /// Namentliche Bestätigung am Gerät (LFH-1046): Kennung in `einsatz_personal`.
    #[serde(default)]
    pub bestaetigt_personal_id: Option<i64>,
    /// Erfassungszeit, offline vorgemerkt (LLH-1138); fehlt = jetzt.
    #[serde(default)]
    pub zeitpunkt_at: Option<String>,
    /// Idempotenzschlüssel der Offline-Queue (LLH-1138).
    #[serde(default)]
    pub client_id: Option<String>,
    /// Der Stand beim Öffnen (LLH-2744): mit ihm gleicht der Server je Angabe ab
    /// ([`transport_repo::abgleichen`]). Fehlt er, gilt der gesendete Stand wie er ist.
    #[serde(default)]
    pub erwartet: Option<ErwarteterStand>,
}

/// Der Stand, den die Oberfläche beim Öffnen sah, je Angabe; ein fehlendes Feld heißt leer.
#[derive(Debug, Default, Deserialize)]
pub struct ErwarteterStand {
    #[serde(default)]
    pub prioritaet: Option<String>,
    #[serde(default)]
    pub art: Option<String>,
    #[serde(default)]
    pub fachrichtung: Option<String>,
    #[serde(default)]
    pub pzc_indikation: Option<String>,
    #[serde(default)]
    pub pzc_liste: Option<String>,
    #[serde(default)]
    pub pzc_dringlichkeit: Option<i64>,
    #[serde(default)]
    pub pzc_dringlichkeit_aus_sk: Option<bool>,
    #[serde(default)]
    pub zielklinik: Option<String>,
}

impl ErwarteterStand {
    /// Katalogwerte wie im Stand selbst (unbekannt 400); leerer Text heißt leer.
    fn pruefen(self) -> Result<transport_repo::StandWerte, AppError> {
        let leer_ist_none =
            |w: Option<String>| w.map(|w| w.trim().to_owned()).filter(|w| !w.is_empty());
        let prioritaet = parse_enum_opt(
            TransportPrioritaet::parse,
            self.prioritaet.as_deref(),
            "Unbekannte Transportpriorität",
        )?;
        let art = parse_enum_opt(
            TransportArt::parse,
            self.art.as_deref(),
            "Unbekannte Transportart",
        )?;
        let fachrichtung = parse_enum_opt(
            Fachrichtung::parse,
            self.fachrichtung.as_deref(),
            "Unbekannte Fachrichtung",
        )?;
        let pzc_indikation = leer_ist_none(self.pzc_indikation);
        Ok(transport_repo::StandWerte {
            prioritaet: prioritaet.map(|p| p.as_str().to_owned()),
            art: art.map(|a| a.as_str().to_owned()),
            fachrichtung: fachrichtung.map(|f| f.as_str().to_owned()),
            pzc_liste: pzc_indikation.as_ref().and(leer_ist_none(self.pzc_liste)),
            pzc_indikation,
            pzc_dringlichkeit: self.pzc_dringlichkeit,
            pzc_dringlichkeit_aus_sk: self.pzc_dringlichkeit.is_some()
                && self.pzc_dringlichkeit_aus_sk == Some(true),
            zielklinik: leer_ist_none(self.zielklinik),
        })
    }
}

/// ETB-Wortlaut eines Prioritätswechsels (Spec `personen-transport`, „Nur die Priorität steht im
/// ETB“): pseudonym, nur Registriernummer und Priorität. Art, Fachrichtung, PZC (LLH-2550,
/// diagnosenah) und Zielklinik (LLH-2552) kennt er nicht.
/// `nachgetragen` trägt bei einem nachgereichten älteren Stand die weiter geltende Priorität
/// (`Some(None)` = keine), wie die Sichtung („…, nachgetragen, aktuelle Sichtung bleibt …“).
pub fn etb_text(
    registrier_nr: i64,
    prioritaet: Option<TransportPrioritaet>,
    nachgetragen: Option<Option<TransportPrioritaet>>,
) -> String {
    let wert = prioritaet.map_or("aufgehoben", |p| p.as_str());
    let text = format!(
        "Person {}: Transportpriorität {wert}",
        registrier_anzeige(registrier_nr)
    );
    match nachgetragen {
        None => text,
        Some(Some(aktuell)) => format!(
            "{text}, nachgetragen, aktuelle Priorität bleibt {}",
            aktuell.as_str()
        ),
        Some(None) => format!("{text}, nachgetragen, aktuell keine Priorität"),
    }
}

/// Ausgang der Transport-Transaktion.
enum Festgelegt {
    /// Schon gespeichert (gleichzeitiger Replay derselben `client_id`).
    Replay(TransportAnzeige),
    Neu {
        transport: TransportAnzeige,
        etb_id: Option<i64>,
    },
}

/// Schreibberechtigt + aktiv, am UHS-Gerät nur an Personen der eigenen UHS (fremd 404). Ohne Netz
/// vormerkbar: ein Replay derselben `client_id` kommt vor dem Aktiv-Gate zurück (Muster
/// `einsatz_person::sichten`). Der Cache folgt der jüngsten Erfassungszeit. Ein ETB-Eintrag
/// entsteht nur, wenn sich die Priorität gegenüber dem zeitlich vorigen Stand ändert, nie mit dem
/// PZC (LLH-2550) oder der Zielklinik (LLH-2552); ein
/// nachgereichter älterer Stand schreibt ihn zu seiner Erfassungszeit mit „nachgetragen“ und
/// behauptet nie den aktuellen Stand.
///
/// Mit `erwartet` (LLH-2744) gleicht der Server je Angabe gegen den aktuellen Stand ab, in derselben
/// Schreibtransaktion: Unberührtes übernimmt er von dort, und ändern zwei dieselbe Angabe, ist das
/// online 409 [`AppError::Veraltet`], ohne Netz vorgemerkt (mit `zeitpunkt_at`) gilt die eigene
/// Erfassung. Ein nachgereichter älterer Stand wird nicht abgeglichen, er ändert den aktuellen
/// nicht.
pub async fn festlegen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibfreigabe<Personen>,
    headers: HeaderMap,
    PfadParam((_eid, person_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<TransportBody>,
) -> Result<(StatusCode, Json<TransportAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    stelle::fordere_person(&state.pool, ctx.geraet.as_ref(), person_id).await?;
    crate::routes::support::fordere_offline_queue_benutzer(&headers, &ctx.benutzer)?;
    let client_id = crate::routes::support::parse_client_id(body.client_id.as_deref())?;
    if let Some(cid) = client_id.as_deref() {
        if let Some(replay) = transport_repo::nach_client_id(&state.pool, einsatz_id, cid).await? {
            return Ok((
                StatusCode::CREATED,
                Json(replay_an_person(replay, person_id, |t| t.person_id)?),
            ));
        }
    }
    ctx.fordere_aktiv()?;
    let prioritaet = parse_enum_opt(
        TransportPrioritaet::parse,
        body.prioritaet.as_deref(),
        "Unbekannte Transportpriorität",
    )?;
    let art = parse_enum_opt(
        TransportArt::parse,
        body.art.as_deref(),
        "Unbekannte Transportart",
    )?;
    let fachrichtung = parse_enum_opt(
        Fachrichtung::parse,
        body.fachrichtung.as_deref(),
        "Unbekannte Fachrichtung",
    )?;
    // Ohne Liste im Body gilt die des Einsatzes (LLH-2550); der Client nennt sie, sobald er eine
    // Indikation sendet, damit ein später übertragener Stand nicht in eine neue Wahl rutscht.
    let pzc = transport_repo::Pzc::pruefen(
        body.pzc_indikation.as_deref(),
        body.pzc_dringlichkeit,
        body.pzc_liste.as_deref(),
        body.pzc_dringlichkeit_aus_sk.unwrap_or(false),
        transport_repo::gueltige_pzc_liste(&state.pool, einsatz_id).await?,
    )?;
    let zielklinik = crate::routes::support::optional_max(
        body.zielklinik,
        "Zielklinik",
        crate::person::ZIELKLINIK_MAX,
    )?;
    let person = repo::laden(&state.pool, einsatz_id, person_id).await?;
    let zeitpunkt_at = crate::routes::support::erfassungszeitpunkt(
        body.zeitpunkt_at.as_deref(),
        chrono::Utc::now(),
        &person.erfasst_at,
    )?;
    fordere_angetroffen(&person, "keinen Transport")?;
    // Zur Erfassungszeit (D7), wie bei der Sichtung.
    let bestaetigung = crate::geraet::bestaetigung::aufloesen(
        &state.pool,
        ctx.geraet.as_ref(),
        einsatz_id,
        body.bestaetigt_personal_id,
        &[&zeitpunkt_at],
    )
    .await?;

    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let gesendet = transport_repo::NeuerTransport {
        prioritaet,
        art,
        fachrichtung,
        pzc,
        zielklinik: zielklinik.as_deref(),
        zeitpunkt_at: &zeitpunkt_at,
        client_id: client_id.as_deref(),
        bestaetigung: bestaetigung.as_ref(),
    };
    let erwartet = body.erwartet.map(ErwarteterStand::pruefen).transpose()?;
    let streitfall = if body.zeitpunkt_at.is_some() {
        transport_repo::Streitfall::EigeneGewinnt
    } else {
        transport_repo::Streitfall::Rueckfrage
    };
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        // Zwei gleichzeitige Übertragungen desselben Schlüssels: unter `BEGIN IMMEDIATE` sieht
        // die zweite die erste.
        if let Some(cid) = client_id.as_deref() {
            if let Some(replay) =
                transport_repo::nach_client_id(&mut *conn, einsatz_id, cid).await?
            {
                return Ok(Festgelegt::Replay(replay));
            }
        }
        let abgeglichen = match &erwartet {
            Some(erwartet) => {
                let aktuell = transport_repo::aktuell_tx(&mut *conn, einsatz_id, person_id).await?;
                // Ein älterer Stand wird Verlauf und gewinnt nicht: nichts abzugleichen.
                let nachgetragen = aktuell.as_ref().is_some_and(|a| {
                    crate::zeit::parse(&zeitpunkt_at) < crate::zeit::parse(&a.zeitpunkt_at)
                });
                (!nachgetragen)
                    .then(|| {
                        transport_repo::abgleichen(
                            &transport_repo::StandWerte::aus_neu(&gesendet),
                            erwartet,
                            &aktuell
                                .as_ref()
                                .map(transport_repo::StandWerte::aus_anzeige)
                                .unwrap_or_default(),
                            streitfall,
                        )
                    })
                    .transpose()?
            }
            None => None,
        };
        let (prioritaet, art, fachrichtung, pzc) = match &abgeglichen {
            Some(stand) => stand.als_angaben(),
            None => (
                gesendet.prioritaet,
                gesendet.art,
                gesendet.fachrichtung,
                gesendet.pzc,
            ),
        };
        let neu = transport_repo::NeuerTransport {
            prioritaet,
            art,
            fachrichtung,
            pzc,
            zielklinik: match &abgeglichen {
                Some(stand) => stand.zielklinik.as_deref(),
                None => gesendet.zielklinik,
            },
            ..gesendet
        };
        let erfasst =
            transport_repo::erfassen_tx(conn, einsatz_id, person_id, &neu, ctx.benutzer.id).await?;
        let etb_id = match erfasst.prioritaetswechsel() {
            Some(neue) => {
                let nachgetragen = (!erfasst.gewinnt).then_some(erfasst.aktuell);
                let text = etb_text(person.registrier_nr, neue, nachgetragen);
                Some(
                    crate::etb::system_audit_zu_tx(
                        conn,
                        einsatz_id,
                        ctx.benutzer.id,
                        startwert,
                        &crate::person::etb_text_bestaetigt(text, bestaetigung.as_ref()),
                        &erfasst.transport.zeitpunkt_at,
                    )
                    .await?,
                )
            }
            None => None,
        };
        Ok(Festgelegt::Neu {
            transport: erfasst.transport,
            etb_id,
        })
    })?;
    let (transport, etb_id) = match ergebnis {
        Festgelegt::Replay(replay) => {
            return Ok((
                StatusCode::CREATED,
                Json(replay_an_person(replay, person_id, |t| t.person_id)?),
            ))
        }
        Festgelegt::Neu { transport, etb_id } => (transport, etb_id),
    };
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    sse_person(&state, einsatz_id, person_id);
    Ok((StatusCode::CREATED, Json(transport)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn etb_text_nennt_nur_nummer_und_prioritaet() {
        assert_eq!(
            etb_text(12, Some(TransportPrioritaet::Dringlich), None),
            "Person R-012: Transportpriorität dringlich"
        );
        assert_eq!(
            etb_text(12, None, None),
            "Person R-012: Transportpriorität aufgehoben"
        );
        assert_eq!(
            etb_text(
                12,
                Some(TransportPrioritaet::Normal),
                Some(Some(TransportPrioritaet::Sofort))
            ),
            "Person R-012: Transportpriorität normal, nachgetragen, aktuelle Priorität bleibt sofort"
        );
        assert_eq!(
            etb_text(12, None, Some(None)),
            "Person R-012: Transportpriorität aufgehoben, nachgetragen, aktuell keine Priorität"
        );
    }
}
