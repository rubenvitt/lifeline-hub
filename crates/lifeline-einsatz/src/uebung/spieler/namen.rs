//! Erfundene Namen für gespielte Personen (LLH-2718). Der Nachname ist immer erkennbar erfunden
//! (Mustermann, Musterfrau, Beispiel …), damit kein gespielter Patient mit einem echten
//! verwechselt wird, auch nicht im Druck oder nach dem Spiegeln. Gewählt über den Zufall der
//! Stelle, also wiederholbar. Geburtsdatum und Anschrift gibt es nicht; das Alter ist geschätzt.

use super::zufall::Zufall;

/// Vornamen mit der Geschlechtsangabe, die zu ihnen passt (Wire-Wert von `person::Geschlecht`).
const VORNAMEN: &[(&str, &str)] = &[
    ("Lena", "weiblich"),
    ("Jonas", "maennlich"),
    ("Mia", "weiblich"),
    ("Paul", "maennlich"),
    ("Emma", "weiblich"),
    ("Felix", "maennlich"),
    ("Hanna", "weiblich"),
    ("Lukas", "maennlich"),
    ("Sophie", "weiblich"),
    ("Ben", "maennlich"),
    ("Clara", "weiblich"),
    ("Emil", "maennlich"),
    ("Ida", "weiblich"),
    ("Theo", "maennlich"),
    ("Marie", "weiblich"),
    ("Noah", "maennlich"),
];

/// Erkennbar erfundene Nachnamen; „Mustermann“ und „Musterfrau“ folgen dem Vornamen.
const NACHNAMEN: &[&str] = &["Muster", "Beispiel", "Probe", "Exempel", "Platzhalter"];

/// Eine erfundene Person, wie eine gespielte Stelle sie anlegt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ErfundenePerson {
    pub vorname: &'static str,
    pub name: &'static str,
    /// Wire-Wert von `person::Geschlecht` (`weiblich`, `maennlich`).
    pub geschlecht: &'static str,
    pub alter_geschaetzt: i64,
}

impl ErfundenePerson {
    /// „Lena Musterfrau“.
    pub fn voller_name(&self) -> String {
        format!("{} {}", self.vorname, self.name)
    }
}

/// Eine Person aus den festen Listen; das Alter liegt in `alter` (geschätzt, in Jahren).
pub fn person(zufall: &mut Zufall, alter: std::ops::RangeInclusive<i64>) -> ErfundenePerson {
    let (vorname, geschlecht) = *zufall.wahl(VORNAMEN).unwrap_or(&VORNAMEN[0]);
    // Jeder dritte heißt nach dem Muster der Mustermänner, die übrigen nach den anderen Namen.
    let name = if zufall.bis(3) == 0 {
        if geschlecht == "weiblich" {
            "Musterfrau"
        } else {
            "Mustermann"
        }
    } else {
        zufall.wahl(NACHNAMEN).copied().unwrap_or("Muster")
    };
    ErfundenePerson {
        vorname,
        name,
        geschlecht,
        alter_geschaetzt: zufall.zwischen(*alter.start(), *alter.end()),
    }
}

/// Ob ein Nachname aus den erfundenen Listen stammt.
pub fn ist_erfunden(name: &str) -> bool {
    name == "Mustermann" || name == "Musterfrau" || NACHNAMEN.contains(&name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn namen_sind_erkennbar_erfunden_und_wiederholbar() {
        let mut a = Zufall::fuer_rolle(4711, "UHS 1");
        let mut b = Zufall::fuer_rolle(4711, "UHS 1");
        for _ in 0..200 {
            let p = person(&mut a, 18..=80);
            assert!(ist_erfunden(p.name), "{p:?}");
            assert!((18..=80).contains(&p.alter_geschaetzt));
            assert!(matches!(p.geschlecht, "weiblich" | "maennlich"));
            assert_eq!(p, person(&mut b, 18..=80));
        }
    }

    #[test]
    fn mustermann_folgt_dem_vornamen() {
        let mut z = Zufall::fuer_rolle(1, "Streife 1");
        for _ in 0..200 {
            let p = person(&mut z, 1..=99);
            if p.name == "Musterfrau" {
                assert_eq!(p.geschlecht, "weiblich");
            }
            if p.name == "Mustermann" {
                assert_eq!(p.geschlecht, "maennlich");
            }
        }
    }

    #[test]
    fn geschlecht_ist_ein_wire_wert() {
        for (_, g) in VORNAMEN {
            assert!(crate::person::Geschlecht::parse(g).is_some(), "{g}");
        }
    }
}
