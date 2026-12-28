//! Geführte Vorsichtung der Helfer-App (Zunder LLH-2449, Entwurf
//! `/mnt/project-files/LLH-2449/entwurf.md`).
//!
//! Die Helfer-App kann eine Sichtung Schritt für Schritt nach einem Vorsichtungsverfahren
//! (mSTaRT, PRIOR, tacSTART) führen. Am Ende schlägt das Verfahren eine Kategorie vor; bestätigt
//! die Helferin den Vorschlag, gehen Verfahren, Grund (der Schritt, an dem die Checkliste endete)
//! und „Blutung gestoppt“ mit der Sichtung an den Hub.
//!
//! Einzige Quelle der Abläufe ist `vorsichtung.json` neben dieser Datei: Der Server liest sie hier,
//! die Oberfläche im Verlauf der Person, Swift und Kotlin erzeugt `scripts/vorsichtung-nativ.mjs`.
//! Dieses Modul prüft eine gesendete Vorsichtung gegen die Datei ([`pruefe`]): Das Verfahren muss
//! bekannt sein, der Grund ein Frage-Schritt des Verfahrens oder `sonst`, und die Kategorie muss
//! die des Grundes sein. Die Org-Vorgabe (`org_einstellungen.vorsichtung_verfahren`) prüft
//! [`ist_gueltiges_verfahren`].

use serde::Deserialize;
use std::sync::LazyLock;

/// Grund, wenn kein Punkt der Checkliste zutraf (`sonst` der Datei).
pub const GRUND_SONST: &str = "sonst";

#[derive(Debug, Deserialize)]
pub struct Datei {
    pub verfahren: Vec<Verfahren>,
}

/// Ein Verfahren in einer Fassung.
#[derive(Debug, Deserialize)]
pub struct Verfahren {
    /// Kennung der Fassung, z. B. `prior-2018`; gespeichert in `person_sichtung.verfahren`.
    pub kennung: String,
    /// Anzeigename, z. B. `PRIOR`.
    pub name: String,
    pub fassung: String,
    pub quelle: String,
    /// Vorprüfungen der Lage, einmal je Sichtungslage.
    pub lage: Vec<String>,
    pub schritte: Vec<Schritt>,
    pub sonst: Ergebnis,
}

#[derive(Debug, Deserialize)]
pub struct Schritt {
    pub kennung: String,
    pub zeichen: String,
    pub art: Art,
    pub frage: String,
    #[serde(default)]
    pub merkmale: Option<String>,
    /// Nur `frage`: Kategorie bei Ja.
    #[serde(default)]
    pub kategorie: Option<String>,
    /// Nur `frage`: Grund in Worten.
    #[serde(default)]
    pub grund: Option<String>,
    /// Nur `massnahme`: was zu tun ist.
    #[serde(default)]
    pub massnahme: Option<String>,
}

#[derive(Debug, Deserialize, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum Art {
    /// Ja endet die Checkliste mit der Kategorie des Schritts.
    Frage,
    /// Ja zeigt eine Maßnahme, danach geht es weiter („Blutung gestoppt“).
    Massnahme,
}

#[derive(Debug, Deserialize)]
pub struct Ergebnis {
    pub kategorie: String,
    pub grund: String,
}

/// Die Abläufe aus `vorsichtung.json`; die Wächter im Testmodul halten die Datei gültig.
pub static DATEI: LazyLock<Datei> = LazyLock::new(|| {
    serde_json::from_str(include_str!("vorsichtung.json")).expect("vorsichtung.json ist gültig")
});

pub fn verfahren(kennung: &str) -> Option<&'static Verfahren> {
    DATEI.verfahren.iter().find(|v| v.kennung == kennung)
}

/// Gilt `kennung` als Verfahren (Org-Vorgabe, Sendung)?
pub fn ist_gueltiges_verfahren(kennung: &str) -> bool {
    verfahren(kennung).is_some()
}

impl Verfahren {
    /// Kategorie, zu der ein Grund führt: ein Frage-Schritt oder [`GRUND_SONST`].
    pub fn kategorie_des_grundes(&self, grund: &str) -> Option<&str> {
        if grund == GRUND_SONST {
            return Some(&self.sonst.kategorie);
        }
        self.schritte
            .iter()
            .find(|s| s.kennung == grund && s.art == Art::Frage)
            .and_then(|s| s.kategorie.as_deref())
    }

    /// Grund in Worten, wie der Verlauf ihn zeigt.
    pub fn grund_text(&self, grund: &str) -> Option<&str> {
        if grund == GRUND_SONST {
            return Some(&self.sonst.grund);
        }
        self.schritte
            .iter()
            .find(|s| s.kennung == grund)
            .and_then(|s| s.grund.as_deref())
    }

    /// Hat das Verfahren einen Maßnahmen-Schritt für Blutungen?
    pub fn hat_blutungsschritt(&self) -> bool {
        self.schritte.iter().any(|s| s.art == Art::Massnahme)
    }
}

/// Eine geprüfte Vorsichtung an einer Sichtung.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Vorsichtung {
    pub verfahren: String,
    pub grund: String,
    pub blutung_gestoppt: bool,
}

/// Prüft die Vorsichtungs-Felder einer gesendeten Sichtung. Ohne `method` darf weder `reason` noch
/// `bleeding_controlled` stehen (Flächenwahl, E5). Mit `method` braucht es `reason`, und die
/// Kategorie muss die des Grundes sein; „nicht gesichtet“ hat nie ein Verfahren.
pub fn pruefe(
    method: Option<&str>,
    reason: Option<&str>,
    bleeding_controlled: Option<bool>,
    kategorie: Option<&str>,
) -> Result<Option<Vorsichtung>, &'static str> {
    let Some(method) = method else {
        if reason.is_some() || bleeding_controlled.is_some() {
            return Err("Grund der Vorsichtung ohne Verfahren");
        }
        return Ok(None);
    };
    let v = verfahren(method).ok_or("unbekanntes Verfahren der Vorsichtung")?;
    let reason = reason.ok_or("Grund der Vorsichtung fehlt")?;
    let erwartet = v
        .kategorie_des_grundes(reason)
        .ok_or("unbekannter Grund der Vorsichtung")?;
    if kategorie != Some(erwartet) {
        return Err("Kategorie passt nicht zum Grund der Vorsichtung");
    }
    let blutung_gestoppt = bleeding_controlled.unwrap_or(false);
    if blutung_gestoppt && !v.hat_blutungsschritt() {
        return Err("Verfahren ohne Blutungsschritt");
    }
    Ok(Some(Vorsichtung {
        verfahren: v.kennung.clone(),
        grund: reason.to_string(),
        blutung_gestoppt,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::person::Sichtungskategorie;
    use std::collections::HashSet;

    /// Gemeinsame Fälle der Kerne (`src-tauri/faelle/helfer-vorsichtung.json`).
    fn faelle() -> serde_json::Value {
        serde_json::from_str(include_str!(concat!(
            concat!(env!("CARGO_MANIFEST_DIR"), "/../.."),
            "/src-tauri/faelle/helfer-vorsichtung.json"
        )))
        .unwrap()
    }

    #[test]
    fn datei_ist_vollstaendig_und_eindeutig() {
        let mut kennungen = HashSet::new();
        assert!(DATEI.verfahren.len() >= 3);
        for v in &DATEI.verfahren {
            assert!(
                kennungen.insert(v.kennung.as_str()),
                "{} doppelt",
                v.kennung
            );
            assert!(!v.name.is_empty() && !v.fassung.is_empty() && !v.quelle.is_empty());
            assert!(!v.lage.is_empty(), "{}: Lagefragen fehlen", v.kennung);
            assert!(!v.schritte.is_empty());
            let sonst = Sichtungskategorie::parse(&v.sonst.kategorie).expect("sonst-Kategorie");
            assert!(!matches!(
                sonst,
                Sichtungskategorie::Sk4 | Sichtungskategorie::Unverletzt
            ));
            let mut schritte = HashSet::new();
            for s in &v.schritte {
                assert!(
                    schritte.insert(s.kennung.as_str()),
                    "{}: Schritt {} doppelt",
                    v.kennung,
                    s.kennung
                );
                assert_ne!(s.kennung, GRUND_SONST);
                assert!(s.frage.ends_with('?'), "{}: {}", v.kennung, s.frage);
                match s.art {
                    Art::Frage => {
                        let k = s.kategorie.as_deref().expect("Kategorie der Frage");
                        let k = Sichtungskategorie::parse(k).expect("gültige Kategorie");
                        // Kein Verfahren schlägt SK IV oder unverletzt vor (E2).
                        assert!(!matches!(
                            k,
                            Sichtungskategorie::Sk4 | Sichtungskategorie::Unverletzt
                        ));
                        assert!(s.grund.as_deref().is_some_and(|g| !g.is_empty()));
                        assert!(s.massnahme.is_none());
                    }
                    Art::Massnahme => {
                        assert!(s.massnahme.as_deref().is_some_and(|m| !m.is_empty()));
                        assert!(s.kategorie.is_none() && s.grund.is_none());
                    }
                }
            }
        }
    }

    #[test]
    fn grenzen_der_pruefung() {
        assert_eq!(pruefe(None, None, None, Some("sk1")), Ok(None));
        assert!(pruefe(None, Some("atmung"), None, Some("sk1")).is_err());
        assert!(pruefe(None, None, Some(true), Some("sk1")).is_err());
        assert!(pruefe(Some("x-1"), Some("atmung"), None, Some("sk1")).is_err());
        assert!(pruefe(Some("prior-2018"), None, None, Some("sk1")).is_err());
        assert!(pruefe(Some("prior-2018"), Some("blutung"), None, Some("sk1")).is_err());
        assert!(pruefe(Some("prior-2018"), Some("atmung"), None, Some("sk2")).is_err());
        assert!(pruefe(Some("prior-2018"), Some("atmung"), None, None).is_err());
        assert_eq!(
            pruefe(Some("prior-2018"), Some("atmung"), Some(true), Some("sk1")),
            Ok(Some(Vorsichtung {
                verfahren: "prior-2018".into(),
                grund: "atmung".into(),
                blutung_gestoppt: true
            }))
        );
        assert_eq!(
            pruefe(Some("mstart-by-2025"), Some("sonst"), None, Some("sk2"))
                .unwrap()
                .unwrap()
                .grund,
            "sonst"
        );
        assert_eq!(
            verfahren("prior-2018").unwrap().grund_text("atmung"),
            Some("Atemstörung")
        );
    }

    /// Ein kleiner Automat wie in den Kernen, nur hier im Test: hält die gemeinsamen Fälle mit der
    /// Datei in Einklang, und jedes erwartete Ergebnis besteht die Prüfung des Servers.
    #[test]
    fn gemeinsame_faelle_passen_zur_datei() {
        let f = faelle();
        let mut gesehen = HashSet::new();
        for fall in f["ablauf"].as_array().unwrap() {
            let name = fall["name"].as_str().unwrap();
            let v = verfahren(fall["verfahren"].as_str().unwrap()).expect(name);
            let mut i = 0usize;
            let mut massnahme = false;
            let mut blutung = false;
            let mut vorschlag: Option<(String, String)> = None;
            let mut stapel: Vec<(usize, bool, bool)> = Vec::new();
            for e in fall["eingaben"].as_array().unwrap() {
                let e = e.as_str().unwrap();
                if e == "zurueck" {
                    if let Some((a, b, c)) = stapel.pop() {
                        (i, massnahme, blutung) = (a, b, c);
                        vorschlag = None;
                    }
                    continue;
                }
                if vorschlag.is_some() {
                    continue;
                }
                let s = &v.schritte[i];
                match (e, massnahme) {
                    ("weiter", true) => {
                        stapel.push((i, massnahme, blutung));
                        massnahme = false;
                        i += 1;
                    }
                    ("ja", false) => {
                        stapel.push((i, massnahme, blutung));
                        match s.art {
                            Art::Frage => {
                                vorschlag = Some((s.kategorie.clone().unwrap(), s.kennung.clone()))
                            }
                            Art::Massnahme => {
                                massnahme = true;
                                blutung = true;
                            }
                        }
                    }
                    ("nein", false) => {
                        stapel.push((i, massnahme, blutung));
                        i += 1;
                    }
                    ("ja" | "nein" | "weiter", _) => {}
                    (andere, _) => panic!("{name}: unbekannte Eingabe {andere}"),
                }
                if vorschlag.is_none() && i == v.schritte.len() {
                    vorschlag = Some((v.sonst.kategorie.clone(), GRUND_SONST.into()));
                }
            }
            let erwartet = &fall["erwartet"];
            match erwartet["stand"].as_str().unwrap() {
                "vorschlag" => {
                    let (k, g) = vorschlag.clone().expect(name);
                    assert_eq!(k, erwartet["kategorie"].as_str().unwrap(), "{name}");
                    assert_eq!(g, erwartet["grund"].as_str().unwrap(), "{name}");
                    assert_eq!(blutung, erwartet["blutung"].as_bool().unwrap(), "{name}");
                    let geprueft = pruefe(
                        Some(&v.kennung),
                        Some(&g),
                        blutung.then_some(true),
                        Some(&k),
                    );
                    assert!(geprueft.is_ok(), "{name}: {geprueft:?}");
                    gesehen.insert((v.kennung.clone(), g));
                }
                "frage" | "massnahme" => {
                    assert!(vorschlag.is_none(), "{name}");
                    assert_eq!(massnahme, erwartet["stand"] == "massnahme", "{name}: Stand");
                    assert_eq!(v.schritte[i].kennung, erwartet["schritt"].as_str().unwrap());
                }
                andere => panic!("{name}: unbekannter Stand {andere}"),
            }
        }
        // Jeder Frage-Schritt und jedes `sonst` hat mindestens einen Fall.
        for v in &DATEI.verfahren {
            for s in v.schritte.iter().filter(|s| s.art == Art::Frage) {
                assert!(
                    gesehen.contains(&(v.kennung.clone(), s.kennung.clone())),
                    "{}: kein Fall endet bei {}",
                    v.kennung,
                    s.kennung
                );
            }
            assert!(gesehen.contains(&(v.kennung.clone(), GRUND_SONST.into())));
        }
    }
}
