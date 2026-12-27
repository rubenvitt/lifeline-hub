//! GET /api/pzc-lists — die mitgelieferten PZC-Listen (`person::pzc`) mit Kopfangaben und Codes.
//!
//! Öffentliche Fachdaten ohne Bezug zu Org oder Person: jede angemeldete Person liest sie. Die
//! Einstellungen „PZC-Liste“ bieten sie zur Wahl, das Transport-Paneel den Code der gültigen Liste.
//! Wire-Felder englisch (neuer Antworttyp, Wurzel-`AGENTS.md`, „Bezeichner-Sprache“); die Dateien
//! unter `crates/lifeline-fachmodule/src/person/pzc/listen/` behalten ihre deutschen Schlüssel.

use crate::auth::session::CurrentUser;
use crate::error::AppError;
use crate::person::pzc;
use axum::Json;
use serde::Serialize;
use utoipa::ToSchema;

/// Antwort von `GET /api/pzc-lists`.
#[derive(Debug, Serialize, ToSchema)]
pub struct PzcLists {
    /// Kennung der Liste, die gilt, solange weder Organisation noch Einsatz eine wählen.
    pub default_key: String,
    pub lists: Vec<PzcList>,
}

/// Eine Fassung einer PZC-Liste.
#[derive(Debug, Serialize, ToSchema)]
pub struct PzcList {
    /// Kennung der Fassung (`by-2023-12`); Wert der Einstellung `pzc_liste`.
    pub key: String,
    /// Leitstellenbereich („Bayern“).
    pub region: String,
    pub title: String,
    /// Fassung im Wortlaut der Quelle.
    pub version: String,
    /// Stand als Datum `JJJJ-MM-TT`.
    pub valid_from: String,
    pub publisher: String,
    /// URL der Quelle.
    pub source: String,
    /// Abweichungen von der Vorlage beim Abschreiben.
    pub notes: Vec<String>,
    pub codes: Vec<PzcCode>,
}

/// Eine Rückmeldeindikation.
#[derive(Debug, Serialize, ToSchema)]
pub struct PzcCode {
    /// Dreistellige Nummer („332“).
    pub number: String,
    pub text: String,
    /// Gruppe der Liste („Reanimation“).
    pub group: String,
    /// Erlaubte Dringlichkeiten (1 Notfall, 2 stationär, 3 ambulant); fehlt = alle.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub urgencies: Option<Vec<u8>>,
}

impl From<&pzc::PzcListe> for PzcList {
    fn from(l: &pzc::PzcListe) -> Self {
        Self {
            key: l.kennung.clone(),
            region: l.bereich.clone(),
            title: l.titel.clone(),
            version: l.fassung.clone(),
            valid_from: l.gueltig_ab.clone(),
            publisher: l.veroeffentlicht_von.clone(),
            source: l.quelle.clone(),
            notes: l.hinweise.clone(),
            codes: l
                .codes
                .iter()
                .map(|c| PzcCode {
                    number: c.nr.clone(),
                    text: c.text.clone(),
                    group: c.gruppe.clone(),
                    urgencies: c.dringlichkeiten.clone(),
                })
                .collect(),
        }
    }
}

/// GET /api/pzc-lists — alle mitgelieferten Listen; jede angemeldete Person.
pub async fn list(CurrentUser(_benutzer): CurrentUser) -> Result<Json<PzcLists>, AppError> {
    Ok(Json(PzcLists {
        default_key: pzc::VORGABE_KENNUNG.to_owned(),
        lists: pzc::listen().iter().map(PzcList::from).collect(),
    }))
}
