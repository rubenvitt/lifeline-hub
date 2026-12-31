//! Fachmodule der Bibliothek (LLH-2698, ADR-0204): alles zwischen Fach B (`lifeline-fuehrung`)
//! und dem Web-Teil im Paket `lifeline-hub`. Der Kern ist hier unter seinen
//! alten Namen erreichbar (`crate::error`, `crate::db`), das Paket gibt jedes Modul weiter.

#[cfg(test)]
use lifeline_kern::test_log;
use lifeline_kern::wire_enum;
pub use lifeline_kern::write_retry;
pub use lifeline_kern::{
    age_schluessel, ausgehend, cache_db, db, error, extract, feld_cas, http_begrenzt, katalog,
    log_drossel, owner_only, storno, tx, uhrzeit, zeit,
};

// Fach A (LLH-2699, ADR-0204): im Crate `lifeline-einsatz`, hier unter altem Namen.
pub use lifeline_einsatz::{
    android_push, anhang, aufbewahrung, auth, backup, benachrichtigung, benutzer_einstellungen,
    einsatz_vorlage, einsatzrolle, entlassung, etb, etb_baustein, fuehrung, gefahr, helferstunden,
    kommunikation, live, org, schaden, staerke, tier, uebernahme, verbindung, web_push,
    zeitdarstellung, zeitstellen, zulassung,
};

// Fach B (LLH-2700, ADR-0204): im Crate `lifeline-fuehrung`, hier unter altem Namen.
pub use lifeline_fuehrung::{
    abloesung, befehl, betreuung, chat, datentraeger, einlesen, einsatzabschnitt, einsatzakte,
    freies_zeichen, geraet, infotelefon, instanz, karte_hintergrundbild, karten_ansicht, lage_zone,
    lagebesprechung, lagebild_extern, lizenz, origin_check, ortung, person, personal, planung,
    programmpunkt, schichtmodell, schutzkoepfe, skizze, speicher_belegung, sprechgruppe,
    status_ruecknahme, stichwort, tls, uhs, verpflegung, versionsstand, vorlagendokument,
    zeichen_begriff, zeichnung, zeitachse,
};

pub mod adapter;
pub mod alarmuebernahme;
pub mod app_zustand;
pub mod auftrag;
pub mod ausgang;
pub mod bereitstellungsraum;
pub mod config;
pub mod demo;
pub mod dokument;
pub mod drohne;
pub mod einheit;
pub mod einheit_vorlage;
pub mod einsatz;
pub mod erinnerung;
pub mod externe_stelle;
pub mod fahrzeug;
pub mod fernmeldewesen;
pub mod geocoding;
pub mod helfer;
pub mod ios_push;
pub mod karte;
pub mod karte_fremdebene;
pub mod kraefte_disposition;
pub mod lage_snapshot;
pub mod lagebericht;
pub mod lagemonitor;
pub mod material;
pub mod meldung;
#[cfg(test)]
mod migrationen_tests;
pub mod nachforderung;
pub mod pegel;
pub mod public_api;
pub mod routen_support;
pub mod speicher;
pub mod stammdaten_eingang;
pub mod transfer;
pub mod uebung;
pub mod unterkunft;
pub mod veranstaltung_extern;
pub mod wetter;
