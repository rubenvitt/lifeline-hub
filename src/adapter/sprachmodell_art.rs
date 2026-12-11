//! Adapterart `sprachmodell` („Sprachmodell“, LLH-2308, ADR-0178).
//!
//! Eine Org richtet sie ein, um Abschnitte eines Lagevortrags vorformulieren zu lassen; ohne sie
//! gibt es weder Knopf noch Verbindung. Adresse (OpenAI-kompatibel, `…/v1`), Modellname und ein
//! optionaler Schlüssel. Ein Modell im eigenen Netz geht über die LAN-Ausnahme, mit `http` nur zu
//! einem privaten IP-Literal (ADR-0105). Der Lauf prüft nur die Verbindung (`GET …/models`); den
//! Ruf selbst macht die Route über [`super::sprachmodell`].

use futures::future::BoxFuture;

use super::art::{
    AdapterArt, AdapterZweck, Fehlschlag, Feld, FeldTyp, OhneUebernahme, Platz, Uebernahme,
};
use super::sprachmodell::{endpunkt, PLATZ_SCHLUESSEL};
use super::ziel::AbrufKontext;
use super::zustand::AdapterFehler;

/// Code der Art, wie er in `adapter.art` steht.
pub const CODE: &str = "sprachmodell";

/// Deckel der Antwort der Verbindungsprüfung.
const PRUEF_MAX: usize = 256 * 1024;

const PLAETZE: &[Platz] = &[Platz::new(PLATZ_SCHLUESSEL, "API-Schlüssel", false)];

const FELDER: &[Feld] = &[
    Feld {
        name: "adresse",
        bezeichnung: "Adresse (OpenAI-kompatibel, etwa …/v1)",
        typ: FeldTyp::Url,
        pflicht: true,
        max: 0,
    },
    Feld {
        name: "modell",
        bezeichnung: "Modell",
        typ: FeldTyp::Text,
        pflicht: true,
        max: 200,
    },
];

pub struct SprachmodellArt;

impl AdapterArt for SprachmodellArt {
    fn code(&self) -> &'static str {
        CODE
    }
    fn bezeichnung(&self) -> &'static str {
        "Sprachmodell"
    }
    fn plaetze(&self) -> &'static [Platz] {
        PLAETZE
    }
    fn felder(&self) -> &'static [Feld] {
        FELDER
    }
    fn intervall_min_s(&self) -> i64 {
        900
    }
    fn intervall_vorschlag_s(&self) -> i64 {
        3600
    }
    /// Ruft nichts ab und übernimmt nichts: der Lauf prüft nur die Verbindung, wie bei den
    /// Anbindungen des Ausgangs.
    fn zweck(&self) -> AdapterZweck {
        AdapterZweck::Versand
    }
    fn http_im_lan(&self) -> bool {
        true
    }

    fn abrufen<'a>(
        &'a self,
        kontext: &'a AbrufKontext<'a>,
    ) -> BoxFuture<'a, Result<Box<dyn Uebernahme>, Fehlschlag>> {
        Box::pin(async move {
            let adresse = kontext
                .einstellung_text("adresse")
                .ok_or(Fehlschlag::new(AdapterFehler::EinstellungUngueltig))?;
            let mut req = kontext.get(&endpunkt(adresse, "models"))?;
            if let Some(s) = kontext.geheimnis(PLATZ_SCHLUESSEL) {
                use age::secrecy::ExposeSecret;
                req = req.bearer_auth(s.expose_secret());
            }
            let antwort = kontext.send(req).await?;
            kontext.read_bytes(antwort, PRUEF_MAX).await?;
            Ok(Box::new(OhneUebernahme(0)) as Box<dyn Uebernahme>)
        })
    }
}
