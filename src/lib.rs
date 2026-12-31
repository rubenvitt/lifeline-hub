// Kern der Bibliothek (LLH-2692, ADR-0204): diese Module liegen im Crate `lifeline-kern` und
// stehen hier unter ihrem alten Namen, damit `crate::error` und `lifeline_hub::db` gültig
// bleiben. Ein neues Grundmodul ohne Fachwissen gehört dorthin (`src/AGENTS.md`).
#[cfg(test)]
use lifeline_kern::test_log;
use lifeline_kern::wire_enum;
pub use lifeline_kern::write_retry;
pub use lifeline_kern::{
    age_schluessel, ausgehend, cache_db, db, error, extract, feld_cas, http_begrenzt, katalog,
    log_drossel, owner_only, storno, tx, uhrzeit, zeit,
};

// Fachmodule (LLH-2698, ADR-0204): im Crate `lifeline-fachmodule`, hier unter altem Namen.
pub use lifeline_fachmodule::{
    abloesung, adapter, alarmuebernahme, android_push, anhang, app_zustand, aufbewahrung, auftrag,
    ausgang, auth, backup, befehl, benachrichtigung, benutzer_einstellungen, bereitstellungsraum,
    betreuung, chat, config, datentraeger, demo, dokument, drohne, einheit, einheit_vorlage,
    einlesen, einsatz, einsatz_vorlage, einsatzabschnitt, einsatzakte, einsatzrolle, entlassung,
    erinnerung, etb, etb_baustein, externe_stelle, fahrzeug, fernmeldewesen, freies_zeichen,
    fuehrung, gefahr, geocoding, geraet, helfer, helferstunden, infotelefon, instanz, ios_push,
    karte, karte_fremdebene, karte_hintergrundbild, karten_ansicht, kommunikation,
    kraefte_disposition, lage_snapshot, lage_zone, lagebericht, lagebesprechung, lagebild_extern,
    lagemonitor, live, lizenz, material, meldung, nachforderung, org, origin_check, ortung, pegel,
    person, personal, planung, programmpunkt, public_api, routen_support, schaden, schichtmodell,
    schutzkoepfe, skizze, speicher, speicher_belegung, sprechgruppe, staerke, stammdaten_eingang,
    status_ruecknahme, stichwort, tier, tls, transfer, uebernahme, uebung, uhs, unterkunft,
    veranstaltung_extern, verbindung, verpflegung, versionsstand, vorlagendokument, web_push,
    wetter, zeichen_begriff, zeichnung, zeitachse, zeitdarstellung, zeitstellen, zulassung,
};

pub mod api_doc;
pub mod app;
#[cfg(feature = "dev-seeds")]
pub mod dev;
pub mod routes;
pub mod static_files;
