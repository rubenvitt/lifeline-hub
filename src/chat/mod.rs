pub mod erwaehnung;
pub mod repo;

use crate::anhang::AnhangAnzeige;
use crate::wire_enum::wire_enum;
use serde::Serialize;
use utoipa::ToSchema;

/// Name des Default-Kanals, der pro Einsatz garantiert existiert.
pub const DEFAULT_KANAL_NAME: &str = "Allgemein";

/// Höchstlänge eines Kanalnamens (LLH-2195, `src/AGENTS.md`, „Eingabegrenzen“).
pub const KANAL_NAME_MAX: usize = 100;
/// Höchstlänge einer Kanalbeschreibung (LLH-2195).
pub const KANAL_BESCHREIBUNG_MAX: usize = 2_000;

wire_enum! {
    /// Typ des polymorphen Sachbezugs einer Nachricht (LFH-103). Code-validiert (kein
    /// DB-CHECK, analog `auftrag.prioritaet`/`meldung.status`); die Codes sind die
    /// Modulnamen der referenzierbaren Domänenobjekte. Bewusst getrennt von der
    /// Heraufstufung (`etb_eintrag_id`/`auftrag_id`): ein Bezug verweist auf ein
    /// bestehendes Objekt, eine Heraufstufung erzeugt eines.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum BezugTyp {
        Schaden => "schaden",
        Uhs => "uhs",
        Person => "person",
        Lagebericht => "lagebericht",
        Meldung => "meldung",
        Auftrag => "auftrag",
    }
    sqlx = |s| format!("Ungültiger BezugTyp: {s}");
}

impl BezugTyp {
    /// Das Modul, dem das Ziel des Bezugs gehört (LLH-2195, GER-07): wer einen Bezug setzt,
    /// braucht dessen Lesefreigabe, sonst verriete die Prüfung „Ziel existiert“ die IDs eines
    /// Moduls, das er nicht sehen darf. Lageberichte haben keinen Marker (`DEFERRED_MODULE`),
    /// ihr Schlüssel kommt aus ihrem Route-Modul.
    pub fn modul_key(self) -> &'static str {
        use crate::einsatz::modul::{
            Auftraege, Meldungen, ModulMarker, Personen, Schaeden, Unfallhilfsstellen,
        };
        let key = match self {
            BezugTyp::Schaden => Schaeden::KEY,
            BezugTyp::Uhs => Unfallhilfsstellen::KEY,
            BezugTyp::Person => Personen::KEY,
            BezugTyp::Lagebericht => Some(crate::routes::lagebericht::MODUL_KEY),
            BezugTyp::Meldung => Meldungen::KEY,
            BezugTyp::Auftrag => Auftraege::KEY,
        };
        key.expect("Marker mit Modul")
    }
}

/// Öffentliche Darstellung eines Chat-Kanals.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct ChatKanalAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    pub name: String,
    pub beschreibung: Option<String>,
    pub erstellt_von_id: i64,
    pub erstellt_at: String,
    pub archiviert_at: Option<String>,
    /// Zeitpunkt der jüngsten Nachricht im Kanal (UTC-Wireformat), falls vorhanden.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub letzte_nachricht_at: Option<String>,
    /// Ungelesene, nicht selbst verfasste Nachrichten für den aktuell angemeldeten Benutzer.
    pub ungelesen_anzahl: i64,
}

/// Öffentliche Darstellung einer Chat-Nachricht. `inhalt` ist `None`, wenn die
/// Nachricht gelöscht wurde (Tombstone) — der Text wird dann nicht ausgeliefert.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct ChatNachrichtAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    pub kanal_id: i64,
    pub autor_id: i64,
    pub autor_name: String,
    pub inhalt: Option<String>,
    pub erstellt_at: String,
    pub bearbeitet_at: Option<String>,
    pub geloescht_at: Option<String>,
    pub etb_eintrag_id: Option<i64>,
    pub auftrag_id: Option<i64>,
    /// Polymorpher Sachbezug (LFH-103): Verweis auf ein bestehendes Domänenobjekt.
    /// `None`/`None`, wenn kein Bezug gesetzt ist (both-or-neither). `bezug_typ` ist
    /// ein [`BezugTyp`]-Code, `bezug_id` die Objekt-ID im selben Einsatz.
    pub bezug_typ: Option<BezugTyp>,
    pub bezug_id: Option<i64>,
    /// Angehängte Dateien (Metadaten, ohne Bytes). Wird nicht aus der
    /// Nachrichten-Zeile gelesen (`sqlx(skip)`), sondern vom Repo nachgeladen.
    #[sqlx(skip)]
    pub anhaenge: Vec<AnhangAnzeige>,
}

#[cfg(test)]
mod tests {
    use super::BezugTyp;
    use crate::einsatz::modul::MODUL_KEYS;

    /// LLH-2195 (GER-07): Jeder Bezugstyp nennt ein bestehendes Modul, sonst prüfte der
    /// Sachbezug gegen einen Schlüssel, den keine Freigabe kennt.
    #[test]
    fn jeder_bezugtyp_gehoert_einem_bestehenden_modul() {
        for typ in BezugTyp::ALLE {
            assert!(
                MODUL_KEYS.contains(&typ.modul_key()),
                "{} → {}",
                typ.as_str(),
                typ.modul_key()
            );
        }
        let erwartet = [
            (BezugTyp::Schaden, "schaeden"),
            (BezugTyp::Uhs, "unfallhilfsstellen"),
            (BezugTyp::Person, "personen"),
            (BezugTyp::Lagebericht, "lageberichte"),
            (BezugTyp::Meldung, "meldungen"),
            (BezugTyp::Auftrag, "auftraege"),
        ];
        assert_eq!(
            erwartet.len(),
            BezugTyp::ALLE.len(),
            "jeder Typ ist gepinnt"
        );
        for (typ, key) in erwartet {
            assert_eq!(typ.modul_key(), key, "{}", typ.as_str());
        }
    }
}
