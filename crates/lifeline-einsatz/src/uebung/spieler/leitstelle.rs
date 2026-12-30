//! Ablaufmodell der gespielten Leitstelle (LLH-2721, Trainingsmodus 7/11, ADR-0205): die externe
//! Gegenstelle für Nachforderungen. Sie liest die Nachforderungen des Einsatzes, sagt nach einer
//! Bearbeitungszeit zu oder lehnt ab, meldet nach der Ausrückzeit „unterwegs“ und nach der
//! Fahrzeit „eingetroffen“. Mehr darf sie nicht: ihre Ansicht `leitstelle` trägt nur diese Routen
//! und nur Rechte auf die Nachforderungen (`geraet::Funktionsansicht::Leitstelle`).
//!
//! Was die Übenden an einer Nachforderung selbst ändern (zurückziehen, von Hand zusagen, am Raum
//! eintreffen lassen), sieht sie beim nächsten Lesen und plant von dort weiter. Entscheidungen
//! hängen nur am Zustand, am Zufall der Stelle und an der Übungszeit; `Schritt::jetzt` steht nur
//! im voraussichtlichen Eintreffen der Zusage.
//!
//! Parameter der Rolle im Drehbuch (`cast[].model`), unbrauchbare Werte fallen auf die Vorgabe:
//! `bearbeitung_s`, `ausruecken_s`, `fahrzeit_s` (je `[von, bis]` Sekunden), `ablehnen` (Anteil
//! 0 bis 1), `kontingent` (höchstens so viele je Art, `{"RTW": 2}`), `adressaten` (welche
//! Adressaten sie spielt) und `eintreffen` (ob sie „eingetroffen“ selbst meldet).

use std::collections::BTreeMap;

use axum::http::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::modell::{Ablaufmodell, Ergebnis, Handlung, Schritt, Stelle};
use super::rueckfrage::{Fakt, FaktThema, Faktenblatt};
use super::zufall::Zufall;

/// Textbausteine der Leitstelle (Schnitt mit LLH-2719/2720: je Modell eine eigene Liste, die
/// `text::formuliere` mit durchsucht).
pub const BAUSTEINE: &[(&str, &str)] = &[
    (
        "leitstelle_kein_kontingent",
        "{stelle}: Keine weiteren {art} verfügbar.",
    ),
    (
        "leitstelle_abgelehnt",
        "{stelle}: Anforderung derzeit nicht möglich, keine Kräfte frei.",
    ),
];

/// Adressaten, die die Leitstelle ohne Parameter spielt: alle, denn sie ist die einzige
/// gespielte Gegenstelle (Entscheidung LLH-2721).
const ADRESSATEN: [&str; 4] = ["leitstelle", "nachbar_ea", "uebergeordnet", "andere_bos"];

/// So viele offene Nachforderungen merkt sie sich; weitere bleiben liegen, bis Platz ist. Hält
/// den Lauf unter `LAUF_BYTES_MAX`.
const OFFEN_MAX: usize = 60;
/// Längster Grund einer Ablehnung (wie die Route der Nachforderung).
const GRUND_MAX: usize = 200;
/// Längste Art im Zustand und im Rufnamen (die Nachforderung erlaubt 200).
const ART_MAX: usize = 40;
/// Höchstzahl der Rufnamen einer Zusage (wie `nachforderung::ZUSAGE_RUFNAMEN_MAX`).
const RUFNAMEN_MAX: i64 = 20;
/// Längste Zeit eines Parameters: ein Tag.
const SEKUNDEN_MAX: i64 = 24 * 60 * 60;
/// Nach einem Lesefehler (etwa Modul Nachforderungen aus) liest sie nur jeden so vielten Schritt.
const LESEN_NACH_FEHLER: i64 = 6;

/// Die gespielte Leitstelle.
pub struct Leitstelle;

/// Was das Drehbuch einstellt, mit den Vorgaben.
#[derive(Debug, Clone, PartialEq)]
struct Werte {
    bearbeitung_s: (i64, i64),
    ausruecken_s: (i64, i64),
    fahrzeit_s: (i64, i64),
    ablehnen_prozent: u8,
    kontingent: BTreeMap<String, i64>,
    adressaten: Vec<String>,
    eintreffen: bool,
}

impl Werte {
    fn aus(parameter: &Map<String, Value>) -> Self {
        let spanne = |schluessel: &str, vorgabe: (i64, i64)| {
            let Some([a, b]) = parameter
                .get(schluessel)
                .and_then(Value::as_array)
                .and_then(|l| <&[Value; 2]>::try_from(l.as_slice()).ok())
            else {
                return vorgabe;
            };
            match (a.as_i64(), b.as_i64()) {
                (Some(a), Some(b))
                    if (0..=SEKUNDEN_MAX).contains(&a) && (0..=SEKUNDEN_MAX).contains(&b) =>
                {
                    (a.min(b), a.max(b))
                }
                _ => vorgabe,
            }
        };
        let ablehnen_prozent = parameter
            .get("ablehnen")
            .and_then(Value::as_f64)
            .filter(|a| (0.0..=1.0).contains(a))
            .map_or(0, |a| (a * 100.0).round() as u8);
        let kontingent = parameter
            .get("kontingent")
            .and_then(Value::as_object)
            .map(|o| {
                o.iter()
                    .filter_map(|(art, n)| {
                        let n = n.as_i64().filter(|n| *n >= 0)?;
                        let art = art_schluessel(art);
                        (!art.is_empty()).then_some((art, n))
                    })
                    .collect()
            })
            .unwrap_or_default();
        let adressaten: Vec<String> = parameter
            .get("adressaten")
            .and_then(Value::as_array)
            .map(|l| {
                ADRESSATEN
                    .iter()
                    .filter(|a| l.iter().any(|v| v.as_str() == Some(a)))
                    .map(|a| a.to_string())
                    .collect()
            })
            .filter(|l: &Vec<String>| !l.is_empty())
            .unwrap_or_else(|| ADRESSATEN.iter().map(|a| a.to_string()).collect());
        Werte {
            bearbeitung_s: spanne("bearbeitung_s", (60, 180)),
            ausruecken_s: spanne("ausruecken_s", (30, 120)),
            fahrzeit_s: spanne("fahrzeit_s", (300, 900)),
            ablehnen_prozent,
            kontingent,
            adressaten,
            eintreffen: parameter
                .get("eintreffen")
                .and_then(Value::as_bool)
                .unwrap_or(true),
        }
    }
}

/// Schlüssel einer Art für Kontingent und Rufnummern: getrimmt, klein.
fn art_schluessel(art: &str) -> String {
    art.trim().to_lowercase()
}

/// Was die Leitstelle als Nächstes an einer Nachforderung tut.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Tun {
    Zusagen,
    Ablehnen,
    KeinKontingent,
    Unterwegs,
    Eintreffen,
}

/// Der Plan an einer Nachforderung: was, ab welcher Übungszeit, und bei einer Zusage die Menge.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Plan {
    tun: Tun,
    ab: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    anzahl: Option<i64>,
}

/// Eine offene Nachforderung, wie die Leitstelle sie sich merkt.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Offen {
    id: i64,
    /// Stand beim letzten Lesen bzw. nach der eigenen Handlung.
    stand: String,
    art: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    anzahl: Option<i64>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    sofort: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    plan: Option<Plan>,
    /// Für das Kontingent gehaltene Menge (eigene Zusage), bis sie eintrifft oder entfällt.
    #[serde(default, skip_serializing_if = "is_null")]
    reserviert: i64,
    /// Bei der Zusage gezogene Ausrück- und Fahrzeit in ms, damit das voraussichtliche Eintreffen
    /// zur späteren Meldung passt.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    ausruecken_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    fahrzeit_ms: Option<i64>,
    /// Die eigene Handlung zu diesem Stand wurde abgewiesen: nicht noch einmal, bis sich der
    /// Stand ändert.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    aufgegeben: bool,
}

fn is_null(n: &i64) -> bool {
    *n == 0
}

/// Zustand der Leitstelle in `uebung_rolle.lauf`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Zustand {
    #[serde(default)]
    offen: Vec<Offen>,
    /// Eingetroffene Menge je Art (für das Kontingent), nur wachsend.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    verbraucht: BTreeMap<String, i64>,
    /// Zuletzt vergebene Rufnummer je Art („Muster RTW 3“).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    rufnummer: BTreeMap<String, i64>,
    /// Lesefehler in Folge.
    #[serde(default, skip_serializing_if = "is_null")]
    fehler: i64,
    /// Ob schon einmal gelesen wurde (für den Zustandstext).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    gelesen: bool,
}

impl Zustand {
    fn laden(v: &Value) -> Self {
        serde_json::from_value(v.clone()).unwrap_or_default()
    }

    fn speichern(&self, v: &mut Value) {
        *v = serde_json::to_value(self).unwrap_or(Value::Null);
    }

    /// Noch zusagbare Menge der Art; `None` ohne Kontingent.
    fn frei(&self, werte: &Werte, art: &str, ausser: i64) -> Option<i64> {
        let schluessel = art_schluessel(art);
        let grenze = *werte.kontingent.get(&schluessel)?;
        let gehalten: i64 = self
            .offen
            .iter()
            .filter(|o| o.id != ausser && art_schluessel(&o.art) == schluessel)
            .map(|o| o.reserviert)
            .sum();
        let verbraucht = self.verbraucht.get(&schluessel).copied().unwrap_or(0);
        Some((grenze - verbraucht - gehalten).max(0))
    }
}

/// Stände, an denen die Leitstelle nichts mehr tut.
fn ist_abgeschlossen(stand: &str) -> bool {
    matches!(stand, "eingetroffen" | "abgelehnt" | "zurueckgezogen")
}

/// Sekunden aus einer Spanne als ms.
fn ziehe(zufall: &mut Zufall, (von, bis): (i64, i64)) -> i64 {
    zufall.zwischen(von, bis) * 1000
}

/// Ein Satz des Faktenblatts zu einer offenen Nachforderung (LLH-2722): Menge, Art, Stand und bei
/// Zusage oder Anfahrt das voraussichtliche Eintreffen, wie die Leitstelle es plant. Ihre
/// Entscheidung vor der Zusage verrät sie nicht („in Bearbeitung“).
fn nachforderung_fakt(werte: &Werte, o: &Offen, ms: i64) -> String {
    let was = match o.anzahl {
        Some(n) if n > 1 => format!("{n} × {}", o.art),
        _ => o.art.clone(),
    };
    let plan_ab = |tun: Tun| o.plan.as_ref().filter(|p| p.tun == tun).map(|p| p.ab);
    let (stand, eintreffen) = match o.stand.as_str() {
        "angefordert" => ("in Bearbeitung", None),
        "zugesagt" => (
            "zugesagt",
            plan_ab(Tun::Unterwegs)
                .map(|ab| ab + o.fahrzeit_ms.unwrap_or(0))
                .or_else(|| o.ausruecken_ms.zip(o.fahrzeit_ms).map(|(a, f)| ms + a + f)),
        ),
        "unterwegs" => (
            "unterwegs",
            plan_ab(Tun::Eintreffen).or_else(|| {
                werte
                    .eintreffen
                    .then(|| o.fahrzeit_ms.map(|f| ms + f))
                    .flatten()
            }),
        ),
        anders => (anders, None),
    };
    match eintreffen {
        Some(eta) => format!(
            "{was} {stand}, Eintreffen in etwa {} min",
            ((eta - ms).max(0) + 59_999) / 60_000
        )
        .replace("in etwa 0 min", "in Kürze"),
        None => format!("{was} {stand}"),
    }
}

impl Leitstelle {
    /// Plant den nächsten Schritt an einer Nachforderung, deren Stand neu ist.
    fn planen(
        &self,
        werte: &Werte,
        zustand: &Zustand,
        o: &mut Offen,
        zufall: &mut Zufall,
        ms: i64,
    ) {
        o.plan = match o.stand.as_str() {
            "angefordert" => {
                let mut dauer = ziehe(zufall, werte.bearbeitung_s);
                if o.sofort {
                    dauer /= 2;
                }
                let gewollt = o.anzahl.unwrap_or(1).max(1);
                // Was sie für diese Nachforderung schon hält (nach einer Rücknahme), zählt mit.
                let frei = zustand.frei(werte, &o.art, o.id);
                let (tun, anzahl) = match frei {
                    Some(0) => (Tun::KeinKontingent, None),
                    _ if zufall.chance(werte.ablehnen_prozent) => (Tun::Ablehnen, None),
                    Some(f) if f < gewollt => (Tun::Zusagen, Some(f)),
                    // Volle Zusage ohne Anzahl: der Server teilt nur bei weniger ab.
                    _ => (Tun::Zusagen, None),
                };
                if tun == Tun::Zusagen {
                    o.ausruecken_ms = Some(ziehe(zufall, werte.ausruecken_s));
                    o.fahrzeit_ms = Some(ziehe(zufall, werte.fahrzeit_s));
                }
                Some(Plan {
                    tun,
                    ab: ms + dauer,
                    anzahl,
                })
            }
            "zugesagt" => {
                let dauer = o
                    .ausruecken_ms
                    .take()
                    .unwrap_or_else(|| ziehe(zufall, werte.ausruecken_s));
                Some(Plan {
                    tun: Tun::Unterwegs,
                    ab: ms + dauer,
                    anzahl: None,
                })
            }
            "unterwegs" if werte.eintreffen => {
                let dauer = o
                    .fahrzeit_ms
                    .take()
                    .unwrap_or_else(|| ziehe(zufall, werte.fahrzeit_s));
                Some(Plan {
                    tun: Tun::Eintreffen,
                    ab: ms + dauer,
                    anzahl: None,
                })
            }
            _ => None,
        };
    }

    /// Die Handlung zu einem fälligen Plan.
    fn handlung(
        &self,
        stelle: &Stelle,
        zustand: &mut Zustand,
        o: &Offen,
        plan: &Plan,
        schritt: &Schritt,
    ) -> Handlung {
        let pfad = format!(
            "/api/incidents/{}/resource-requests/{}",
            stelle.einsatz_id, o.id
        );
        let stelle_name = stelle.rolle.as_str();
        match plan.tun {
            Tun::Zusagen => {
                let menge = plan.anzahl.or(o.anzahl).unwrap_or(1).clamp(1, RUFNAMEN_MAX);
                let schluessel = art_schluessel(&o.art);
                let nr = zustand.rufnummer.entry(schluessel).or_insert(0);
                let rufnamen: Vec<String> = (0..menge)
                    .map(|_| {
                        *nr += 1;
                        format!("Muster {} {}", o.art, nr)
                    })
                    .collect();
                let mut rumpf = json!({ "rufnamen": rufnamen });
                if let Some(a) = plan.anzahl {
                    rumpf["anzahl"] = json!(a);
                }
                // Je Wechsel kann ein Schritt vergehen, bis sie ihn meldet (unterwegs, eingetroffen):
                // mit diesem Puffer und auf die volle Minute aufgerundet, wie eine Leitstelle es
                // durchgibt, wird die Nachforderung nie vor ihrer Meldung „überfällig“.
                let bis_da_ms = o.ausruecken_ms.unwrap_or(0)
                    + o.fahrzeit_ms.unwrap_or(0)
                    + 2 * super::SCHRITT_MS;
                let minuten = (bis_da_ms + 59_999) / 60_000;
                if let Some(eta) = crate::zeit::plus_minuten(&schritt.jetzt, minuten) {
                    rumpf["eintreffen_erwartet_at"] = json!(eta);
                }
                Handlung::senden(
                    Method::POST,
                    format!("{pfad}/commitment"),
                    rumpf,
                    "nachforderung_zugesagt",
                )
            }
            Tun::Ablehnen | Tun::KeinKontingent => {
                let (anlass, schluessel) = if plan.tun == Tun::KeinKontingent {
                    (
                        "nachforderung_kein_kontingent",
                        "leitstelle_kein_kontingent",
                    )
                } else {
                    ("nachforderung_abgelehnt", "leitstelle_abgelehnt")
                };
                let grund = super::text::formuliert(
                    schluessel,
                    &[("stelle", stelle_name), ("art", o.art.as_str())],
                )
                .im_feld(super::wortlaut::WortlautFeld::Grund, GRUND_MAX);
                Handlung::senden(
                    Method::POST,
                    format!("{pfad}/decline"),
                    json!({ "grund": grund.text.chars().take(GRUND_MAX).collect::<String>() }),
                    anlass,
                )
                .mit_wortlaut(grund.wortlaut)
            }
            Tun::Unterwegs => Handlung::senden(
                Method::POST,
                format!("{pfad}/status"),
                json!({ "status": "unterwegs" }),
                "nachforderung_unterwegs",
            ),
            Tun::Eintreffen => Handlung::senden(
                Method::POST,
                format!("{pfad}/arrival"),
                json!({ "als": "melden" }),
                "nachforderung_eingetroffen",
            ),
        }
    }

    /// Übernimmt die gelesene Liste: neue und geänderte Nachforderungen, wegfallende vergessen.
    fn liste_uebernehmen(&self, werte: &Werte, zustand: &mut Zustand, liste: &[Value]) {
        let mut neu: Vec<Offen> = Vec::new();
        let mut zeilen: Vec<&Value> = liste
            .iter()
            .filter(|n| {
                n["adressat_kategorie"]
                    .as_str()
                    .is_some_and(|a| werte.adressaten.iter().any(|w| w == a))
            })
            .collect();
        zeilen.sort_by_key(|n| n["id"].as_i64().unwrap_or(i64::MAX));
        for n in zeilen {
            let (Some(id), Some(stand)) = (n["id"].as_i64(), n["status"].as_str()) else {
                continue;
            };
            let alt = zustand.offen.iter().find(|o| o.id == id).cloned();
            if ist_abgeschlossen(stand) {
                if let Some(o) = alt {
                    if stand == "eingetroffen" && o.reserviert > 0 {
                        *zustand
                            .verbraucht
                            .entry(art_schluessel(&o.art))
                            .or_insert(0) += o.reserviert;
                    }
                }
                continue;
            }
            let o = match alt {
                Some(mut o) if o.stand == stand => {
                    o.anzahl = n["anzahl"].as_i64();
                    o
                }
                Some(mut o) => {
                    o.stand = stand.to_string();
                    o.anzahl = n["anzahl"].as_i64();
                    o.plan = None;
                    o.aufgegeben = false;
                    if stand == "angefordert" {
                        // Zurückgenommen: die Zusage gilt nicht mehr.
                        o.reserviert = 0;
                    }
                    o
                }
                None => {
                    if neu.len() >= OFFEN_MAX {
                        continue;
                    }
                    Offen {
                        id,
                        stand: stand.to_string(),
                        art: n["art"]
                            .as_str()
                            .unwrap_or("")
                            .trim()
                            .chars()
                            .take(ART_MAX)
                            .collect(),
                        anzahl: n["anzahl"].as_i64(),
                        sofort: n["prioritaet"].as_str() == Some("sofort"),
                        plan: None,
                        reserviert: 0,
                        ausruecken_ms: None,
                        fahrzeit_ms: None,
                        aufgegeben: false,
                    }
                }
            };
            neu.push(o);
        }
        zustand.offen = neu;
        zustand.gelesen = true;
    }
}

impl Ablaufmodell for Leitstelle {
    fn schritt(
        &self,
        stelle: &Stelle,
        zustand_json: &mut Value,
        zufall: &mut Zufall,
        schritt: Schritt,
    ) -> Vec<Handlung> {
        let werte = Werte::aus(&stelle.parameter);
        let mut zustand = Zustand::laden(zustand_json);
        let ms = schritt.uebungszeit_ms;
        let mut handlungen = Vec::new();
        for i in 0..zustand.offen.len() {
            let mut o = zustand.offen[i].clone();
            if o.aufgegeben {
                continue;
            }
            if o.plan.is_none() {
                self.planen(&werte, &zustand, &mut o, zufall, ms);
                if let Some(p) = &o.plan {
                    if p.tun == Tun::Zusagen {
                        // Für das Kontingent ab der Entscheidung gehalten.
                        o.reserviert = p.anzahl.or(o.anzahl).unwrap_or(1).max(1);
                    }
                }
            }
            if let Some(plan) = o.plan.clone().filter(|p| p.ab <= ms) {
                handlungen.push(self.handlung(stelle, &mut zustand, &o, &plan, &schritt));
            }
            zustand.offen[i] = o;
        }
        // Zuletzt lesen: was sie eben tat, steht in der Antwort, und der nächste Schritt plant
        // aus dem Gelesenen. Nach einem Fehler seltener.
        if zustand.fehler == 0 || schritt.nr % LESEN_NACH_FEHLER == 0 {
            handlungen.push(Handlung::get(
                format!("/api/incidents/{}/resource-requests", stelle.einsatz_id),
                "nachforderungen_lesen",
            ));
        }
        zustand.speichern(zustand_json);
        handlungen
    }

    fn antwort(&self, stelle: &Stelle, zustand_json: &mut Value, h: &Handlung, e: &Ergebnis) {
        let werte = Werte::aus(&stelle.parameter);
        let mut zustand = Zustand::laden(zustand_json);
        if h.anlass == "nachforderungen_lesen" {
            match e.rumpf.as_array() {
                Some(liste) if e.status.is_success() => {
                    zustand.fehler = 0;
                    self.liste_uebernehmen(&werte, &mut zustand, liste);
                }
                _ => zustand.fehler += 1,
            }
            zustand.speichern(zustand_json);
            return;
        }
        // Eine eigene Handlung an einer Nachforderung: die Kennung steht im Pfad.
        let id = h
            .pfad
            .rsplit('/')
            .nth(1)
            .and_then(|s| s.parse::<i64>().ok());
        let Some(o) = zustand.offen.iter_mut().find(|o| Some(o.id) == id) else {
            return;
        };
        if e.status.is_success() {
            if let Some(stand) = e.rumpf["status"].as_str() {
                o.stand = stand.to_string();
            }
            o.plan = None;
            // Was eingetroffen ist, verbraucht das Kontingent; der nächste Lesevorgang vergisst
            // die Nachforderung.
            if o.stand == "eingetroffen" && o.reserviert > 0 {
                let (art, n) = (art_schluessel(&o.art), o.reserviert);
                o.reserviert = 0;
                *zustand.verbraucht.entry(art).or_insert(0) += n;
            }
        } else {
            o.aufgegeben = true;
            o.plan = None;
            if o.stand == "angefordert" {
                o.reserviert = 0;
            }
        }
        zustand.speichern(zustand_json);
    }

    fn faktenblatt(&self, stelle: &Stelle, zustand_json: &Value, ms: i64) -> Faktenblatt {
        let zustand = Zustand::laden(zustand_json);
        let werte = Werte::aus(&stelle.parameter);
        let fakten = if !zustand.gelesen || zustand.fehler > 0 {
            Vec::new()
        } else if zustand.offen.is_empty() {
            vec![Fakt::neu(
                FaktThema::Nachforderungen,
                "keine offenen Nachforderungen",
            )]
        } else {
            zustand
                .offen
                .iter()
                .map(|o| {
                    Fakt::neu(
                        FaktThema::Nachforderungen,
                        nachforderung_fakt(&werte, o, ms),
                    )
                    .geschuetzt(o.art.clone())
                })
                .collect()
        };
        Faktenblatt {
            stelle: stelle.rolle.clone(),
            fakten,
        }
    }

    fn lage(&self, _stelle: &Stelle, zustand_json: &Value) -> Option<String> {
        let zustand = Zustand::laden(zustand_json);
        if zustand.fehler > 0 {
            return Some("Nachforderungen nicht lesbar".into());
        }
        if !zustand.gelesen {
            return None;
        }
        let zahl = |stand: &str| zustand.offen.iter().filter(|o| o.stand == stand).count();
        let teile: Vec<String> = [
            ("angefordert", "angefordert"),
            ("zugesagt", "zugesagt"),
            ("unterwegs", "unterwegs"),
        ]
        .iter()
        .filter_map(|(stand, wort)| {
            let n = zahl(stand);
            (n > 0).then(|| format!("{n} {wort}"))
        })
        .collect();
        Some(if teile.is_empty() {
            "Keine offenen Nachforderungen".into()
        } else {
            teile.join(" · ")
        })
    }
}

#[cfg(test)]
mod tests;
