//! Ablaufmodell einer gespielten Einheit (LLH-2720, Trainingsmodus 6/11): Sie arbeitet wie die
//! Besatzung mit dem Gerät der Einheit (Ansicht `einheit`, LLH-1579), nur über dessen Routen.
//!
//! - **Sicht:** Statuskatalog einmal, die eigene Einheit jede Minute, die offenen Aufträge an sie
//!   alle 30 s. Alles über ihre Leserouten, als `GET` am Ende eines Schritts; was die Antworten
//!   zeigen, wirkt ab dem nächsten Schritt.
//! - **Aufträge:** jeden neuen quittieren (20–90 s, „sofort“ 10–30 s); einer nach dem anderen in
//!   Reihenfolge des Erteilens bearbeiten (Status 3), nach einem Viertel der Dauer am Einsatzort
//!   (Status 4), nach der Dauer als vollzogen melden (Status 1). Ablehnen kann das Gerät nicht.
//!   Fällt ein Auftrag aus der Liste der offenen (aufgehoben, von den Übenden vollzogen), hört die
//!   Einheit damit auf.
//! - **Lagemeldung auf Anfrage:** Fragt ein Auftrag nach der Lage ([`ist_anfrage`]), schickt die
//!   Einheit nach 1–3 min eine Lagemeldung und meldet den Auftrag mit „Lage gemeldet“ vollzogen.
//! - **Rückmeldung:** im Abstand `rueckmeldung_min` (±20 %); mit Anteil `ueberfaellig` erst nach
//!   dem 1,5- bis 2-fachen, damit „Rückmeldung überfällig“ geübt wird.
//! - **Status** nur, wo das Gerät ihn setzen darf: Mit Fahrzeugen folgt er den Fahrzeugen (422),
//!   dann setzt die Einheit keinen. Gewählt über den FMS-Anker 1, 3 und 4 des Katalogs.
//!
//! Reine Funktion aus Zustand, Zufall und Übungszeit ([`super::modell::Ablaufmodell`]): kein
//! `sqlx`, keine Uhr, kein anderer Zufall (ADR-0205).

use axum::http::{Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::modell::{Ablaufmodell, Ergebnis, Handlung, Schritt, Stelle};
use super::rueckfrage::{self, Fakt, FaktThema, Faktenblatt};
use super::text;
use super::wortlaut::Formuliert;
use super::zufall::Zufall;
use super::SCHRITT_MS;

/// Textbausteine der Einheit (Anlass, Vorlage), dazu die allgemeinen aus [`text::BAUSTEINE`]
/// (`eingetroffen`, `einsatzbereit`).
pub const BAUSTEINE: &[(&str, &str)] = &[
    (
        "einheit_rueckmeldung_bereit",
        "{stelle}: Einsatzbereit, keine besonderen Vorkommnisse.",
    ),
    (
        "einheit_rueckmeldung_auftrag",
        "{stelle}: Arbeiten an Auftrag {auftrag}, keine besonderen Vorkommnisse.",
    ),
    ("einheit_lagemeldung", "{stelle}: {lage}."),
    ("einheit_lage_gemeldet", "{stelle}: Lage gemeldet."),
];

/// Wörter, an denen ein Auftrag als Frage nach der Lage gilt (ganze Wörter, ohne Groß- und
/// Kleinschreibung). Bewusst ohne „melden“: „Melden Sie sich im Bereitstellungsraum“ ist Arbeit.
const ANFRAGE_WOERTER: &[&str] = &[
    "lage",
    "lagemeldung",
    "lagebericht",
    "lagestand",
    "rückmeldung",
    "rueckmeldung",
    "sachstand",
    "stand",
];

/// So viele Aufträge hält die Schlange, so viele erledigte merkt sich die Einheit.
const SCHLANGE_MAX: usize = 20;
const ERLEDIGT_MAX: usize = 50;

/// Lesetakt in Schritten (10 s): Aufträge alle 30 s, die eigene Einheit jede Minute.
const AUFTRAEGE_ALLE: i64 = 3;
const EINHEIT_ALLE: i64 = 6;

const MINUTE_MS: i64 = 60_000;
const SEKUNDE_MS: i64 = 1_000;

/// Ob der Auftragstext nach der Lage fragt: eines der [`ANFRAGE_WOERTER`], oder „melden“ mit
/// einem Thema des Faktenblatts („Melden Sie Stärke und Auftrag“, LLH-2722).
pub fn ist_anfrage(text: &str) -> bool {
    let mut melden = false;
    for w in rueckfrage::woerter(text) {
        if ANFRAGE_WOERTER.contains(&w.as_str()) {
            return true;
        }
        melden |= matches!(w.as_str(), "melden" | "melde" | "meldet" | "mitteilen");
    }
    melden && !rueckfrage::themen(text).is_empty()
}

/// Die Werte der Rolle aus dem Drehbuch (`cast[].model`), mit Vorgaben.
#[derive(Debug, Clone, PartialEq)]
pub struct Werte {
    pub rueckmeldung_min: i64,
    /// Anteil verspäteter Rückmeldungen in Prozent.
    pub ueberfaellig_prozent: u8,
    pub auftrag_min: (i64, i64),
    pub anfahrt_min: Option<i64>,
}

impl Werte {
    pub fn aus(parameter: &Map<String, Value>) -> Self {
        let ganz = |k: &str| parameter.get(k).and_then(Value::as_f64);
        let rueckmeldung_min = ganz("rueckmeldung_min")
            .map(|v| v.round() as i64)
            .filter(|v| (1..=24 * 60).contains(v))
            .unwrap_or(45);
        let ueberfaellig_prozent = ganz("ueberfaellig")
            .filter(|v| (0.0..=1.0).contains(v))
            .map(|v| (v * 100.0).round() as u8)
            .unwrap_or(20);
        let auftrag_min = parameter
            .get("auftrag_min")
            .and_then(Value::as_array)
            .and_then(|a| Some((a.first()?.as_f64()?, a.get(1)?.as_f64()?)))
            .map(|(a, b)| (a.round() as i64, b.round() as i64))
            .filter(|(a, b)| *a >= 1 && *b >= 1 && *a <= 24 * 60 && *b <= 24 * 60)
            .map(|(a, b)| (a.min(b), a.max(b)))
            .unwrap_or((10, 30));
        let anfahrt_min = ganz("anfahrt_min")
            .map(|v| v.round() as i64)
            .filter(|v| (1..=24 * 60).contains(v));
        Self {
            rueckmeldung_min,
            ueberfaellig_prozent,
            auftrag_min,
            anfahrt_min,
        }
    }
}

/// Wo ein Auftrag in der Schlange steht.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Phase {
    /// Noch nicht quittiert; um `ab_ms` quittiert die Einheit.
    Quittieren,
    /// Quittiert, wartet, bis die Einheit frei ist.
    Wartet,
    /// Frage nach der Lage, quittiert: um `ab_ms` geht die Lagemeldung, auch während die
    /// Einheit an einem anderen Auftrag arbeitet.
    Lage,
    /// In Bearbeitung, auf Anfahrt; um `ab_ms` am Einsatzort.
    Anfahrt,
    /// Am Einsatzort; um `ende_ms` erledigt.
    Vorort,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Auftrag {
    id: i64,
    /// Die eigene Empfängerzeile (zum Quittieren).
    empf: i64,
    /// Laufende Nummer für den Wortlaut, sonst die Kennung.
    nr: i64,
    anfrage: bool,
    /// Bei einer Frage nach der Lage die gefragten Themen (LLH-2722), leer = alles.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    themen: Vec<FaktThema>,
    phase: Phase,
    ab_ms: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    ende_ms: Option<i64>,
}

/// Ein Auftrag, den die Sicht neu gezeigt hat; die Zeiten würfelt der nächste Schritt.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Neu {
    id: i64,
    empf: i64,
    nr: i64,
    anfrage: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    themen: Vec<FaktThema>,
    sofort: bool,
    quittiert: bool,
    in_arbeit: bool,
}

/// Status-Kennungen des Katalogs nach FMS-Anker.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Katalog {
    frei: Option<i64>,
    anfahrt: Option<i64>,
    vorort: Option<i64>,
}

/// Der Zustand in `uebung_rolle.lauf.modell`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Zustand {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    katalog: Option<Katalog>,
    /// Ob das Gerät den Status setzen darf (keine Fahrzeuge); `None` bis die Einheit gelesen ist.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    hand: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    status_id: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    status_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    staerke: Option<String>,
    /// Der Status, den die Einheit zuletzt selbst gesetzt hat.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    gesetzt: Option<i64>,
    #[serde(default)]
    schlange: Vec<Auftrag>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    neu: Vec<Neu>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    erledigt: Vec<i64>,
    /// Nach einem weggefallenen Auftrag, den sie bearbeitet hat: wieder frei melden (Status 1).
    #[serde(default)]
    frei_melden: bool,
    /// Übungszeit der nächsten Rückmeldung.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rueckmeldung_ms: Option<i64>,
    /// Anfahrt zu Beginn (`anfahrt_min`): 0 nicht begonnen, 1 auf Anfahrt, 2 eingetroffen.
    #[serde(default)]
    anfahrt: u8,
}

impl Zustand {
    fn laden(v: &Value) -> Self {
        serde_json::from_value(v.clone()).unwrap_or_default()
    }

    fn speichern(&self, v: &mut Value) {
        *v = serde_json::to_value(self).unwrap_or(Value::Null);
    }

    fn als_erledigt(&mut self, id: i64) {
        self.schlange.retain(|a| a.id != id);
        self.neu.retain(|n| n.id != id);
        if !self.erledigt.contains(&id) {
            if self.erledigt.len() >= ERLEDIGT_MAX {
                self.erledigt.remove(0);
            }
            self.erledigt.push(id);
        }
    }

    /// Der Auftrag, an dem die Einheit gerade arbeitet (Anfahrt, Vorort).
    fn laufender(&self) -> Option<&Auftrag> {
        self.schlange
            .iter()
            .find(|a| matches!(a.phase, Phase::Anfahrt | Phase::Vorort))
    }

    fn absender(&self, stelle: &Stelle) -> String {
        self.name.clone().unwrap_or_else(|| stelle.rolle.clone())
    }
}

/// Die gespielte Einheit.
pub struct Einheit;

fn pfad(stelle: &Stelle, rest: &str) -> String {
    format!("/api/incidents/{}{rest}", stelle.einsatz_id)
}

fn formuliere(anlass: &str, werte: &[(&str, &str)]) -> String {
    text::formuliere(anlass, werte).unwrap_or_default()
}

/// Ein Zufallsanteil einer Dauer: `basis` mal `von..=bis` Prozent.
fn anteil(zufall: &mut Zufall, basis_ms: i64, von: i64, bis: i64) -> i64 {
    basis_ms * zufall.zwischen(von, bis) / 100
}

fn meldung(stelle: &Stelle, z: &Zustand, art: &str, inhalt: String, jetzt: &str) -> Value {
    json!({
        "absender": z.absender(stelle),
        "empfaenger": "Einsatzleitung",
        "meldeweg": "sonstige",
        "meldungsart": art,
        "prioritaet": "normal",
        "inhalt": inhalt,
        "ereigniszeit": jetzt,
    })
}

/// Eine Meldung der Einheit mit dem Wortlaut, den das Sprachmodell formulieren darf (LLH-2723).
fn melden(
    stelle: &Stelle,
    z: &Zustand,
    art: &str,
    inhalt: Formuliert,
    jetzt: &str,
    anlass: &str,
) -> Handlung {
    Handlung::senden(
        Method::POST,
        pfad(stelle, "/reports"),
        meldung(stelle, z, art, inhalt.text, jetzt),
        anlass,
    )
    .mit_wortlaut(inhalt.wortlaut)
}

impl Einheit {
    /// Status setzen, wenn das Gerät darf, der Katalog den Anker kennt und die Einheit ihn nicht
    /// schon trägt.
    fn status(
        &self,
        stelle: &Stelle,
        z: &Zustand,
        waehle: fn(&Katalog) -> Option<i64>,
        anlass: &str,
    ) -> Option<Handlung> {
        let eid = stelle.einheit_id?;
        if z.hand != Some(true) {
            return None;
        }
        let ziel = waehle(z.katalog.as_ref()?)?;
        if z.status_id == Some(ziel) {
            return None;
        }
        Some(Handlung::senden(
            Method::PUT,
            pfad(stelle, &format!("/units/{eid}/status")),
            json!({ "status_id": ziel }),
            anlass,
        ))
    }

    /// Neue Aufträge einreihen: Zeiten würfeln, schon Erledigtes überspringen.
    fn einreihen(&self, z: &mut Zustand, zufall: &mut Zufall, ms: i64) {
        for n in std::mem::take(&mut z.neu) {
            if z.schlange.len() >= SCHLANGE_MAX {
                break;
            }
            let (phase, ab_ms) = if n.anfrage && n.quittiert {
                (Phase::Lage, ms + zufall.zwischen(60, 180) * SEKUNDE_MS)
            } else if n.quittiert || n.in_arbeit {
                (Phase::Wartet, ms)
            } else if n.sofort {
                (Phase::Quittieren, ms + zufall.zwischen(10, 30) * SEKUNDE_MS)
            } else {
                (Phase::Quittieren, ms + zufall.zwischen(20, 90) * SEKUNDE_MS)
            };
            z.schlange.push(Auftrag {
                id: n.id,
                empf: n.empf,
                nr: n.nr,
                anfrage: n.anfrage,
                themen: n.themen,
                phase,
                ab_ms,
                ende_ms: None,
            });
        }
    }

    /// Die Handlungen an den Aufträgen in diesem Schritt.
    fn auftraege(
        &self,
        stelle: &Stelle,
        werte: &Werte,
        z: &mut Zustand,
        zufall: &mut Zufall,
        schritt: &Schritt,
        h: &mut Vec<Handlung>,
    ) {
        let ms = schritt.uebungszeit_ms;
        let name = z.absender(stelle);
        // Quittieren: jeder zu seiner Zeit, auch wenn die Einheit noch anderes zu tun hat.
        for a in z.schlange.iter_mut() {
            if a.phase == Phase::Quittieren && a.ab_ms <= ms {
                h.push(Handlung::senden(
                    Method::POST,
                    pfad(
                        stelle,
                        &format!("/tasks/{}/recipients/{}/acknowledge", a.id, a.empf),
                    ),
                    json!({}),
                    "auftrag_quittiert",
                ));
                if a.anfrage {
                    a.phase = Phase::Lage;
                    a.ab_ms = ms + zufall.zwischen(60, 180) * SEKUNDE_MS;
                } else {
                    a.phase = Phase::Wartet;
                    a.ab_ms = ms + zufall.zwischen(0, 30) * SEKUNDE_MS;
                }
            }
        }

        // Fragen nach der Lage: jede zu ihrer Zeit, neben der laufenden Arbeit.
        let faellig: Vec<Auftrag> = z
            .schlange
            .iter()
            .filter(|a| a.phase == Phase::Lage && a.ab_ms <= ms)
            .cloned()
            .collect();
        for a in faellig {
            let inhalt = text::formuliert(
                "einheit_lagemeldung",
                &[("stelle", &name), ("lage", &lage_zu(z, &a.themen))],
            );
            h.push(melden(
                stelle,
                z,
                "lagemeldung",
                inhalt,
                &schritt.jetzt,
                "lagemeldung",
            ));
            h.push(vollzug(
                stelle,
                a.id,
                formuliere("einheit_lage_gemeldet", &[("stelle", &name)]),
                "anfrage_vollzogen",
            ));
            z.als_erledigt(a.id);
            z.rueckmeldung_ms = Some(naechste_rueckmeldung(werte, zufall, ms));
        }

        // Der laufende Auftrag schreitet fort.
        if let Some(i) = z
            .schlange
            .iter()
            .position(|a| matches!(a.phase, Phase::Anfahrt | Phase::Vorort))
        {
            let a = z.schlange[i].clone();
            match a.phase {
                Phase::Anfahrt if a.ab_ms <= ms => {
                    h.extend(self.status(stelle, z, |k| k.vorort, "status_vorort"));
                    z.schlange[i].phase = Phase::Vorort;
                }
                Phase::Vorort if a.ende_ms.is_some_and(|e| e <= ms) => {
                    h.push(vollzug(
                        stelle,
                        a.id,
                        formuliere("einsatzbereit", &[("stelle", &name)]),
                        "auftrag_vollzogen",
                    ));
                    z.als_erledigt(a.id);
                    h.extend(self.status(stelle, z, |k| k.frei, "status_frei"));
                }
                _ => {}
            }
            return;
        }

        // Frei: der älteste wartende Auftrag beginnt.
        let Some(i) = z
            .schlange
            .iter()
            .position(|a| a.phase == Phase::Wartet && a.ab_ms <= ms)
        else {
            if std::mem::take(&mut z.frei_melden) {
                h.extend(self.status(stelle, z, |k| k.frei, "status_frei"));
            }
            return;
        };
        z.frei_melden = false;
        let (von, bis) = werte.auftrag_min;
        let dauer = zufall.zwischen(von, bis) * MINUTE_MS;
        let a = &mut z.schlange[i];
        a.phase = Phase::Anfahrt;
        a.ab_ms = ms + (dauer / 4).max(2 * MINUTE_MS).min(dauer);
        a.ende_ms = Some(ms + dauer);
        let id = a.id;
        h.push(Handlung::senden(
            Method::POST,
            pfad(stelle, &format!("/tasks/{id}/execution")),
            json!({ "status": "in_arbeit" }),
            "auftrag_in_arbeit",
        ));
        h.extend(self.status(stelle, z, |k| k.anfahrt, "status_anfahrt"));
    }
}

fn vollzug(stelle: &Stelle, id: i64, text: String, anlass: &str) -> Handlung {
    Handlung::senden(
        Method::POST,
        pfad(stelle, &format!("/tasks/{id}/execution")),
        json!({ "status": "vollzogen", "vollzugsmeldung": text }),
        anlass,
    )
}

/// Übungszeit der nächsten Rückmeldung ab `ms`: der Abstand ±20 %, mit dem Anteil
/// `ueberfaellig` das 1,5- bis 2-fache.
fn naechste_rueckmeldung(werte: &Werte, zufall: &mut Zufall, ms: i64) -> i64 {
    let abstand = werte.rueckmeldung_min * MINUTE_MS;
    let spaet = zufall.chance(werte.ueberfaellig_prozent);
    let dauer = if spaet {
        anteil(zufall, abstand, 150, 200)
    } else {
        anteil(zufall, abstand, 80, 120)
    };
    ms + dauer.max(SCHRITT_MS)
}

/// Das Faktenblatt der Einheit (LLH-2722): Status, Auftrag, Stärke.
fn fakten(z: &Zustand) -> Vec<Fakt> {
    let mut fakten = Vec::new();
    if let Some(s) = &z.status_label {
        fakten.push(Fakt::neu(FaktThema::Status, format!("Status {s}")));
    }
    let wartend = z
        .schlange
        .iter()
        .filter(|a| matches!(a.phase, Phase::Quittieren | Phase::Wartet))
        .count();
    let mut auftrag = match z.laufender() {
        Some(a) if a.phase == Phase::Anfahrt => format!("auf Anfahrt zu Auftrag {}", a.nr),
        Some(a) => format!("arbeiten an Auftrag {}", a.nr),
        None => "keine besonderen Vorkommnisse".into(),
    };
    if wartend > 0 {
        auftrag.push_str(&format!(
            ", {wartend} weitere{} Auftr{} wartend",
            if wartend == 1 { "r" } else { "" },
            if wartend == 1 { "ag" } else { "äge" }
        ));
    }
    fakten.push(Fakt::neu(FaktThema::Auftrag, auftrag));
    if let Some(s) = &z.staerke {
        fakten.push(Fakt::neu(FaktThema::Staerke, format!("Stärke {s}")));
    }
    fakten
}

/// Die Lage zu den gefragten Themen eines Auftrags, ohne Thema alles.
fn lage_zu(z: &Zustand, themen: &[FaktThema]) -> String {
    let fakten = fakten(z);
    rueckfrage::gefragte(&fakten, themen)
        .into_iter()
        .map(|f| f.text.as_str())
        .collect::<Vec<_>>()
        .join(", ")
}

/// „T+01:30“ für eine Übungszeit.
fn t_plus(ms: i64) -> String {
    let min = ms.max(0) / MINUTE_MS;
    format!("T+{:02}:{:02}", min / 60, min % 60)
}

impl Ablaufmodell for Einheit {
    fn schritt(
        &self,
        stelle: &Stelle,
        zustand: &mut Value,
        zufall: &mut Zufall,
        schritt: Schritt,
    ) -> Vec<Handlung> {
        let mut z = Zustand::laden(zustand);
        let werte = Werte::aus(&stelle.parameter);
        let ms = schritt.uebungszeit_ms;
        let mut h = Vec::new();
        if stelle.einheit_id.is_none() {
            return h;
        }
        let name = z.absender(stelle);

        if z.rueckmeldung_ms.is_none() {
            z.rueckmeldung_ms = Some(naechste_rueckmeldung(&werte, zufall, ms));
        }
        self.einreihen(&mut z, zufall, ms);

        // Anfahrt zu Beginn (`anfahrt_min`): auf Anfahrt, sobald Katalog und Einheit gelesen
        // sind, eingetroffen zur Übungszeit des Werts.
        if let Some(anfahrt) = werte.anfahrt_min {
            if z.anfahrt == 0 && z.hand.is_some() {
                h.extend(self.status(stelle, &z, |k| k.anfahrt, "status_anfahrt"));
                z.anfahrt = 1;
            }
            if z.anfahrt == 1 && ms >= anfahrt * MINUTE_MS {
                h.extend(self.status(stelle, &z, |k| k.vorort, "status_vorort"));
                h.push(melden(
                    stelle,
                    &z,
                    "rueckmeldung",
                    text::formuliert("eingetroffen", &[("stelle", &name)]),
                    &schritt.jetzt,
                    "eingetroffen",
                ));
                z.anfahrt = 2;
                z.rueckmeldung_ms = Some(naechste_rueckmeldung(&werte, zufall, ms));
            }
        }

        self.auftraege(stelle, &werte, &mut z, zufall, &schritt, &mut h);

        if z.rueckmeldung_ms.is_some_and(|r| r <= ms) {
            let inhalt = match z.laufender() {
                Some(a) => text::formuliert(
                    "einheit_rueckmeldung_auftrag",
                    &[("stelle", &name), ("auftrag", &a.nr.to_string())],
                ),
                None => text::formuliert("einheit_rueckmeldung_bereit", &[("stelle", &name)]),
            };
            h.push(melden(
                stelle,
                &z,
                "rueckmeldung",
                inhalt,
                &schritt.jetzt,
                "rueckmeldung",
            ));
            z.rueckmeldung_ms = Some(naechste_rueckmeldung(&werte, zufall, ms));
        }

        // Sicht am Ende: Was die Einheit eben getan hat, steht dann schon in den Antworten.
        if z.katalog.is_none() && schritt.nr % EINHEIT_ALLE == 0 {
            h.push(Handlung::get("/api/vehicle-statuses", "sicht_katalog"));
        }
        if schritt.nr % EINHEIT_ALLE == 0 {
            h.push(Handlung::get(pfad(stelle, "/units"), "sicht_einheit"));
        }
        if schritt.nr % AUFTRAEGE_ALLE == 0 {
            h.push(Handlung::get(
                pfad(stelle, "/tasks?phase=offen"),
                "sicht_auftraege",
            ));
        }
        z.speichern(zustand);
        h
    }

    fn antwort(&self, stelle: &Stelle, zustand: &mut Value, h: &Handlung, e: &Ergebnis) {
        let mut z = Zustand::laden(zustand);
        match h.anlass.as_str() {
            "sicht_katalog" if e.status == StatusCode::OK => {
                z.katalog = Some(katalog_aus(&e.rumpf));
            }
            "sicht_einheit" if e.status == StatusCode::OK => {
                if let Some(eigene) = e.rumpf.as_array().and_then(|l| {
                    l.iter().find(|u| {
                        u["id"].as_i64().is_some() && u["id"].as_i64() == stelle.einheit_id
                    })
                }) {
                    einheit_lesen(&mut z, eigene);
                }
            }
            "sicht_auftraege" if e.status == StatusCode::OK => {
                if let Some(liste) = e.rumpf.as_array() {
                    auftraege_lesen(&mut z, stelle, liste);
                }
            }
            "status_anfahrt" | "status_vorort" | "status_frei" => {
                if e.status.is_success() {
                    einheit_lesen(&mut z, &e.rumpf);
                    z.gesetzt = z.status_id;
                } else if e.status == StatusCode::UNPROCESSABLE_ENTITY {
                    // Inzwischen mit Fahrzeugen: der Status folgt ihnen.
                    z.hand = Some(false);
                }
            }
            "auftrag_quittiert" | "auftrag_in_arbeit" if !e.status.is_success() => {
                // Abgewiesen (aufgehoben, fremd geworden): nicht endlos weiter versuchen.
                if let Some(id) = auftrag_id(&h.pfad) {
                    z.als_erledigt(id);
                }
            }
            _ => {}
        }
        z.speichern(zustand);
    }

    fn faktenblatt(&self, stelle: &Stelle, zustand: &Value, _ms: i64) -> Faktenblatt {
        let z = Zustand::laden(zustand);
        Faktenblatt {
            stelle: z.absender(stelle),
            fakten: if z.name.is_some() {
                fakten(&z)
            } else {
                Vec::new()
            },
        }
    }

    fn lage(&self, _stelle: &Stelle, zustand: &Value) -> Option<String> {
        let z = Zustand::laden(zustand);
        let wartend = z
            .schlange
            .iter()
            .filter(|a| matches!(a.phase, Phase::Quittieren | Phase::Wartet))
            .count();
        let mut text = match z.laufender() {
            Some(a) if a.phase == Phase::Anfahrt => format!("Auftrag {} auf Anfahrt", a.nr),
            Some(a) => format!("Auftrag {} in Arbeit", a.nr),
            None => "bereit".into(),
        };
        if wartend > 0 {
            text.push_str(&format!(" · {wartend} wartet"));
        }
        if let Some(r) = z.rueckmeldung_ms {
            text.push_str(&format!(" · Rückmeldung {}", t_plus(r)));
        }
        Some(text)
    }
}

/// Kennung des Auftrags aus `…/tasks/{id}/…`.
fn auftrag_id(pfad: &str) -> Option<i64> {
    let mut teile = pfad.split('/');
    teile.find(|t| *t == "tasks")?;
    teile.next()?.parse().ok()
}

fn katalog_aus(rumpf: &Value) -> Katalog {
    let mut k = Katalog::default();
    for s in rumpf.as_array().into_iter().flatten() {
        if s["aktiv"].as_bool() == Some(false) {
            continue;
        }
        let (Some(id), Some(anker)) = (s["id"].as_i64(), s["fms_anker"].as_i64()) else {
            continue;
        };
        let platz = match anker {
            1 => &mut k.frei,
            3 => &mut k.anfahrt,
            4 => &mut k.vorort,
            _ => continue,
        };
        platz.get_or_insert(id);
    }
    k
}

/// Die eigene Einheit aus `GET …/units` oder der Antwort eines Statuswechsels.
fn einheit_lesen(z: &mut Zustand, u: &Value) {
    if let Some(name) = u["name"].as_str() {
        z.name = Some(name.to_string());
    }
    z.hand = Some(
        u["fahrzeug_mitglieder"]
            .as_array()
            .is_none_or(|f| f.is_empty()),
    );
    let status = &u["status"]["status"];
    z.status_id = status["status_id"].as_i64();
    z.status_label = status["label"].as_str().map(str::to_string);
    let ist = &u["ist"];
    if let (Some(f), Some(uf), Some(m)) = (
        ist["fuehrer"].as_i64(),
        ist["unterfuehrer"].as_i64(),
        ist["mannschaft"].as_i64(),
    ) {
        z.staerke = (f + uf + m > 0).then(|| format!("{f}/{uf}/{m}/{}", f + uf + m));
    }
}

/// Die offenen Aufträge aus `GET …/tasks?phase=offen`: neue einreihen, weggefallene beenden.
fn auftraege_lesen(z: &mut Zustand, stelle: &Stelle, liste: &[Value]) {
    let offen: Vec<i64> = liste.iter().filter_map(|a| a["id"].as_i64()).collect();
    // Weggefallen (aufgehoben, von den Übenden vollzogen): aufhören; war die Einheit dran,
    // meldet sie sich wieder frei.
    let weg: Vec<i64> = z
        .schlange
        .iter()
        .map(|a| a.id)
        .chain(z.neu.iter().map(|n| n.id))
        .filter(|id| !offen.contains(id))
        .collect();
    for id in weg {
        if z.gesetzt.is_some() && z.laufender().is_some_and(|a| a.id == id) {
            z.frei_melden = true;
        }
        z.als_erledigt(id);
    }
    // Neu: in Reihenfolge des Erteilens, nur mit eigener Empfängerzeile.
    let mut neue: Vec<(String, i64, Neu)> = liste
        .iter()
        .filter_map(|a| {
            let id = a["id"].as_i64()?;
            if z.erledigt.contains(&id)
                || z.schlange.iter().any(|s| s.id == id)
                || z.neu.iter().any(|n| n.id == id)
            {
                return None;
            }
            if a["bearbeitungsstatus"].as_str() == Some("aufgehoben") {
                return None;
            }
            let zeile = a["empfaenger"]
                .as_array()?
                .iter()
                .find(|e| e["einheit_id"].as_i64() == stelle.einheit_id)?;
            let text = [a["auftrag_text"].as_str(), a["absicht"].as_str()]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join(" ");
            Some((
                a["erteilt_at"].as_str().unwrap_or_default().to_string(),
                id,
                Neu {
                    id,
                    empf: zeile["id"].as_i64()?,
                    nr: a["lfd_nr"].as_i64().unwrap_or(id),
                    anfrage: ist_anfrage(&text),
                    themen: if ist_anfrage(&text) {
                        rueckfrage::themen(&text)
                    } else {
                        Vec::new()
                    },
                    sofort: a["prioritaet"].as_str() == Some("sofort"),
                    quittiert: !zeile["quittiert_at"].is_null(),
                    in_arbeit: a["vollzug_status"].as_str() == Some("in_arbeit"),
                },
            ))
        })
        .collect();
    neue.sort_by(|a, b| (&a.0, a.1).cmp(&(&b.0, b.1)));
    z.neu.extend(neue.into_iter().map(|(_, _, n)| n));
}

#[cfg(test)]
mod tests;
