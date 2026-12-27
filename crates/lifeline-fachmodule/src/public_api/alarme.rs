//! `POST /api/v1/alarms` (LLH-1192, Design-Doc
//! `docs/superpowers/specs/2026-12-24-sbpvrbkj-alarmuebernahme-design.md`, D6): ein signierter
//! Maschinenzugang mit `alarmmeldungen:write` liefert eine Alarmmeldung in der Normalform. Sie
//! wird abgelegt wie ein Einwurf und gedeutet; daraus wird ein Einsatzvorschlag, über den ein
//! Mensch entscheidet. Ein Einsatz entsteht hier nie.
//!
//! Anders als der Einwurf antwortet die Route, was aus der Meldung wurde: Der Absender hat sich
//! signiert angemeldet, die Antwort verrät niemandem Fremdem etwas.

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::einwurf::ablage::{self, AlarmErgebnis, Einwurf};
use super::machine::MachineClient;
use super::{ApiError, ErrorCode};
use crate::alarmuebernahme::normalform::{self, Modus};
use crate::alarmuebernahme::repo::{self, Quelle, QuelleArt};
use crate::alarmuebernahme::{Deutung, Profil};
use crate::app_zustand::AppState;
use crate::log_drossel::SammelzeileJe;

/// Ort der Meldung, Teile einzeln.
#[derive(Debug, Deserialize, ToSchema)]
pub struct AlarmLocation {
    /// Der Ort als eine Zeile, höchstens 500 Zeichen.
    pub text: Option<String>,
    pub strasse: Option<String>,
    pub hausnummer: Option<String>,
    pub plz: Option<String>,
    pub gemeinde: Option<String>,
}

/// Koordinate der Einsatzstelle. Ungültige Koordinaten fallen weg; der Ort als Text bleibt.
#[derive(Debug, Deserialize, ToSchema)]
pub struct AlarmCoordinate {
    /// `wgs84` (Vorgabe), `utm` (WGS 84, mit `zone` wie `32U`) oder `gk` (Gauß-Krüger, DHDN).
    #[schema(example = "wgs84")]
    pub system: Option<String>,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    /// UTM-Zone mit Breitenband, etwa `32U`.
    pub zone: Option<String>,
    /// Ostwert (UTM) bzw. Rechtswert (Gauß-Krüger) in Metern.
    pub easting: Option<f64>,
    /// Nordwert (UTM) bzw. Hochwert (Gauß-Krüger) in Metern.
    pub northing: Option<f64>,
}

/// Die meldende Person.
#[derive(Debug, Deserialize, ToSchema)]
pub struct AlarmCaller {
    pub name: Option<String>,
    pub telefon: Option<String>,
}

/// Ein alarmiertes Einsatzmittel. Mindestens ein Feld.
#[derive(Debug, Deserialize, ToSchema)]
pub struct AlarmUnit {
    pub funkrufname: Option<String>,
    pub issi: Option<String>,
    pub opta: Option<String>,
    pub fms: Option<String>,
    pub ric: Option<String>,
}

/// Eine weitere Angabe des Absenders, als Paar.
#[derive(Debug, Deserialize, ToSchema)]
pub struct AlarmExtra {
    pub bezeichnung: Option<String>,
    pub wert: Option<String>,
}

/// Eine Alarmmeldung in der Normalform. Pflicht ist `stichwort` oder `meldung`; eine Meldung
/// `abbruch` oder `abschluss` braucht stattdessen `external_id`. Ein Nachtrag überschreibt nur
/// die Felder, die er mitbringt, Listen ganz.
#[derive(Debug, Deserialize, ToSchema)]
pub struct AlarmRequest {
    /// Kennung des Einsatzes beim Absender, höchstens 200 Zeichen. Alle Meldungen mit derselben
    /// Kennung am selben Zugang gehören zu einem Vorschlag.
    pub external_id: Option<String>,
    /// Kennung dieser einen Meldung, höchstens 200 Zeichen. Dieselbe `message_id` ist dauerhaft
    /// dieselbe Meldung (Wiederholung).
    pub message_id: Option<String>,
    /// Reihenfolge der Meldungen zu einer `external_id`; eine kleinere als die zuletzt
    /// übernommene wird nicht übernommen.
    pub sequence: Option<i64>,
    /// `neu` (Vorgabe), `nachtrag`, `abbruch` oder `abschluss`.
    #[schema(example = "neu")]
    pub kind: Option<String>,
    /// Probealarm: Der Vorschlag ist als Probe gekennzeichnet und löst keinen Hinweis aus.
    pub is_test: Option<bool>,
    /// Einsatznummer der Leitstelle, höchstens 100 Zeichen.
    pub einsatznummer: Option<String>,
    /// Stichwort, höchstens 100 Zeichen.
    #[schema(example = "TH 1")]
    pub stichwort: Option<String>,
    /// Meldungstext, höchstens 2 000 Zeichen.
    pub meldung: Option<String>,
    /// Meldebild, höchstens 2 000 Zeichen.
    pub meldebild: Option<String>,
    /// Ort als Objekt oder als eine Zeile.
    pub ort: Option<AlarmLocation>,
    pub koordinate: Option<AlarmCoordinate>,
    /// Zeitpunkt der Alarmierung: ISO 8601 mit Zone, UTC als `JJJJ-MM-TT hh:mm:ss` oder
    /// Unix-Zeit in Sekunden oder Millisekunden; Jahr 2000 bis 2100.
    #[schema(example = "2026-12-24T09:41:12Z")]
    pub alarmiert_at: Option<String>,
    pub meldender: Option<AlarmCaller>,
    /// Höchstens 250 Einsatzmittel.
    pub einsatzmittel: Option<Vec<AlarmUnit>>,
    /// Höchstens 50 weitere Angaben.
    pub zusatz: Option<Vec<AlarmExtra>>,
}

/// Was aus der Meldung wurde.
#[derive(Debug, Serialize, ToSchema)]
pub struct AlarmResponse {
    /// Der Einsatzvorschlag, zu dem die Meldung gehört; leer, wenn sie keinen hat (Ende eines
    /// unbekannten Einsatzes).
    pub id: Option<i64>,
    /// Zustand des Vorschlags: `offen`, `abgelaufen`, `angenommen`, `verknuepft`, `verworfen`
    /// oder `beendet`.
    pub state: Option<String>,
    /// Deutung der Meldung: `vorschlag` (neu oder Nachtrag übernommen), `beendet`,
    /// `ohne_vorschlag` (Ende eines unbekannten Einsatzes), `veraltet` (kleinere `sequence`),
    /// `frueher` (Inhalt einer früheren Meldung), `nach_entscheidung` (über den Vorschlag ist
    /// schon entschieden).
    pub interpretation: Option<String>,
}

fn unprocessable(text: impl Into<String>) -> ApiError {
    ApiError::new(ErrorCode::Unprocessable, text)
}

/// Eine Alarmmeldung einliefern.
///
/// Die Meldung wird abgelegt und als Einsatzvorschlag gezeigt, den ein Mensch annimmt, mit einem
/// Einsatz verknüpft oder verwirft. Wiederholungen (gleiche `message_id`, oder gleiche
/// `external_id` mit gleichem Inhalt) legen nichts Neues an.
#[utoipa::path(
    post,
    path = "/api/v1/alarms",
    tag = "Alarme",
    operation_id = "create_alarm",
    security(("machine" = ["alarmmeldungen:write"])),
    request_body = AlarmRequest,
    responses(
        (status = 201, description = "Ein neuer Einsatzvorschlag; Antwort signiert im Kopf `Lifeline-Signature`", body = AlarmResponse),
        (status = 200, description = "Nachtrag, Ende, Wiederholung oder eine Meldung zu einem Vorschlag, über den schon entschieden ist", body = AlarmResponse),
        (status = 400, description = "Der Body ist kein gültiges JSON", body = super::ApiErrorBody),
        (status = 401, description = "Anmeldung fehlgeschlagen (Grund nur am Zugang)", body = super::ApiErrorBody),
        (status = 403, description = "Dem Zugang fehlt das Recht `alarmmeldungen:write`", body = super::ApiErrorBody),
        (status = 413, description = "Der Body ist zu groß", body = super::ApiErrorBody),
        (status = 422, description = "Weder `stichwort` noch `meldung` (bei `abbruch`/`abschluss`: keine `external_id`), oder ein Feld ist ungültig oder zu lang; die Meldung nennt das Feld", body = super::ApiErrorBody),
        (status = 429, description = "`rate_limited`, `Retry-After` nennt die Wartezeit: gedrosselt, oder der Zugang hat in 24 Stunden 5 000 neue Meldungen abgelegt (`Retry-After: 3600`)", body = super::ApiErrorBody),
        (status = "default", description = "Fehler mit stabilem `code`", body = super::ApiErrorBody),
    ),
)]
pub async fn einliefern(
    State(state): State<AppState>,
    client: MachineClient,
) -> Result<Response, ApiError> {
    let wurzel: serde_json::Value = serde_json::from_slice(&client.body).map_err(|_| {
        ApiError::new(
            ErrorCode::InvalidField,
            "Anfrage-Body ist kein gültiges JSON.",
        )
    })?;
    let alarm = normalform::aus_json(&wurzel, Modus::Streng).map_err(unprocessable)?;
    let mut inhalt = ablage::alarm_inhalt(&Einwurf {
        abfrage: "",
        inhaltstyp: Some("application/json"),
        body: &client.body,
    })?;
    // Getrimmt und geprüft wie in der Deutung, damit Ablage und Vorschlag dieselbe Kennung haben.
    inhalt.external_id = alarm.external_id.clone();
    inhalt.message_id = alarm.message_id.clone();

    let jetzt = crate::zeit::jetzt();
    let org_id = client.zugang.org_id;
    let quelle = Quelle {
        art: QuelleArt::Maschine,
        org_id,
        zugang_id: &client.zugang.id,
        name: &client.zugang.name,
        profil: Profil::Normalform,
    };
    let (ergebnis, folge, antwort) = crate::write_retry!(&state.pool, |conn| {
        let abgelegt =
            ablage::ablegen(&mut *conn, org_id, &client.zugang.id, &inhalt, &jetzt).await?;
        let folge = crate::alarmuebernahme::einwurf_deuten_tx(
            &mut *conn,
            &quelle,
            true,
            Some(&alarm),
            abgelegt,
            &jetzt,
        )
        .await?;
        let (vorschlag_id, deutung) = match (&folge.uebernahme, abgelegt.id) {
            (Some(u), _) => (u.vorschlag_id, Some(u.deutung)),
            (None, Some(meldung_id)) => {
                let (id, deutung): (Option<i64>, Option<String>) =
                    sqlx::query_as("SELECT vorschlag_id, deutung FROM alarmmeldung WHERE id = ?")
                        .bind(meldung_id)
                        .fetch_one(&mut *conn)
                        .await?;
                (id, deutung.as_deref().and_then(Deutung::parse))
            }
            (None, None) => (None, None),
        };
        let zustand = match vorschlag_id {
            Some(id) => repo::laden(&mut *conn, org_id, id, &jetzt)
                .await?
                .map(|v| v.state.as_str().to_string()),
            None => None,
        };
        let antwort = AlarmResponse {
            id: vorschlag_id,
            state: zustand,
            interpretation: deutung.map(|d| d.as_str().to_string()),
        };
        Ok((abgelegt.ergebnis, folge, antwort))
    })?;
    crate::alarmuebernahme::nach_commit(&state.pool, &state.live, org_id, &folge).await;
    match ergebnis {
        AlarmErgebnis::Tagesgrenze => {
            static VOLL: SammelzeileJe = SammelzeileJe::neu();
            if let Some(f) = VOLL.zaehlen(&client.zugang.id) {
                tracing::warn!(
                    zugang = %client.zugang.id,
                    grenze = ablage::ALARMMELDUNGEN_JE_TAG,
                    anzahl = f.anzahl,
                    seit_s = f.seit_s,
                    "Maschinenzugang hat die Tagesgrenze der Alarmmeldungen erreicht, Sammelzeile"
                );
            }
            Err(ApiError {
                message: format!(
                    "Dieser Zugang hat in 24 Stunden {} Alarmmeldungen abgelegt.",
                    ablage::ALARMMELDUNGEN_JE_TAG
                ),
                ..ApiError::rate_limited(3600)
            })
        }
        AlarmErgebnis::Neu | AlarmErgebnis::Wiederholung => {
            let neu = folge.uebernahme.as_ref().is_some_and(|u| u.neu);
            let status = if neu {
                StatusCode::CREATED
            } else {
                StatusCode::OK
            };
            Ok(client.antwort(status, &antwort))
        }
    }
}
