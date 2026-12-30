//! „Ich übernehme das“ (Spec Lebenslinie, Regeln 21 und 22; Entwurf
//! `docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md`).
//!
//! Eine Übernahme sagt allen, wer sich um eine Sache kümmert: Stelle und Uhrzeit. Je Bezug
//! (Meldung, Auftrag, Ablösung, betroffene Person) läuft höchstens eine; der Erste gewinnt. Sie
//! gilt [`FRIST_MINUTEN`], bis jemand sie verlängert oder zurückgibt; jede Handlung an der Sache
//! setzt die Frist neu ([`record_handlung_tx`]). Nach Ablauf der Frist gilt sie nicht mehr, auch
//! wenn `beendet_at` noch leer ist: jeder Leseweg prüft `frist_at` mit. Der nächste Takt beendet
//! sie und ruft den Alarm wieder ([`ablauf`]).
//!
//! Ins Tagebuch kommen nur die drei Handlungen eines Menschen, nie der Ablauf (Regel 18).

pub mod ablauf;
pub mod repo;

use crate::einsatz::modul::{self, ModulMarker};
use crate::error::AppError;
use crate::live::{LiveEvent, LiveHub};
use crate::wire_enum::wire_enum;
use serde::Serialize;
use sqlx::SqliteConnection;
use utoipa::ToSchema;

/// So lange gilt eine Übernahme ohne weitere Handlung.
pub const FRIST_MINUTEN: i64 = 15;

/// Wählbare Dauern für „Noch dran“, ab jetzt.
pub const VERLAENGERUNG_MINUTEN: [i64; 3] = [15, 30, 60];

/// Steht statt der Kurzform, wenn das Konto im Einsatz keine Führungsfunktion hat.
pub const OHNE_STELLE: &str = "ohne Stelle";

wire_enum! {
    /// Was sich übernehmen lässt. Der Verweis ist polymorph (`uebernahme.bezug_id` ohne
    /// Fremdschlüssel), das Ziel steht in `spiegel::schema::VERWEISE_OHNE_FK`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, ToSchema)]
    pub enum UebernahmeBezugTyp {
        Meldung => "meldung",
        Auftrag => "auftrag",
        Abloesung => "abloesung",
        Person => "person",
    }
    sqlx = |s| format!("Ungültiger UebernahmeBezugTyp: {s}");
}

impl UebernahmeBezugTyp {
    /// Das Modul, dem der Bezug gehört: wer dort liest, sieht die Übernahme; wer dort schreibt,
    /// darf übernehmen.
    pub fn modul_key(self) -> &'static str {
        match self {
            Self::Meldung => modul::Meldungen::KEY,
            Self::Auftrag => modul::Auftraege::KEY,
            Self::Abloesung => modul::Abloesung::KEY,
            Self::Person => modul::Personen::KEY,
        }
        .expect("Bezug gehört zu einem Modul")
    }

    /// Meldet den Bezug als geändert, mit seinem vorhandenen Ereignis: ein eigenes für die
    /// Übernahme gibt es nicht. Nach dem Commit.
    pub fn publish(self, live: &LiveHub, einsatz_id: i64, bezug_id: i64) {
        let event = match self {
            Self::Meldung => LiveEvent::Meldung,
            Self::Auftrag => LiveEvent::Auftrag,
            Self::Abloesung => LiveEvent::Abloesung,
            Self::Person => {
                return live.publiziere_objekt(einsatz_id, LiveEvent::Person, "person_id", bezug_id)
            }
        };
        live.publiziere_einsatz(einsatz_id, event);
    }
}

/// Hält eine Handlung am Bezug fest, in der Transaktion ihres Schreibwegs: die Frist einer
/// laufenden Übernahme beginnt neu ([`repo::touch_tx`]), und die Alarme der Sache folgen ihrer
/// Ursache: weg heißt für alle erledigt, zurück heißt wieder offen
/// ([`crate::benachrichtigung::alarm::reconcile_tx`]). Gehört ans Ende des
/// Schreibwegs, wenn der neue Stand steht. Nur für Handlungen von Menschen; ein Schreibweg des
/// Servers und ein Aufruf ohne Änderung zählen nicht.
pub async fn record_handlung_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    repo::touch_tx(conn, einsatz_id, typ, bezug_id, jetzt).await?;
    crate::benachrichtigung::alarm::reconcile_tx(conn, einsatz_id, typ, bezug_id, jetzt).await
}

/// Eine laufende Übernahme. Zeiten im Wire-Format `JJJJ-MM-TT HH:MM:SS` (UTC).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct UebernahmeAnzeige {
    pub id: i64,
    pub reference_type: UebernahmeBezugTyp,
    pub reference_id: i64,
    /// Kurzform der Stelle beim Übernehmen („S3“), sonst „ohne Stelle“.
    pub role: String,
    pub user_name: String,
    pub since: String,
    pub until: String,
    /// Ob das anfragende Konto selbst übernommen hat.
    pub mine: bool,
}

/// ETB-Text des Übernehmens; `bezug` ist die Bezeichnung aus [`repo::load_bezeichnung_tx`].
pub fn etb_text_uebernommen(stelle: &str, bezug: &str) -> String {
    if stelle == OHNE_STELLE {
        format!("{bezug} übernommen ({OHNE_STELLE})")
    } else {
        format!("{stelle} übernimmt {bezug}")
    }
}

/// ETB-Text von „Noch dran“.
pub fn etb_text_verlaengert(stelle: &str, bezug: &str, minuten: i64) -> String {
    if stelle == OHNE_STELLE {
        format!("{bezug} für {minuten} Minuten ab jetzt übernommen ({OHNE_STELLE})")
    } else {
        format!("{stelle} bleibt {minuten} Minuten an {bezug}")
    }
}

/// ETB-Text des Zurückgebens. `uebernommen_hatte` nennt die Stelle, die übernommen hatte, wenn
/// jemand anderes (die Einsatzleitung) zurückgibt.
pub fn etb_text_zurueckgegeben(
    stelle: &str,
    bezug: &str,
    uebernommen_hatte: Option<&str>,
) -> String {
    let mut text = if stelle == OHNE_STELLE {
        format!("{bezug} zurückgegeben ({OHNE_STELLE})")
    } else {
        format!("{stelle} gibt {bezug} zurück")
    };
    match uebernommen_hatte {
        Some(OHNE_STELLE) => text.push_str(", übernommen hatte ein Konto ohne Stelle"),
        Some(wer) => text.push_str(&format!(", übernommen hatte {wer}")),
        None => {}
    }
    text
}
