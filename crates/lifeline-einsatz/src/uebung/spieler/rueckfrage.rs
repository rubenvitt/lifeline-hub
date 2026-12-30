//! Rückfragen an gespielte Stellen (LLH-2722, Trainingsmodus 8/11, Entwurf
//! `/mnt/project-files/LLH-2722/entwurf.md`): Die Übenden fragen eine gespielte Stelle per Meldung
//! („UHS 1, wie viele Patienten?“), die Stelle antwortet aus ihrem Faktenblatt.
//!
//! - **Faktenblatt:** was die Stelle gerade weiß, je Thema ein Satz
//!   ([`super::modell::Ablaufmodell::faktenblatt`]). Das Modell bekommt seinen Zustand dafür nur
//!   lesend: Eine Antwort kann nicht ändern, was die Stelle tut.
//! - **Frage:** eine Meldung an die Stelle (Empfänger = Rollenname oder Name der Stelle) mit Art
//!   „Anfrage“ oder „?“ im Wortlaut ([`ist_rueckfrage`], [`empfaenger_passt`]). Der Rahmen hört
//!   sie wie Funk (`spieler::takt`); das Gerät der Stelle sieht fremde Meldungen nicht.
//! - **Antwort:** die Fakten der gefragten Themen ([`themen`]), ohne erkanntes Thema alle, als
//!   Meldung der Stelle über die Route ihrer Ansicht ([`antwort`]). Den Anfang „{Stelle}: Zu Ihrer
//!   Anfrage Nr. N:“ setzt immer der Rahmen ([`ANTWORT_PRAEFIX`]); das Sprachmodell (LLH-2723)
//!   formuliert später nur den Rest.

use serde::{Deserialize, Serialize};

use super::zufall::Zufall;

/// Kennzeichen einer Antwort im Wortlaut, nach „{Stelle}: “. Die Auswertung (LLH-2724) erkennt
/// daran Antworten auf Rückfragen ([`ist_antwort`]); der Rahmen setzt es immer selbst.
pub const ANTWORT_PRAEFIX: &str = "Zu Ihrer Anfrage Nr. ";

/// Textbausteine der Rückfragen (`text::formuliere` findet sie neben den übrigen).
pub const BAUSTEINE: &[(&str, &str)] = &[
    ("rueckfrage_antwort", "{stelle}: {praefix}{nr}: {fakten}."),
    (
        "rueckfrage_ohne_angaben",
        "{stelle}: {praefix}{nr}: Derzeit keine Angaben möglich.",
    ),
];

/// Höchstens so viele offene Rückfragen hält eine Stelle; eine weitere bleibt unbeantwortet.
pub const OFFEN_MAX: usize = 10;

/// Antwortabstand in Übungszeit: 30 bis 90 s.
const ABSTAND_S: (i64, i64) = (30, 90);

/// Längster Absender einer Frage, den die Stelle sich merkt (wie `etb::PARTEI_MAX`).
const ABSENDER_MAX: usize = 200;

/// Wovon ein Fakt handelt.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FaktThema {
    Betrieb,
    Patienten,
    Plaetze,
    Transport,
    Material,
    Status,
    Auftrag,
    Staerke,
    Nachforderungen,
}

/// Ein Satz des Faktenblatts, ohne die Stelle davor und ohne Punkt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Fakt {
    pub thema: FaktThema,
    pub text: String,
    /// Werte im Text, die nie ins Sprachmodell gehen (LLH-2723): Freitext der Übenden wie die Art
    /// einer Nachforderung.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub geschuetzt: Vec<String>,
}

impl Fakt {
    pub fn neu(thema: FaktThema, text: impl Into<String>) -> Self {
        Self {
            thema,
            text: text.into(),
            geschuetzt: Vec::new(),
        }
    }

    /// Mit einem Wert, der nur als Platzhalter ins Sprachmodell geht.
    pub fn geschuetzt(mut self, wert: impl Into<String>) -> Self {
        self.geschuetzt.push(wert.into());
        self
    }
}

/// Was die Stelle weiß: der Name, mit dem sie sich meldet, und ihre Fakten.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Faktenblatt {
    pub stelle: String,
    pub fakten: Vec<Fakt>,
}

/// Wortanfänge je Thema (klein, ohne Umlaut-Ersatz: verglichen wird der kleingeschriebene Text).
const THEMEN_WOERTER: &[(FaktThema, &[&str])] = &[
    (
        FaktThema::Betrieb,
        &["betrieb", "aufbau", "einsatzbereit", "bereit"],
    ),
    (
        FaktThema::Patienten,
        &[
            "patient",
            "verletzt",
            "betroffen",
            "sichtung",
            "gesichtet",
            "sk",
            "kategorie",
            "behandl",
            "versorgt",
        ],
    ),
    (
        FaktThema::Plaetze,
        &[
            "platz",
            "plätze",
            "plaetze",
            "frei",
            "kapazit",
            "aufnahme",
            "aufnehmen",
            "belegt",
            "belegung",
            "voll",
        ],
    ),
    (
        FaktThema::Transport,
        &[
            "transport",
            "abtransport",
            "rettungsmittel",
            "rtw",
            "ktw",
            "nef",
            "abholen",
            "abgeholt",
        ],
    ),
    (
        FaktThema::Material,
        &["material", "nachschub", "verbrauch", "vorrat", "bestand"],
    ),
    (FaktThema::Status, &["status", "fms", "einsatzbereit"]),
    (
        FaktThema::Auftrag,
        &[
            "auftrag",
            "aufträge",
            "auftraege",
            "tätigkeit",
            "taetigkeit",
            "arbeit",
        ],
    ),
    (
        FaktThema::Staerke,
        &[
            "stärke",
            "staerke",
            "kräfte",
            "kraefte",
            "personal",
            "besatzung",
            "mann",
        ],
    ),
    (
        FaktThema::Nachforderungen,
        &[
            "nachforderung",
            "anforderung",
            "angefordert",
            "zusage",
            "zugesagt",
            "eintreff",
            "unterwegs",
            "wann",
            "rtw",
            "ktw",
            "nef",
            "fahrzeug",
            "kräfte",
            "kraefte",
        ],
    ),
];

/// Wortanfänge, die nur als ganzes Wort zählen (höchstens mit Ziffern dahinter: „SK2“, „RTW1“).
const KURZ: &[&str] = &[
    "sk", "rtw", "ktw", "nef", "fms", "mann", "voll", "wann", "bereit",
];

pub(crate) fn woerter(text: &str) -> impl Iterator<Item = String> + '_ {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_lowercase)
}

/// Die gefragten Themen in fester Reihenfolge; leer heißt „alles“: nichts erkannt, also auch bei
/// „Lage?“ oder „Sachstand?“. Ein Wort zählt, wenn es mit einem Wortanfang des Themas beginnt; „sk“
/// und die Kürzel der Fahrzeuge nur als ganzes Wort (mit Ziffer: „SK2“).
pub fn themen(frage: &str) -> Vec<FaktThema> {
    let mut gefunden = Vec::new();
    for w in woerter(frage) {
        // Im Kompositum entscheidet das Grundwort: „Behandlungsplätze“ fragt nach Plätzen.
        if ["platz", "plätz", "plaetz"].iter().any(|p| w.contains(p)) {
            if !gefunden.contains(&FaktThema::Plaetze) {
                gefunden.push(FaktThema::Plaetze);
            }
            continue;
        }
        for (thema, anfaenge) in THEMEN_WOERTER {
            let trifft = anfaenge.iter().any(|a| {
                if KURZ.contains(a) {
                    w.strip_prefix(a)
                        .is_some_and(|rest| rest.chars().all(|c| c.is_ascii_digit()))
                } else {
                    w.starts_with(a)
                }
            });
            if trifft && !gefunden.contains(thema) {
                gefunden.push(*thema);
            }
        }
    }
    gefunden.sort();
    gefunden
}

/// Ob eine Meldung an die Stelle eine Rückfrage ist: Art „Anfrage“ oder ein Fragezeichen.
pub fn ist_rueckfrage(meldungsart: &str, inhalt: &str) -> bool {
    meldungsart == crate::meldung::ART_ANFRAGE || inhalt.contains('?')
}

/// Ob ein Wortlaut die Antwort einer gespielten Stelle auf eine Rückfrage ist.
pub fn ist_antwort(inhalt: &str) -> bool {
    inhalt.contains(&format!(": {ANTWORT_PRAEFIX}"))
}

/// Name zum Vergleichen: klein, ohne Leerzeichen und Satzzeichen („UHS 1“ = „uhs1“).
fn vergleichbar(name: &str) -> String {
    name.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// Ob der Empfänger einer Meldung einen der Namen der Stelle trägt.
pub fn empfaenger_passt(empfaenger: &str, namen: &[&str]) -> bool {
    let e = vergleichbar(empfaenger);
    !e.is_empty() && namen.iter().any(|n| vergleichbar(n) == e)
}

/// Der Antwortabstand der Frage `meldung_id` in ms: fest aus Startwert, Rolle und Meldung, ohne
/// den Zufall der Stelle zu verbrauchen (die Frage ändert nie den Ablauf).
pub fn abstand_ms(startwert: u64, rolle: &str, meldung_id: i64) -> i64 {
    let mut z = Zufall::fuer_rolle(startwert, &format!("{rolle}#rueckfrage#{meldung_id}"));
    z.zwischen(ABSTAND_S.0, ABSTAND_S.1) * 1_000
}

/// Die Fakten zu den Themen, ohne Thema oder ohne Treffer alle.
pub fn gefragte<'a>(fakten: &'a [Fakt], themen: &[FaktThema]) -> Vec<&'a Fakt> {
    let treffer: Vec<&Fakt> = fakten
        .iter()
        .filter(|f| themen.contains(&f.thema))
        .collect();
    if treffer.is_empty() {
        fakten.iter().collect()
    } else {
        treffer
    }
}

/// Der Wortlaut der Antwort auf die Frage Nr. `nr` zu den Themen aus dem Faktenblatt.
pub fn antwort_zu(blatt: &Faktenblatt, nr: i64, themen: &[FaktThema]) -> String {
    antwort_formuliert(blatt, nr, themen).text
}

/// Wie [`antwort_zu`], dazu der Wortlaut für das Sprachmodell (LLH-2723): Den Anfang
/// „{Stelle}: Zu Ihrer Anfrage Nr. N: “ setzt immer der Rahmen, formuliert werden nur die Fakten.
/// „Keine Angaben“ bleibt fest.
pub fn antwort_formuliert(
    blatt: &Faktenblatt,
    nr: i64,
    themen: &[FaktThema],
) -> super::wortlaut::Formuliert {
    let nr = nr.to_string();
    let gefragt = gefragte(&blatt.fakten, themen);
    let werte = |fakten: &str| {
        [
            ("stelle", blatt.stelle.as_str()),
            ("praefix", ANTWORT_PRAEFIX),
            ("nr", nr.as_str()),
            ("fakten", fakten),
        ]
        .map(|(k, v)| (k, v.to_string()))
    };
    if gefragt.is_empty() {
        let w = werte("");
        let w: Vec<(&str, &str)> = w.iter().map(|(k, v)| (*k, v.as_str())).collect();
        return super::text::formuliere("rueckfrage_ohne_angaben", &w)
            .unwrap_or_default()
            .into();
    }
    let fakten = gefragt
        .iter()
        .map(|f| f.text.as_str())
        .collect::<Vec<_>>()
        .join(". ");
    let w = werte(&fakten);
    let w: Vec<(&str, &str)> = w.iter().map(|(k, v)| (*k, v.as_str())).collect();
    let text = super::text::formuliere("rueckfrage_antwort", &w).unwrap_or_default();
    let anfang = format!("{}: {ANTWORT_PRAEFIX}{nr}: ", blatt.stelle);
    let mut geschuetzt = vec![blatt.stelle.clone()];
    geschuetzt.extend(gefragt.iter().flat_map(|f| f.geschuetzt.iter().cloned()));
    let wortlaut = text
        .strip_prefix(&anfang)
        .and_then(|kern| super::wortlaut::Wortlaut::neu(&anfang, kern, geschuetzt));
    super::wortlaut::Formuliert { text, wortlaut }
}

/// Der Wortlaut der Antwort auf die Frage Nr. `nr` mit dem Wortlaut `frage`.
pub fn antwort(blatt: &Faktenblatt, nr: i64, frage: &str) -> String {
    antwort_zu(blatt, nr, &themen(frage))
}

/// Eine Rückfrage, die die Stelle gehört hat und noch beantwortet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Offen {
    /// Kennung der Meldung.
    pub id: i64,
    /// Laufende Nummer der Meldung im Einsatz (im Wortlaut der Antwort).
    pub nr: i64,
    /// Übungszeit, ab der die Antwort geht.
    pub ab: i64,
    /// Absender der Frage, an ihn geht die Antwort.
    pub an: String,
    /// Meldeweg der Frage, auf ihm geht die Antwort.
    pub weg: String,
    /// Gefragte Themen, leer = alles.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub themen: Vec<FaktThema>,
}

impl Offen {
    pub fn neu(id: i64, nr: i64, ab: i64, an: &str, weg: &str, frage: &str) -> Self {
        Self {
            id,
            nr,
            ab,
            an: an.chars().take(ABSENDER_MAX).collect(),
            weg: weg.to_string(),
            themen: themen(frage),
        }
    }

    /// Der Wortlaut der Antwort aus dem Faktenblatt jetzt.
    pub fn antwort(&self, blatt: &Faktenblatt) -> String {
        antwort_zu(blatt, self.nr, &self.themen)
    }

    /// Wie [`Self::antwort`], mit dem Wortlaut für das Sprachmodell.
    pub fn antwort_formuliert(&self, blatt: &Faktenblatt) -> super::wortlaut::Formuliert {
        antwort_formuliert(blatt, self.nr, &self.themen)
    }
}

/// Buchführung der Rückfragen im Lauf der Stelle (`uebung_rolle.lauf.rueckfragen`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rueckfragen {
    /// Höchste gesehene Meldung; `None`, solange die Stelle noch nicht zugehört hat.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bis: Option<i64>,
    /// `uebung_rolle.gespielt_seit` beim Zuhören: Ändert es sich (wieder gespielt), hört die
    /// Stelle ab jetzt zu und vergisst, was während der Besetzung kam.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seit: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub offen: Vec<Offen>,
}

impl Rueckfragen {
    pub fn ist_leer(&self) -> bool {
        self.bis.is_none() && self.seit.is_none() && self.offen.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn blatt() -> Faktenblatt {
        Faktenblatt {
            stelle: "UHS Festplatz".into(),
            fakten: vec![
                Fakt::neu(FaktThema::Patienten, "5 Patienten in der UHS"),
                Fakt::neu(FaktThema::Plaetze, "2 von 8 Plätzen frei"),
                Fakt::neu(FaktThema::Transport, "kein Transport offen"),
            ],
        }
    }

    #[test]
    fn themen_nach_wortanfang_und_kuerzel() {
        assert_eq!(
            themen("Wie viele Patienten, wie viele Plätze frei?"),
            vec![FaktThema::Patienten, FaktThema::Plaetze]
        );
        assert_eq!(themen("Anzahl SK2?"), vec![FaktThema::Patienten]);
        // „sk“ nur als ganzes Wort: „Skizze“ ist kein Thema.
        assert_eq!(themen("Skizze schicken"), vec![]);
        assert_eq!(
            themen("Wann kommt der RTW?"),
            vec![FaktThema::Transport, FaktThema::Nachforderungen]
        );
        assert_eq!(
            themen("Melden Sie Stärke und Auftrag"),
            vec![FaktThema::Auftrag, FaktThema::Staerke]
        );
        // Die ganze Lage: leer; ein Thema daneben gilt.
        assert_eq!(themen("Sachstand?"), vec![]);
        assert_eq!(
            themen("Wie viele Behandlungsplätze sind frei?"),
            vec![FaktThema::Plaetze]
        );
        assert_eq!(themen("Lage Patienten?"), vec![FaktThema::Patienten]);
        assert_eq!(themen("Hallo?"), vec![]);
    }

    #[test]
    fn antwort_nennt_die_gefragten_themen_sonst_alles() {
        let b = blatt();
        assert_eq!(
            antwort(&b, 12, "Wie viele Plätze frei?"),
            "UHS Festplatz: Zu Ihrer Anfrage Nr. 12: 2 von 8 Plätzen frei."
        );
        assert_eq!(
            antwort(&b, 3, "Wie sieht es aus?"),
            "UHS Festplatz: Zu Ihrer Anfrage Nr. 3: 5 Patienten in der UHS. 2 von 8 Plätzen \
             frei. kein Transport offen."
        );
        // Gefragt nach etwas, das die Stelle nicht führt: alles.
        assert_eq!(antwort(&b, 4, "Stärke?"), antwort(&b, 4, "?"));
        let leer = Faktenblatt {
            stelle: "Leitstelle".into(),
            fakten: vec![],
        };
        assert_eq!(
            antwort(&leer, 5, "?"),
            "Leitstelle: Zu Ihrer Anfrage Nr. 5: Derzeit keine Angaben möglich."
        );
        assert!(ist_antwort(&antwort(&b, 12, "?")));
        assert!(!ist_antwort("UHS 1: Lage ruhig."));
    }

    #[test]
    fn offene_frage_antwortet_wie_antwort() {
        let b = blatt();
        for frage in ["Plätze?", "Lage?", "Stärke?", "Patienten und Transport?"] {
            let o = Offen::neu(1, 7, 0, "ELW", "funk", frage);
            assert_eq!(o.antwort(&b), antwort(&b, 7, frage), "{frage}");
        }
    }

    #[test]
    fn rueckfrage_braucht_anfrage_oder_fragezeichen() {
        assert!(ist_rueckfrage("anfrage", "Patientenzahl melden"));
        assert!(ist_rueckfrage("sonstige", "Wie viele Patienten?"));
        assert!(!ist_rueckfrage("sonstige", "RTW ist unterwegs."));
    }

    #[test]
    fn empfaenger_ohne_gross_klein_und_leerzeichen() {
        assert!(empfaenger_passt("uhs1", &["UHS 1", "UHS Festplatz"]));
        assert!(empfaenger_passt(
            " UHS Festplatz ",
            &["UHS 1", "UHS Festplatz"]
        ));
        assert!(!empfaenger_passt("UHS 2", &["UHS 1", "UHS Festplatz"]));
        assert!(!empfaenger_passt(" ", &["", "UHS 1"]));
    }

    #[test]
    fn abstand_fest_und_in_der_spanne() {
        for id in 1..200 {
            let a = abstand_ms(7, "UHS 1", id);
            assert!((30_000..=90_000).contains(&a), "{a}");
            assert_eq!(a, abstand_ms(7, "UHS 1", id));
        }
        assert_ne!(
            (1..20)
                .map(|i| abstand_ms(7, "UHS 1", i))
                .collect::<Vec<_>>(),
            (1..20)
                .map(|i| abstand_ms(8, "UHS 1", i))
                .collect::<Vec<_>>()
        );
    }
}
