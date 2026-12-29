//! Verlauf der Übungsuhr (LLH-2724, Mig 0500): je Wechsel ein Eintrag in `uebung.uhr_verlauf`,
//! damit die Auswertung jeden Serverzeitpunkt in Übungszeit umrechnet. Geschrieben in derselben
//! Anweisung wie der Wechsel (`repo`), also nie ohne ihn.
//!
//! Ein Eintrag hält Serverzeit, Übungszeit und ob die Uhr danach läuft. Übungszeit zu einem
//! Zeitpunkt `t`: der letzte Eintrag mit `at ≤ t`, dazu die seitdem vergangene Zeit, wenn die Uhr
//! lief. Ein Sprung ist ein Eintrag mit höherer Übungszeit; Pausen tragen nichts bei.

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

use super::{parse_ms, uebungszeit_ms};

/// Ein Wechsel der Uhr, wie er in `uebung.uhr_verlauf` steht.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UhrEintrag {
    /// Serverzeit im Format von `laeuft_seit`.
    pub at: String,
    /// Übungszeit in diesem Moment (nach einem Sprung: das Ziel).
    pub ms: i64,
    /// Ob die Uhr ab hier läuft.
    pub laeuft: bool,
}

/// SQL-Ausdruck, der an `uhr_verlauf` einen Eintrag aus drei Parametern (at, ms, laeuft als 0/1)
/// anhängt; ein Makro, damit die Abfragen Literale bleiben (`concat!`). Ein fehlender Verlauf
/// (Übung von vor dem Update) bleibt fehlend: ein halber Verlauf wäre falscher als die Näherung.
macro_rules! uhr_anhaengen {
    () => {
        "CASE WHEN uhr_verlauf IS NULL THEN NULL ELSE \
         json_insert(uhr_verlauf, '$[#]', json_object('at', ?, 'ms', ?, 'laeuft', \
         json(CASE WHEN ? THEN 'true' ELSE 'false' END))) END"
    };
}
pub(crate) use uhr_anhaengen;

/// Wie eine Auswertung Serverzeit in Übungszeit umrechnet.
#[derive(Debug, Clone, PartialEq)]
pub enum Uhrverlauf {
    /// Genauer Verlauf ab dem Start.
    Genau(Vec<(DateTime<Utc>, i64, bool)>),
    /// Übung von vor dem Update: Wanduhr ab dem Start, Pausen und Sprünge unbekannt. Endet die
    /// Übung, steht die Uhr ab dem Ende beim Endstand.
    Naeherung {
        start: DateTime<Utc>,
        ende: Option<(DateTime<Utc>, i64)>,
    },
    /// Nie gestartet.
    Ohne,
}

impl Uhrverlauf {
    /// Aus den Spalten der Übung: Verlauf (JSON), Start, Ende und Endstand.
    pub fn aus_spalten(
        verlauf: Option<&str>,
        gestartet_at: Option<&str>,
        beendet_at: Option<&str>,
        stand_ms: i64,
    ) -> Self {
        match verlauf {
            Some(json) => {
                let eintraege: Vec<UhrEintrag> = serde_json::from_str(json).unwrap_or_default();
                let mut genau: Vec<_> = eintraege
                    .into_iter()
                    .filter_map(|e| parse_ms(&e.at).map(|at| (at, e.ms, e.laeuft)))
                    .collect();
                genau.sort_by_key(|(at, _, _)| *at);
                if genau.is_empty() {
                    Self::Ohne
                } else {
                    Self::Genau(genau)
                }
            }
            None => match gestartet_at.and_then(parse_ms) {
                Some(start) => Self::Naeherung {
                    start,
                    ende: beendet_at.and_then(parse_ms).map(|t| (t, stand_ms)),
                },
                None => Self::Ohne,
            },
        }
    }

    /// Ob die Zeiten Näherungen sind.
    pub fn genau(&self) -> bool {
        !matches!(self, Self::Naeherung { .. })
    }

    /// Übungszeit zum Serverzeitpunkt `t`; vor dem Start `None`. Zeiten ohne Millisekunden
    /// (`erstellt_at`, `erledigt_at`) zählen in ihrer ganzen Sekunde: Liegt `t` weniger als eine
    /// Sekunde vor dem Start, gilt der Start.
    pub fn bei(&self, t: DateTime<Utc>) -> Option<i64> {
        match self {
            Self::Ohne => None,
            Self::Genau(eintraege) => {
                let erster = eintraege.first()?.0;
                let t = if t < erster && t + Duration::seconds(1) > erster {
                    erster
                } else {
                    t
                };
                let (at, ms, laeuft) = eintraege.iter().rev().find(|(at, _, _)| *at <= t)?;
                Some(uebungszeit_ms(*ms, laeuft.then_some(*at), t))
            }
            Self::Naeherung { start, ende } => {
                if t + Duration::seconds(1) <= *start {
                    return None;
                }
                let t = t.max(*start);
                match ende {
                    Some((ende, stand)) if t >= *ende => Some(*stand),
                    _ => Some((t - *start).num_milliseconds()),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn t(min: i64, s: i64) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 29, 18, 0, 0).unwrap()
            + chrono::Duration::minutes(min)
            + chrono::Duration::seconds(s)
    }

    fn eintrag(at: DateTime<Utc>, ms: i64, laeuft: bool) -> UhrEintrag {
        UhrEintrag {
            at: super::super::format_ms(at),
            ms,
            laeuft,
        }
    }

    #[test]
    fn start_pause_sprung_fortsetzen() {
        // Start 18:00, Pause 18:10 (T+10), Fortsetzen 18:20, Sprung 18:25 auf T+30, Ende 18:40.
        let json = serde_json::to_string(&vec![
            eintrag(t(0, 0), 0, true),
            eintrag(t(10, 0), 600_000, false),
            eintrag(t(20, 0), 600_000, true),
            eintrag(t(25, 0), 1_800_000, true),
            eintrag(t(40, 0), 2_700_000, false),
        ])
        .unwrap();
        let uhr = Uhrverlauf::aus_spalten(Some(&json), None, None, 0);
        assert!(uhr.genau());
        assert_eq!(uhr.bei(t(-1, 0)), None, "vor dem Start");
        let knapp = t(0, 0) - chrono::Duration::milliseconds(600);
        assert_eq!(
            uhr.bei(knapp),
            Some(0),
            "Sekunde ohne Millisekunden zählt ganz"
        );
        assert_eq!(uhr.bei(t(5, 30)), Some(330_000));
        assert_eq!(uhr.bei(t(15, 0)), Some(600_000), "Pause steht");
        assert_eq!(uhr.bei(t(22, 0)), Some(720_000), "nach dem Fortsetzen");
        assert_eq!(uhr.bei(t(26, 0)), Some(1_860_000), "nach dem Sprung");
        assert_eq!(uhr.bei(t(50, 0)), Some(2_700_000), "nach dem Ende");
    }

    #[test]
    fn naeherung_ohne_verlauf() {
        let start = super::super::format_ms(t(0, 0));
        let ende = super::super::format_ms(t(30, 0));
        let uhr = Uhrverlauf::aus_spalten(None, Some(&start), Some(&ende), 1_500_000);
        assert!(!uhr.genau());
        assert_eq!(uhr.bei(t(10, 0)), Some(600_000));
        assert_eq!(
            uhr.bei(t(45, 0)),
            Some(1_500_000),
            "ab dem Ende der Endstand"
        );
        let offen = Uhrverlauf::aus_spalten(Some("[]"), None, None, 0);
        assert_eq!(offen, Uhrverlauf::Ohne);
        assert_eq!(offen.bei(t(1, 0)), None);
    }

    #[test]
    fn zeitpunkt_mit_und_ohne_millisekunden() {
        assert!(parse_ms("2026-12-29 18:00:00").is_some());
        assert!(parse_ms("2026-12-29 18:00:00.250").is_some());
    }
}
