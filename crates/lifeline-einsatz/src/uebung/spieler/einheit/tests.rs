use super::*;
use crate::uebung::drehbuch::Rollenart;

/// Eine kleine Gegenstelle: beantwortet die Sicht aus festen Listen und nimmt jede schreibende
/// Handlung an. Aufträge lassen sich während des Laufs hinzufügen und wegnehmen.
struct Probe {
    stelle: Stelle,
    zustand: Value,
    zufall: Zufall,
    auftraege: Vec<Value>,
    einheit: Value,
    /// Geschriebenes: (Übungszeit in s, Anlass, Pfad, Rumpf).
    log: Vec<(i64, String, String, Value)>,
    abweisen: Option<(&'static str, StatusCode)>,
}

fn katalog() -> Value {
    json!([
        {"id": 11, "label": "1 – Frei auf Funk", "fms_anker": 1, "aktiv": true},
        {"id": 12, "label": "2 – Frei auf Wache", "fms_anker": 2, "aktiv": true},
        {"id": 13, "label": "3 – Auf Anfahrt", "fms_anker": 3, "aktiv": true},
        {"id": 14, "label": "4 – Am Einsatzort", "fms_anker": 4, "aktiv": true}
    ])
}

fn auftrag(id: i64, text: &str, prio: &str) -> Value {
    json!({
        "id": id, "lfd_nr": id + 100, "auftrag_text": text, "prioritaet": prio,
        "erteilt_at": format!("2026-12-29 10:00:{:02}", id), "vollzug_status": "offen",
        "bearbeitungsstatus": "offen",
        "empfaenger": [
            {"id": id * 10, "einheit_id": 99, "quittiert_at": null},
            {"id": id * 10 + 1, "einheit_id": 7, "quittiert_at": null}
        ]
    })
}

impl Probe {
    fn neu(parameter: Value, fahrzeuge: bool) -> Self {
        Self {
            stelle: Stelle {
                einsatz_id: 1,
                rolle: "Sanitätszug".into(),
                art: Rollenart::Einheit,
                uhs_id: None,
                einheit_id: Some(7),
                parameter: parameter.as_object().cloned().unwrap_or_default(),
            },
            zustand: Value::Null,
            zufall: Zufall::fuer_rolle(4711, "Sanitätszug"),
            auftraege: Vec::new(),
            einheit: json!({
                "id": 7, "name": "Sanitätszug Musterstadt",
                "fahrzeug_mitglieder": if fahrzeuge { json!([{"id": 1}]) } else { json!([]) },
                "status": {"quelle": "ohne"},
                "ist": {"fuehrer": 1, "unterfuehrer": 2, "mannschaft": 9}
            }),
            log: Vec::new(),
            abweisen: None,
        }
    }

    /// Schritte bis einschließlich Übungszeit `bis_s`.
    fn bis(&mut self, bis_s: i64) {
        let start = self.log_letzter_schritt();
        for nr in start..=bis_s * 1000 / SCHRITT_MS {
            self.schritt(nr);
        }
    }

    fn log_letzter_schritt(&self) -> i64 {
        self.zustand["_naechster"].as_i64().unwrap_or(0)
    }

    fn schritt(&mut self, nr: i64) {
        let s = Schritt {
            nr,
            uebungszeit_ms: nr * SCHRITT_MS,
            jetzt: "2026-12-29 10:00:00".into(),
        };
        let mut modell = self.zustand.clone();
        if let Some(o) = modell.as_object_mut() {
            o.remove("_naechster");
        }
        let handlungen = Einheit.schritt(&self.stelle, &mut modell, &mut self.zufall, s);
        for h in handlungen {
            let e = self.antworte(&h, nr * 10);
            Einheit.antwort(&self.stelle, &mut modell, &h, &e);
        }
        if !modell.is_object() {
            modell = json!({});
        }
        modell["_naechster"] = json!(nr + 1);
        self.zustand = modell;
    }

    fn antworte(&mut self, h: &Handlung, s: i64) -> Ergebnis {
        if h.methode == Method::GET {
            let rumpf = match h.anlass.as_str() {
                "sicht_katalog" => katalog(),
                "sicht_einheit" => json!([self.einheit.clone(), {"id": 8, "name": "Fremd"}]),
                "sicht_auftraege" => Value::Array(self.auftraege.clone()),
                _ => Value::Null,
            };
            return Ergebnis {
                status: StatusCode::OK,
                rumpf,
            };
        }
        let rumpf = h.rumpf.clone().unwrap_or(Value::Null);
        self.log
            .push((s, h.anlass.clone(), h.pfad.clone(), rumpf.clone()));
        if let Some((anlass, status)) = self.abweisen {
            if h.anlass.starts_with(anlass) {
                return Ergebnis {
                    status,
                    rumpf: Value::Null,
                };
            }
        }
        // Die Gegenstelle spielt nach, was die Handlung bewirkt.
        if h.anlass.starts_with("status_") {
            let id = rumpf["status_id"].as_i64().unwrap();
            self.einheit["status"] =
                json!({"quelle": "hand", "status": {"status_id": id, "label": format!("S{id}")}});
            return Ergebnis {
                status: StatusCode::OK,
                rumpf: self.einheit.clone(),
            };
        }
        if h.anlass == "auftrag_quittiert" {
            for a in &mut self.auftraege {
                for e in a["empfaenger"].as_array_mut().unwrap() {
                    if h.pfad.contains(&format!("/recipients/{}/", e["id"])) {
                        e["quittiert_at"] = json!("2026-12-29 10:01:00");
                    }
                }
            }
        }
        if rumpf["status"] == "vollzogen" {
            let id = auftrag_id(&h.pfad).unwrap();
            self.auftraege.retain(|a| a["id"].as_i64() != Some(id));
        }
        Ergebnis {
            status: StatusCode::OK,
            rumpf: Value::Null,
        }
    }

    fn anlaesse(&self) -> Vec<(i64, &str)> {
        self.log
            .iter()
            .map(|(s, a, _, _)| (*s, a.as_str()))
            .collect()
    }
}

#[test]
fn werte_mit_vorgaben_und_grenzen() {
    let w = Werte::aus(&Map::new());
    assert_eq!(w.rueckmeldung_min, 45);
    assert_eq!(w.ueberfaellig_prozent, 20);
    assert_eq!(w.auftrag_min, (10, 30));
    assert_eq!(w.anfahrt_min, None);
    let w = Werte::aus(
        json!({"rueckmeldung_min": 30, "ueberfaellig": 0, "auftrag_min": [20, 5], "anfahrt_min": 8})
            .as_object()
            .unwrap(),
    );
    assert_eq!(
        w,
        Werte {
            rueckmeldung_min: 30,
            ueberfaellig_prozent: 0,
            auftrag_min: (5, 20),
            anfahrt_min: Some(8),
        }
    );
    // Unsinn fällt auf die Vorgabe.
    let w = Werte::aus(
        json!({"rueckmeldung_min": -3, "ueberfaellig": 4, "auftrag_min": "lang"})
            .as_object()
            .unwrap(),
    );
    assert_eq!((w.rueckmeldung_min, w.ueberfaellig_prozent), (45, 20));
    assert_eq!(w.auftrag_min, (10, 30));
}

#[test]
fn anfrage_an_ganzen_woertern() {
    assert!(ist_anfrage("Lage melden"));
    assert!(ist_anfrage("Bitte Sachstand an EL"));
    assert!(ist_anfrage("Rückmeldung zur Kellerweg-Lage"));
    assert!(!ist_anfrage("Sandsäcke an der Anlage verbauen"));
    assert!(!ist_anfrage("Melden Sie sich im Bereitstellungsraum"));
    // Melden mit erkanntem Thema (LLH-2722).
    assert!(ist_anfrage("Melden Sie Stärke und Auftrag"));
    assert!(ist_anfrage("Status mitteilen"));
}

#[test]
fn auftrag_quittiert_bearbeitet_und_erledigt() {
    let mut p = Probe::neu(json!({"ueberfaellig": 0, "rueckmeldung_min": 600}), false);
    p.bis(60);
    assert!(p.log.is_empty(), "ohne Auftrag nichts: {:?}", p.anlaesse());
    p.auftraege
        .push(auftrag(1, "Keller im Kellerweg auspumpen", "normal"));
    p.bis(3 * 3600);
    let anlaesse: Vec<&str> = p.anlaesse().iter().map(|(_, a)| *a).collect();
    assert_eq!(
        anlaesse,
        [
            "auftrag_quittiert",
            "auftrag_in_arbeit",
            "status_anfahrt",
            "status_vorort",
            "auftrag_vollzogen",
            "status_frei"
        ]
    );
    let zeit = |a: &str| p.anlaesse().iter().find(|(_, x)| *x == a).unwrap().0;
    // Gesehen ab T+90 s (Lesetakt 30 s), quittiert 20–90 s danach, eigene Empfängerzeile.
    let q = zeit("auftrag_quittiert");
    assert!((90 + 20..=90 + 90).contains(&q), "{q}");
    assert!(p.log[0].2.ends_with("/tasks/1/recipients/11/acknowledge"));
    let start = zeit("auftrag_in_arbeit");
    let ende = zeit("auftrag_vollzogen");
    assert!(
        (10 * 60..=30 * 60).contains(&(ende - start)),
        "{}",
        ende - start
    );
    assert!(zeit("status_vorort") - start >= 120);
    assert_eq!(
        p.log[4].3["vollzugsmeldung"],
        "Sanitätszug Musterstadt: Auftrag erledigt, wieder einsatzbereit."
    );
    assert_eq!(
        [
            p.log[2].3["status_id"].clone(),
            p.log[3].3["status_id"].clone(),
            p.log[5].3["status_id"].clone()
        ],
        [json!(13), json!(14), json!(11)]
    );
    assert!(Einheit
        .lage(&p.stelle, &p.zustand)
        .unwrap()
        .starts_with("bereit"));
}

#[test]
fn auftraege_nacheinander_und_sofort_schneller() {
    let mut p = Probe::neu(json!({"ueberfaellig": 0, "rueckmeldung_min": 600}), false);
    p.auftraege.push(auftrag(2, "Zweiter", "normal"));
    p.auftraege.push(auftrag(1, "Erster", "sofort"));
    p.bis(30);
    let lage = Einheit.lage(&p.stelle, &p.zustand).unwrap();
    assert!(lage.contains("2 wartet"), "{lage}");
    p.bis(4 * 3600);
    let reihe: Vec<(String, String)> = p
        .log
        .iter()
        .filter(|(_, a, _, _)| a.starts_with("auftrag_"))
        .map(|(_, a, pfad, _)| (a.clone(), pfad.split('/').nth(5).unwrap().to_string()))
        .collect();
    // Beide werden quittiert, bearbeitet in Reihenfolge des Erteilens (1 vor 2).
    let in_arbeit: Vec<&str> = reihe
        .iter()
        .filter(|(a, _)| a == "auftrag_in_arbeit")
        .map(|(_, id)| id.as_str())
        .collect();
    assert_eq!(in_arbeit, ["1", "2"]);
    let quittung_sofort = p
        .log
        .iter()
        .find(|(_, a, pfad, _)| a == "auftrag_quittiert" && pfad.contains("/tasks/1/"))
        .unwrap()
        .0;
    assert!(quittung_sofort <= 30 + 30, "{quittung_sofort}");
}

#[test]
fn weggefallener_auftrag_endet_und_meldet_frei() {
    let mut p = Probe::neu(json!({"ueberfaellig": 0, "rueckmeldung_min": 600}), false);
    p.auftraege.push(auftrag(1, "Auspumpen", "normal"));
    p.bis(400);
    assert!(p.anlaesse().iter().any(|(_, a)| *a == "status_anfahrt"));
    p.auftraege.clear(); // aufgehoben
    p.bis(3 * 3600);
    let nach: Vec<&str> = p
        .anlaesse()
        .iter()
        .filter(|(s, _)| *s > 400)
        .map(|(_, a)| *a)
        .collect();
    assert_eq!(nach, ["status_frei"]);
}

#[test]
fn anfrage_gibt_lagemeldung() {
    let mut p = Probe::neu(
        json!({"ueberfaellig": 0, "rueckmeldung_min": 600, "auftrag_min": [60, 60]}),
        false,
    );
    p.auftraege.push(auftrag(1, "Auspumpen", "normal"));
    p.bis(900);
    p.auftraege.push(auftrag(2, "Lage melden", "normal"));
    p.bis(1500);
    let laufend = p.anlaesse().iter().any(|(_, a)| *a == "auftrag_vollzogen");
    assert!(
        !laufend,
        "Auftrag 1 läuft noch, die Anfrage wartet nicht auf ihn"
    );
    let (_, _, _, lm) = p
        .log
        .iter()
        .find(|(_, a, _, _)| a == "lagemeldung")
        .expect("Lagemeldung");
    assert_eq!(lm["meldungsart"], "lagemeldung");
    assert_eq!(lm["absender"], "Sanitätszug Musterstadt");
    assert_eq!(
        lm["inhalt"],
        "Sanitätszug Musterstadt: Status S14, arbeiten an Auftrag 101, Stärke 1/2/9/12."
    );
    let v = p
        .log
        .iter()
        .find(|(_, a, _, _)| a == "anfrage_vollzogen")
        .unwrap();
    assert!(v.2.ends_with("/tasks/2/execution"));
    assert_eq!(
        v.3["vollzugsmeldung"],
        "Sanitätszug Musterstadt: Lage gemeldet."
    );
}

/// Ein Auftrag, der nach bestimmten Themen fragt, bekommt nur diese aus dem Faktenblatt
/// (LLH-2722).
#[test]
fn anfrage_nach_staerke_nennt_nur_die_staerke() {
    let mut p = Probe::neu(
        json!({"ueberfaellig": 0, "rueckmeldung_min": 600, "auftrag_min": [60, 60]}),
        false,
    );
    p.auftraege
        .push(auftrag(2, "Melden Sie Ihre Stärke", "normal"));
    p.bis(600);
    let (_, _, _, lm) = p
        .log
        .iter()
        .find(|(_, a, _, _)| a == "lagemeldung")
        .expect("Lagemeldung");
    assert_eq!(lm["inhalt"], "Sanitätszug Musterstadt: Stärke 1/2/9/12.");
}

#[test]
fn rueckmeldung_im_abstand_und_mal_ueberfaellig() {
    // Nie verspätet: jede innerhalb 80–120 % von 30 min.
    let mut p = Probe::neu(json!({"ueberfaellig": 0, "rueckmeldung_min": 30}), false);
    p.bis(6 * 3600);
    let zeiten: Vec<i64> = p
        .anlaesse()
        .iter()
        .filter(|(_, a)| *a == "rueckmeldung")
        .map(|(s, _)| *s)
        .collect();
    assert!(zeiten.len() >= 9, "{zeiten:?}");
    let mut vorher = 0;
    for z in &zeiten {
        assert!(
            (24 * 60..=36 * 60 + 10).contains(&(z - vorher)),
            "{zeiten:?}"
        );
        vorher = *z;
    }
    assert_eq!(
        p.log[0].3["inhalt"],
        "Sanitätszug Musterstadt: Einsatzbereit, keine besonderen Vorkommnisse."
    );
    assert_eq!(p.log[0].3["meldungsart"], "rueckmeldung");
    // Immer verspätet: jede 1,5- bis 2-fach.
    let mut p = Probe::neu(json!({"ueberfaellig": 1, "rueckmeldung_min": 30}), false);
    p.bis(6 * 3600);
    let mut vorher = 0;
    for (s, a) in p.anlaesse() {
        if a == "rueckmeldung" {
            assert!((45 * 60..=60 * 60 + 10).contains(&(s - vorher)));
            vorher = s;
        }
    }
    // Vorgabe 20 %: über einen langen Lauf kommen verspätete und pünktliche vor.
    let mut p = Probe::neu(json!({"rueckmeldung_min": 10}), false);
    p.bis(24 * 3600);
    let mut vorher = 0;
    let (mut puenktlich, mut spaet) = (0, 0);
    for (s, a) in p.anlaesse() {
        if a == "rueckmeldung" {
            if s - vorher > 13 * 60 {
                spaet += 1;
            } else {
                puenktlich += 1;
            }
            vorher = s;
        }
    }
    assert!(
        spaet > 0 && puenktlich > spaet * 2,
        "{puenktlich} / {spaet}"
    );
}

#[test]
fn mit_fahrzeugen_kein_status() {
    let mut p = Probe::neu(json!({"ueberfaellig": 0, "rueckmeldung_min": 600}), true);
    p.auftraege.push(auftrag(1, "Auspumpen", "normal"));
    p.bis(3 * 3600);
    let anlaesse: Vec<&str> = p.anlaesse().iter().map(|(_, a)| *a).collect();
    assert_eq!(
        anlaesse,
        [
            "auftrag_quittiert",
            "auftrag_in_arbeit",
            "auftrag_vollzogen"
        ]
    );
}

#[test]
fn status_abgewiesen_heisst_fahrzeuge() {
    let mut p = Probe::neu(json!({"ueberfaellig": 0, "rueckmeldung_min": 600}), false);
    // Abgewiesener Status (422, etwa inzwischen mit Fahrzeugen) hält den Auftrag nicht auf, und
    // jeder Wechsel wird nur einmal versucht.
    p.abweisen = Some(("status_", StatusCode::UNPROCESSABLE_ENTITY));
    p.auftraege.push(auftrag(1, "Auspumpen", "normal"));
    p.bis(3 * 3600);
    let anlaesse: Vec<&str> = p.anlaesse().iter().map(|(_, a)| *a).collect();
    assert_eq!(
        anlaesse,
        [
            "auftrag_quittiert",
            "auftrag_in_arbeit",
            "status_anfahrt",
            "status_vorort",
            "auftrag_vollzogen",
            "status_frei"
        ]
    );
}

#[test]
fn abgewiesene_quittung_versucht_es_nicht_endlos() {
    let mut p = Probe::neu(json!({"ueberfaellig": 0, "rueckmeldung_min": 600}), false);
    p.abweisen = Some(("auftrag_quittiert", StatusCode::NOT_FOUND));
    p.auftraege.push(auftrag(1, "Auspumpen", "normal"));
    p.bis(3600);
    let anlaesse: Vec<&str> = p.anlaesse().iter().map(|(_, a)| *a).collect();
    assert_eq!(anlaesse, ["auftrag_quittiert"]);
}

#[test]
fn anfahrt_zu_beginn() {
    let mut p = Probe::neu(
        json!({"ueberfaellig": 0, "rueckmeldung_min": 600, "anfahrt_min": 5}),
        false,
    );
    p.bis(600);
    let anlaesse = p.anlaesse();
    assert_eq!(
        anlaesse,
        [
            (10, "status_anfahrt"),
            (300, "status_vorort"),
            (300, "eingetroffen")
        ]
    );
    assert_eq!(
        p.log[2].3["inhalt"],
        "Sanitätszug Musterstadt: Am Einsatzort eingetroffen."
    );
}

#[test]
fn gleicher_zufall_gleicher_ablauf_und_zustand_bleibt_klein() {
    let lauf = |seed: u64| {
        let mut p = Probe::neu(json!({}), false);
        p.zufall = Zufall::fuer_rolle(seed, "Sanitätszug");
        for i in 1..=25 {
            p.auftraege.push(auftrag(i, "Auspumpen", "normal"));
        }
        p.bis(2 * 3600);
        let groesse = serde_json::to_string(&p.zustand).unwrap().len();
        assert!(groesse < 4 * 1024, "{groesse}");
        p.log
    };
    assert_eq!(lauf(1), lauf(1));
    assert_ne!(lauf(1), lauf(2));
}
