//! Ablaufmodell der gespielten Unfallhilfsstelle (LLH-2719, Trainingsmodus 5/11, Entwurf
//! `/mnt/project-files/LLH-2719/entwurf.md`): „als wäre der BHP besetzt“.
//!
//! Die Stelle arbeitet als UHS-Laptop ihrer UHS ([`super::akteur`]): Sie baut auf (Plätze, Meldung
//! „einsatzbereit“), nimmt Patienten nach Rate und Sichtungsmix auf, sichtet, legt sie auf Plätze,
//! behandelt, entlässt oder meldet Transportbedarf und übergibt erst, wenn das Rettungsmittel am
//! Patienten eingetroffen ist. Bleibt es aus, laufen die Plätze voll, die Meldungen werden
//! dringlicher und ein wartender Patient SK II verschlechtert sich.
//!
//! **Sicht:** Am Ende jedes Schritts liest sie `GET …/uhs/{uid}` und `GET …/persons`, wie ein
//! Laptop. Der nächste Schritt entscheidet daraus, also auch über Patienten, die die
//! Einsatzleitung ihr zuweist, und über das, was Menschen an ihr erfasst haben. Rettungsmittel
//! fordert sie nie selbst an: Den Stand liest sie an `rettungsmittel` ihrer Patienten.
//!
//! Rein wie jedes Modell: nur Zustand, Zufall und Übungszeit, keine Uhr, keine Datenbank.

use axum::http::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::modell::{Ablaufmodell, Ergebnis, Handlung, Schritt, Stelle};
use super::namen;
use super::rueckfrage::{Fakt, FaktThema, Faktenblatt};
use super::text;
use super::wortlaut::Formuliert;
use super::zufall::Zufall;

/// Textbausteine der gespielten UHS. `text::baustein` findet sie neben den allgemeinen.
pub const BAUSTEINE: &[(&str, &str)] = &[
    (
        "uhs_einsatzbereit",
        "{stelle}: Aufbau abgeschlossen, einsatzbereit mit {plaetze} Plätzen.",
    ),
    (
        "uhs_in_betrieb_nehmen",
        "{stelle}: Einsatzbereit mit {plaetze} Plätzen, bitte UHS in Betrieb nehmen.",
    ),
    (
        "uhs_transport",
        "{stelle}: Benötigen Transport für {patient}, {sk}, {prioritaet}, {art}.",
    ),
    (
        "uhs_transport_offen",
        "{stelle}: Transport für {patient} weiter offen, seit {minuten} min, {sk}.",
    ),
    (
        "uhs_voll",
        "{stelle}: Alle {plaetze} Plätze belegt, {wartend} wartend.",
    ),
    ("uhs_ein_platz", "{stelle}: Nur noch 1 Platz frei."),
    (
        "uhs_keine_aufnahme",
        "{stelle}: UHS voll, keine weitere Aufnahme möglich.",
    ),
    (
        "uhs_lage",
        "{stelle}: {belegt} von {plaetze} Plätzen belegt, {wartend} wartend, {transport}, {versorgt} versorgt.",
    ),
];

const MIN: i64 = 60_000;

/// Höchstens so viele Patienten verfolgt die Stelle; darüber nimmt sie niemanden mehr auf. Hält
/// den Lauf unter der Grenze des Rahmens.
pub const PATIENTEN_MAX: usize = 30;

/// So viele Personen und Posten hält die Sicht höchstens.
const SICHT_PERSONEN_MAX: usize = PATIENTEN_MAX + 2;
const SICHT_POSTEN_MAX: usize = 12;

/// Abstand der Erinnerungen (Transport offen, Inbetriebnahme, Plätze voll).
const ERINNERUNG_MS: i64 = 15 * MIN;
/// Höchstens so viele Erinnerungen je offenem Transport.
const ERINNERUNGEN_MAX: u8 = 3;
/// Ab dieser Wartezeit verschlechtert sich ein Patient SK II.
const VERSCHLECHTERUNG_MS: i64 = 30 * MIN;
/// Nach einer abgewiesenen Handlung an einem Patienten so lange nichts Neues an ihm.
const PAUSE_NACH_FEHLER_MS: i64 = MIN;

/// Die Werte der Rolle aus dem Drehbuch (`cast[].model`), mit Vorgaben. Unsinniges nimmt die
/// Vorgabe, nichts bricht die Übung ab.
#[derive(Debug, Clone, PartialEq)]
pub struct Werte {
    pub zulauf_je_stunde: f64,
    /// Gewichte SK I, II, III.
    pub sichtung: [u64; 3],
    pub plaetze: i64,
    pub aufbau_ms: i64,
    /// Anteil mit Transport je SK, in Prozent.
    pub transport: [u8; 3],
    /// Behandlungsdauer je SK in Minuten, von–bis.
    pub behandlung_min: [(i64, i64); 3],
    pub material_je_patient: i64,
    /// 0 = keine Lagemeldung.
    pub lagemeldung_ms: i64,
}

impl Default for Werte {
    fn default() -> Self {
        Self {
            zulauf_je_stunde: 8.0,
            sichtung: [5, 20, 75],
            plaetze: 6,
            aufbau_ms: 10 * MIN,
            transport: [100, 70, 10],
            behandlung_min: [(15, 30), (20, 40), (10, 20)],
            material_je_patient: 1,
            lagemeldung_ms: 30 * MIN,
        }
    }
}

const SK_SCHLUESSEL: [&str; 3] = ["sk1", "sk2", "sk3"];

impl Werte {
    pub fn aus(p: &Map<String, Value>) -> Self {
        let v = Self::default();
        let zahl = |k: &str, von: f64, bis: f64| {
            p.get(k)
                .and_then(Value::as_f64)
                .filter(|x| x.is_finite() && (von..=bis).contains(x))
        };
        let je_sk = |k: &str| p.get(k).and_then(Value::as_object);
        let sichtung = je_sk("sichtung")
            .map(|o| {
                SK_SCHLUESSEL.map(|s| {
                    o.get(s)
                        .and_then(Value::as_u64)
                        .filter(|x| *x <= 1000)
                        .unwrap_or(0)
                })
            })
            .filter(|g| g.iter().sum::<u64>() > 0)
            .unwrap_or(v.sichtung);
        let transport = je_sk("transport")
            .map(|o| {
                let mut t = v.transport;
                for (i, s) in SK_SCHLUESSEL.iter().enumerate() {
                    if let Some(x) = o.get(*s).and_then(Value::as_u64).filter(|x| *x <= 100) {
                        t[i] = x as u8;
                    }
                }
                t
            })
            .unwrap_or(v.transport);
        let behandlung_min = je_sk("behandlung_min")
            .map(|o| {
                let mut b = v.behandlung_min;
                for (i, s) in SK_SCHLUESSEL.iter().enumerate() {
                    let spanne = o.get(*s).and_then(Value::as_array).and_then(|a| {
                        let von = a.first()?.as_i64()?;
                        let bis = a.get(1)?.as_i64()?;
                        (1..=600)
                            .contains(&von)
                            .then_some(())
                            .filter(|_| (von..=600).contains(&bis))
                            .map(|_| (von, bis))
                    });
                    if let Some(s) = spanne {
                        b[i] = s;
                    }
                }
                b
            })
            .unwrap_or(v.behandlung_min);
        Self {
            zulauf_je_stunde: zahl("zulauf_je_stunde", 0.0, 120.0).unwrap_or(v.zulauf_je_stunde),
            sichtung,
            plaetze: zahl("plaetze", 0.0, 50.0).map_or(v.plaetze, |x| x as i64),
            aufbau_ms: zahl("aufbau_min", 0.0, 240.0).map_or(v.aufbau_ms, |x| x as i64 * MIN),
            transport,
            behandlung_min,
            material_je_patient: zahl("material_je_patient", 0.0, 10.0)
                .map_or(v.material_je_patient, |x| x as i64),
            lagemeldung_ms: zahl("lagemeldung_min", 0.0, 240.0)
                .map_or(v.lagemeldung_ms, |x| x as i64 * MIN),
        }
    }
}

/// Wo ein verfolgter Patient steht.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum Phase {
    #[serde(rename = "e")]
    /// Im Eingang (Wartebereich), noch ohne Platz.
    Eingang,
    /// Auf einem Platz in Behandlung bis `bis`.
    #[serde(rename = "b")]
    Behandlung,
    /// Fertig behandelt, wartet auf das Rettungsmittel.
    #[serde(rename = "t")]
    Transport,
    /// Rettungsmittel da, Übergabe um `bis`.
    #[serde(rename = "u")]
    Uebergabe,
}

/// Ein Patient, den die Stelle verfolgt. Kurze Namen: Der Lauf hat 16 KiB.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Patient {
    id: i64,
    nr: i64,
    /// Gesichtete Kategorie 1–3, `None` vor der Sichtung.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    sk: Option<u8>,
    /// Kategorie, mit der die Stelle sichten wird.
    #[serde(rename = "k")]
    plan: u8,
    /// Braucht Transport.
    #[serde(rename = "t")]
    tr: bool,
    /// Behandlungsdauer.
    #[serde(rename = "d")]
    dauer: i64,
    /// Ab wann gesichtet wird.
    #[serde(rename = "a")]
    sicht_ab: i64,
    #[serde(rename = "p")]
    ph: Phase,
    /// Seit wann in dieser Phase.
    #[serde(rename = "s")]
    seit: i64,
    #[serde(default, rename = "b", skip_serializing_if = "Option::is_none")]
    bis: Option<i64>,
    /// Transport offen (kein Rettungsmittel angefordert oder abgelehnt) seit.
    #[serde(default, rename = "o", skip_serializing_if = "Option::is_none")]
    offen: Option<i64>,
    #[serde(default, rename = "e", skip_serializing_if = "is_zero")]
    erinnert: u8,
    #[serde(default, rename = "x", skip_serializing_if = "std::ops::Not::not")]
    schlechter: bool,
    /// Nach einer abgewiesenen Handlung: vorher nichts Neues.
    #[serde(default, rename = "w", skip_serializing_if = "Option::is_none")]
    pause: Option<i64>,
}

fn is_zero(n: &u8) -> bool {
    *n == 0
}

/// Ein Patient, den die Stelle gerade aufnimmt; die Antwort liefert Kennung und Nummer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Plan {
    plan: u8,
    tr: bool,
    dauer: i64,
    sicht_ab: i64,
}

/// Was die Stelle beim letzten Lesen sah, in Kurzform.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Sicht {
    #[serde(default)]
    status: String,
    #[serde(default)]
    name: String,
    /// Plätze ohne die stornierten.
    #[serde(default)]
    plaetze: Vec<PlatzSicht>,
    /// Verbrauchsgüter an der UHS.
    #[serde(default)]
    posten: Vec<PostenSicht>,
    /// Personen, die gerade in der UHS stehen.
    #[serde(default)]
    personen: Vec<PersonSicht>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct PlatzSicht {
    id: i64,
    /// Art des Platzes: `b` Behandlung, `t` Transportbereitstellung, `w` Wartebereich.
    a: char,
    /// Verfügbarkeit: `f` frei, `a` Aufbereitung, `x` sonst (defekt, gesperrt, reserviert).
    v: char,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct PostenSicht {
    id: i64,
    bez: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    nr: Option<String>,
    menge: i64,
    aus: i64,
}

impl PostenSicht {
    fn rest(&self) -> i64 {
        (self.menge - self.ausgegeben()).max(0)
    }
    fn ausgegeben(&self) -> i64 {
        self.aus
    }
    /// Wie `istKnapp` und `isAufgebraucht` am Gerät: Rest höchstens ein Fünftel oder nichts.
    fn knapp(&self) -> bool {
        self.menge > 0 && self.rest() * 5 <= self.menge
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct PersonSicht {
    id: i64,
    nr: i64,
    /// Kategorie 1–3; 0 = ungesichtet, 4 = SK IV, 5 = unverletzt, 9 = tot.
    sk: u8,
    #[serde(default, rename = "p", skip_serializing_if = "Option::is_none")]
    platz: Option<i64>,
    /// Transportpriorität gesetzt.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    tp: bool,
    /// Stand des Rettungsmittels: Status, und erst wenn es eingetroffen ist, wer gekommen ist
    /// und die Einsatznummer der Leitstelle. Mehr braucht die Übergabe nicht.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rm: Option<(String, Option<String>, Option<String>)>,
    /// Zielklinik, nur bei eingetroffenem Rettungsmittel.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    ziel: Option<String>,
    /// Eine Zielklinik ist eingetragen. Der Transportstand gilt als Ganzes: Wer ihn neu schickt,
    /// ohne die Zielklinik zu kennen, löscht sie. Dann schickt die Stelle ihn nicht neu.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    zk: bool,
}

/// Der ganze Zustand der Stelle (`uebung_rolle.lauf.modell`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Zustand {
    /// Übungszeit des laufenden Schritts; die Antworten rechnen damit.
    #[serde(default)]
    ms: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    start: Option<i64>,
    /// Die erste Sicht ist ausgewertet.
    #[serde(default)]
    gesehen: bool,
    #[serde(default)]
    plaetze_angelegt: bool,
    #[serde(default)]
    bereit: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    erinnert_betrieb: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    sicht: Option<Sicht>,
    #[serde(default)]
    patienten: Vec<Patient>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    geplant: Vec<Plan>,
    /// Plätze in Aufbereitung: Platz, frei ab.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    aufbereitung: Vec<(i64, i64)>,
    /// Posten, deren Nachschub schon gemeldet ist.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    nachschub: Vec<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    voll_ms: Option<i64>,
    #[serde(default)]
    ein_platz: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    keine_aufnahme_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    lage_ms: Option<i64>,
    #[serde(default)]
    aufgenommen: i64,
    #[serde(default)]
    versorgt: i64,
}

impl Zustand {
    fn laden(v: &Value) -> Self {
        serde_json::from_value(v.clone()).unwrap_or_default()
    }
    fn speichern(&self, v: &mut Value) {
        *v = serde_json::to_value(self).unwrap_or(Value::Null);
    }
}

/// Zustand je Kategorie: kurzer Freitext wie am Gerät („Zustand / Verdacht“), erfunden.
const ZUSTAENDE: [&[&str]; 3] = [
    &[
        "Atemnot",
        "Bewusstseinstrübung",
        "Starke Blutung Bein",
        "Brustschmerz",
    ],
    &[
        "Verdacht Unterarmfraktur",
        "Kreislaufkollaps",
        "Kopfplatzwunde",
        "Allergische Reaktion",
        "Sturz aus Höhe, Rückenschmerz",
    ],
    &[
        "Schnittwunde Hand",
        "Kreislaufschwäche",
        "Insektenstich",
        "Fußverletzung",
        "Übelkeit",
        "Sonnenstich",
        "Prellung Knie",
    ],
];

fn sk_text(sk: u8) -> &'static str {
    match sk {
        1 => "SK I",
        2 => "SK II",
        _ => "SK III",
    }
}

fn sk_wire(sk: u8) -> &'static str {
    match sk {
        1 => "sk1",
        2 => "sk2",
        _ => "sk3",
    }
}

fn prioritaet(sk: u8) -> &'static str {
    match sk {
        1 => "sofort",
        2 => "dringlich",
        _ => "normal",
    }
}

fn transportart(sk: u8) -> &'static str {
    if sk <= 2 {
        "liegend"
    } else {
        "sitzend"
    }
}

/// „UHS Festplatz“ aus der Bezeichnung, wie „Nachschub melden“ am Gerät (`stelleImText`).
fn stelle_im_text(bezeichnung: &str, rolle: &str) -> String {
    let name = bezeichnung.trim();
    let name = if name.is_empty() { rolle.trim() } else { name };
    if name.to_lowercase().starts_with("uhs ") {
        name.to_string()
    } else {
        format!("UHS {name}")
    }
}

fn registrier(nr: i64) -> String {
    format!("R-{nr:03}")
}

/// Die gespielte UHS.
pub struct Uhs;

/// Was ein Schritt an Meldungen schickt (Art, Priorität, Bestätigungspflicht).
struct Meldung {
    art: &'static str,
    prioritaet: &'static str,
    pflicht: bool,
    inhalt: Formuliert,
    anlass: &'static str,
}

impl Uhs {
    fn meldung(e: i64, absender: &str, m: Meldung, jetzt: &str) -> Handlung {
        let mut rumpf = json!({
            "absender": absender,
            "empfaenger": "Einsatzleitung",
            "meldeweg": "sonstige",
            "meldungsart": m.art,
            "prioritaet": m.prioritaet,
            "inhalt": m.inhalt.text,
            "ereigniszeit": jetzt,
        });
        if m.pflicht {
            rumpf["bestaetigung_pflicht"] = json!(true);
        }
        Handlung::senden(
            Method::POST,
            format!("/api/incidents/{e}/reports"),
            rumpf,
            m.anlass,
        )
        .mit_wortlaut(m.inhalt.wortlaut)
    }
}

/// Der Baustein mit dem Wortlaut, den das Sprachmodell formulieren darf (LLH-2723).
fn baustein(anlass: &str, werte: &[(&str, &str)]) -> Formuliert {
    text::formuliert(anlass, werte)
}

impl Ablaufmodell for Uhs {
    fn schritt(
        &self,
        stelle: &Stelle,
        zustand: &mut Value,
        zufall: &mut Zufall,
        schritt: Schritt,
    ) -> Vec<Handlung> {
        let Some(uid) = stelle.uhs_id else {
            return Vec::new();
        };
        let e = stelle.einsatz_id;
        let ms = schritt.uebungszeit_ms;
        let jetzt = schritt.jetzt.as_str();
        let w = Werte::aus(&stelle.parameter);
        let mut z = Zustand::laden(zustand);
        z.ms = ms;
        let start = *z.start.get_or_insert(ms);
        let mut h = Vec::new();

        if let Some(sicht) = z.sicht.clone() {
            let stelle_text = stelle_im_text(&sicht.name, &stelle.rolle);
            let absender = stelle_text.clone();
            let mut meldungen: Vec<Meldung> = Vec::new();
            abgleichen(&mut z, &sicht, &w, zufall, ms);

            let behandlung: Vec<&PlatzSicht> =
                sicht.plaetze.iter().filter(|p| p.a == 'b').collect();
            let aktiv = sicht.status == "aktiv";
            let erste = !z.gesehen;
            z.gesehen = true;

            // Aufbau: Plätze anlegen, „einsatzbereit“ melden, an die Inbetriebnahme erinnern.
            if !z.bereit {
                if aktiv && !behandlung.is_empty() && erste {
                    // Die Übung beginnt an einer laufenden UHS: kein Aufbau.
                    z.bereit = true;
                } else {
                    if behandlung.is_empty() && !z.plaetze_angelegt && w.plaetze > 0 {
                        z.plaetze_angelegt = true;
                        h.push(Handlung::senden(
                            Method::POST,
                            format!("/api/incidents/{e}/uhs/{uid}/seats/bulk"),
                            json!({ "typ": "behandlungsplatz", "menge": w.plaetze }),
                            "uhs_plaetze_anlegen",
                        ));
                    }
                    if ms >= start + w.aufbau_ms && !behandlung.is_empty() {
                        z.bereit = true;
                        let anlass = if aktiv {
                            "uhs_einsatzbereit"
                        } else {
                            z.erinnert_betrieb = Some(ms);
                            "uhs_in_betrieb_nehmen"
                        };
                        let plaetze = behandlung.len().to_string();
                        meldungen.push(Meldung {
                            art: "lagemeldung",
                            prioritaet: "normal",
                            pflicht: false,
                            inhalt: baustein(
                                anlass,
                                &[("stelle", &stelle_text), ("plaetze", &plaetze)],
                            ),
                            anlass,
                        });
                    }
                }
            } else if sicht.status == "geplant"
                && z.erinnert_betrieb.is_some_and(|t| ms >= t + ERINNERUNG_MS)
            {
                z.erinnert_betrieb = Some(ms);
                let plaetze = behandlung.len().to_string();
                meldungen.push(Meldung {
                    art: "anfrage",
                    prioritaet: "dringend",
                    pflicht: false,
                    inhalt: baustein(
                        "uhs_in_betrieb_nehmen",
                        &[("stelle", &stelle_text), ("plaetze", &plaetze)],
                    ),
                    anlass: "uhs_in_betrieb_nehmen",
                });
            }

            if z.bereit && aktiv {
                // Zulauf.
                let schwelle = (w.zulauf_je_stunde * 1000.0) as u64;
                if zufall.bis(360_000) < schwelle {
                    if z.patienten.len() + z.geplant.len() >= PATIENTEN_MAX {
                        if z.keine_aufnahme_ms
                            .is_none_or(|t| ms >= t + 2 * ERINNERUNG_MS)
                        {
                            z.keine_aufnahme_ms = Some(ms);
                            meldungen.push(Meldung {
                                art: "sofortmeldung",
                                prioritaet: "sofort",
                                pflicht: true,
                                inhalt: baustein("uhs_keine_aufnahme", &[("stelle", &stelle_text)]),
                                anlass: "uhs_keine_aufnahme",
                            });
                        }
                    } else {
                        h.push(aufnehmen(&mut z, &w, zufall, e, uid, ms));
                    }
                }

                // Sichtung, Platz, Behandlung, Transport, Übergabe je Patient.
                patienten_schritt(
                    &mut z,
                    &sicht,
                    &w,
                    zufall,
                    e,
                    uid,
                    ms,
                    &mut h,
                    &stelle_text,
                    |m| meldungen.push(m),
                );
                let (frei, belegt, plaetze) = belegung(&z, &sicht);
                let wartend = z
                    .patienten
                    .iter()
                    .filter(|p| p.ph == Phase::Eingang)
                    .count();

                // Plätze voll oder knapp.
                if frei == 0 && wartend > 0 && plaetze > 0 {
                    if z.voll_ms.is_none_or(|t| ms >= t + ERINNERUNG_MS) {
                        z.voll_ms = Some(ms);
                        let (p, w_) = (plaetze.to_string(), wartend.to_string());
                        meldungen.push(Meldung {
                            art: "anfrage",
                            prioritaet: if wartend >= 3 { "dringend" } else { "normal" },
                            pflicht: false,
                            inhalt: baustein(
                                "uhs_voll",
                                &[("stelle", &stelle_text), ("plaetze", &p), ("wartend", &w_)],
                            ),
                            anlass: "uhs_voll",
                        });
                    }
                } else if frei == 1 && plaetze >= 3 {
                    if !z.ein_platz {
                        z.ein_platz = true;
                        meldungen.push(Meldung {
                            art: "lagemeldung",
                            prioritaet: "normal",
                            pflicht: false,
                            inhalt: baustein("uhs_ein_platz", &[("stelle", &stelle_text)]),
                            anlass: "uhs_ein_platz",
                        });
                    }
                } else if frei >= 2 {
                    z.ein_platz = false;
                    z.voll_ms = None;
                }

                // Nachschub für knappe Posten, je Posten einmal, bis der Rest wieder steigt.
                z.nachschub
                    .retain(|id| sicht.posten.iter().any(|p| p.id == *id && p.knapp()));
                let neu: Vec<&PostenSicht> = sicht
                    .posten
                    .iter()
                    .filter(|p| p.knapp() && !z.nachschub.contains(&p.id))
                    .collect();
                if !neu.is_empty() {
                    z.nachschub.extend(neu.iter().map(|p| p.id));
                    meldungen.push(Meldung {
                        art: "anfrage",
                        prioritaet: "dringend",
                        pflicht: false,
                        inhalt: nachschub_inhalt(&stelle_text, &neu).into(),
                        anlass: "uhs_nachschub",
                    });
                }

                // Lagemeldung.
                if w.lagemeldung_ms > 0 {
                    let seit = *z.lage_ms.get_or_insert(ms);
                    if ms >= seit + w.lagemeldung_ms {
                        z.lage_ms = Some(ms);
                        meldungen.push(Meldung {
                            art: "lagemeldung",
                            prioritaet: "normal",
                            pflicht: false,
                            inhalt: lagemeldung(&z, &stelle_text, frei, belegt, plaetze, wartend),
                            anlass: "uhs_lage",
                        });
                    }
                }
            }

            // Aufbereitete Plätze werden wieder frei.
            for p in sicht.plaetze.iter().filter(|p| p.v == 'a') {
                if !z.aufbereitung.iter().any(|(id, _)| *id == p.id) {
                    let ab = ms + zufall.zwischen(3, 5) * MIN;
                    z.aufbereitung.push((p.id, ab));
                }
            }
            z.aufbereitung
                .retain(|(id, _)| sicht.plaetze.iter().any(|p| p.id == *id && p.v == 'a'));
            for (id, ab) in &mut z.aufbereitung {
                if ms >= *ab {
                    *ab = ms + PAUSE_NACH_FEHLER_MS;
                    h.push(Handlung::senden(
                        Method::POST,
                        format!("/api/incidents/{e}/uhs/{uid}/seats/{id}/availability"),
                        json!({ "verfuegbarkeit": "frei" }),
                        "uhs_platz_frei",
                    ));
                }
            }

            for m in meldungen {
                h.push(Uhs::meldung(e, &absender, m, jetzt));
            }
        }

        // Zuletzt lesen: Der nächste Schritt entscheidet aus dem, was jetzt steht.
        h.push(Handlung::get(
            format!("/api/incidents/{e}/uhs/{uid}"),
            "uhs_sicht",
        ));
        h.push(Handlung::get(
            format!("/api/incidents/{e}/persons"),
            "uhs_sicht",
        ));
        z.speichern(zustand);
        h
    }

    fn antwort(
        &self,
        stelle: &Stelle,
        zustand: &mut Value,
        handlung: &Handlung,
        ergebnis: &Ergebnis,
    ) {
        let Some(uid) = stelle.uhs_id else {
            return;
        };
        let mut z = Zustand::laden(zustand);
        let ok = ergebnis.status.is_success();
        let ms = z.ms;
        let pid = person_aus_pfad(&handlung.pfad);
        match handlung.anlass.as_str() {
            "uhs_sicht" if ok => {
                let sicht = z.sicht.get_or_insert_with(Sicht::default);
                if handlung.pfad.ends_with("/persons") {
                    sicht.personen = personen_lesen(&ergebnis.rumpf, uid);
                } else {
                    uhs_lesen(sicht, &ergebnis.rumpf);
                }
            }
            "uhs_aufnahme" => {
                if !z.geplant.is_empty() {
                    let plan = z.geplant.remove(0);
                    let id = ergebnis.rumpf["id"].as_i64();
                    let nr = ergebnis.rumpf["registrier_nr"].as_i64();
                    if let (true, Some(id), Some(nr)) = (ok, id, nr) {
                        z.aufgenommen += 1;
                        z.patienten.push(Patient {
                            id,
                            nr,
                            sk: None,
                            plan: plan.plan,
                            tr: plan.tr,
                            dauer: plan.dauer,
                            sicht_ab: plan.sicht_ab,
                            ph: Phase::Eingang,
                            seit: ms,
                            bis: None,
                            offen: None,
                            erinnert: 0,
                            schlechter: false,
                            pause: None,
                        });
                    }
                }
            }
            "uhs_sichtung" | "uhs_nachsichtung" => {
                if let Some(p) = pid.and_then(|id| z.patienten.iter_mut().find(|p| p.id == id)) {
                    if ok {
                        let sk = handlung
                            .rumpf
                            .as_ref()
                            .and_then(|r| r["kategorie"].as_str());
                        p.sk = sk.and_then(sk_zahl);
                        if handlung.anlass == "uhs_nachsichtung" {
                            p.schlechter = true;
                        }
                    } else {
                        p.pause = Some(ms + PAUSE_NACH_FEHLER_MS);
                    }
                }
            }
            "uhs_entlassen" | "uhs_uebergabe" => {
                if ok {
                    if let Some(id) = pid {
                        z.patienten.retain(|p| p.id != id);
                        z.versorgt += 1;
                    }
                } else if let Some(p) =
                    pid.and_then(|id| z.patienten.iter_mut().find(|p| p.id == id))
                {
                    p.pause = Some(ms + PAUSE_NACH_FEHLER_MS);
                }
            }
            "uhs_platz" | "uhs_transport" | "uhs_transportbereitstellung" if !ok => {
                if let Some(p) = pid.and_then(|id| z.patienten.iter_mut().find(|p| p.id == id)) {
                    p.pause = Some(ms + PAUSE_NACH_FEHLER_MS);
                }
            }
            _ => {}
        }
        z.speichern(zustand);
    }

    fn faktenblatt(&self, stelle: &Stelle, zustand: &Value, ms: i64) -> Faktenblatt {
        let z = Zustand::laden(zustand);
        match z.sicht.as_ref() {
            Some(sicht) => Faktenblatt {
                stelle: stelle_im_text(&sicht.name, &stelle.rolle),
                fakten: fakten(&z, sicht, ms),
            },
            None => Faktenblatt {
                stelle: stelle_im_text("", &stelle.rolle),
                fakten: Vec::new(),
            },
        }
    }

    fn lage(&self, _stelle: &Stelle, zustand: &Value) -> Option<String> {
        let z = Zustand::laden(zustand);
        let sicht = z.sicht.as_ref()?;
        if !z.bereit {
            return Some("Aufbau".into());
        }
        if sicht.status == "geplant" {
            return Some("wartet auf Inbetriebnahme".into());
        }
        if sicht.status != "aktiv" {
            return Some("außer Betrieb".into());
        }
        let (_, belegt, plaetze) = belegung(&z, sicht);
        let wartend = z
            .patienten
            .iter()
            .filter(|p| p.ph == Phase::Eingang)
            .count();
        let offen = z.patienten.iter().filter(|p| p.offen.is_some()).count();
        let mut teile = vec![
            format!("{belegt}/{plaetze} Plätze"),
            format!("{wartend} wartend"),
        ];
        if offen > 0 {
            teile.push(format!(
                "{offen} Transport{} offen",
                if offen == 1 { "" } else { "e" }
            ));
        }
        Some(teile.join(" · "))
    }
}

/// „SK I“ … für eine Kategorie der Sicht (0 ungesichtet, 4 SK IV, 5 unverletzt, 9 tot).
fn sk_wort(sk: u8) -> &'static str {
    match sk {
        1 => "SK I",
        2 => "SK II",
        3 => "SK III",
        4 => "SK IV",
        5 => "unverletzt",
        9 => "verstorben",
        _ => "ungesichtet",
    }
}

/// „2 × SK I, 1 × SK II“ in der Reihenfolge der Kategorien.
fn je_sk(kategorien: impl Iterator<Item = u8>) -> String {
    let mut zahl: std::collections::BTreeMap<u8, usize> = std::collections::BTreeMap::new();
    for k in kategorien {
        // Ungesichtet zuletzt.
        *zahl.entry(if k == 0 { u8::MAX } else { k }).or_insert(0) += 1;
    }
    zahl.into_iter()
        .map(|(k, n)| format!("{n} × {}", sk_wort(if k == u8::MAX { 0 } else { k })))
        .collect::<Vec<_>>()
        .join(", ")
}

fn mehrzahl(n: usize, eins: &str, viele: &str) -> String {
    format!("{n} {}", if n == 1 { eins } else { viele })
}

/// Das Faktenblatt der UHS (LLH-2722) zur Übungszeit `ms`: Betrieb, Patienten, Plätze, Transport,
/// Material. Nur aus der letzten Sicht und den verfolgten Patienten.
fn fakten(z: &Zustand, sicht: &Sicht, ms: i64) -> Vec<Fakt> {
    let betrieb = if !z.bereit {
        "im Aufbau"
    } else if sicht.status == "geplant" {
        "einsatzbereit, wartet auf Inbetriebnahme"
    } else if sicht.status == "aktiv" {
        "in Betrieb"
    } else {
        "außer Betrieb"
    };
    let mut fakten = vec![Fakt::neu(FaktThema::Betrieb, betrieb)];

    let in_uhs = sicht.personen.len();
    let mut patienten = if in_uhs == 0 {
        "keine Patienten in der UHS".to_string()
    } else {
        format!(
            "{} in der UHS ({})",
            mehrzahl(in_uhs, "Patient", "Patienten"),
            je_sk(sicht.personen.iter().map(|p| p.sk))
        )
    };
    patienten.push_str(&format!(
        ", bisher {} aufgenommen, {} versorgt",
        z.aufgenommen, z.versorgt
    ));
    fakten.push(Fakt::neu(FaktThema::Patienten, patienten));

    let (frei, belegt, plaetze) = belegung(z, sicht);
    let wartend = z
        .patienten
        .iter()
        .filter(|p| p.ph == Phase::Eingang)
        .count();
    let mut platz = format!("{frei} von {plaetze} Behandlungsplätzen frei, {belegt} belegt");
    // Wie frei und belegt aus der Sicht gezählt, damit die Zahlen zusammen die Plätze ergeben.
    let ungenutzt = |v: char| {
        sicht
            .plaetze
            .iter()
            .filter(|p| p.a == 'b' && p.v == v && !platz_belegt(z, sicht, p.id))
            .count()
    };
    let (aufbereitung, sonst) = (ungenutzt('a'), ungenutzt('x'));
    if aufbereitung > 0 {
        platz.push_str(&format!(", {aufbereitung} in Aufbereitung"));
    }
    if sonst > 0 {
        platz.push_str(&format!(", {sonst} nicht verfügbar"));
    }
    if wartend > 0 {
        platz.push_str(&format!(", {wartend} wartend"));
    }
    fakten.push(Fakt::neu(FaktThema::Plaetze, platz));

    let offen: Vec<&Patient> = z.patienten.iter().filter(|p| p.offen.is_some()).collect();
    let angefordert = z
        .patienten
        .iter()
        .filter(|p| p.ph == Phase::Transport && p.offen.is_none())
        .count();
    let uebergabe = z
        .patienten
        .iter()
        .filter(|p| p.ph == Phase::Uebergabe)
        .count();
    let mut transport = Vec::new();
    if !offen.is_empty() {
        let laengste = offen
            .iter()
            .filter_map(|p| p.offen)
            .map(|seit| (ms - seit).max(0) / MIN)
            .max()
            .unwrap_or(0);
        transport.push(format!(
            "{} offen ({}), längste Wartezeit {laengste} min",
            mehrzahl(offen.len(), "Transport", "Transporte"),
            je_sk(offen.iter().map(|p| p.sk.unwrap_or(p.plan)))
        ));
    }
    if angefordert > 0 {
        transport.push(format!("{angefordert} Rettungsmittel angefordert"));
    }
    if uebergabe > 0 {
        transport.push(format!(
            "{} an Rettungsmittel",
            mehrzahl(uebergabe, "Übergabe", "Übergaben")
        ));
    }
    if transport.is_empty() {
        transport.push("kein Transport offen".into());
    }
    fakten.push(Fakt::neu(FaktThema::Transport, transport.join(", ")));

    if !sicht.posten.is_empty() {
        let knapp: Vec<&PostenSicht> = sicht.posten.iter().filter(|p| p.knapp()).collect();
        let material = if knapp.is_empty() {
            "Material ausreichend".to_string()
        } else {
            let liste: Vec<String> = knapp
                .iter()
                .map(|p| format!("{} ({} von {})", p.bez, p.rest(), p.menge))
                .collect();
            let mut t = format!("Material knapp: {}", liste.join(", "));
            if knapp.iter().any(|p| z.nachschub.contains(&p.id)) {
                t.push_str(", Nachschub gemeldet");
            }
            t
        };
        fakten.push(Fakt::neu(FaktThema::Material, material));
    }
    fakten
}

/// Plätze zur Behandlung: frei, belegt (von einer Person, die gerade in der UHS steht), alle.
fn belegung(z: &Zustand, sicht: &Sicht) -> (usize, usize, usize) {
    let behandlung: Vec<&PlatzSicht> = sicht.plaetze.iter().filter(|p| p.a == 'b').collect();
    let belegt = behandlung
        .iter()
        .filter(|p| platz_belegt(z, sicht, p.id))
        .count();
    let frei = behandlung
        .iter()
        .filter(|p| p.v == 'f' && !platz_belegt(z, sicht, p.id))
        .count();
    (frei, belegt, behandlung.len())
}

fn platz_belegt(_z: &Zustand, sicht: &Sicht, platz: i64) -> bool {
    sicht.personen.iter().any(|p| p.platz == Some(platz))
}

fn sk_zahl(s: &str) -> Option<u8> {
    match s {
        "sk1" => Some(1),
        "sk2" => Some(2),
        "sk3" => Some(3),
        _ => None,
    }
}

/// Die Kennung der Person in `…/persons/{pid}/…`.
fn person_aus_pfad(pfad: &str) -> Option<i64> {
    let rest = pfad.split("/persons/").nth(1)?;
    rest.split('/').next()?.parse().ok()
}

/// Kategorie nach dem Mix des Drehbuchs.
fn sk_aus_mix(w: &Werte, zufall: &mut Zufall) -> u8 {
    let summe: u64 = w.sichtung.iter().sum();
    let mut wurf = zufall.bis(summe.max(1));
    for (i, g) in w.sichtung.iter().enumerate() {
        if wurf < *g {
            return i as u8 + 1;
        }
        wurf -= g;
    }
    3
}

fn dauer(w: &Werte, zufall: &mut Zufall, sk: u8) -> i64 {
    let (von, bis) = w.behandlung_min[usize::from(sk.clamp(1, 3) - 1)];
    zufall.zwischen(von, bis) * MIN
}

/// Ein neuer Patient: erfundene Person, Zustand nach Kategorie, in den Eingang der eigenen UHS.
fn aufnehmen(
    z: &mut Zustand,
    w: &Werte,
    zufall: &mut Zufall,
    e: i64,
    uid: i64,
    ms: i64,
) -> Handlung {
    let sk = sk_aus_mix(w, zufall);
    let tr = zufall.chance(w.transport[usize::from(sk - 1)]);
    let dauer = dauer(w, zufall, sk);
    let sicht_ab = ms + zufall.zwischen(1, 3) * MIN;
    let person = namen::person(zufall, 16..=85);
    let zustaende = ZUSTAENDE[usize::from(sk - 1)];
    let zustand = zufall.wahl(zustaende).copied().unwrap_or(zustaende[0]);
    z.geplant.push(Plan {
        plan: sk,
        tr,
        dauer,
        sicht_ab,
    });
    Handlung::senden(
        Method::POST,
        format!("/api/incidents/{e}/persons"),
        json!({
            "vorname": person.vorname,
            "name": person.name,
            "geschlecht": person.geschlecht,
            "alter_geschaetzt": person.alter_geschaetzt,
            "zustand": zustand,
            "uhs_id": uid,
        }),
        "uhs_aufnahme",
    )
}

/// Gleicht die verfolgten Patienten mit der Sicht ab: Wer nicht mehr in der UHS steht, fällt
/// heraus; wer neu darin steht (zugewiesen, von Menschen erfasst), wird übernommen; Platz und
/// Kategorie folgen dem, was dort steht.
fn abgleichen(z: &mut Zustand, sicht: &Sicht, w: &Werte, zufall: &mut Zufall, ms: i64) {
    z.patienten
        .retain(|p| sicht.personen.iter().any(|s| s.id == p.id && s.sk != 9));
    for s in &sicht.personen {
        if let Some(p) = z.patienten.iter_mut().find(|p| p.id == s.id) {
            if (1..=3).contains(&s.sk) {
                p.sk = Some(s.sk);
            }
            match (p.ph, s.platz) {
                (Phase::Eingang, Some(_)) => {
                    p.ph = Phase::Behandlung;
                    p.seit = ms;
                    p.bis = Some(ms + p.dauer);
                }
                (Phase::Behandlung, None) => {
                    p.ph = Phase::Eingang;
                    p.seit = ms;
                    p.bis = None;
                }
                _ => {}
            }
            continue;
        }
        if s.sk == 9 || z.patienten.len() >= PATIENTEN_MAX {
            continue;
        }
        // Übernehmen: Kategorie aus der Sichtung, sonst nach dem Mix; SK IV wie SK I,
        // Unverletzte wie SK III ohne Transport.
        let plan = match s.sk {
            1..=3 => s.sk,
            4 => 1,
            5 => 3,
            _ => sk_aus_mix(w, zufall),
        };
        let tr = s.sk != 5 && zufall.chance(w.transport[usize::from(plan - 1)]);
        let dauer = dauer(w, zufall, plan);
        let sicht_ab = ms + zufall.zwischen(1, 3) * MIN;
        let (ph, bis, offen) = if s.tp {
            (Phase::Transport, None, Some(ms))
        } else if s.platz.is_some() {
            (Phase::Behandlung, Some(ms + dauer), None)
        } else {
            (Phase::Eingang, None, None)
        };
        z.patienten.push(Patient {
            id: s.id,
            nr: s.nr,
            sk: (1..=3).contains(&s.sk).then_some(s.sk),
            plan,
            tr: tr || s.tp,
            dauer,
            sicht_ab,
            ph,
            seit: ms,
            bis,
            offen,
            erinnert: 0,
            schlechter: false,
            pause: None,
        });
    }
}

/// Was die Stelle an ihren Patienten tut, in fester Reihenfolge (verfolgt in Aufnahmefolge).
#[allow(clippy::too_many_arguments)]
fn patienten_schritt(
    z: &mut Zustand,
    sicht: &Sicht,
    w: &Werte,
    zufall: &mut Zufall,
    e: i64,
    uid: i64,
    ms: i64,
    h: &mut Vec<Handlung>,
    stelle_text: &str,
    mut melden: impl FnMut(Meldung),
) {
    let pfad = |pid: i64, rest: &str| format!("/api/incidents/{e}/persons/{pid}/{rest}");
    let bereit = |p: &Patient| p.pause.is_none_or(|t| ms >= t);

    // Sichtung im Eingang, Nachsichtung bei Verschlechterung.
    for p in z.patienten.iter_mut().filter(|p| bereit(p)) {
        let zk = sicht.personen.iter().any(|s| s.id == p.id && s.zk);
        if p.sk.is_none() && ms >= p.sicht_ab {
            h.push(Handlung::senden(
                Method::POST,
                pfad(p.id, "triage"),
                json!({ "kategorie": sk_wire(p.plan) }),
                "uhs_sichtung",
            ));
            continue;
        }
        let wartet = match p.ph {
            Phase::Eingang => Some(p.seit),
            Phase::Transport => p.offen,
            _ => None,
        };
        if p.sk == Some(2) && !p.schlechter && wartet.is_some_and(|t| ms >= t + VERSCHLECHTERUNG_MS)
        {
            p.schlechter = true;
            p.plan = 1;
            h.push(Handlung::senden(
                Method::POST,
                pfad(p.id, "triage"),
                json!({ "kategorie": "sk1" }),
                "uhs_nachsichtung",
            ));
            if p.ph == Phase::Transport && !zk {
                h.push(Handlung::senden(
                    Method::POST,
                    pfad(p.id, "transport"),
                    json!({ "prioritaet": prioritaet(1), "art": transportart(1) }),
                    "uhs_transport",
                ));
            }
        }
    }

    // Plätze: der dringlichste Gesichtete im Eingang zuerst, dann wer am längsten wartet.
    let mut frei: Vec<i64> = sicht
        .plaetze
        .iter()
        .filter(|p| p.a == 'b' && p.v == 'f' && !platz_belegt(z, sicht, p.id))
        .map(|p| p.id)
        .collect();
    let mut wartende: Vec<usize> = (0..z.patienten.len())
        .filter(|i| {
            let p = &z.patienten[*i];
            p.ph == Phase::Eingang && p.sk.is_some() && bereit(p)
        })
        .collect();
    wartende.sort_by_key(|i| {
        let p = &z.patienten[*i];
        (p.sk.unwrap_or(3), p.seit, p.id)
    });
    for i in wartende {
        let Some(platz) = (!frei.is_empty()).then(|| frei.remove(0)) else {
            break;
        };
        let p = &mut z.patienten[i];
        p.ph = Phase::Behandlung;
        p.seit = ms;
        p.bis = Some(ms + p.dauer);
        h.push(Handlung::senden(
            Method::POST,
            pfad(p.id, "uhs-occupancy"),
            json!({ "art": "wechsel", "uhs_id": uid, "platz_id": platz }),
            "uhs_platz",
        ));
        // Materialentnahme bei Behandlungsbeginn.
        if w.material_je_patient > 0 {
            let mit_rest: Vec<&PostenSicht> = sicht
                .posten
                .iter()
                .filter(|m| m.rest() >= w.material_je_patient)
                .collect();
            if let Some(m) = zufall.wahl(&mit_rest) {
                h.push(Handlung::senden(
                    Method::POST,
                    format!("/api/incidents/{e}/material/{}/movements", m.id),
                    json!({ "kind": "issue", "quantity": w.material_je_patient }),
                    "uhs_material",
                ));
            }
        }
    }

    // Behandlung zu Ende: entlassen oder Transport; Rettungsmittel da: übergeben.
    let mut bereitstellung: Vec<i64> = sicht
        .plaetze
        .iter()
        .filter(|p| p.a == 't' && p.v == 'f' && !platz_belegt(z, sicht, p.id))
        .map(|p| p.id)
        .collect();
    for p in z.patienten.iter_mut().filter(|p| bereit(p)) {
        let s = sicht.personen.iter().find(|s| s.id == p.id);
        let sk = p.sk.unwrap_or(p.plan);
        match p.ph {
            Phase::Behandlung if p.bis.is_some_and(|b| ms >= b) => {
                if p.tr {
                    p.ph = Phase::Transport;
                    p.seit = ms;
                    p.bis = None;
                    let rm_aktiv = s
                        .and_then(|s| s.rm.as_ref())
                        .is_some_and(|r| r.0 != "abgelehnt");
                    p.offen = (!rm_aktiv).then_some(ms);
                    // Steht schon ein Transport (von der Einsatzleitung), bleibt er, wie er ist.
                    if !s.is_some_and(|s| s.tp) {
                        h.push(Handlung::senden(
                            Method::POST,
                            pfad(p.id, "transport"),
                            json!({ "prioritaet": prioritaet(sk), "art": transportart(sk) }),
                            "uhs_transport",
                        ));
                    }
                    let (pat, sk_t, prio, art) = (
                        registrier(p.nr),
                        sk_text(sk),
                        prioritaet(sk),
                        transportart(sk),
                    );
                    melden(Meldung {
                        art: if sk == 1 { "sofortmeldung" } else { "anfrage" },
                        prioritaet: match sk {
                            1 => "sofort",
                            2 => "dringend",
                            _ => "normal",
                        },
                        pflicht: sk == 1,
                        inhalt: baustein(
                            "uhs_transport",
                            &[
                                ("stelle", stelle_text),
                                ("patient", &pat),
                                ("sk", sk_t),
                                ("prioritaet", prio),
                                ("art", art),
                            ],
                        ),
                        anlass: "uhs_transport_benoetigt",
                    });
                } else {
                    h.push(Handlung::senden(
                        Method::POST,
                        pfad(p.id, "whereabouts"),
                        json!({ "art": "entlassung" }),
                        "uhs_entlassen",
                    ));
                }
            }
            Phase::Transport => {
                let rm = s.and_then(|s| s.rm.as_ref());
                match rm.map(|r| r.0.as_str()) {
                    Some("eingetroffen") => {
                        p.ph = Phase::Uebergabe;
                        p.seit = ms;
                        p.bis = Some(ms + zufall.zwischen(1, 2) * MIN);
                        p.offen = None;
                        continue;
                    }
                    Some("abgelehnt") | None => {
                        if p.offen.is_none() {
                            p.offen = Some(ms);
                            p.erinnert = 0;
                        }
                    }
                    Some(_) => p.offen = None,
                }
                // Erinnern, wenn der Transport offen bleibt.
                if let Some(offen) = p.offen {
                    let faellig = offen + ERINNERUNG_MS * (i64::from(p.erinnert) + 1);
                    if p.erinnert < ERINNERUNGEN_MAX && ms >= faellig {
                        p.erinnert += 1;
                        let minuten = ((ms - offen) / MIN).to_string();
                        let pat = registrier(p.nr);
                        let sofort = p.erinnert >= 2 || sk == 1;
                        melden(Meldung {
                            art: if sofort { "sofortmeldung" } else { "anfrage" },
                            prioritaet: if sofort { "sofort" } else { "dringend" },
                            pflicht: sofort,
                            inhalt: baustein(
                                "uhs_transport_offen",
                                &[
                                    ("stelle", &stelle_text),
                                    ("patient", &pat),
                                    ("minuten", &minuten),
                                    ("sk", sk_text(sk)),
                                ],
                            ),
                            anlass: "uhs_transport_offen",
                        });
                    }
                }
                // Wartet er auf einem Behandlungsplatz und ist eine Transportbereitstellung frei,
                // macht er den Platz frei.
                let auf_behandlung = s
                    .and_then(|s| s.platz)
                    .is_some_and(|pl| sicht.plaetze.iter().any(|x| x.id == pl && x.a == 'b'));
                if auf_behandlung && !bereitstellung.is_empty() {
                    let platz = bereitstellung.remove(0);
                    h.push(Handlung::senden(
                        Method::POST,
                        pfad(p.id, "uhs-occupancy"),
                        json!({ "art": "wechsel", "uhs_id": uid, "platz_id": platz }),
                        "uhs_transportbereitstellung",
                    ));
                }
            }
            Phase::Uebergabe if p.bis.is_some_and(|b| ms >= b) => {
                let rm = s.and_then(|s| s.rm.clone());
                let mittel = rm
                    .as_ref()
                    .and_then(|r| r.1.clone())
                    .unwrap_or_else(|| "RTW".into());
                let ziel = s
                    .and_then(|s| s.ziel.clone())
                    .unwrap_or_else(|| "Krankenhaus".into());
                let mut rumpf = json!({
                    "art": "transport",
                    "transport_durch": "fremd",
                    "transportmittel": mittel,
                    "ziel": ziel,
                });
                if let Some(nr) = rm.and_then(|r| r.2) {
                    rumpf["leitstelle_einsatznummer"] = json!(nr);
                }
                h.push(Handlung::senden(
                    Method::POST,
                    pfad(p.id, "whereabouts"),
                    rumpf,
                    "uhs_uebergabe",
                ));
            }
            _ => {}
        }
    }
}

/// „Nachschub UHS Festplatz:“ mit einer Zeile je Posten, wie „Nachschub melden“ am Gerät
/// (`nachschubInhalt`, LLH-2538).
fn nachschub_inhalt(stelle: &str, posten: &[&PostenSicht]) -> String {
    let mut zeilen = vec![format!("Nachschub {stelle}:")];
    for p in posten {
        let name = match &p.nr {
            Some(nr) => format!("{} (Nr. {nr})", p.bez),
            None => p.bez.clone(),
        };
        zeilen.push(if p.rest() == 0 {
            format!("– {name}: aufgebraucht (0 von {})", p.menge)
        } else {
            format!("– {name}: Rest {} von {}", p.rest(), p.menge)
        });
    }
    zeilen.join("\n")
}

fn lagemeldung(
    z: &Zustand,
    stelle: &str,
    _frei: usize,
    belegt: usize,
    plaetze: usize,
    wartend: usize,
) -> Formuliert {
    let offen = z.patienten.iter().filter(|p| p.offen.is_some()).count();
    let angefordert = z
        .patienten
        .iter()
        .filter(|p| p.ph == Phase::Transport && p.offen.is_none())
        .count();
    let transport = match (offen, angefordert) {
        (0, 0) => "kein Transport offen".to_string(),
        (o, 0) => format!("{o} Transport{} offen", if o == 1 { "" } else { "e" }),
        (0, a) => format!("{a} Transport{} angefordert", if a == 1 { "" } else { "e" }),
        (o, a) => format!(
            "{o} Transport{} offen, {a} angefordert",
            if o == 1 { "" } else { "e" }
        ),
    };
    baustein(
        "uhs_lage",
        &[
            ("stelle", stelle),
            ("belegt", &belegt.to_string()),
            ("plaetze", &plaetze.to_string()),
            ("wartend", &wartend.to_string()),
            ("transport", &transport),
            ("versorgt", &z.versorgt.to_string()),
        ],
    )
}

/// Status, Name, Plätze und Verbrauchsgüter aus `GET …/uhs/{uid}`.
fn uhs_lesen(sicht: &mut Sicht, v: &Value) {
    sicht.status = v["status"].as_str().unwrap_or_default().to_string();
    sicht.name = v["bezeichnung"].as_str().unwrap_or_default().to_string();
    sicht.plaetze = v["plaetze"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|p| p["storniert_at"].is_null())
        .filter_map(|p| {
            let a = match p["typ"].as_str()? {
                "wartebereich" => 'w',
                "transport_bereitstellung" => 't',
                _ => 'b',
            };
            let v = match p["verfuegbarkeit"].as_str()? {
                "frei" => 'f',
                "aufbereitung" => 'a',
                _ => 'x',
            };
            Some(PlatzSicht {
                id: p["id"].as_i64()?,
                a,
                v,
            })
        })
        .collect();
    sicht.posten = v["material"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| m["art"] == "verbrauchsgut")
        .filter_map(|m| {
            Some(PostenSicht {
                id: m["id"].as_i64()?,
                bez: m["bezeichnung"].as_str()?.chars().take(40).collect(),
                nr: m["bestandsnummer"]
                    .as_str()
                    .map(|s| s.chars().take(20).collect()),
                menge: m["menge"].as_i64()?,
                aus: m["ausgegeben"].as_i64().unwrap_or(0),
            })
        })
        .take(SICHT_POSTEN_MAX)
        .collect();
}

/// Die Personen, die gerade in der UHS stehen, aus `GET …/persons`.
fn personen_lesen(v: &Value, uid: i64) -> Vec<PersonSicht> {
    v.as_array()
        .into_iter()
        .flatten()
        .filter(|p| p["aktuelle_uhs_id"].as_i64() == Some(uid) && p["storniert_at"].is_null())
        .filter_map(|p| {
            let sk = match p["aktuelle_sichtung"].as_str() {
                Some("sk1") => 1,
                Some("sk2") => 2,
                Some("sk3") => 3,
                Some("sk4") => 4,
                Some("unverletzt") => 5,
                Some("tot") => 9,
                _ => 0,
            };
            let rm = p["rettungsmittel"].as_object().and_then(|r| {
                let status = r.get("status")?.as_str()?.to_string();
                if status != "eingetroffen" {
                    return Some((status, None, None));
                }
                let name = r
                    .get("rufnamen")
                    .and_then(|n| n.get(0))
                    .and_then(Value::as_str)
                    .or_else(|| r.get("art").and_then(Value::as_str))
                    .map(|s| s.chars().take(20).collect());
                let nr = r
                    .get("leitstelle_einsatznummer")
                    .and_then(Value::as_str)
                    .map(|s| s.chars().take(20).collect());
                Some((status, name, nr))
            });
            let da = rm.as_ref().is_some_and(|r| r.0 == "eingetroffen");
            Some(PersonSicht {
                id: p["id"].as_i64()?,
                nr: p["registrier_nr"].as_i64()?,
                sk,
                platz: p["aktueller_platz_id"].as_i64(),
                tp: p["transport_prioritaet"].is_string(),
                rm,
                ziel: p["transport_zielklinik"]
                    .as_str()
                    .filter(|_| da)
                    .map(|s| s.chars().take(40).collect()),
                zk: p["transport_zielklinik"]
                    .as_str()
                    .is_some_and(|s| !s.is_empty()),
            })
        })
        .take(SICHT_PERSONEN_MAX)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::uebung::drehbuch::Rollenart;

    fn stelle(parameter: Value) -> Stelle {
        Stelle {
            einsatz_id: 7,
            rolle: "UHS 1".into(),
            art: Rollenart::Uhs,
            uhs_id: Some(3),
            einheit_id: None,
            parameter: parameter.as_object().cloned().unwrap_or_default(),
        }
    }

    fn schritt(ms: i64) -> Schritt {
        Schritt {
            nr: ms / 10_000,
            uebungszeit_ms: ms,
            jetzt: "2026-12-29 12:00:00".into(),
        }
    }

    #[test]
    fn werte_nehmen_vorgaben_fuer_unsinn() {
        let w = Werte::aus(
            json!({
                "zulauf_je_stunde": 500,
                "sichtung": {"sk1": 0, "sk2": 0, "sk3": 0},
                "plaetze": 4,
                "behandlung_min": {"sk3": [5, 2], "sk2": [3, 4]},
                "transport": {"sk3": 50},
                "lagemeldung_min": 0
            })
            .as_object()
            .unwrap(),
        );
        let v = Werte::default();
        assert_eq!(w.zulauf_je_stunde, v.zulauf_je_stunde);
        assert_eq!(w.sichtung, v.sichtung);
        assert_eq!(w.plaetze, 4);
        assert_eq!(w.behandlung_min[2], v.behandlung_min[2], "bis vor von");
        assert_eq!(w.behandlung_min[1], (3, 4));
        assert_eq!(w.transport, [100, 70, 50]);
        assert_eq!(w.lagemeldung_ms, 0);
    }

    #[test]
    fn erster_schritt_liest_nur() {
        let mut z = Value::Null;
        let mut zufall = Zufall::fuer_rolle(1, "UHS 1");
        let h = Uhs.schritt(&stelle(json!({})), &mut z, &mut zufall, schritt(0));
        assert_eq!(h.len(), 2);
        assert!(h.iter().all(|h| h.methode == Method::GET));
        assert_eq!(h[0].pfad, "/api/incidents/7/uhs/3");
    }

    #[test]
    fn ohne_uhs_schweigt_die_stelle() {
        let mut s = stelle(json!({}));
        s.uhs_id = None;
        let mut z = Value::Null;
        let mut zufall = Zufall::fuer_rolle(1, "UHS 1");
        assert!(Uhs.schritt(&s, &mut z, &mut zufall, schritt(0)).is_empty());
    }

    #[test]
    fn pfad_nennt_die_person() {
        assert_eq!(
            person_aus_pfad("/api/incidents/7/persons/42/triage"),
            Some(42)
        );
        assert_eq!(person_aus_pfad("/api/incidents/7/persons"), None);
    }

    #[test]
    fn mix_folgt_den_gewichten() {
        let w = Werte {
            sichtung: [0, 0, 1],
            ..Werte::default()
        };
        let mut z = Zufall::fuer_rolle(3, "UHS 1");
        assert!((0..100).all(|_| sk_aus_mix(&w, &mut z) == 3));
        let w = Werte {
            sichtung: [1, 1, 0],
            ..Werte::default()
        };
        let n1 = (0..1000).filter(|_| sk_aus_mix(&w, &mut z) == 1).count();
        assert!((400..600).contains(&n1), "{n1}");
    }

    #[test]
    fn nachschub_wie_am_geraet() {
        let a = PostenSicht {
            id: 1,
            bez: "Kühlkompressen".into(),
            nr: None,
            menge: 20,
            aus: 20,
        };
        let b = PostenSicht {
            id: 2,
            bez: "Verbandpäckchen groß".into(),
            nr: None,
            menge: 40,
            aus: 33,
        };
        assert!(a.knapp() && b.knapp());
        assert_eq!(
            nachschub_inhalt("UHS Nord", &[&a, &b]),
            "Nachschub UHS Nord:\n– Kühlkompressen: aufgebraucht (0 von 20)\n– Verbandpäckchen groß: Rest 7 von 40"
        );
        assert!(!PostenSicht { aus: 31, ..b }.knapp());
    }

    #[test]
    fn stelle_im_text_ohne_dopplung() {
        assert_eq!(stelle_im_text("UHS Festplatz", "UHS 1"), "UHS Festplatz");
        assert_eq!(stelle_im_text("Turnhalle", "UHS 1"), "UHS Turnhalle");
        assert_eq!(stelle_im_text(" ", "UHS 1"), "UHS 1");
    }

    /// Das Faktenblatt (LLH-2722): frei, belegt, in Aufbereitung und nicht verfügbar ergeben
    /// zusammen alle Behandlungsplätze, gezählt aus der Sicht.
    #[test]
    fn faktenblatt_zaehlt_alle_plaetze() {
        let sicht: Sicht = serde_json::from_value(serde_json::json!({
            "status": "aktiv",
            "name": "UHS Festplatz",
            "plaetze": [
                {"id": 1, "a": "b", "v": "f"},
                {"id": 2, "a": "b", "v": "x"},
                {"id": 3, "a": "b", "v": "x"},
                {"id": 4, "a": "b", "v": "a"},
                {"id": 5, "a": "w", "v": "f"}
            ],
            "personen": [{"id": 9, "nr": 1, "sk": 2, "p": 2}]
        }))
        .unwrap();
        let z = Zustand {
            bereit: true,
            sicht: Some(sicht),
            ..Zustand::default()
        };
        let stelle = Stelle {
            einsatz_id: 7,
            rolle: "UHS 1".into(),
            art: crate::uebung::drehbuch::Rollenart::Uhs,
            uhs_id: Some(3),
            einheit_id: None,
            parameter: serde_json::Map::new(),
        };
        let blatt = Uhs.faktenblatt(&stelle, &serde_json::to_value(&z).unwrap(), 0);
        assert_eq!(blatt.stelle, "UHS Festplatz");
        let texte: Vec<&str> = blatt.fakten.iter().map(|f| f.text.as_str()).collect();
        assert_eq!(
            texte,
            [
                "in Betrieb",
                "1 Patient in der UHS (1 × SK II), bisher 0 aufgenommen, 0 versorgt",
                "1 von 4 Behandlungsplätzen frei, 1 belegt, 1 in Aufbereitung, 1 nicht verfügbar",
                "kein Transport offen",
            ]
        );
    }

    /// Ein voller Lauf hält die Grenze des Rahmens, mit allen Feldern am längsten.
    #[test]
    fn voller_lauf_bleibt_unter_der_grenze() {
        let mut z = Zustand::default();
        for i in 0..PATIENTEN_MAX as i64 {
            z.patienten.push(Patient {
                id: 100_000 + i,
                nr: 1000 + i,
                sk: Some(2),
                plan: 2,
                tr: true,
                dauer: 40 * MIN,
                sicht_ab: 10_000_000,
                ph: Phase::Transport,
                seit: 10_000_000,
                bis: Some(10_000_000),
                offen: Some(10_000_000),
                erinnert: 2,
                schlechter: true,
                pause: Some(10_000_000),
            });
        }
        let mut sicht = Sicht {
            status: "aktiv".into(),
            name: "UHS mit einem recht langen Namen am Festplatz".into(),
            ..Sicht::default()
        };
        for i in 0..30 {
            sicht.plaetze.push(PlatzSicht {
                id: 10_000 + i,
                a: 'b',
                v: 'f',
            });
        }
        for i in 0..SICHT_POSTEN_MAX as i64 {
            sicht.posten.push(PostenSicht {
                id: 10_000 + i,
                bez: "x".repeat(40),
                nr: Some("y".repeat(20)),
                menge: 1000,
                aus: 999,
            });
        }
        for i in 0..SICHT_PERSONEN_MAX as i64 {
            sicht.personen.push(PersonSicht {
                id: 100_000 + i,
                nr: 1000 + i,
                sk: 2,
                platz: Some(10_000 + i),
                tp: true,
                rm: Some((
                    "eingetroffen".into(),
                    Some("r".repeat(20)),
                    Some("n".repeat(20)),
                )),
                ziel: Some("z".repeat(40)),
                zk: true,
            });
        }
        z.sicht = Some(sicht);
        z.nachschub = (0..SICHT_POSTEN_MAX as i64).map(|i| 10_000 + i).collect();
        z.aufbereitung = (0..30).map(|i| (10_000 + i, 10_000_000)).collect();
        let mut v = Value::Null;
        z.speichern(&mut v);
        let n = serde_json::to_string(&json!({ "modell": v, "lage": "x".repeat(60) }))
            .unwrap()
            .len();
        // Platz für die zehn abgewiesenen Handlungen, die der Rahmen dazulegt.
        assert!(n + 1_500 < super::super::LAUF_BYTES_MAX, "{n} Bytes");
    }
}
