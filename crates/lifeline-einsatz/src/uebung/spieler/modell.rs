//! Ablaufmodell einer gespielten Stelle (LLH-2718): was die Stelle in einem Schritt tut. Eine
//! reine Funktion aus Zustand, Zufall und Übungszeit; sie liefert Handlungen, die der Rahmen als
//! Anfragen durch den Router schickt ([`super::akteur`]). Die Antwort jeder Handlung bekommt das
//! Modell zurück ([`Ablaufmodell::antwort`]): so sieht es, was es angelegt hat, und über eine
//! lesende Handlung (`GET`), was die Übenden an seiner Stelle erfasst haben.
//!
//! Die Modelle der UHS, der Einheiten und der Leitstelle (Teile 5–7) liegen je in einer eigenen
//! Datei neben diesem Modul; [`Standardmodelle`] ordnet sie den Stellenarten zu, eine Zeile je
//! Modell. Die Tests des Rahmens nehmen ein Probemodell.

use axum::http::{Method, StatusCode};
use serde_json::{Map, Value};

use super::rueckfrage::Faktenblatt;
use super::wortlaut::Wortlaut;
use super::zufall::Zufall;
use crate::uebung::drehbuch::Rollenart;

/// Die Stelle, für die ein Modell rechnet.
#[derive(Debug, Clone)]
pub struct Stelle {
    pub einsatz_id: i64,
    pub rolle: String,
    pub art: Rollenart,
    pub uhs_id: Option<i64>,
    pub einheit_id: Option<i64>,
    /// Parameter der Rolle aus dem Drehbuch (`cast[].model`).
    pub parameter: Map<String, Value>,
}

/// Ein Schritt in Übungszeit: `nr` zählt die Schritte ab T+0 (`uebungszeit_ms / SCHRITT_MS`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Schritt {
    pub nr: i64,
    pub uebungszeit_ms: i64,
    /// Serverzeit des Takts (UTC, `zeit::FORMAT`), nur für Zeitfelder einer Anfrage wie die
    /// `ereigniszeit` einer Meldung. Entscheidungen des Modells hängen nie daran, sonst hinge
    /// der Ablauf davon ab, wann der Takt läuft.
    pub jetzt: String,
}

/// Eine Anfrage der Stelle. `pfad` ist der volle Pfad (`/api/incidents/7/reports`), `anlass` ein
/// kurzer Schlüssel für Log und Auswertung (`patient_aufgenommen`).
#[derive(Debug, Clone, PartialEq)]
pub struct Handlung {
    pub methode: Method,
    pub pfad: String,
    pub rumpf: Option<Value>,
    pub anlass: String,
    /// Das Feld des Rumpfs, das das Sprachmodell neu formulieren darf (LLH-2723); ohne bleibt
    /// der Rumpf, wie er ist.
    pub wortlaut: Option<Wortlaut>,
}

impl Handlung {
    pub fn get(pfad: impl Into<String>, anlass: impl Into<String>) -> Self {
        Self {
            methode: Method::GET,
            pfad: pfad.into(),
            rumpf: None,
            anlass: anlass.into(),
            wortlaut: None,
        }
    }

    pub fn senden(
        methode: Method,
        pfad: impl Into<String>,
        rumpf: Value,
        anlass: impl Into<String>,
    ) -> Self {
        Self {
            methode,
            pfad: pfad.into(),
            rumpf: Some(rumpf),
            anlass: anlass.into(),
            wortlaut: None,
        }
    }

    /// Mit dem Wortlaut, den das Sprachmodell an seiner Stelle formulieren darf.
    pub fn mit_wortlaut(mut self, wortlaut: Option<Wortlaut>) -> Self {
        self.wortlaut = wortlaut;
        self
    }
}

/// Die Antwort des Routers auf eine Handlung.
#[derive(Debug, Clone, PartialEq)]
pub struct Ergebnis {
    pub status: StatusCode,
    /// Der Rumpf als JSON, `Null`, wenn er keines war.
    pub rumpf: Value,
}

/// Was eine Stelle tut. `zustand` ist das JSON, das der Rahmen in `uebung_rolle.lauf` hält
/// (höchstens 16 KiB, sonst bleibt der alte Stand); am Anfang `Null`.
pub trait Ablaufmodell: Send + Sync {
    /// Die Handlungen eines Schritts. Darf nichts außer `zustand` und `zufall` lesen: keine Uhr,
    /// keine Datenbank, keine andere Zufallsquelle.
    fn schritt(
        &self,
        stelle: &Stelle,
        zustand: &mut Value,
        zufall: &mut Zufall,
        schritt: Schritt,
    ) -> Vec<Handlung>;

    /// Die Antwort auf eine Handlung dieses Schritts, in Reihenfolge der Handlungen.
    fn antwort(
        &self,
        _stelle: &Stelle,
        _zustand: &mut Value,
        _handlung: &Handlung,
        _ergebnis: &Ergebnis,
    ) {
    }

    /// Kurzer Zustandstext für die Regie („4 von 10 Plätzen belegt“).
    fn lage(&self, _stelle: &Stelle, _zustand: &Value) -> Option<String> {
        None
    }

    /// Was die Stelle zur Übungszeit `ms` weiß, je Thema ein Satz (LLH-2722): daraus antwortet sie
    /// auf Rückfragen, die Regie liest es als Sprechzettel. Der Zustand ist nur lesbar, also
    /// ändert keine Antwort, was die Stelle tut. Ohne Fakten antwortet sie „keine Angaben“.
    fn faktenblatt(&self, stelle: &Stelle, _zustand: &Value, _ms: i64) -> Faktenblatt {
        Faktenblatt {
            stelle: stelle.rolle.clone(),
            fakten: Vec::new(),
        }
    }
}

/// Welches Modell eine Stellenart spielt.
pub trait Modelle: Send + Sync {
    fn fuer(&self, art: Rollenart) -> Option<&dyn Ablaufmodell>;
}

/// Keine Stellenart hat ein Modell, also handelt keine Stelle (Tests).
pub struct OhneModelle;

impl Modelle for OhneModelle {
    fn fuer(&self, _art: Rollenart) -> Option<&dyn Ablaufmodell> {
        None
    }
}

/// Die Modelle dieses Stands, je Stellenart. Jedes Modell liegt in seiner eigenen Datei
/// (`spieler/uhs.rs` …); jede Stellenart hat eines.
pub struct Standardmodelle;

impl Modelle for Standardmodelle {
    fn fuer(&self, art: Rollenart) -> Option<&dyn Ablaufmodell> {
        match art {
            Rollenart::Uhs => Some(&super::uhs::Uhs),
            Rollenart::Einheit => Some(&super::einheit::Einheit),
            Rollenart::Leitstelle => Some(&super::leitstelle::Leitstelle),
        }
    }
}
