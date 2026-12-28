//! Fachmodule der Bibliothek (LLH-2698, ADR-0204): alles zwischen Fach A (`lifeline-einsatz`)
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
    einsatz_vorlage, einsatzrolle, entlassung, etb, etb_baustein, fuehrung, gefahr, kommunikation,
    live, org, schaden, staerke, tier, uebernahme, uebung, verbindung, web_push, zeitdarstellung,
    zeitstellen, zulassung,
};

pub mod abloesung;
pub mod adapter;
pub mod alarmuebernahme;
pub mod app_zustand;
pub mod auftrag;
pub mod ausgang;
pub mod befehl;
pub mod bereitstellungsraum;
pub mod betreuung;
pub mod chat;
pub mod config;
pub mod datentraeger;
pub mod demo;
pub mod dokument;
pub mod drohne;
pub mod einheit;
pub mod einheit_vorlage;
pub mod einlesen;
pub mod einsatz;
pub mod einsatzabschnitt;
pub mod einsatzakte;
pub mod erinnerung;
pub mod externe_stelle;
pub mod fahrzeug;
pub mod fernmeldewesen;
pub mod freies_zeichen;
pub mod geocoding;
pub mod geraet;
pub mod helfer;
pub mod infotelefon;
pub mod instanz;
pub mod ios_push;
pub mod karte;
pub mod karte_fremdebene;
pub mod karte_hintergrundbild;
pub mod karten_ansicht;
pub mod kraefte_disposition;
pub mod lage_snapshot;
pub mod lage_zone;
pub mod lagebericht;
pub mod lagebesprechung;
pub mod lagebild_extern;
pub mod lagemonitor;
pub mod lizenz;
pub mod material;
pub mod meldung;
#[cfg(test)]
mod migrationen_tests;
pub mod nachforderung;
pub mod origin_check;
pub mod ortung;
pub mod pegel;
pub mod person;
pub mod personal;
pub mod planung;
pub mod programmpunkt;
pub mod public_api;
pub mod routen_support;
pub mod schichtmodell;
pub mod schutzkoepfe;
pub mod skizze;
pub mod speicher;
pub mod speicher_belegung;
pub mod sprechgruppe;
pub mod stammdaten_eingang;
pub mod status_ruecknahme;
pub mod stichwort;
pub mod tls;
pub mod transfer;
pub mod uhs;
pub mod unterkunft;
pub mod veranstaltung_extern;
pub mod verpflegung;
pub mod versionsstand;
pub mod vorlagendokument;
pub mod wetter;
pub mod zeichen_begriff;
pub mod zeichnung;
pub mod zeitachse;
