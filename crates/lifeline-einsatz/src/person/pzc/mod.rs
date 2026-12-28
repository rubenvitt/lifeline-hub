//! PZC-Listen: die Rückmeldeindikationen des Patientenzuweisungscodes (IVENA), je Fassung als Datei
//! unter `listen/` (Entwurf `docs/superpowers/specs/2026-12-09-ucw3lvpd-pzc-anmeldung-zielkliniken-design.md`,
//! Teil 2).
//!
//! Die Listen sind Daten im Binary, keine Tabelle: eine neue Fassung ist eine neue Datei, die alte
//! bleibt, damit ein gespeicherter Code seinen Wortlaut behält. Welche Liste gilt, wählen
//! Organisation und Einsatz (`pzc_liste`, Einsatz ?? Org ?? [`VORGABE_KENNUNG`],
//! `einsatz::effektiv::effektive_pzc_liste`). Die Wächter im Testmodul halten jede Datei gültig.

use serde::Deserialize;
use std::sync::LazyLock;

/// Kennung der Liste, die gilt, solange weder Organisation noch Einsatz eine wählen: „Brandenburg /
/// Bund“ Version 1.1 (Ost), Entscheidung am Freigabe-Checkpoint des Entwurfs (09.12.2026).
pub const VORGABE_KENNUNG: &str = "ost-1.1";

/// Die Dateien der Listen, in der Reihenfolge der Auswahl.
const DATEIEN: &[&str] = &[
    include_str!("listen/by-2023-12.json"),
    include_str!("listen/ost-1.1.json"),
];

/// Erlaubte Behandlungsdringlichkeiten: 1 Notfall, 2 stationär, 3 ambulant.
pub const DRINGLICHKEITEN: [u8; 3] = [1, 2, 3];

/// Eine Fassung einer PZC-Liste, wie sie in ihrer Datei steht.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PzcListe {
    /// Kennung der Fassung (`by-2023-12`), gespeichert in `pzc_liste`.
    pub kennung: String,
    /// Leitstellenbereich, für den die Liste gilt („Bayern“).
    pub bereich: String,
    pub titel: String,
    /// Fassung im Wortlaut der Quelle („Version 1.1 (11.11.2022), gültig ab 01.02.2024“).
    pub fassung: String,
    /// Stand als Datum `JJJJ-MM-TT`.
    pub gueltig_ab: String,
    pub veroeffentlicht_von: String,
    /// URL der Quelle.
    pub quelle: String,
    /// Abweichungen von der Vorlage beim Abschreiben.
    #[serde(default)]
    pub hinweise: Vec<String>,
    pub codes: Vec<PzcCode>,
}

/// Eine Rückmeldeindikation der Liste.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PzcCode {
    /// Dreistellige Nummer („332“).
    pub nr: String,
    /// Wortlaut („STEMI / „OMI““).
    pub text: String,
    /// Gruppe der Liste („Reanimation“).
    pub gruppe: String,
    /// Erlaubte Dringlichkeiten, nur wo die Quelle sie einschränkt; fehlt = alle.
    #[serde(default)]
    pub dringlichkeiten: Option<Vec<u8>>,
}

impl PzcListe {
    /// Der Code mit der Nummer `nr`.
    pub fn code(&self, nr: &str) -> Option<&PzcCode> {
        self.codes.iter().find(|c| c.nr == nr)
    }
}

impl PzcCode {
    /// Ob die Liste diesen Code mit der Dringlichkeit `d` erlaubt.
    pub fn erlaubt_dringlichkeit(&self, d: u8) -> bool {
        DRINGLICHKEITEN.contains(&d)
            && self
                .dringlichkeiten
                .as_ref()
                .is_none_or(|erlaubt| erlaubt.contains(&d))
    }
}

static KATALOG: LazyLock<Vec<PzcListe>> = LazyLock::new(|| {
    DATEIEN
        .iter()
        .map(|datei| {
            // Die Dateien sind fest im Binary; die Wächter unten lesen jede, ein Fehler fällt dort auf.
            serde_json::from_str(datei).expect("PZC-Liste im Binary ist gültig")
        })
        .collect()
});

/// Alle mitgelieferten Listen.
pub fn listen() -> &'static [PzcListe] {
    &KATALOG
}

/// Die Liste mit der Kennung `kennung`.
pub fn liste(kennung: &str) -> Option<&'static PzcListe> {
    KATALOG.iter().find(|l| l.kennung == kennung)
}

/// Die Liste, die ohne Wahl gilt ([`VORGABE_KENNUNG`]).
pub fn vorgabe() -> &'static PzcListe {
    liste(VORGABE_KENNUNG).expect("Vorgabe-Liste ist mitgeliefert")
}

/// Ob `s` die Kennung einer mitgelieferten Liste ist (Prüfer der Einstellung `pzc_liste`).
pub fn ist_gueltige_pzc_liste(s: &str) -> bool {
    liste(s).is_some()
}

/// Der Code `nr` in der Liste `kennung`.
pub fn code(kennung: &str, nr: &str) -> Option<&'static PzcCode> {
    liste(kennung)?.code(nr)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn jede_datei_ist_eine_gueltige_liste() {
        for datei in DATEIEN {
            let l: PzcListe = serde_json::from_str(datei).unwrap();
            assert!(!l.codes.is_empty(), "{} ohne Codes", l.kennung);
        }
        assert_eq!(listen().len(), DATEIEN.len());
    }

    #[test]
    fn kennungen_sind_eindeutig_und_die_vorgabe_ist_dabei() {
        let kennungen: HashSet<_> = listen().iter().map(|l| l.kennung.as_str()).collect();
        assert_eq!(kennungen.len(), listen().len(), "doppelte Kennung");
        assert!(kennungen.contains(VORGABE_KENNUNG));
        assert_eq!(vorgabe().kennung, VORGABE_KENNUNG);
    }

    #[test]
    fn kopfangaben_sind_gesetzt() {
        for l in listen() {
            for (feld, wert) in [
                ("kennung", &l.kennung),
                ("bereich", &l.bereich),
                ("titel", &l.titel),
                ("fassung", &l.fassung),
                ("veroeffentlicht_von", &l.veroeffentlicht_von),
            ] {
                assert!(!wert.trim().is_empty(), "{}: {feld} leer", l.kennung);
            }
            assert!(
                chrono::NaiveDate::parse_from_str(&l.gueltig_ab, "%Y-%m-%d").is_ok(),
                "{}: gueltig_ab kein Datum",
                l.kennung
            );
            assert!(l.quelle.starts_with("https://"), "{}: quelle", l.kennung);
        }
    }

    #[test]
    fn jede_nummer_hat_drei_ziffern_und_steht_einmal_in_ihrer_liste() {
        for l in listen() {
            let mut gesehen = HashSet::new();
            for c in &l.codes {
                assert!(
                    c.nr.len() == 3 && c.nr.bytes().all(|b| b.is_ascii_digit()),
                    "{}: Nummer {:?}",
                    l.kennung,
                    c.nr
                );
                assert!(gesehen.insert(&c.nr), "{}: {} doppelt", l.kennung, c.nr);
            }
        }
    }

    #[test]
    fn jeder_code_hat_wortlaut_und_gruppe() {
        for l in listen() {
            for c in &l.codes {
                assert!(
                    !c.text.trim().is_empty(),
                    "{} {}: Text leer",
                    l.kennung,
                    c.nr
                );
                assert!(
                    !c.gruppe.trim().is_empty(),
                    "{} {}: Gruppe leer",
                    l.kennung,
                    c.nr
                );
            }
        }
    }

    #[test]
    fn dringlichkeiten_sind_eine_nicht_leere_teilmenge_von_eins_bis_drei() {
        for l in listen() {
            for c in &l.codes {
                if let Some(d) = &c.dringlichkeiten {
                    assert!(
                        !d.is_empty(),
                        "{} {}: leere Dringlichkeiten",
                        l.kennung,
                        c.nr
                    );
                    assert!(
                        d.iter().all(|x| DRINGLICHKEITEN.contains(x)),
                        "{} {}: {d:?}",
                        l.kennung,
                        c.nr
                    );
                }
            }
        }
    }

    #[test]
    fn nachschlagen_nach_kennung_und_nummer() {
        assert!(ist_gueltige_pzc_liste("ost-1.1"));
        assert!(ist_gueltige_pzc_liste("by-2023-12"));
        assert!(!ist_gueltige_pzc_liste("bund-1.3.11"));
        assert!(!ist_gueltige_pzc_liste(""));
        let stemi = code("ost-1.1", "332").unwrap();
        assert!(stemi.erlaubt_dringlichkeit(1));
        assert!(!stemi.erlaubt_dringlichkeit(2), "Ost: 332 nur rot");
        let reanimation = code("ost-1.1", "131").unwrap();
        assert!(reanimation.erlaubt_dringlichkeit(3));
        assert!(!reanimation.erlaubt_dringlichkeit(4));
        assert!(code("ost-1.1", "999").is_none());
        assert!(code("unbekannt", "131").is_none());
    }
}
