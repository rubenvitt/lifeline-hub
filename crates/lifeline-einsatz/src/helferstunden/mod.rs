//! Helferstunden eines abgeschlossenen Einsatzes (LLH-2115, Teil 1): je Person die Einsatzperioden
//! der Kräfte-Zeitachse als Zeilen mit Beginn, Ende und Dauer. Grundlage für den CSV-Export im
//! Einsatzabschluss und später für das Zurückbuchen ins Personalsystem.
//!
//! Entwurf: `docs/superpowers/specs/2026-12-30-y103dvn9-helferstunden-design.md`, freigegeben von
//! Ruben am 30.12.2026. Die Regeln:
//! - **je Periode eine Zeile**, nicht eine Summe je Person;
//! - Beginn ist der Anker der Periode, also die Alarmierung, sonst das Eintreffen (wie Zeitachse
//!   und Einsatzbericht);
//! - **Pausen zählen mit**: eine Pause beendet keine Periode („Pause ist kein Ausfall“, LLH-2372);
//! - eine offene Periode endet am Abschluss (`until_closure`), wie die Helferstunden des
//!   Einsatzberichts (`druck/einsatzbericht/verdichtung.ts`, design.md D6 von LFH-726);
//! - Minuten je Periode abgerundet, die Summe ist die Summe dieser Minuten. Dieselbe Rechnung wie
//!   `kraftDauern` im Client: beide prüfen dieselbe Vorlage
//!   `frontend/src/kraefte/helferstunden.faelle.json`.
//!
//! Die Rechnung hier ist rein (ohne DB und Uhr); [`repo`] liest Personen und Perioden.

use serde::Serialize;
use utoipa::ToSchema;

use crate::zeit;
use crate::zeitachse::Einsatzperiode;

pub mod repo;

/// Eine Periode einer Person als Zeile der Helferstunden.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct HelferstundenPeriode {
    /// Beginn der Periode: die Alarmierung, ohne sie das Eintreffen (UTC-Wirestring).
    pub start_at: String,
    /// Ende der Periode; bei einer offenen Periode der Abschluss.
    pub end_at: String,
    /// Dauer in ganzen Minuten (abgerundet).
    pub minutes: i64,
    /// Die Periode war beim Abschluss noch offen und endet deshalb dort.
    pub until_closure: bool,
}

/// Eine Person mit ihren Perioden.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct HelferstundenPerson {
    /// Die Dispositionszeile (`einsatz_personal.id`).
    pub personnel_id: i64,
    pub name: String,
    /// Die Person stammt aus den Stammdaten und trägt dort eine Kennung einer Quelle
    /// (`stammdaten_kennung`). Ohne Kennung (Spontankraft, von Hand angelegt) lässt sie sich
    /// keinem Personalsystem zuordnen.
    pub has_source_id: bool,
    pub minutes: i64,
    pub periods: Vec<HelferstundenPeriode>,
}

/// Die Helferstunden eines abgeschlossenen Einsatzes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct Helferstunden {
    pub closed_at: String,
    /// Summe aller Perioden in Minuten.
    pub minutes: i64,
    /// Personen mit mindestens einer Periode, nach Name.
    pub persons: Vec<HelferstundenPerson>,
    /// Geführte Personen ohne Periode: sie zählen nicht, werden aber genannt.
    pub without_timeline: i64,
}

/// Ganze Minuten zwischen zwei Wirestrings, abgerundet, nie negativ; `None`, wenn einer nicht
/// lesbar ist.
fn minuten_zwischen(von: &str, bis: &str) -> Option<i64> {
    let von = zeit::parse(von)?;
    let bis = zeit::parse(bis)?;
    Some(((bis - von).num_seconds() / 60).max(0))
}

/// Die Zeilen einer Person aus ihren Perioden, begrenzt auf den Abschluss `closed_at`.
///
/// Eine Periode, die erst nach dem Abschluss beginnt, entfällt (am eingefrorenen Einsatz gibt es
/// sie nicht, das ist nur das Netz). Ein Ende nach dem Abschluss wird auf ihn gekürzt, aber nicht
/// als „bis Abschluss“ markiert: die Periode war geschlossen. Unlesbare Zeitpunkte entfallen.
pub fn zeilen(perioden: &[Einsatzperiode], closed_at: &str) -> Vec<HelferstundenPeriode> {
    perioden
        .iter()
        .filter_map(|p| {
            if p.beginn_at.as_str() >= closed_at {
                return None;
            }
            let (end_at, until_closure) = match p.ende_at.as_deref() {
                Some(ende) if ende <= closed_at => (ende.to_string(), false),
                Some(_) => (closed_at.to_string(), false),
                None => (closed_at.to_string(), true),
            };
            let minutes = minuten_zwischen(&p.beginn_at, &end_at)?;
            Some(HelferstundenPeriode {
                start_at: p.beginn_at.clone(),
                end_at,
                minutes,
                until_closure,
            })
        })
        .collect()
}

/// Stunden als Dezimalzahl mit Komma und zwei Stellen („4,50“), wie eine deutsche Tabelle sie
/// liest. Gerundet auf die Hundertstelstunde.
pub fn stunden_text(minuten: i64) -> String {
    let hundertstel = (minuten * 100 + 30) / 60;
    format!("{},{:02}", hundertstel / 100, hundertstel % 100)
}

/// „4:05“: Stunden und Minuten.
pub fn dauer_text(minuten: i64) -> String {
    format!("{}:{:02}", minuten / 60, minuten % 60)
}

#[cfg(test)]
mod tests;
