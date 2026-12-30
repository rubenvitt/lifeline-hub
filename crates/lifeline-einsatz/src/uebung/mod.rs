//! Übung und Übungsuhr (LLH-2715, ADR-0205): Teil 1 des Trainingsmodus.
//!
//! Eine Übung gehört zu genau einem Einsatz der Art Übung. Ihre Uhr ist ein Stand plus ein
//! Startzeitpunkt (`uebungszeit_ms`, `laeuft_seit`): kein Takt im Server, ein Neustart ändert
//! nichts. Jede schreibende Funktion des Trainingsmodus nimmt ein [`Uebungseinsatz`], das nur
//! [`check_uebungseinsatz`] baut; so ist die Sperre auf die Einsatzart Übung im Typ festgehalten.
//! Einzige Ausnahme ist [`repo::beenden`]: Beenden geht immer.

pub mod auswertung;
pub mod besetzung;
pub mod drehbuch;
pub mod einlage;
pub mod repo;
pub mod spieler;
pub mod uhr;

use chrono::{DateTime, NaiveDateTime, Utc};
use serde::Serialize;
use sqlx::SqliteConnection;
use utoipa::ToSchema;

use crate::error::AppError;
use crate::wire_enum::wire_enum;

wire_enum! {
    /// Zustand einer Übung (LLH-2715). `beendet` ist endgültig; danach darf eine neue Übung
    /// vorbereitet werden.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum UebungZustand {
        Vorbereitet => "vorbereitet",
        Laeuft => "laeuft",
        Pausiert => "pausiert",
        Beendet => "beendet",
    }
    try_from = |s| format!("Ungültiger UebungZustand: {s}");
}

wire_enum! {
    #[wire(ohne_serde)]
    /// Warum eine Übung endete (Spalte `uebung.beendet_grund`).
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum UebungEnde {
        Manuell => "manuell",
        Einsatzart => "einsatzart",
        EinsatzAbgeschlossen => "einsatz_abgeschlossen",
    }
}

/// Die nicht beendete Übung eines Einsatzes, wie sie der Einsatzkopf trägt. Die Oberfläche
/// rechnet die Übungszeit selbst: `exercise_time_ms` plus (Serverzeit − `running_since`),
/// solange `running_since` gesetzt ist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct UebungAnzeige {
    pub id: i64,
    pub state: UebungZustand,
    /// Übungszeit beim letzten Wechsel in Millisekunden.
    pub exercise_time_ms: i64,
    /// Serverzeitpunkt (UTC, RFC 3339 mit Millisekunden), seit dem die Uhr läuft; nur im
    /// Zustand `laeuft`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub running_since: Option<String>,
}

/// Speicherformat von `laeuft_seit`: wie `zeit::FORMAT`, aber mit Millisekunden, damit Anhalten
/// und Fortsetzen die Uhr nicht um Sekundenbruchteile verschieben.
const FORMAT_MS: &str = "%Y-%m-%d %H:%M:%S%.3f";

pub(crate) fn format_ms(t: DateTime<Utc>) -> String {
    t.format(FORMAT_MS).to_string()
}

pub(crate) fn parse_ms(s: &str) -> Option<DateTime<Utc>> {
    NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S%.f")
        .ok()
        .map(|n| n.and_utc())
}

/// Übungszeit jetzt: der Stand, solange die Uhr steht, sonst Stand plus die seit `laeuft_seit`
/// vergangene Zeit. Läuft die Serveruhr zurück, bleibt es beim Stand: die Übungszeit sinkt nie.
pub fn uebungszeit_ms(
    stand_ms: i64,
    laeuft_seit: Option<DateTime<Utc>>,
    jetzt: DateTime<Utc>,
) -> i64 {
    match laeuft_seit {
        Some(seit) => stand_ms.saturating_add((jetzt - seit).num_milliseconds().max(0)),
        None => stand_ms,
    }
}

/// Die Spalten der nicht beendeten Übung im Einsatzkopf (`uebung_spalten!` in `einsatz::repo`),
/// gelesen per `#[sqlx(flatten)]`.
#[derive(Debug, Clone, Default, sqlx::FromRow)]
pub struct UebungSpalten {
    pub uebung_id: Option<i64>,
    pub uebung_zustand: Option<String>,
    pub uebung_zeit_ms: Option<i64>,
    pub uebung_laeuft_seit: Option<String>,
}

impl UebungSpalten {
    pub fn anzeige(&self) -> Option<UebungAnzeige> {
        Some(UebungAnzeige {
            id: self.uebung_id?,
            state: UebungZustand::parse(self.uebung_zustand.as_deref()?)?,
            exercise_time_ms: self.uebung_zeit_ms.unwrap_or(0),
            running_since: self
                .uebung_laeuft_seit
                .as_deref()
                .and_then(parse_ms)
                .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)),
        })
    }
}

/// Merkmal „dieser Einsatz darf den Trainingsmodus tragen“: aktiv, an dieser Instanz geführt,
/// Art Übung, Org-Schalter an. Baut nur [`check_uebungseinsatz`]; jede schreibende Funktion des
/// Trainingsmodus nimmt es (ADR-0205). Gilt für die Transaktion, in der es geprüft wurde.
#[derive(Debug)]
pub struct Uebungseinsatz {
    einsatz_id: i64,
}

impl Uebungseinsatz {
    pub fn einsatz_id(&self) -> i64 {
        self.einsatz_id
    }
}

/// Der eine Prüfpunkt des Trainingsmodus, in der Schreibtransaktion aufzurufen. Antworten: kein
/// Einsatz 404; Spiegel oder abgeschlossen 409 (wie jeder Schreibweg dort); Einsatzart nicht
/// Übung 422; Org-Schalter „Trainingsmodus“ aus 403.
pub async fn check_uebungseinsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Uebungseinsatz, AppError> {
    let zeile: Option<(String, String, bool, i64)> = sqlx::query_as(
        "SELECT e.status, e.einsatzart, \
                e.spiegel = 1 OR EXISTS (SELECT 1 FROM einsatz_spiegel s WHERE s.einsatz_id = e.id), \
                COALESCE((SELECT oe.trainingsmodus FROM org_einstellungen oe \
                          WHERE oe.org_id = e.org_id), 1) \
         FROM einsatz e WHERE e.id = ?",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((status, einsatzart, spiegel, trainingsmodus)) = zeile else {
        return Err(AppError::NotFound);
    };
    if spiegel {
        return Err(AppError::Conflict(
            "Den Einsatz führt eine andere Instanz".into(),
        ));
    }
    if status != crate::einsatz::EinsatzStatus::Aktiv.as_str() {
        return Err(AppError::Conflict(
            "Einsatz ist abgeschlossen und schreibgeschützt".into(),
        ));
    }
    if einsatzart != crate::einsatz::EINSATZART_UEBUNG {
        return Err(AppError::UnprocessableEntity(
            "Nur in einem Einsatz der Art Übung".into(),
        ));
    }
    if trainingsmodus == 0 {
        return Err(AppError::ForbiddenMit(
            "Der Trainingsmodus ist in dieser Organisation ausgeschaltet".into(),
        ));
    }
    Ok(Uebungseinsatz { einsatz_id })
}

#[cfg(test)]
mod tests;
