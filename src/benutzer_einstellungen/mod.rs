//! Benutzer-Präferenzen (LFH-391) — ein Schlüssel/Wert-Fach je Benutzer.
//!
//! Erster Konsument ist das Gedächtnis der Kommandopalette: die zuletzt ausgeführten
//! Befehls-**IDs**, aufgelöst gegen die gerade gebaute Befehlsliste. Für den Speicher ist der
//! Wert opaker Text.
//!
//! **Offener Schlüsselraum, geschlossene Whitelist:** Schlüssel sind Daten, damit eine neue
//! Präferenz keine Migration braucht. Ohne Whitelist wäre das Fach aber ein unbegrenzter,
//! clientbestimmter Speicher, und ein Tippfehler schriebe still in einen Schlüssel, den niemand
//! liest. Die Whitelist deckelt zugleich die Zeilenzahl je Benutzer. Eine neue Präferenz kostet
//! eine Zeile in [`BEKANNTE_SCHLUESSEL`].
//!
//! Bewusst ohne Löschweg und ohne Typsystem über den Werten: wer die Liste leeren will,
//! schreibt `[]`; ein leerer Wert ist 400.

pub mod repo;

use crate::benachrichtigung::{BenachrichtigungArt, BenachrichtigungStufe};
use crate::error::AppError;
use serde::Serialize;
use std::collections::BTreeMap;
use utoipa::ToSchema;

/// Zuletzt ausgeführte Befehls-IDs der Kommandopalette; Wert ist ein JSON-Array als Text.
pub const SCHLUESSEL_ZULETZT_BEFEHLE: &str = "zuletzt_befehle";

/// Standard-Rufname für Von und An im ETB (LFH-894); Wert ist ein JSON-Objekt
/// `{"von": "…", "an": "…"}` als Text, beide Seiten in EINEM Schlüssel, damit ein Schreiben sie
/// gemeinsam ändert. Gelesen und geprüft wird er nur im Client (`etb/standardRufname.ts`).
pub const SCHLUESSEL_ETB_STANDARD_RUFNAME: &str = "etb_standard_rufname";

/// Abgeschaltete Benachrichtigungsarten (LLH-1207, design.md D6); Wert ist ein JSON-Array von
/// Wire-Werten aus `benachrichtigung::BenachrichtigungArt`, etwa `["gefahr"]`. Der Server liest
/// ihn bei jeder Empfängerauflösung (`benachrichtigung::aufloesung`) und prüft ihn beim Schreiben
/// ([`pruefe_wert`]): nur Hinweis-Arten, Alarm-Arten sind nicht abschaltbar.
pub const SCHLUESSEL_BENACHRICHTIGUNGEN_AUS: &str = "benachrichtigungen_aus";

/// Ausführungen je Schnellaktion der Kommandopalette (y3zh5ymv D5, Spec `sprungpalette`,
/// „Schnellaktionen nach Nutzung geordnet“); Wert ist ein JSON-Objekt `{"<befehls-id>": <anzahl>}`
/// als Text. Opak wie [`SCHLUESSEL_ZULETZT_BEFEHLE`]: gelesen, geprüft und aufgeräumt wird er nur im
/// Client (`command-palette/schnellaktionZaehler.ts`).
pub const SCHLUESSEL_SCHNELLAKTIONEN_ZAEHLER: &str = "schnellaktionen_zaehler";

/// Zeitpunkt, zu dem die Willkommenskarte der Einsatzliste geschlossen wurde (LLH-1824); Wert ist
/// ein UTC-Zeitpunkt im Format `zeit::FORMAT` als Text. Opak: gelesen wird er nur im Client
/// (`frontend/src/hilfe/willkommen.ts`), dort zählt allein, ob er da ist.
pub const SCHLUESSEL_WILLKOMMEN_GESCHLOSSEN: &str = "willkommen_geschlossen";

/// Zeitpunkt, zu dem der Rundgang auf der Einsatzliste zum ersten Mal stand (LLH-1990); opak wie
/// [`SCHLUESSEL_WILLKOMMEN_GESCHLOSSEN`]. Spiegel in `frontend/src/hilfe/rundgang/rundgangSchluessel.ts`.
pub const SCHLUESSEL_RUNDGANG_LISTE_GESEHEN: &str = "rundgang_liste_gesehen";

/// Zeitpunkt, zu dem der Rundgang im Einsatz zum ersten Mal stand (LLH-1990); opak wie
/// [`SCHLUESSEL_RUNDGANG_LISTE_GESEHEN`].
pub const SCHLUESSEL_RUNDGANG_EINSATZ_GESEHEN: &str = "rundgang_einsatz_gesehen";

/// Version, bis zu der die Person die Neuigkeiten gelesen hat (LLH-2286); Wert ist eine Version
/// wie `1.0.0-alpha.106`. **Nicht** in [`BEKANNTE_SCHLUESSEL`]: geschrieben wird er nur vom Server
/// (`POST /api/release-notes/read` setzt immer die laufende Version), gelesen über
/// `GET /api/release-notes` (`versionsstand::repo::lesestand_laden`). Im Fach liefert ihn
/// `GET /api/user-settings` trotzdem mit, wie jeden gespeicherten Schlüssel.
pub const SCHLUESSEL_NEUIGKEITEN_GELESEN_BIS: &str = "neuigkeiten_gelesen_bis";

/// Der gesamte gültige Schlüsselraum. Eine neue Präferenz wird hier eingetragen —
/// die Tabelle bleibt unangetastet.
pub const BEKANNTE_SCHLUESSEL: &[&str] = &[
    SCHLUESSEL_ZULETZT_BEFEHLE,
    SCHLUESSEL_ETB_STANDARD_RUFNAME,
    SCHLUESSEL_BENACHRICHTIGUNGEN_AUS,
    SCHLUESSEL_SCHNELLAKTIONEN_ZAEHLER,
    SCHLUESSEL_WILLKOMMEN_GESCHLOSSEN,
    SCHLUESSEL_RUNDGANG_LISTE_GESEHEN,
    SCHLUESSEL_RUNDGANG_EINSATZ_GESEHEN,
];

/// Obergrenze für einen Wert in **Zeichen** (nicht Bytes, sonst hinge sie an der Kodierung).
/// Eine Schranke gegen Missbrauch mit viel Luft: auch 40 Palette-IDs samt JSON-Rahmen bleiben
/// deutlich darunter.
pub const WERT_MAX_LAENGE: usize = 2000;

/// Ist der Schlüssel Teil des gültigen Raums?
pub fn ist_gueltiger_schluessel(schluessel: &str) -> bool {
    BEKANNTE_SCHLUESSEL.contains(&schluessel)
}

/// Prüft den Wert eines Schlüssels, den der Server selbst liest, und liefert ihn in der
/// gespeicherten Form; die übrigen Werte bleiben opak. Für [`SCHLUESSEL_BENACHRICHTIGUNGEN_AUS`]:
/// kein JSON-Array von Texten oder eine unbekannte Art → 400 (das Feld für sich), eine Alarm-Art
/// → 422 (sie ist nicht abschaltbar, Spec „Kategorien je Nutzer abschaltbar“). Gespeichert wird
/// die Liste entdoppelt in Katalogreihenfolge.
pub fn pruefe_wert(schluessel: &str, wert: &str) -> Result<String, AppError> {
    if schluessel != SCHLUESSEL_BENACHRICHTIGUNGEN_AUS {
        return Ok(wert.to_string());
    }
    let roh: Vec<String> = serde_json::from_str(wert).map_err(|_| {
        AppError::Validation(format!(
            "{SCHLUESSEL_BENACHRICHTIGUNGEN_AUS} muss eine Liste von Benachrichtigungsarten sein"
        ))
    })?;
    let mut arten = Vec::with_capacity(roh.len());
    for a in &roh {
        let art = BenachrichtigungArt::parse(a).ok_or_else(|| {
            AppError::Validation(format!("Unbekannte Benachrichtigungsart '{a}'"))
        })?;
        arten.push(art);
    }
    if let Some(alarm) = arten
        .iter()
        .find(|a| a.stufe() == BenachrichtigungStufe::Alarm)
    {
        return Err(AppError::UnprocessableEntity(format!(
            "Die Benachrichtigungsart '{}' ist ein Alarm und lässt sich nicht abschalten",
            alarm.as_str()
        )));
    }
    arten.sort();
    arten.dedup();
    let wire: Vec<&str> = arten.iter().map(|a| a.as_str()).collect();
    Ok(serde_json::to_string(&wire).expect("Liste serialisierbar"))
}

/// Alle Präferenzen eines Benutzers. `eintraege` ist sparse — nur gesetzte Schlüssel
/// stehen darin, eine leere Map heißt „nichts gespeichert".
//
// Die Doc-Kommentare dieses Typs landen über utoipa in `openapi.json`; Begründungen stehen
// deshalb als `//`-Kommentare.
//
// `BTreeMap` statt `HashMap`: stabile Schlüsselreihenfolge auf dem Draht, ohne Cache-Rauschen
// und wechselnde Test-Diffs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct BenutzerEinstellungenAnzeige {
    /// Schlüssel → opaker Wert.
    pub eintraege: BTreeMap<String, String>,
    /// Zeitpunkt der jüngsten Änderung; fehlt, solange nichts gespeichert ist.
    //
    // Der Key FEHLT bei `None` statt `null` zu sein — nur so trennt der Client „noch nie
    // geschrieben“ von „geschrieben, Wert unbekannt“.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub geaendert_at: Option<String>,
}

impl BenutzerEinstellungenAnzeige {
    /// Der Zustand vor dem ersten Schreiben: leere Map, kein Zeitstempel.
    pub fn leer() -> Self {
        Self {
            eintraege: BTreeMap::new(),
            geaendert_at: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn whitelist_kennt_zuletzt_befehle_und_sonst_nichts_erfundenes() {
        assert!(ist_gueltiger_schluessel(SCHLUESSEL_ZULETZT_BEFEHLE));
        assert!(ist_gueltiger_schluessel(SCHLUESSEL_ETB_STANDARD_RUFNAME));
        assert_eq!(SCHLUESSEL_ETB_STANDARD_RUFNAME, "etb_standard_rufname");
        assert!(!ist_gueltiger_schluessel("theme"));
        assert!(!ist_gueltiger_schluessel(""));
        // Den Lesestand der Neuigkeiten schreibt nur der Server (LLH-2286).
        assert!(!ist_gueltiger_schluessel(
            SCHLUESSEL_NEUIGKEITEN_GELESEN_BIS
        ));
        // Kein Präfix-Match: ein Schlüssel gilt ganz oder gar nicht.
        assert!(!ist_gueltiger_schluessel("zuletzt_befehle_v2"));
    }

    #[test]
    fn schnellaktionen_zaehler_ist_ein_gueltiger_opaker_schluessel() {
        assert!(ist_gueltiger_schluessel(SCHLUESSEL_SCHNELLAKTIONEN_ZAEHLER));
        assert_eq!(
            SCHLUESSEL_SCHNELLAKTIONEN_ZAEHLER,
            "schnellaktionen_zaehler"
        );
        // Opak: der Server prüft den Inhalt nicht, der Client räumt beim Lesen auf.
        assert_eq!(
            pruefe_wert(SCHLUESSEL_SCHNELLAKTIONEN_ZAEHLER, "{\"aktion:etb\":3}").unwrap(),
            "{\"aktion:etb\":3}"
        );
    }

    #[test]
    fn rundgang_schluessel_sind_gueltige_opake_schluessel() {
        assert!(ist_gueltiger_schluessel(SCHLUESSEL_RUNDGANG_LISTE_GESEHEN));
        assert!(ist_gueltiger_schluessel(
            SCHLUESSEL_RUNDGANG_EINSATZ_GESEHEN
        ));
        assert_eq!(SCHLUESSEL_RUNDGANG_LISTE_GESEHEN, "rundgang_liste_gesehen");
        assert_eq!(
            SCHLUESSEL_RUNDGANG_EINSATZ_GESEHEN,
            "rundgang_einsatz_gesehen"
        );
        for schluessel in [
            SCHLUESSEL_RUNDGANG_LISTE_GESEHEN,
            SCHLUESSEL_RUNDGANG_EINSATZ_GESEHEN,
        ] {
            assert_eq!(
                pruefe_wert(schluessel, "2026-11-20 10:00:00").unwrap(),
                "2026-11-20 10:00:00"
            );
        }
    }

    #[test]
    fn willkommen_geschlossen_ist_ein_gueltiger_opaker_schluessel() {
        assert!(ist_gueltiger_schluessel(SCHLUESSEL_WILLKOMMEN_GESCHLOSSEN));
        assert_eq!(SCHLUESSEL_WILLKOMMEN_GESCHLOSSEN, "willkommen_geschlossen");
        // Opak: der Zeitpunkt des Schließens wird nicht geprüft, nur gespeichert.
        assert_eq!(
            pruefe_wert("willkommen_geschlossen", "2026-11-19 09:00:00").unwrap(),
            "2026-11-19 09:00:00"
        );
    }

    #[test]
    fn benachrichtigungen_aus_nimmt_hinweis_arten_und_normalisiert() {
        assert!(ist_gueltiger_schluessel(SCHLUESSEL_BENACHRICHTIGUNGEN_AUS));
        assert_eq!(
            pruefe_wert(
                SCHLUESSEL_BENACHRICHTIGUNGEN_AUS,
                r#"["gefahr","befehl","gefahr"]"#
            )
            .unwrap(),
            r#"["befehl","gefahr"]"#,
            "entdoppelt, in Katalogreihenfolge"
        );
        assert_eq!(
            pruefe_wert(SCHLUESSEL_BENACHRICHTIGUNGEN_AUS, "[]").unwrap(),
            "[]"
        );
    }

    #[test]
    fn benachrichtigungen_aus_lehnt_alarm_mit_422_und_unbekanntes_mit_400_ab() {
        for alarm in [
            "sofortmeldung",
            "sofortmeldung_eskaliert",
            "auftrag_ueberfaellig",
            "abloesung_faellig",
        ] {
            assert!(
                matches!(
                    pruefe_wert(
                        SCHLUESSEL_BENACHRICHTIGUNGEN_AUS,
                        &format!(r#"["{alarm}"]"#)
                    ),
                    Err(AppError::UnprocessableEntity(_))
                ),
                "{alarm}"
            );
        }
        for kaputt in [r#"["erfunden"]"#, r#""gefahr""#, "[1]", "nein"] {
            assert!(
                matches!(
                    pruefe_wert(SCHLUESSEL_BENACHRICHTIGUNGEN_AUS, kaputt),
                    Err(AppError::Validation(_))
                ),
                "{kaputt}"
            );
        }
    }

    /// `None` verschwindet, `Some` erscheint. Ein Test nur auf `Some` bliebe grün, wenn
    /// `skip_serializing_if` fehlte.
    #[test]
    fn leerer_stand_serialisiert_ohne_geaendert_at() {
        let json = serde_json::to_value(BenutzerEinstellungenAnzeige::leer()).unwrap();
        let obj = json.as_object().unwrap();
        assert!(obj.contains_key("eintraege"));
        assert!(
            !obj.contains_key("geaendert_at"),
            "None muss WEGGELASSEN werden, nicht als null erscheinen — war: {json}"
        );
    }

    #[test]
    fn gesetzter_stand_serialisiert_mit_geaendert_at() {
        let stand = BenutzerEinstellungenAnzeige {
            eintraege: BTreeMap::from([("zuletzt_befehle".to_string(), "[]".to_string())]),
            geaendert_at: Some("2026-08-30 10:00:00".to_string()),
        };
        let json = serde_json::to_value(stand).unwrap();
        assert!(json.as_object().unwrap().contains_key("geaendert_at"));
        assert_eq!(json["eintraege"]["zuletzt_befehle"], "[]");
    }
}
