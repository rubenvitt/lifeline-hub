//! Teil von `personal` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fuehrung` und gibt diesen Teil unter demselben Pfad weiter.

use crate::katalog::{KATEGORIE_GEBUNDEN, KATEGORIE_NICHT_VERFUEGBAR, KATEGORIE_VERFUEGBAR};

pub mod disposition_repo;
pub mod quali_soll;

pub const QUALIFIKATION_STARTLISTE: [(&str, i64); 9] = [
    ("Sanitäter", 10),
    ("Rettungssanitäter", 20),
    ("Notfallsanitäter", 30),
    ("Notarzt", 40),
    ("Truppführer", 50),
    ("Gruppenführer", 60),
    ("Zugführer", 70),
    ("Maschinist", 80),
    ("Sprechfunker", 90),
];

/// Einschlüsse der Startliste (LLH-1553, design.md D2): (Qualifikation, die sie einschließt).
/// Notarzt schließt nichts ein. **Muss mit dem Bestands-Update in
/// `migrations/0276_qualifikation_einschluss_soll.sql` übereinstimmen.**
pub const QUALIFIKATION_EINSCHLUSS_STARTLISTE: [(&str, &str); 4] = [
    ("Rettungssanitäter", "Sanitäter"),
    ("Notfallsanitäter", "Rettungssanitäter"),
    ("Gruppenführer", "Truppführer"),
    ("Zugführer", "Gruppenführer"),
];

/// Default-Personal-Status-Katalog je neu angelegter Organisation
/// (label, kategorie, sortier). **Muss mit dem Seed in
/// `migrations/0012_personal_status.sql` übereinstimmen.**
pub const PERSONAL_STATUS_STARTLISTE: [(&str, &str, i64); 6] = [
    ("verfügbar", KATEGORIE_VERFUEGBAR, 10),
    ("alarmiert", KATEGORIE_GEBUNDEN, 20),
    ("auf Anfahrt", KATEGORIE_GEBUNDEN, 30),
    ("im Einsatz", KATEGORIE_GEBUNDEN, 40),
    ("Pause", KATEGORIE_NICHT_VERFUEGBAR, 50),
    ("abgemeldet", KATEGORIE_NICHT_VERFUEGBAR, 60),
];

/// Der Status „Pause“ der Startliste (LLH-1555): trägt das Kennzeichen für den Schichtplan.
/// **Muss mit dem Bestands-Update in `migrations/0299_plan_wechsel_uhs_pause.sql`
/// übereinstimmen.**
pub const PERSONAL_STATUS_STARTPAUSE: &str = "Pause";

/// Zeitachsen-Marken der Startliste (LFH-552): nur wo der Status die Art eindeutig benennt.
/// Gilt nur für neu angelegte Organisationen; der Bestand bleibt ohne Marke (Migration 0130).
pub const PERSONAL_STATUS_STARTMARKEN: [(&str, &str); 3] = [
    ("alarmiert", "alarmierung"),
    ("im Einsatz", "eintreffen"),
    ("abgemeldet", "entlassung"),
];
