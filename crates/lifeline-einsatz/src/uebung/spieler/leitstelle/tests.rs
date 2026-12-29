//! Das Modell der Leitstelle ohne Datenbank: ein kleiner Nachbau der Nachforderungsrouten
//! antwortet auf die Handlungen. Den Weg durch den echten Router prüft
//! `tests/uebung_leitstelle.rs`.

use axum::http::StatusCode;
use serde_json::{json, Map, Value};

use super::*;
use crate::uebung::drehbuch::Rollenart;
use crate::uebung::spieler::SCHRITT_MS;

const E: i64 = 7;

fn stelle(parameter: Value) -> Stelle {
    Stelle {
        einsatz_id: E,
        rolle: "Leitstelle".into(),
        art: Rollenart::Leitstelle,
        uhs_id: None,
        einheit_id: None,
        parameter: parameter.as_object().cloned().unwrap_or_default(),
    }
}

/// Nachbau der Nachforderungen des Einsatzes: Liste, Zusage (mit Teilung), Ablehnung, Stand,
/// Eintreffen. Hält fest, was die Leitstelle getan hat.
#[derive(Default)]
struct Server {
    liste: Vec<Value>,
    getan: Vec<(i64, String, i64)>,
    ablehnen_scheitert: bool,
}

impl Server {
    fn anlegen(&mut self, id: i64, art: &str, anzahl: Option<i64>, adressat: &str, prio: &str) {
        self.liste.push(json!({
            "id": id, "art": art, "anzahl": anzahl, "status": "angefordert",
            "adressat_kategorie": adressat, "prioritaet": prio,
        }));
    }

    fn setze(&mut self, id: i64, status: &str) {
        let n = self.liste.iter_mut().find(|n| n["id"] == id).unwrap();
        n["status"] = json!(status);
    }

    fn status(&self, id: i64) -> String {
        self.liste.iter().find(|n| n["id"] == id).unwrap()["status"]
            .as_str()
            .unwrap()
            .to_string()
    }

    fn antworte(&mut self, h: &Handlung, ms: i64) -> Ergebnis {
        let ok = |v: Value| Ergebnis {
            status: StatusCode::OK,
            rumpf: v,
        };
        let nein = Ergebnis {
            status: StatusCode::UNPROCESSABLE_ENTITY,
            rumpf: Value::Null,
        };
        if h.methode == Method::GET {
            assert_eq!(h.pfad, format!("/api/incidents/{E}/resource-requests"));
            return ok(Value::Array(self.liste.clone()));
        }
        let teile: Vec<&str> = h.pfad.rsplit('/').collect();
        let (aktion, id) = (teile[0], teile[1].parse::<i64>().unwrap());
        let rumpf = h.rumpf.clone().unwrap_or(Value::Null);
        let stand = self.status(id);
        let neu = match (aktion, stand.as_str()) {
            ("commitment", "angefordert") => {
                let angefordert =
                    self.liste.iter().find(|n| n["id"] == id).unwrap()["anzahl"].as_i64();
                if let (Some(z), Some(a)) = (rumpf["anzahl"].as_i64(), angefordert) {
                    assert!(z <= a);
                    if z < a {
                        let rest = self
                            .liste
                            .iter()
                            .map(|n| n["id"].as_i64().unwrap())
                            .max()
                            .unwrap()
                            + 1;
                        let mut r = self.liste.iter().find(|n| n["id"] == id).unwrap().clone();
                        r["id"] = json!(rest);
                        r["anzahl"] = json!(a - z);
                        self.liste.push(r);
                        let n = self.liste.iter_mut().find(|n| n["id"] == id).unwrap();
                        n["anzahl"] = json!(z);
                    }
                }
                "zugesagt"
            }
            ("decline", "angefordert" | "zugesagt" | "unterwegs") if !self.ablehnen_scheitert => {
                "abgelehnt"
            }
            ("status", "zugesagt") if rumpf["status"] == "unterwegs" => "unterwegs",
            ("arrival", "zugesagt" | "unterwegs") if rumpf["als"] == "melden" => "eingetroffen",
            _ => return nein,
        };
        self.setze(id, neu);
        self.getan.push((id, aktion.to_string(), ms));
        ok(self.liste.iter().find(|n| n["id"] == id).unwrap().clone())
    }
}

/// Lässt die Leitstelle von Schritt 0 bis einschließlich `bis_ms` laufen; liefert alle Handlungen.
fn laufen(
    stelle: &Stelle,
    server: &mut Server,
    zustand: &mut Value,
    zufall: &mut Zufall,
    von_ms: i64,
    bis_ms: i64,
) -> Vec<(i64, Handlung)> {
    let mut alle = Vec::new();
    let mut ms = von_ms;
    while ms <= bis_ms {
        let schritt = Schritt {
            nr: ms / SCHRITT_MS,
            uebungszeit_ms: ms,
            jetzt: "2026-12-29 12:00:00".into(),
        };
        for h in Leitstelle.schritt(stelle, zustand, zufall, schritt) {
            let e = server.antworte(&h, ms);
            Leitstelle.antwort(stelle, zustand, &h, &e);
            alle.push((ms, h));
        }
        ms += SCHRITT_MS;
    }
    alle
}

fn feste_zeiten() -> Value {
    json!({ "bearbeitung_s": [60, 60], "ausruecken_s": [30, 30], "fahrzeit_s": [300, 300] })
}

#[test]
fn sagt_zu_meldet_unterwegs_und_eingetroffen_nach_den_zeiten() {
    let s = stelle(feste_zeiten());
    let mut server = Server::default();
    server.anlegen(1, "RTW", Some(2), "leitstelle", "normal");
    let (mut z, mut zufall) = (Value::Null, Zufall::fuer_rolle(1, "Leitstelle"));
    let alle = laufen(&s, &mut server, &mut z, &mut zufall, 0, 600_000);
    // Gelesen in Schritt 0, geplant in Schritt 1 (10 s), zugesagt nach 60 s, unterwegs 30 s nach
    // dem Schritt danach, eingetroffen 300 s nach dem nächsten.
    assert_eq!(
        server.getan,
        vec![
            (1, "commitment".into(), 70_000),
            (1, "status".into(), 110_000),
            (1, "arrival".into(), 420_000),
        ]
    );
    let zusage = alle
        .iter()
        .find(|(_, h)| h.anlass == "nachforderung_zugesagt")
        .unwrap();
    let rumpf = zusage.1.rumpf.as_ref().unwrap();
    assert_eq!(rumpf["rufnamen"], json!(["Muster RTW 1", "Muster RTW 2"]));
    assert!(rumpf.get("anzahl").is_none(), "volle Zusage ohne Anzahl");
    // 30 s + 300 s, auf die Minute aufgerundet: 6 min.
    assert_eq!(rumpf["eintreffen_erwartet_at"], "2026-12-29 12:06:00");
    assert_eq!(server.status(1), "eingetroffen");
    assert_eq!(
        Leitstelle.lage(&s, &z).as_deref(),
        Some("Keine offenen Nachforderungen")
    );
}

#[test]
fn ablehnquote_eins_lehnt_mit_grund_ab() {
    let mut p = feste_zeiten();
    p["ablehnen"] = json!(1.0);
    let s = stelle(p);
    let mut server = Server::default();
    server.anlegen(1, "Betreuungszug", None, "uebergeordnet", "normal");
    let (mut z, mut zufall) = (Value::Null, Zufall::fuer_rolle(1, "Leitstelle"));
    let alle = laufen(&s, &mut server, &mut z, &mut zufall, 0, 120_000);
    assert_eq!(server.getan, vec![(1, "decline".into(), 70_000)]);
    let h = &alle
        .iter()
        .find(|(_, h)| h.anlass == "nachforderung_abgelehnt")
        .unwrap()
        .1;
    assert_eq!(
        h.rumpf.as_ref().unwrap()["grund"],
        "Leitstelle: Anforderung derzeit nicht möglich, keine Kräfte frei."
    );
}

#[test]
fn kontingent_teilt_zu_und_lehnt_den_rest_ab() {
    let mut p = feste_zeiten();
    p["kontingent"] = json!({ "rtw": 1 });
    let s = stelle(p);
    let mut server = Server::default();
    server.anlegen(1, "RTW", Some(2), "leitstelle", "normal");
    let (mut z, mut zufall) = (Value::Null, Zufall::fuer_rolle(1, "Leitstelle"));
    let alle = laufen(&s, &mut server, &mut z, &mut zufall, 0, 900_000);
    let zusage = alle
        .iter()
        .find(|(_, h)| h.anlass == "nachforderung_zugesagt")
        .unwrap();
    assert_eq!(zusage.1.rumpf.as_ref().unwrap()["anzahl"], 1);
    assert_eq!(
        zusage.1.rumpf.as_ref().unwrap()["rufnamen"],
        json!(["Muster RTW 1"])
    );
    // Der abgeteilte Rest (2) bekommt keinen RTW mehr.
    assert_eq!(server.status(2), "abgelehnt");
    let grund = &alle
        .iter()
        .find(|(_, h)| h.anlass == "nachforderung_kein_kontingent")
        .unwrap()
        .1;
    assert_eq!(
        grund.rumpf.as_ref().unwrap()["grund"],
        "Leitstelle: Keine weiteren RTW verfügbar."
    );
    assert_eq!(server.status(1), "eingetroffen");
    // Auch nach dem Eintreffen bleibt das Kontingent verbraucht.
    server.anlegen(3, "rtw", None, "leitstelle", "normal");
    laufen(&s, &mut server, &mut z, &mut zufall, 910_000, 1_000_000);
    assert_eq!(server.status(3), "abgelehnt");
}

#[test]
fn zurueckgezogene_vergisst_sie_von_hand_zugesagte_fuehrt_sie_weiter() {
    let s = stelle(feste_zeiten());
    let mut server = Server::default();
    server.anlegen(1, "RTW", None, "leitstelle", "normal");
    server.anlegen(2, "KTW", None, "leitstelle", "normal");
    let (mut z, mut zufall) = (Value::Null, Zufall::fuer_rolle(1, "Leitstelle"));
    laufen(&s, &mut server, &mut z, &mut zufall, 0, 20_000);
    server.setze(1, "zurueckgezogen");
    server.setze(2, "zugesagt");
    laufen(&s, &mut server, &mut z, &mut zufall, 30_000, 600_000);
    let getan: Vec<_> = server
        .getan
        .iter()
        .map(|(id, a, _)| (*id, a.as_str()))
        .collect();
    assert_eq!(getan, vec![(2, "status"), (2, "arrival")]);
}

#[test]
fn sofort_halbiert_die_bearbeitung() {
    let s = stelle(feste_zeiten());
    let mut server = Server::default();
    server.anlegen(1, "RTW", None, "leitstelle", "sofort");
    let (mut z, mut zufall) = (Value::Null, Zufall::fuer_rolle(1, "Leitstelle"));
    laufen(&s, &mut server, &mut z, &mut zufall, 0, 60_000);
    assert_eq!(server.getan[0], (1, "commitment".into(), 40_000));
}

#[test]
fn adressaten_und_eintreffen_lassen_sich_einschraenken() {
    let mut p = feste_zeiten();
    p["adressaten"] = json!(["leitstelle"]);
    p["eintreffen"] = json!(false);
    let s = stelle(p);
    let mut server = Server::default();
    server.anlegen(1, "RTW", None, "leitstelle", "normal");
    server.anlegen(2, "THW", None, "andere_bos", "normal");
    let (mut z, mut zufall) = (Value::Null, Zufall::fuer_rolle(1, "Leitstelle"));
    laufen(&s, &mut server, &mut z, &mut zufall, 0, 900_000);
    assert_eq!(server.status(1), "unterwegs", "kein Eintreffen");
    assert_eq!(server.status(2), "angefordert", "fremder Adressat");
    assert_eq!(Leitstelle.lage(&s, &z).as_deref(), Some("1 unterwegs"));
}

#[test]
fn abgewiesene_handlung_wird_nicht_wiederholt() {
    let mut p = feste_zeiten();
    p["ablehnen"] = json!(1.0);
    let s = stelle(p);
    let mut server = Server {
        ablehnen_scheitert: true,
        ..Server::default()
    };
    server.anlegen(1, "RTW", None, "leitstelle", "normal");
    let (mut z, mut zufall) = (Value::Null, Zufall::fuer_rolle(1, "Leitstelle"));
    let alle = laufen(&s, &mut server, &mut z, &mut zufall, 0, 300_000);
    let versuche = alle
        .iter()
        .filter(|(_, h)| h.anlass == "nachforderung_abgelehnt")
        .count();
    assert_eq!(versuche, 1);
    // Ändern die Übenden den Stand, plant sie neu.
    server.setze(1, "zugesagt");
    laufen(&s, &mut server, &mut z, &mut zufall, 310_000, 400_000);
    assert_eq!(server.status(1), "unterwegs");
}

#[test]
fn unbrauchbare_parameter_fallen_auf_die_vorgaben() {
    let mut m = Map::new();
    m.insert("bearbeitung_s".into(), json!([5]));
    m.insert("ausruecken_s".into(), json!([-1, 3]));
    m.insert("fahrzeit_s".into(), json!("lang"));
    m.insert("ablehnen".into(), json!(2));
    m.insert("kontingent".into(), json!({"RTW": -1, " ": 2, "KTW ": 3}));
    m.insert("adressaten".into(), json!(["polizei"]));
    m.insert("eintreffen".into(), json!("ja"));
    let w = Werte::aus(&m);
    assert_eq!(w.bearbeitung_s, (60, 180));
    assert_eq!(w.ausruecken_s, (30, 120));
    assert_eq!(w.fahrzeit_s, (300, 900));
    assert_eq!(w.ablehnen_prozent, 0);
    assert_eq!(w.kontingent, [("ktw".to_string(), 3)].into_iter().collect());
    assert_eq!(w.adressaten.len(), 4);
    assert!(w.eintreffen);
    // Vertauschte Grenzen werden getauscht.
    m.insert("bearbeitung_s".into(), json!([90, 30]));
    assert_eq!(Werte::aus(&m).bearbeitung_s, (30, 90));
}

#[test]
fn gleicher_startwert_gleiche_handlungen_anderer_anders() {
    let s = stelle(json!({}));
    let lauf = |seed: u64| {
        let mut server = Server::default();
        for i in 1..=5 {
            server.anlegen(i, "RTW", Some(i), "leitstelle", "normal");
        }
        let (mut z, mut zufall) = (Value::Null, Zufall::fuer_rolle(seed, "Leitstelle"));
        laufen(&s, &mut server, &mut z, &mut zufall, 0, 1_800_000);
        server.getan
    };
    assert_eq!(lauf(11), lauf(11));
    assert_ne!(lauf(11), lauf(12));
}

#[test]
fn lesefehler_liest_seltener_und_meldet_es() {
    let s = stelle(json!({}));
    let mut z = Value::Null;
    let mut zufall = Zufall::fuer_rolle(1, "Leitstelle");
    let schritt = |nr: i64| Schritt {
        nr,
        uebungszeit_ms: nr * SCHRITT_MS,
        jetzt: "2026-12-29 12:00:00".into(),
    };
    let h = Leitstelle.schritt(&s, &mut z, &mut zufall, schritt(0));
    assert_eq!(h.len(), 1);
    Leitstelle.antwort(
        &s,
        &mut z,
        &h[0],
        &Ergebnis {
            status: StatusCode::FORBIDDEN,
            rumpf: Value::Null,
        },
    );
    assert_eq!(
        Leitstelle.lage(&s, &z).as_deref(),
        Some("Nachforderungen nicht lesbar")
    );
    assert!(Leitstelle
        .schritt(&s, &mut z, &mut zufall, schritt(1))
        .is_empty());
    assert_eq!(
        Leitstelle
            .schritt(&s, &mut z, &mut zufall, schritt(6))
            .len(),
        1
    );
}

#[test]
fn bausteine_sind_ueber_text_erreichbar() {
    for (anlass, _) in BAUSTEINE {
        assert!(
            crate::uebung::spieler::text::baustein(anlass).is_some(),
            "{anlass}"
        );
    }
}

/// Das Faktenblatt (LLH-2722): leer, solange nichts gelesen ist; dann je offene Nachforderung
/// Stand und erwartetes Eintreffen, am Ende „keine offenen Nachforderungen“.
#[test]
fn faktenblatt_nennt_stand_und_eintreffen() {
    let s = stelle(feste_zeiten());
    let (mut z, mut zufall) = (Value::Null, Zufall::fuer_rolle(1, "Leitstelle"));
    assert!(Leitstelle.faktenblatt(&s, &z, 0).fakten.is_empty());
    let mut server = Server::default();
    server.anlegen(1, "RTW", Some(2), "leitstelle", "normal");
    laufen(&s, &mut server, &mut z, &mut zufall, 0, 0);
    let texte = |z: &Value, ms: i64| -> Vec<String> {
        Leitstelle
            .faktenblatt(&s, z, ms)
            .fakten
            .into_iter()
            .map(|f| f.text)
            .collect()
    };
    assert_eq!(texte(&z, 0), ["2 × RTW in Bearbeitung"]);
    laufen(&s, &mut server, &mut z, &mut zufall, SCHRITT_MS, 80_000);
    assert_eq!(
        texte(&z, 80_000),
        ["2 × RTW zugesagt, Eintreffen in etwa 6 min"]
    );
    laufen(&s, &mut server, &mut z, &mut zufall, 90_000, 600_000);
    let blatt = Leitstelle.faktenblatt(&s, &z, 600_000);
    assert_eq!(blatt.stelle, "Leitstelle");
    assert_eq!(
        blatt.fakten,
        [Fakt::neu(
            FaktThema::Nachforderungen,
            "keine offenen Nachforderungen"
        )]
    );
}
