//! Fach A der Bibliothek (LLH-2699, ADR-0204): der Einsatz und was ihn trägt, also Konten und
//! Anmeldung, ETB, Personen, Fahrzeuge und Kräfte, Live-Kanal und Benachrichtigung. Es kennt nur
//! den Kern (`lifeline-kern`), der hier unter seinen alten Namen erreichbar ist (`crate::error`,
//! `crate::db`). `lifeline-fachmodule` gibt jedes Modul unter seinem alten Namen weiter.

#[cfg(test)]
use lifeline_kern::test_log;
use lifeline_kern::wire_enum;
pub use lifeline_kern::write_retry;
pub use lifeline_kern::{
    age_schluessel, ausgehend, cache_db, db, error, extract, feld_cas, http_begrenzt, katalog,
    log_drossel, owner_only, storno, tx, uhrzeit, zeit,
};

pub mod abloesung;
pub mod adapter;
pub mod alarmuebernahme;
pub mod android_push;
pub mod anhang;
pub mod aufbewahrung;
pub mod auftrag;
pub mod auth;
pub mod backup;
pub mod benachrichtigung;
pub mod benutzer_einstellungen;
pub mod config;
pub mod dokument;
pub mod drohne;
pub mod einheit;
pub mod einsatz;
pub mod einsatz_vorlage;
pub mod einsatzrolle;
pub mod entlassung;
pub mod erinnerung;
pub mod etb;
pub mod etb_baustein;
pub mod fahrzeug;
pub mod fuehrung;
pub mod gefahr;
pub mod geraet;
pub mod helfer;
pub mod helferstunden;
pub mod ios_push;
pub mod karte_hintergrundbild;
pub mod kommunikation;
pub mod kraefte_disposition;
pub mod lage_zone;
pub mod lagebild_extern;
pub mod live;
pub mod material;
pub mod meldung;
pub mod nachforderung;
pub mod org;
pub mod ortung;
pub mod person;
pub mod personal;
pub mod planung;
pub mod public_api;
pub mod routen_support;
pub mod schaden;
pub mod schichtmodell;
pub mod staerke;
pub mod tier;
pub mod uebernahme;
pub mod uebung;
pub mod uhs;
pub mod verbindung;
pub mod web_push;
pub mod zeitachse;
pub mod zeitdarstellung;
pub mod zeitstellen;
pub mod zulassung;
