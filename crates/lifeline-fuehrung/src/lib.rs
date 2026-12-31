//! Fach B der Bibliothek (LLH-2700, ADR-0204): Führung und Lage über dem Einsatz, also Instanzen
//! und Spiegel, Helfer, Ablösung und Schichten, Personal, UHS, Zeitachse und Lagebericht. Es kennt
//! den Kern (`lifeline-kern`) und Fach A (`lifeline-einsatz`), beide hier unter ihren alten Namen
//! (`crate::error`, `crate::etb`). `lifeline-fachmodule` gibt jedes Modul unter seinem alten Namen
//! weiter.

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
// Teile von Modulen der Fachmodule, die in Fach A liegen (nur, was Module hier brauchen).
use lifeline_einsatz::{
    alarmuebernahme, auftrag, dokument, drohne, einsatz, fahrzeug, ios_push, kraefte_disposition,
    material, meldung, nachforderung, public_api, routen_support,
};

pub mod abloesung;
pub mod befehl;
pub mod bereitstellungsraum;
pub mod betreuung;
pub mod chat;
pub mod datentraeger;
pub mod einheit;
pub mod einlesen;
pub mod einsatzabschnitt;
pub mod einsatzakte;
pub mod erinnerung;
pub mod fernmeldewesen;
pub mod freies_zeichen;
pub mod geraet;
pub mod helfer;
pub mod infotelefon;
pub mod instanz;
pub mod karte_hintergrundbild;
pub mod karten_ansicht;
pub mod lage_zone;
pub mod lagebericht;
pub mod lagebesprechung;
pub mod lagebild_extern;
pub mod lizenz;
pub mod origin_check;
pub mod ortung;
pub mod person;
pub mod personal;
pub mod planung;
pub mod programmpunkt;
pub mod schichtmodell;
pub mod schutzkoepfe;
pub mod skizze;
pub mod speicher_belegung;
pub mod sprechgruppe;
pub mod status_ruecknahme;
pub mod stichwort;
pub mod tls;
pub mod uhs;
pub mod verpflegung;
pub mod versionsstand;
pub mod vorlagendokument;
pub mod zeichen_begriff;
pub mod zeichnung;
pub mod zeitachse;

#[cfg(test)]
mod testhilfen;
