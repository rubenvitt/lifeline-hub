//! Zentrale Klassifikations-Registry für die irreversible PII-Schwärzung (LFH-229).
//!
//! 1. Sie taggt JEDE Spalte JEDER einsatz-scoped Tabelle mit einer [`Klassifikation`]
//!    (`Scrub{Strategie}` oder `Retain{Grund}`).
//! 2. Ein Guard-Test (`tests`) entdeckt die einsatz-scoped Tabellenmenge S dynamisch
//!    (`einsatz_id` + transitive `ON DELETE CASCADE`-Hülle ab `einsatz`) und wird ROT, sobald
//!    eine Spalte oder Tabelle unklassifiziert ist — eine neue PII-Spalte kann nicht still
//!    durchrutschen.
//!
//!    Das setzt voraus, dass jede FK-Kante nach S aus S kommt oder begründet auf
//!    `FREMDKANTEN_ALLOWLIST` steht (GUARD 5, LFH-291). Sonst fiele eine Tabelle ohne
//!    `einsatz_id`, die per `SET NULL` oder ohne ON-DELETE auf S zeigt, aus der Hülle, und ihre
//!    PII überlebte die Schwärzung.
//! 3. [`scrubbe_aus_registry`] treibt den Scrub data-driven aus denselben Konstanten, die der
//!    Guard prüft — kein Drift möglich.
//!
//! Tabellen-/Spaltennamen sind ausschließlich compile-time-Konstanten (nie User-Input), daher
//! ist `sqlx::AssertSqlSafe` hier injektionssicher; Werte werden gebunden.

use super::repo::SCHWAERZUNG_PLATZHALTER;
use super::retention::Datenkategorie;

/// Wie eine als PII eingestufte Spalte gescrubbt wird.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Strategie {
    /// `col = NULL` (nullable Spalte).
    NullSetzen,
    /// `col = SCHWAERZUNG_PLATZHALTER` (NOT-NULL-Textspalte, NULL unmöglich).
    Platzhalter,
    /// `col = CASE WHEN col IS NULL THEN NULL ELSE SCHWAERZUNG_PLATZHALTER END` — nullable, aber
    /// ein CHECK verlangt einen Wert, sobald ein Statusfeld gesetzt ist (z. B.
    /// `einsatz_schaden.uebergeben_an` bei `status='uebergeben'`).
    PlatzhalterWennGesetzt,
    /// `col = SCHWAERZUNG_PLATZHALTER || ' ' || id` — NOT-NULL-Textspalte unter einem
    /// UNIQUE-Index (z. B. `evakuierungsbezirk.bezeichnung`). Ein gleicher Platzhalter verletzte
    /// den
    /// Index ab der zweiten Zeile und bräche die ganze Schwärzung ab. Die Zeilen-ID ist Struktur.
    PlatzhalterMitId,
    /// `col = '[]'` — NOT-NULL-Spalte mit einem JSON-Array, das beim Laden deserialisiert wird
    /// (`abschnitte` der Vorlagendokumente, LFH-701). Ein Text-Platzhalter wäre kein gültiges
    /// JSON; das leere Array heißt „keine Abschnitte“.
    LeeresJsonArray,
    /// `col = '{}'` — NOT-NULL-Spalte mit einem JSON-Objekt (`daten` des Vermittlungs-Ausgangs,
    /// LLH-2392). Ein Text-Platzhalter wäre kein gültiges JSON; das leere Objekt heißt „ohne
    /// Inhalt“.
    LeeresJsonObjekt,
    /// Die ganze Zeile wird gelöscht. Für Tabellen, deren Nutzlast selbst PII ist und die kein
    /// Skelett tragen; CASCADE räumt abhängige Zeilen mit.
    ZeileLoeschen,
    /// Die Zeile wird gelöscht, aber nicht im atomaren Vorgang (LFH-905; nur die Tabellen aus
    /// `schwaerzung_nachlauf::EINZELN_GELOESCHT`: `anhang` und seit LFH-997
    /// `karte_hintergrundbild`): unter `secure_delete = ON` nullt der Commit jedes freigewordene
    /// Byte, und alle Datei-Inhalte eines Einsatzes in einer Transaktion hielten die
    /// Schreibsperre so lange, wie das dauert (Pi mit SD-Karte, 500 MB: ~25 s). Der atomare
    /// Vorgang löscht deshalb nur jede Verknüpfung eines Anhangs (Chat-Linker und
    /// `anhang::repo::MODUL_LINKER`), damit er unerreichbar ist; ein Bild der Lagekarte hat keine
    /// Verknüpfung, seine Lesewege übergehen es. Die Zeile selbst löscht
    /// `schwaerzung_nachlauf::entferne_vorgesehene` danach je Zeile in einer eigenen
    /// Transaktion. Wer solche Zeilen auf einem anderen Weg in einer Transaktion löscht, holt die
    /// lange Sperre zurück. Herleitung:
    /// `openspec/changes/archive/2026-10-05-lfh-905-schwaerzung-schreibsperre-begrenzen/design.md`.
    ZeileEinzelnLoeschen,
}

/// Welcher Frist eine Scrub-Spalte folgt (LFH-749, Spec `aufbewahrung-kategorien`, design.md
/// D1/D2). Jede Scrub-Spalte trägt genau eine Zuordnung — im Typ, damit eine neue Spalte ohne
/// Zuordnung nicht kompiliert. Gepinnt in `tests::kategorie_zuordnung_ist_gepinnt`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Zuordnung {
    /// Eigene Kategorie-Frist: wird mit der Kategorie geschwärzt.
    Kategorie(Datenkategorie),
    /// Personenstamm: wird erst geschwärzt, wenn alle Zwecke der Person geschwärzt sind
    /// (design.md D3); die Tabelle nennt dafür ihren [`TabellenRegel::person_bezug`].
    Personenstamm,
    /// Folgt der Frist des Einsatzes: nur die Einsatz-Schwärzung nimmt sie mit.
    Einsatz,
}

const Z_EINSATZ: Zuordnung = Zuordnung::Einsatz;
const Z_STAMM: Zuordnung = Zuordnung::Personenstamm;
const Z_BEHANDLUNG: Zuordnung = Zuordnung::Kategorie(Datenkategorie::Behandlung);
const Z_AUSKUNFT: Zuordnung = Zuordnung::Kategorie(Datenkategorie::Personenauskunft);
const Z_ANHAENGE: Zuordnung = Zuordnung::Kategorie(Datenkategorie::Anhaenge);

/// Klassifikation einer einzelnen Spalte.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Klassifikation {
    /// PII → wird bei der Schwärzung nach [`Strategie`] entfernt, zu der Frist, die die
    /// [`Zuordnung`] nennt.
    Scrub(Strategie, Zuordnung),
    /// Bleibt erhalten. Der `&'static str` begründet, warum (Struktur, Führungs-Doku,
    /// anonymisiertes Statistik-Skelett …).
    Retain(&'static str),
}

/// Wie eine Tabelle auf den zu schwärzenden Einsatz eingegrenzt wird (WHERE-Klausel).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scoping {
    /// Die `einsatz`-Tabelle selbst (`WHERE id = ?`).
    SelbstId,
    /// Direkte `einsatz_id`-Spalte (`WHERE einsatz_id = ?`).
    EinsatzId,
    /// Über einen Parent-FK, der selbst `einsatz_id` trägt
    /// (`WHERE {fk} IN (SELECT id FROM {parent} WHERE einsatz_id = ?)`).
    UeberParent {
        fk: &'static str,
        parent: &'static str,
    },
}

/// Klassifikationsregel für eine einzelne Spalte.
#[derive(Debug, Clone, Copy)]
pub struct SpaltenRegel {
    pub spalte: &'static str,
    pub klassifikation: Klassifikation,
}

const fn scrub(spalte: &'static str, strategie: Strategie, zuordnung: Zuordnung) -> SpaltenRegel {
    SpaltenRegel {
        spalte,
        klassifikation: Klassifikation::Scrub(strategie, zuordnung),
    }
}

const fn retain(spalte: &'static str, grund: &'static str) -> SpaltenRegel {
    SpaltenRegel {
        spalte,
        klassifikation: Klassifikation::Retain(grund),
    }
}

/// Klassifikationsregel für eine einsatz-scoped Tabelle.
#[derive(Debug, Clone, Copy)]
pub struct TabellenRegel {
    pub tabelle: &'static str,
    pub scoping: Scoping,
    /// Optionaler zusätzlicher Zeilenfilter (SQL-Fragment ohne `WHERE`/`AND`, z. B.
    /// `"personal_id IS NULL"`). Compile-time-Konstante → injektionssicher.
    pub zeilenfilter: Option<&'static str>,
    /// Spalte, über die eine Zeile ihre Person (`einsatz_person.id`) erreicht. Pflicht, sobald
    /// die Tabelle eine [`Zuordnung::Personenstamm`]-Spalte trägt (design.md D3).
    pub person_bezug: Option<&'static str>,
    pub spalten: &'static [SpaltenRegel],
}

// --- Wiederverwendete RETAIN-Begründungen (Struktur-Skelett) ---
const G_PK: &str = "Primärschlüssel (Struktur, kein Personenbezug)";
const G_FK: &str =
    "Struktur-/Benutzer-FK (INTEGER-Referenz; System-Nutzer, kein Betroffenen-Freitext)";
const G_FK_MASCHINE: &str =
    "Kennung eines Maschinenzugangs (UUID eines Fremdsystems, kein Personenbezug)";
const G_SCOPE: &str = "Einsatz-Scope-FK (Struktur)";
const G_ZEIT: &str = "Zeitstempel (Struktur/Audit, kein Personenbezug)";
const G_WEB_PUSH: &str =
    "Web-Push-Abo: nur Personensitzungen haben eins, Gerätesitzungen nie (403), \
                          also keine Zeile im Einsatz-Scope";
const G_ENUM: &str = "Enum/Katalog-Wert (CHECK-validiert, kein Personenbezug)";
const G_GEO: &str = "Operatives Geo-/Positions-/Layout-Skelett (kein direkter Personenbezug)";
const G_ZAEHLER: &str = "Laufende Nummer/Zähler/Menge (anonymes Statistik-Skelett)";
const G_IDEMPOTENZ: &str =
    "Client-Idempotenzschlüssel (technische UUID zur Offline-Dedup, kein Personenbezug)";
const G_KONFIG: &str = "Einsatz-Konfiguration (kein Personenbezug)";
const G_ANBIETER: &str =
    "Technische Kennung eines externen Anbieters (Session-ID, kein Inhalt, kein Personenbezug)";
const G_POLY: &str =
    "Polymorpher Bezug (objekt_typ/objekt_id o. Ä.; Struktur, Ziel wird eigenständig gescrubbt)";
// Operatives Struktur-Label (Einheit, Abschnitt, Raum, Funkgruppe): benennt ein Objekt, keine
// Person.
const G_OP_LABEL: &str =
    "Operatives Struktur-Label (Objekt-/Einheiten-/Abschnitts-/Funkgruppen-Bezeichnung, kein Personenbezug)";
// Amtlicher Text einer Behörde (Warnungen des DWD, LLH-2509): Wortlaut der Quelle, kein Personenbezug.
const G_AMTLICH: &str =
    "Amtlicher Wortlaut einer Behörde (DWD-Warnung, Warnzelle), kein Personenbezug";
const G_OP_SNAP: &str =
    "Disponier-Snapshot von Betriebsmittel-Stammdaten (Fahrzeug/Material/Einheit der eigenen Org, kein Betroffenen-Bezug)";
// Die Freitexte der Führungsmodule (Meldung, Auftrag, Nachforderung, Lagebericht, Befehl,
// Lagebesprechung) werden gescrubbt: Die Führungsdokumentation ist allein der ETB-Wortlaut
// (G_ETB), die Module sind Arbeitsstand (LFH-701, Linie A).
const G_ETB: &str =
    "ETB — rechtsverbindliche Führungs-/Einsatzdokumentation, gesetzliches Aufbewahrungs-Skelett";
const G_TRIAGE: &str =
    "Triage-/Verbleib-Statuskategorie (Art. 9): nach Nullen aller Direkt-Identifikatoren \
     bleibt pro Zeile nur registrier_nr + Kategorie + Zeitstempel → anonymisiertes Statistik-Skelett";
const G_TIER: &str =
    "Reine Tierbeschreibung (kein Personenbezug; Halter-Direktdaten werden gescrubbt)";
const G_ABGLEICH: &str =
    "Vermisst-/Gefunden-Abgleich-Verknüpfung (Struktur; die verknüpften Personen-Zeilen \
     werden selbst gescrubbt)";
const G_AUDIT: &str =
    "Zugriffs-Audit (Nachweis-Struktur; benutzer=System-Nutzer, kein Betroffenen-Freitext)";
const G_FUEHRUNG: &str =
    "Führung je Einsatz (LLH-1491): Instanzkennung, Instanzname, Epoche oder Beweis einer \
     Übernahme (Struktur der Kopplung, kein Personenbezug)";
const G_ANTRAG: &str =
    "Aktenzeichen des Löschersuchens (Art. 17): Nachweis der Erfüllung, kein Personenwert \
     (der Dialog verlangt ein Zeichen ohne Namen, LFH-751 design.md D10)";
// REVIEW: operativer Freitext-Zettel, konservativ gescrubbt — Begründung im Scrub-Kommentar.

const G_ARCHIV: &str =
    "Archiv (LLH-1494): age-verschlüsselt an die Org-Schlüssel, für den Server nicht \
     lesbar; Fingerabdrücke und Prüfsumme ohne Personenbezug";
const G_AUSGANG_TEIL: &str =
    "Gesendeter Teil eines Versands (LLH-2094): Kennung des Versands, Teilnummer und Event-ID \
     des Homeservers, kein Inhalt";
const G_EINSATZROLLE: &str =
    "Abzug der Einsatzrolle (LLH-2282): Kennung und Name einer Rolle der Organisation und die \
     Schlüssel ihrer Rechte (Katalog), kein Personenbezug";
const G_SPIEGEL: &str =
    "Verwaltung des Spiegels einer gekoppelten Instanz (LLH-1492): Kennungen, Stände, \
     Tabellennamen, kein Inhalt";
const G_DREHBUCH: &str =
    "Erfundener Übungstext aus dem Drehbuch des Trainingsmodus (LLH-2716): Rollen, Einlagen, \
     Regie-Notizen; der Editor verlangt erfundene Orte, Namen und Funkrufnamen";

/// Die vollständige Registry aller einsatz-scoped Tabellen (Menge S). Reihenfolge =
/// Ausführungsreihenfolge des Scrubs (Korrektheit ist reihenfolgeunabhängig).
pub const TABELLEN: &[TabellenRegel] = &[
    // ---------- Einsatz-Kopf (dieselbe Zeile, die den Tombstone trägt) ----------
    TabellenRegel {
        tabelle: "einsatz",
        scoping: Scoping::SelbstId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("org_id", G_FK),
            retain(
                "bezeichnung",
                "Einsatz-Bezeichnung (operatives Label, z. B. „Hochwasser Musterstadt“)",
            ),
            retain(
                "stichwort",
                "Einsatz-Stichwort (operatives Schlagwort, kein Personenbezug)",
            ),
            retain("status", G_ENUM),
            retain("begonnen_at", G_ZEIT),
            retain("naechste_lagebesprechung_at", G_ZEIT),
            // Merker der Ankündigung am Termin (LLH-1215, design.md D10).
            retain("lagebesprechung_angekuendigt_vorher_at", G_ZEIT),
            retain("lagebesprechung_angekuendigt_faellig_at", G_ZEIT),
            retain("abgeschlossen_at", G_ZEIT),
            retain("abgeschlossen_von", G_FK),
            // Zahl der Abschlüsse; ein Spiegel erkennt daran einen verpassten (LLH-2229).
            retain("abschluss_zaehler", G_ZAEHLER),
            retain("einsatzart", G_ENUM),
            retain("einsatznummer_intern", G_ZAEHLER),
            retain("nummer_jahr", G_ZAEHLER),
            retain("nummer_lfd", G_ZAEHLER),
            retain("angelegt_at", G_ZEIT),
            retain(
                "leitstellen_nr",
                "Leitstellen-Einsatznummer (operativer Verweis, kein Personenbezug)",
            ),
            // Meldebild, Adresse/GPS und meldende Stelle sind Betroffenen-/Melder-PII. GPS
            // mit-nullen,
            // sonst verriete der Fix die Adresse.
            scrub("einsatzort", Strategie::NullSetzen, Z_EINSATZ),
            scrub("einsatzort_lat", Strategie::NullSetzen, Z_EINSATZ),
            scrub("einsatzort_lon", Strategie::NullSetzen, Z_EINSATZ),
            scrub("meldende_stelle", Strategie::NullSetzen, Z_EINSATZ),
            scrub("sachverhalt", Strategie::NullSetzen, Z_EINSATZ),
            retain("anzahl_betroffene_initial", G_ZAEHLER),
            retain("retention_bis", G_ZEIT),
            retain("retention_gesetzt_at", G_ZEIT),
            // Ende der Nachbereitung (LLH-1494, D1): Zeitpunkt, kein Personenbezug.
            retain("nachbereitung_bis", G_ZEIT),
            retain("geloescht_at", G_ZEIT),
            retain("geschwaerzt_at", G_ZEIT),
            // Neue Zufallsmarke je Schwärzung am Einsatz, kein Inhalt; der Spiegel räumt daran
            // seine Bruchstelle (LLH-1649).
            retain("schwaerzung_marke", G_SPIEGEL),
            // Spiegel (LLH-1492, design.md D2): Kennung über Instanzen und Freigabestufe.
            retain("kennung", G_SPIEGEL),
            retain("freigabestufe", G_ENUM),
            retain("spiegel", G_SPIEGEL),
            // Helfergerät (0414): darf sich die Kraft selbst anmelden? Schalter, kein Personenbezug.
            retain("helfer_selbstanmeldung", G_KONFIG),
        ],
    },
    // ---------- Personen (Betroffene) + Historie/Triage ----------
    TabellenRegel {
        tabelle: "einsatz_person",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: Some("id"),
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("client_id", G_IDEMPOTENZ),
            retain("registrier_nr", G_ZAEHLER),
            retain("status", G_TRIAGE),
            scrub("name", Strategie::NullSetzen, Z_STAMM),
            scrub("vorname", Strategie::NullSetzen, Z_STAMM),
            scrub("geschlecht", Strategie::NullSetzen, Z_STAMM),
            scrub("geburtsdatum", Strategie::NullSetzen, Z_STAMM),
            scrub("alter_geschaetzt", Strategie::NullSetzen, Z_STAMM),
            scrub("herkunft_adresse", Strategie::NullSetzen, Z_AUSKUNFT),
            scrub("antreff_ort", Strategie::NullSetzen, Z_STAMM),
            scrub("melder_kontakt", Strategie::NullSetzen, Z_AUSKUNFT),
            scrub("notiz", Strategie::NullSetzen, Z_STAMM),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
            retain("storniert_at", G_ZEIT),
            retain("storniert_von", G_FK),
            retain("aktuelle_sichtung", G_TRIAGE),
            retain("aktuelle_sichtung_at", G_ZEIT),
            // Denormalisierter Cache: trägt bei Transporten „Transport → {Klinik}“ im Klartext.
            scrub("aktueller_verbleib", Strategie::NullSetzen, Z_STAMM),
            retain("aktuelle_uhs_id", G_FK),
            retain("aktueller_platz_id", G_FK),
            // Zustand ist ein Gesundheitsdatum, die Fundort-Koordinate ein Aufenthaltsort. Das
            // Verbleib-Ziel spiegelt `person_verbleib.ziel` und wird wie dort gescrubbt.
            scrub("zustand", Strategie::NullSetzen, Z_BEHANDLUNG),
            scrub("antreff_lat", Strategie::NullSetzen, Z_STAMM),
            scrub("antreff_lon", Strategie::NullSetzen, Z_STAMM),
            retain("vermisst_seit", G_ZEIT),
            // Art/Status spiegeln die CHECK-Enums von person_verbleib (dort ebenfalls retain).
            retain("aktuelle_verbleib_art", G_TRIAGE),
            scrub("aktuelles_verbleib_ziel", Strategie::NullSetzen, Z_STAMM),
            retain("aktueller_verbleib_status", G_TRIAGE),
            // Kennung der Betreuungsstelle, kein Personenbezug (der Name hängt an der Stelle).
            retain("aktuelle_verbleib_betreuungsstelle_id", G_FK),
            // LLH-1332: wer fährt (CHECK-Enum wie die Art) und die Disposition des Fahrzeugs,
            // kein Personenbezug; der Versorgungszustand bleibt nach der Schwärzung stehen.
            retain("aktueller_transport_durch", G_TRIAGE),
            retain("aktuelles_einsatz_fahrzeug_id", G_FK),
            // LLH-1326 (Change y18v58dt-pat-kern, design.md D4): die PAT-Nummer verknüpft die
            // Person mit ihrer Papier-Patientenanhängetasche und fällt mit der Behandlung; die
            // Kontamination ist eine Statuskategorie wie die Sichtung.
            scrub("pat_nummer", Strategie::NullSetzen, Z_BEHANDLUNG),
            retain("kontamination", G_TRIAGE),
            // LLH-1325 (design.md D4): Cache des Transportstands. Priorität und Art sind
            // Statuskategorien wie die Sichtung (der ETB-Text der Priorität braucht das, die
            // Ausnahmeliste ist für `einsatz_person.*` gesperrt); die Fachrichtung ist
            // diagnosenah (Psychiatrie, Geburtshilfe) und fällt mit der Behandlung.
            retain("transport_prioritaet", G_TRIAGE),
            retain("transport_art", G_TRIAGE),
            scrub("transport_fachrichtung", Strategie::NullSetzen, Z_BEHANDLUNG),
            // LLH-2550: der PZC ist diagnosenah wie die Fachrichtung (Indikation „STEMI“,
            // Dringlichkeit); welche Liste galt, ist ein Katalogwert ohne Personenbezug.
            scrub("transport_pzc_indikation", Strategie::NullSetzen, Z_BEHANDLUNG),
            scrub("transport_pzc_dringlichkeit", Strategie::NullSetzen, Z_BEHANDLUNG),
            retain("transport_pzc_liste", G_ENUM),
            // LLH-2552: die Marke „aus Sichtung“ wie im Verlauf; die Zielklinik ist ein
            // Klartext-Verbringungsort wie das Ziel des Verbleibs, das sie vorbelegt.
            scrub(
                "transport_pzc_dringlichkeit_aus_sk",
                Strategie::NullSetzen,
                Z_BEHANDLUNG,
            ),
            scrub("transport_zielklinik", Strategie::NullSetzen, Z_STAMM),
            retain("transport_at", G_ZEIT),
            // LLH-1567 (design.md D1/D9): versorgende Einheit und Herkunftsmeldung sind Verweise
            // ohne Personenbezug; der Bericht zählt Kontakte je Einheit auch nach der Schwärzung.
            // LLH-1612 (design.md D3/D4): Haushalt ist Struktur, die Kostform eine Katalogangabe
            // ohne Namen (bleibt für die Verpflegungszahlen); Unverträglichkeiten sind eine
            // Gesundheitsangabe und fallen mit der Behandlung.
            retain("haushalt_id", G_FK),
            retain("kostform", G_ENUM),
            scrub("unvertraeglichkeiten", Strategie::NullSetzen, Z_BEHANDLUNG),
            retain("versorgende_einheit_id", G_FK),
            retain("meldung_id", G_FK),
            // LLH-1580 (K1): ob `meldung_id` die RTW-Anforderung des Einheitengeräts ist; ein
            // Merkmal 0/1 wie ein Katalogwert, ohne Personenbezug.
            retain("rtw_angefordert", G_ENUM),
            // LLH-1566: der Anlass der Hilfeleistung ist diagnosenah (psychisch, Intoxikation)
            // und fällt mit der Behandlung (LLH-1109); seine Zeit bleibt wie die des Transports.
            scrub("anlass", Strategie::NullSetzen, Z_BEHANDLUNG),
            retain("anlass_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "person_anlass",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("person_id", G_FK),
            // LLH-1566: wie der Cache an der Person.
            scrub("anlass", Strategie::NullSetzen, Z_BEHANDLUNG),
            retain("zeitpunkt_at", G_ZEIT),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            retain("client_id", G_IDEMPOTENZ),
        ],
    },
    TabellenRegel {
        tabelle: "person_transport",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        // LLH-2552: die Zielklinik ist Personenstamm wie `person_verbleib.ziel`.
        person_bezug: Some("person_id"),
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("person_id", G_FK),
            // LLH-1325 (design.md D4): wie der Cache an der Person.
            retain("prioritaet", G_TRIAGE),
            retain("art", G_TRIAGE),
            scrub("fachrichtung", Strategie::NullSetzen, Z_BEHANDLUNG),
            // LLH-2550: wie der Cache an der Person. Die Marke „aus Sichtung“ fällt mit: neben der
            // behaltenen Sichtung verriete sie die Dringlichkeit.
            scrub("pzc_indikation", Strategie::NullSetzen, Z_BEHANDLUNG),
            scrub("pzc_dringlichkeit", Strategie::NullSetzen, Z_BEHANDLUNG),
            retain("pzc_liste", G_ENUM),
            scrub("pzc_dringlichkeit_aus_sk", Strategie::NullSetzen, Z_BEHANDLUNG),
            // LLH-2552: wie der Cache an der Person und wie `person_verbleib.ziel`.
            scrub("zielklinik", Strategie::NullSetzen, Z_STAMM),
            retain("zeitpunkt_at", G_ZEIT),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            // Namentliche Bestätigung am Gerät (LFH-1046) wie bei der Sichtung.
            retain("bestaetigt_personal_id", G_FK),
            scrub("bestaetigt_name", Strategie::NullSetzen, Z_EINSATZ),
            retain("client_id", G_IDEMPOTENZ),
        ],
    },
    TabellenRegel {
        tabelle: "person_sichtung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("person_id", G_FK),
            retain("kategorie", G_TRIAGE),
            scrub("notiz", Strategie::NullSetzen, Z_BEHANDLUNG),
            retain("gesichtet_at", G_ZEIT),
            retain("gesichtet_von", G_FK),
            // Namentliche Bestätigung am Gerät (LFH-1046): Kennung und Name einer Einsatzkraft.
            retain("bestaetigt_personal_id", G_FK),
            scrub("bestaetigt_name", Strategie::NullSetzen, Z_EINSATZ),
            // Ohne Netz vorgemerkt (LLH-1138): Schlüssel der Offline-Queue und Ankunft beim
            // Server; `gesichtet_at` bleibt die Erfassungszeit.
            retain("client_id", G_IDEMPOTENZ),
            retain("eingegangen_at", G_ZEIT),
            // Sichtung aus der Helfer-App (LLH-2444): Art und Name „gesichtet von“.
            retain("herkunft", G_ENUM),
            scrub("herkunft_name", Strategie::NullSetzen, Z_EINSATZ),
            // Geführte Vorsichtung (LLH-2449): das Verfahren ist eine feste Kennung; Grund und
            // gestoppte Blutung sagen etwas über den Zustand der Person und gehen wie die Notiz.
            retain("verfahren", G_ENUM),
            scrub("grund", Strategie::NullSetzen, Z_BEHANDLUNG),
            scrub("blutung_gestoppt", Strategie::NullSetzen, Z_BEHANDLUNG),
        ],
    },
    TabellenRegel {
        tabelle: "person_massnahme",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("person_id", G_FK),
            // LLH-1324 (design.md D4): die Maßnahme ist ein Katalogwert wie die Sichtung.
            retain("art", G_TRIAGE),
            retain("zeitpunkt_at", G_ZEIT),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            retain("bestaetigt_personal_id", G_FK),
            scrub("bestaetigt_name", Strategie::NullSetzen, Z_EINSATZ),
            // Aufheben genau einmal (D1), ohne Grund.
            retain("aufgehoben_at", G_ZEIT),
            retain("aufgehoben_von_id", G_FK),
            retain("client_id", G_IDEMPOTENZ),
        ],
    },
    TabellenRegel {
        tabelle: "person_verletzung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("person_id", G_FK),
            // LLH-1113 (design.md D4): wo und was als Katalogwert bleibt auswertbar; die genaue
            // Lage und die Notiz fallen mit der Behandlung.
            retain("ansicht", G_TRIAGE),
            retain("region", G_TRIAGE),
            retain("art", G_TRIAGE),
            retain("schwere", G_TRIAGE),
            scrub("x", Strategie::NullSetzen, Z_BEHANDLUNG),
            scrub("y", Strategie::NullSetzen, Z_BEHANDLUNG),
            scrub("notiz", Strategie::NullSetzen, Z_BEHANDLUNG),
            retain("zeitpunkt_at", G_ZEIT),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            retain("bestaetigt_personal_id", G_FK),
            scrub("bestaetigt_name", Strategie::NullSetzen, Z_EINSATZ),
            retain("aufgehoben_at", G_ZEIT),
            retain("aufgehoben_von_id", G_FK),
            retain("client_id", G_IDEMPOTENZ),
        ],
    },
    TabellenRegel {
        tabelle: "person_verlaufsnotiz",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("person_id", G_FK),
            // text ist NOT NULL → Platzhalter statt NULL.
            scrub("text", Strategie::Platzhalter, Z_BEHANDLUNG),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            // Ohne Netz vorgemerkt (LLH-1138): `erfasst_at` ist die Erfassungszeit.
            retain("client_id", G_IDEMPOTENZ),
            retain("eingegangen_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "person_verbleib",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: Some("person_id"),
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("person_id", G_FK),
            retain("art", G_TRIAGE),
            // Freitext wie ziel/notiz → gescrubbt; G_TRIAGE gilt nur für die CHECK-Enums
            // art/status.
            scrub("transportmittel", Strategie::NullSetzen, Z_STAMM),
            // Klartext-Verbringungsort (Klinikname/Adresse) → PII.
            scrub("ziel", Strategie::NullSetzen, Z_STAMM),
            retain("status", G_TRIAGE),
            scrub("notiz", Strategie::NullSetzen, Z_STAMM),
            retain("zeitpunkt_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            // Kennung der Betreuungsstelle eines Notunterkunft-Verbleibs.
            retain("betreuungsstelle_id", G_FK),
            // Namentliche Bestätigung am Gerät (LFH-1046): Kennung und Name einer Einsatzkraft.
            retain("bestaetigt_personal_id", G_FK),
            scrub("bestaetigt_name", Strategie::NullSetzen, Z_EINSATZ),
            // Ohne Netz vorgemerkt (LLH-1138): `zeitpunkt_at` ist die Erfassungszeit.
            retain("client_id", G_IDEMPOTENZ),
            retain("eingegangen_at", G_ZEIT),
            // LLH-1332: wer fährt und die Disposition des Fahrzeugs; der Funkrufname steht als
            // Momentaufnahme in `transportmittel` und fällt mit ihm.
            retain("transport_durch", G_TRIAGE),
            retain("einsatz_fahrzeug_id", G_FK),
            // LLH-1568 (design.md D6): die Einsatznummer der Leitstelle verknüpft die Person mit
            // dem Rettungsdiensteinsatz → mit der Behandlung; die Katalogwerte bleiben als
            // Statistik-Skelett für den Bericht.
            scrub(
                "leitstelle_einsatznummer",
                Strategie::NullSetzen,
                Z_BEHANDLUNG,
            ),
            retain("entlassen_an", G_TRIAGE),
            retain("gegen_rat", G_TRIAGE),
            retain("unterschrift", G_TRIAGE),
        ],
    },
    TabellenRegel {
        tabelle: "person_uhs_belegung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("person_id", G_FK),
            retain("uhs_id", G_FK),
            retain("platz_id", G_FK),
            retain("art", G_TRIAGE),
            scrub("notiz", Strategie::NullSetzen, Z_BEHANDLUNG),
            retain("zeitpunkt_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            // Rücknahme eines Austritts (LLH-1924): Bezug auf den Austritt.
            retain("ruecknahme_von", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "person_abgleich",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("vermisst_person_id", G_ABGLEICH),
            retain("gefunden_person_id", G_ABGLEICH),
            retain("status", G_ENUM),
            retain("erstellt_at", G_ZEIT),
            retain("erstellt_von", G_FK),
            retain("entschieden_at", G_ZEIT),
            retain("entschieden_von", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "person_zugriff_audit",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("person_id", G_FK),
            retain("benutzer_id", G_FK),
            retain("art", G_AUDIT),
            retain("zugriff_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        // LFH-758: Lese-Audit je Abruf einer UHS-Datei — bleibt wie `person_zugriff_audit`
        // (Nachweis, wer wann eine Datei mit möglichem Patientenbezug abgerufen hat). `anhang_id`
        // zeigt nach der Schwärzung ins Leere (bewusst ohne FK, 0138); `ablage` nennt nur die
        // UHS-Bezeichnung, die selbst bleibt (G_OP_LABEL). Kein Dateiname in der Tabelle.
        // Gepinnt in
        // `einsatz::repo::tests::schwaerzung_loescht_uhs_anhaenge_und_haelt_etb_und_audit`.
        tabelle: "anhang_zugriff_audit",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("anhang_id", G_FK),
            retain("ablage", G_OP_LABEL),
            retain("benutzer_id", G_FK),
            retain("fassung", G_AUDIT),
            retain("zugriff_at", G_ZEIT),
        ],
    },
    // ---------- Tiere ----------
    TabellenRegel {
        tabelle: "einsatz_tier",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("registrier_nr", G_ZAEHLER),
            retain("status", G_ENUM),
            retain("spezies", G_ENUM),
            retain("rasse_beschreibung", G_TIER),
            retain("rufname", G_TIER),
            retain("geschlecht", G_TIER),
            retain("alter_geschaetzt", G_TIER),
            retain("farbe_beschreibung", G_TIER),
            // Chip-/Tätowierungsnummer ist im Haustierregister auf den Halter registriert →
            // personenverknüpfend.
            scrub("kennzeichnung", Strategie::NullSetzen, Z_EINSATZ),
            retain("groesse_gewicht", G_TIER),
            retain("halter_person_id", G_FK),
            scrub("halter_kontakt", Strategie::NullSetzen, Z_EINSATZ),
            scrub("antreff_ort", Strategie::NullSetzen, Z_EINSATZ),
            // LLH-1123: Koordinate des Fundorts bleibt als Geo-Skelett (wie Schaden/UHS); der
            // Freitext daneben fällt.
            retain("antreff_lat", G_GEO),
            retain("antreff_lon", G_GEO),
            scrub("notiz", Strategie::NullSetzen, Z_EINSATZ),
            retain("abschluss_grund", G_ENUM),
            scrub("abschluss_ziel", Strategie::NullSetzen, Z_EINSATZ),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
            retain("storniert_at", G_ZEIT),
            retain("storniert_von", G_FK),
        ],
    },
    // ---------- Schäden ----------
    TabellenRegel {
        tabelle: "einsatz_schaden",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("registrier_nr", G_ZAEHLER),
            retain("status", G_ENUM),
            retain("typ", G_ENUM),
            retain("ausmass", G_ENUM),
            retain("gefahrenart", G_ENUM),
            retain("schadensgrad", G_ENUM),
            // Schadensort ist faktisch die Adresse Betroffener → gescrubbt; NOT NULL → Platzhalter.
            scrub("ort", Strategie::Platzhalter, Z_EINSATZ),
            // Unstrukturierter Freitext, kann dieselbe PII tragen wie `ort` → gescrubbt.
            scrub("beschreibung", Strategie::Platzhalter, Z_EINSATZ),
            retain("geschaedigt_person_id", G_FK),
            scrub("geschaedigt_kontakt", Strategie::NullSetzen, Z_EINSATZ),
            retain("geschaedigt_personal_id", G_FK),
            retain("geschaedigt_organisation_id", G_FK),
            // CHECK status='uebergeben' ⇒ NOT NULL → Platzhalter nur, wenn gesetzt.
            scrub("uebergeben_an", Strategie::PlatzhalterWennGesetzt, Z_EINSATZ),
            retain("uebergeben_at", G_ZEIT),
            retain("abschluss_grund", G_ENUM),
            retain("abschluss_at", G_ZEIT),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
            retain("storniert_at", G_ZEIT),
            retain("storniert_von", G_FK),
            retain("lat", G_GEO),
            retain("lon", G_GEO),
            // Ohne Netz vorgemerkter Schaden (LLH-2495): Idempotenzschlüssel des Nachreichens.
            retain("client_id", G_IDEMPOTENZ),
        ],
    },
    // ---------- Personal-Dispositionen (nur Ad-hoc-extern = personal_id IS NULL) ----------
    TabellenRegel {
        tabelle: "einsatz_personal",
        scoping: Scoping::EinsatzId,
        // Nur Ad-hoc-externe sind einsatz-scoped PII; Dispositionen von Stamm-Kräften sind
        // Stammdaten.
        zeilenfilter: Some("personal_id IS NULL"),
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("personal_id", G_FK),
            retain("status_id", G_FK),
            // Rücknahme eines Statuswechsels (LLH-1986): Benutzer-FK, Zeitpunkt, Vorzustand,
            // Zeitachsen-Ereignis.
            retain("status_gesetzt_von", G_FK),
            retain("status_gesetzt_at", G_ZEIT),
            retain("status_vorher_id", G_FK),
            retain("status_ereignis_id", G_FK),
            retain("staerke_position", G_ENUM),
            // snap_name ist NOT NULL → Platzhalter.
            scrub("snap_name", Strategie::Platzhalter, Z_EINSATZ),
            scrub("snap_funktion", Strategie::NullSetzen, Z_EINSATZ),
            scrub("snap_traegerorganisation", Strategie::NullSetzen, Z_EINSATZ),
            scrub("bemerkung", Strategie::NullSetzen, Z_EINSATZ),
            // Einsatzfunktion (LLH-1067, design.md D8): Freitext wie die Bemerkung.
            scrub("einsatzfunktion", Strategie::NullSetzen, Z_EINSATZ),
            retain("disponiert_at", G_ZEIT),
            retain("disponiert_von", G_FK),
            // Lebenszustand der Disposition (LLH-1079): Zeitpunkt, Benutzer-FK, Endzustand.
            retain("beendet_at", G_ZEIT),
            retain("beendet_von", G_FK),
            retain("beendet_als", G_ENUM),
            // Letzte Entlassung, überdauert das erneute Disponieren (Storno-Sperre, LLH-1079).
            retain("zuletzt_entlassen_at", G_ZEIT),
            // Vorzustand des letzten Entlassens für die Rücknahme (LLH-2325, JSON): nach der Frist
            // wertlos; trägt beim Personal den eingefrorenen Namen des Einsatzleiters.
            scrub("entlassung_vorzustand", Strategie::NullSetzen, Z_EINSATZ),
            retain("einheit_id", G_FK),
            retain("lat", G_GEO),
            retain("lon", G_GEO),
            // Positionsbaustein der Helfer-App (0377): Zeitpunkt und Quelle, kein Personenbezug.
            retain("position_aktualisiert_at", G_ZEIT),
            retain("position_quelle", G_ENUM),
            retain("tz_fachaufgabe", G_ENUM),
            retain("tz_organisation", G_ENUM),
            retain("fahrzeug_id", G_FK),
            retain("uhs_id", G_FK),
            // Zweiter Druck nach verlorener Antwort (LLH-2695): Idempotenzschlüssel der Anlage.
            retain("client_id", G_IDEMPOTENZ),
        ],
    },
    // ---------- Karte / freie Zeichen / Anhänge ----------
    TabellenRegel {
        // Ganze Zeile löschen (LFH-997): ein Bild der Lagekarte trägt Personenbezug, ein Luft- oder
        // Drohnenbild in der Regel (Personen, Kennzeichen, Hausansichten; § 32b Abs. 3 NKatSG),
        // ein Plan möglicherweise (Bewohnernamen, Beschriftung). Die Quelle wird nicht
        // unterschieden. Zuordnung `anhaenge` wie Datei-Anhänge; einzeln im Nachlauf
        // (`Strategie::ZeileEinzelnLoeschen`), denn ein Bild hat bis 25 MB. Der atomare Vorgang
        // übergeht sie, und ihre Lesewege übergehen vorgesehene Bilder. Herleitung:
        // `openspec/changes/archive/2026-10-05-lfh-997-kartenhintergrund-klassifizieren/design.md`.
        // Die Bytes liegen seit LFH-936 in `karte_hintergrundbild_daten` (Regel unten); nur diese
        // Tabelle verweist hierher, per CASCADE.
        tabelle: "karte_hintergrundbild",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("einsatz_id", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("name", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("mime", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("groesse", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("sha256", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("ecken_json", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("opazitaet", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("sichtbar", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("reihenfolge", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("hochgeladen_von", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("erstellt_at", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("geaendert_at", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("ansicht_id", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // Die Bytes eines Bilds der Lagekarte (LFH-936, Migration 0154), getrennt von den
        // Metadaten, damit Liste und 304-Pfad keine Seite davon lesen. Klassifiziert wie das Bild;
        // die Zeile fällt per CASCADE mit der Bild-Zeile, die der Nachlauf einzeln löscht — in
        // derselben Transaktion (`schwaerzung_nachlauf::MIT_GELOESCHT`).
        tabelle: "karte_hintergrundbild_daten",
        scoping: Scoping::UeberParent {
            fk: "bild_id",
            parent: "karte_hintergrundbild",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("bild_id", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("daten", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // Fremdebene der Lagekarte (LLH-2099/LLH-2100, Migration 0373): Freitext sind der Name und
        // die Adresse der URL-Ebene (sie kann ein Geheimnis im Query tragen). `url` ist nullbar,
        // aber ein CHECK verlangt sie bei `quelle = 'url'` → `PlatzhalterWennGesetzt`. Der Rest
        // ist Struktur und Abrufstand; `fehler` ist ein Code, nie der Text des Ziels.
        tabelle: "karte_fremdebene",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            scrub("name", Strategie::Platzhalter, Z_EINSATZ),
            retain("quelle", G_ENUM),
            scrub("url", Strategie::PlatzhalterWennGesetzt, Z_EINSATZ),
            retain("farbe", G_ENUM),
            retain("angelegt_von", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("geaendert_at", G_ZEIT),
            retain(
                "quelle_etag",
                "Validator der Quelle für den bedingten Abruf (technisch, kein Personenbezug)",
            ),
            retain("quelle_last_modified", G_ZEIT),
            retain("abgerufen_at", G_ZEIT),
            retain("versucht_at", G_ZEIT),
            retain("fehler", G_ENUM),
        ],
    },
    TabellenRegel {
        // Inhalt einer Fremdebene: fremde Objekte mit Name und Beschreibung, die Personen nennen
        // können („Sammelstelle Fam. Müller“). Ganze Zeile löschen, kein Skelett; die Ebene
        // selbst bleibt mit geschwärztem Namen stehen. Im atomaren Vorgang, nicht im Nachlauf:
        // höchstens 8 MiB je Ebene statt der 25 MiB eines Bilds.
        tabelle: "karte_fremdebene_daten",
        scoping: Scoping::UeberParent {
            fk: "ebene_id",
            parent: "karte_fremdebene",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("ebene_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("geojson", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("sha256", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("objekte", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("verworfen", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    TabellenRegel {
        // Eingefrorene Inhalte der Fremdebenen für gesicherte Stände (LLH-2130, Migration 0385).
        // Einzeln im Nachlauf (`Strategie::ZeileEinzelnLoeschen`): die Tabelle hat keine
        // Mengengrenze (Versionen × Ebenen × bis 8 MiB), alle in einer Transaktion hielten die
        // Schreibsperre zu lange (LFH-905). Zuordnung `anhaenge` wie die Bilder der Lagekarte,
        // weil der Nachlauf genau „Einsatz geschwärzt oder Kategorie `anhaenge`“ erfasst; der
        // Stand selbst bleibt, seine Route antwortet dann 404. Lesewege übergehen vorgesehene
        // Zeilen (`lage_snapshot::fremdebene::laden`).
        tabelle: "karte_fremdebene_stand",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("einsatz_id", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("sha256", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("geojson", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("objekte", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("verworfen", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // Kartenansicht: einsatzweit geteilte Layout-/Konfig-Daten; einziger Freitext ist der Name.
        tabelle: "karten_ansicht",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            // Meist thematisch („Verkehr“), kann aber PII tragen → Platzhalter (NOT NULL).
            scrub("name", Strategie::Platzhalter, Z_EINSATZ),
            retain("reihenfolge", G_KONFIG),
            retain("ist_standard", G_KONFIG),
            retain("basemap_modus", G_ENUM),
            retain("online_stil", G_KONFIG),
            retain("karten_theme", G_ENUM),
            retain("layer_sichtbar", G_KONFIG),
            retain("fachebenen_sichtbar", G_KONFIG),
            retain("zentrum_lat", G_GEO),
            retain("zentrum_lon", G_GEO),
            retain("zoom", G_KONFIG),
            retain("erstellt_von", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "freies_zeichen",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("lat", G_GEO),
            retain("lon", G_GEO),
            // LFH-836: Zeichenbeschreibung aus Katalogwerten von @einsatzzeichen, vom Server gegen
            // die Werteliste geprüft (`freies_zeichen::pruefung`); Freitext (`designation`,
            // `labels`) lehnt er ab — die Bezeichnung steht im gescrubbten `label`. Altzeilen
            // tragen die Hülle `{"v":1,"alt":{…}}` aus 0192 (LLH-1160): Katalog-Kennungen des
            // Altpakets und eine Hexfarbe, ebenfalls kein Freitext.
            retain("zeichen_spec", G_ENUM),
            // Freitext-Label (kann PII tragen, „ELW Fam. Müller“) → NULL (nullable).
            scrub("label", Strategie::NullSetzen, Z_EINSATZ),
            retain("erstellt_von", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("geaendert_at", G_ZEIT),
            // FK auf karten_ansicht, kein Personenbezug.
            retain("ansicht_id", G_FK),
        ],
    },
    TabellenRegel {
        // Ganze Zeile löschen: `daten` sind Fotos/Dateien Betroffener, kein Kartografie-Skelett.
        // Einzeln im Nachlauf (LFH-905, `Strategie::ZeileEinzelnLoeschen`): der atomare Vorgang
        // löscht die Linker chat_nachricht_anhang, einsatz_dokument, etb_eintrag_anhang,
        // einsatz_schaden_anhang, einsatz_tier_anhang, uhs_anhang (LFH-758),
        // einsatz_person_anhang (LFH-757), lagebericht_anlage und befehl_anlage (LFH-1028), die
        // Zeile selbst danach der Nachlauf.
        tabelle: "anhang",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("einsatz_id", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("dateiname", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("mime", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("groesse", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("sha256", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("daten", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("hochgeladen_von", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
            scrub("erstellt_at", Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // Ganze Zeile löschen wie `anhang`: der Titel ist Freitext, und die Datei ist ohnehin weg
        // (die `anhang`-Regel davor löscht diesen Linker schon mit, die Datei der Nachlauf,
        // LFH-905). Seit LFH-752 nennen die
        // System-ETB-Einträge den Titel nicht mehr, nur die Kategorie und den Ablage-Eintrag
        // („Dokument abgelegt (Foto)“, „Dokument entfernt: Ablage ETB 12 (Foto)“). Ältere
        // Einträge mit Titel bleiben, ETB-Freitext ist Führungsdokumentation (G_ETB). Gepinnt in
        // `einsatz::repo::tests::schwaerzung_loescht_dokument_samt_anhang_und_haelt_den_etb_nachweis`.
        tabelle: "einsatz_dokument",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("anhang_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("kategorie", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("titel", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("bezug_abschnitt_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("bezug_einheit_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("bezug_etb_eintrag_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("etb_eintrag_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("geloescht_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("geloescht_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // Dokumenten-Eingang (LLH-2292, migrations/0445): ganze Zeile löschen wie
        // `einsatz_dokument`. Name, Stelle und Hinweis eines Externen sind Freitext mit
        // Personenbezug; die Datei eines offenen oder verworfenen Eingangs löscht schon die
        // `anhang`-Regel davor mit (FK `ON DELETE CASCADE`), übernommene Zeilen tragen keine Datei
        // mehr. Kein ETB-Text des Eingangs nennt Dateiname, Name, Stelle oder Hinweis.
        tabelle: "dokument_eingang",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("anhang_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("herkunft", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("absender_name", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("absender_stelle", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("eingang_anzeige_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("hinweis", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("eingegangen_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("etb_eintrag_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("status", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("erledigt_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("erledigt_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("dokument_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("erledigt_etb_eintrag_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // Ganze Zeile löschen wie `anhang`: die Datei ist weg (die `anhang`-Regel davor löscht den
        // Linker schon mit, die Datei der Nachlauf, LFH-905), und ein Linker ohne Datei trägt
        // nichts. Die System-ETB-Einträge nennen nur
        // Registriernummer und Art, nie den Dateinamen. Gepinnt in
        // `einsatz::repo::tests::schwaerzung_loescht_schaden_anhaenge_und_haelt_den_etb_nachweis`.
        tabelle: "einsatz_schaden_anhang",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("schaden_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("anhang_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("geloescht_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("geloescht_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // LFH-758, wie `einsatz_schaden_anhang`: ganze Zeile löschen, die Datei ist weg (die
        // `anhang`-Regel davor löscht den Linker mit, LFH-905). Die System-ETB-Einträge nennen
        // nur „Tier T-007“ und die Art, nie Dateiname, Kennzeichnung oder Halter. Gepinnt in
        // `einsatz::repo::tests::schwaerzung_loescht_tier_anhaenge_und_haelt_den_etb_nachweis`.
        tabelle: "einsatz_tier_anhang",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("tier_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("anhang_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("geloescht_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("geloescht_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // LFH-758, wie `einsatz_schaden_anhang`: ganze Zeile löschen, die Datei ist weg (die
        // `anhang`-Regel davor löscht den Linker mit, LFH-905). Die System-ETB-Einträge nennen
        // nur „UHS {bezeichnung}“ (die Bezeichnung bleibt ohnehin, G_OP_LABEL) und die Art, nie
        // den Dateinamen. Das
        // Lese-Audit `anhang_zugriff_audit` bleibt stehen. Gepinnt in
        // `einsatz::repo::tests::schwaerzung_loescht_uhs_anhaenge_und_haelt_etb_und_audit`.
        tabelle: "uhs_anhang",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("uhs_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("anhang_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("geloescht_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("geloescht_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // LFH-757, Linker der Personen-Anhänge: ganze Zeile löschen wie bei
        // einsatz_schaden_anhang — die `anhang`-Regel davor löscht den Linker schon mit, die Datei
        // der Nachlauf (LFH-905), und ein Linker ohne Datei trägt nichts. Die
        // System-ETB-Einträge nennen nur Registriernummer und Art („Person R-007: Foto
        // abgelegt“), nie Dateinamen oder Namen; das Zugriffsprotokoll (person_zugriff_audit, Art `anhang`) bleibt retain. Gepinnt
        // in `einsatz::repo::tests::schwaerzung_loescht_personen_anhaenge_und_haelt_etb_und_audit`.
        tabelle: "einsatz_person_anhang",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("person_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("anhang_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("geloescht_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("geloescht_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // LFH-1028, Bild-Anlage: ganze Zeile löschen wie bei einsatz_schaden_anhang — die
        // `anhang`-Regel davor löscht den Linker schon mit, die Datei der Nachlauf (LFH-905).
        // Titel und Stand der Anlage stehen weiter im Freigabe-Snapshot des ETB (G_ETB).
        tabelle: "lagebericht_anlage",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("lagebericht_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("anhang_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("art", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("titel", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("stand_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("reihenfolge", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // LFH-1028, Bild-Anlage: ganze Zeile löschen wie bei einsatz_schaden_anhang — die
        // `anhang`-Regel davor löscht den Linker schon mit, die Datei der Nachlauf (LFH-905).
        // Titel und Stand der Anlage stehen weiter im Freigabe-Snapshot des ETB (G_ETB).
        tabelle: "befehl_anlage",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("befehl_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("anhang_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("art", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("titel", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("stand_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("reihenfolge", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_von_id", Strategie::ZeileLoeschen, Z_ANHAENGE),
            scrub("abgelegt_at", Strategie::ZeileLoeschen, Z_ANHAENGE),
        ],
    },
    TabellenRegel {
        // Ganze Zeile löschen: `daten` ist das eingefrorene Lagebild inkl. PII. Anders als
        // lagebericht/befehl gibt es keine ETB-Kopplung, die einen Retain begründete; bezeichnung
        // und
        // notiz gehen mit.
        tabelle: "lage_snapshot",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("bezeichnung", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("notiz", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("stand_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("schema_version", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("daten", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("erstellt_von", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("erstellt_at", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    // ---------- Lage / Gefahren (Freitext-Labels der „ELW Fam. Müller“-Klasse) ----------
    TabellenRegel {
        tabelle: "lage_zone",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("typ", G_ENUM),
            retain("geometrie_typ", G_ENUM),
            retain("geometrie", G_GEO),
            // Das Label überlebt im System-ETB-Wortlaut („Gefahrengebiet «…» eingerichtet“) —
            // ETB-Politik
            // G_ETB. Gepinnt in
            // `tests/gefahr.rs::schwaerzung_nullt_zonen_und_gebietslabel_und_haelt_den_etb_wortlaut`.
            scrub("label", Strategie::NullSetzen, Z_EINSATZ),
            retain("farbe", G_ENUM),
            scrub("notiz", Strategie::NullSetzen, Z_EINSATZ),
            retain("erstellt_von", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("geaendert_at", G_ZEIT),
            retain("gefahrengebiet_id", G_FK),
            // FK auf karten_ansicht, kein Personenbezug.
            retain("ansicht_id", G_FK),
            // Verweis auf den Evakuierungsbezirk; dessen Bezeichnung schwärzt der Block
            // `evakuierungsbezirk`.
            retain("evakuierungsbezirk_id", G_FK),
            // Kreis um einen Punkt (LLH-1043): Mitte und Radius sind Geo-Skelett wie die
            // Geometrie, die aus ihnen gerechnet ist.
            retain("kreis_mitte_lat", G_GEO),
            retain("kreis_mitte_lon", G_GEO),
            retain("kreis_radius_m", G_GEO),
        ],
    },
    TabellenRegel {
        tabelle: "gefahrengebiet",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            // Wie `lage_zone.label`: das Gebietslabel bleibt im System-ETB des Warnstufenwechsels
            // (G_ETB), gepinnt im selben Test.
            scrub("label", Strategie::NullSetzen, Z_EINSATZ),
            retain("erstellt_von", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("geaendert_at", G_ZEIT),
            // Beurteilung der Matrix (LLH-1090): Zeitpunkt und Benutzer-FK, kein Freitext.
            retain("beurteilt_at", G_ZEIT),
            retain("beurteilt_von", G_FK),
        ],
    },
    TabellenRegel {
        // Kein einsatz_id — scoped über den CASCADE-Parent gefahrengebiet.
        tabelle: "gefahr_bewertung",
        scoping: Scoping::UeberParent {
            fk: "gefahrengebiet_id",
            parent: "gefahrengebiet",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("gefahrengebiet_id", G_FK),
            retain("gefahrentyp", G_ENUM),
            retain("schutzobjekt", G_ENUM),
            retain("warnstufe", G_ENUM),
            // Unstrukturierter Freitext, kann Betroffenen-PII tragen → gescrubbt.
            scrub("beschreibung", Strategie::NullSetzen, Z_EINSATZ),
            // `gemeldet_von` ist Klartext-Name des Melders (nicht der Benutzer-FK) → NULL.
            scrub("gemeldet_von", Strategie::NullSetzen, Z_EINSATZ),
            retain("aktualisiert_von", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    // ---------- Operative Struktur: Abschnitte / Einheiten / Räume / UHS / Funk ----------
    // Bezeichnungen operativer Objekte sind Skelett (RETAIN). Nullable Freitext-Zettel
    // (notiz/bemerkung/hinweis/standort/abschnittsauftrag) können Betroffenen-PII enthalten →
    // konservativ NULL + REVIEW-Tag. Telefon und weitere Verbindungen stehen in
    // `einsatz_verbindung` (LLH-1134).
    TabellenRegel {
        tabelle: "einsatzabschnitt",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("ueber_abschnitt_id", G_FK),
            retain("name", G_OP_LABEL),
            retain("leiter_id", G_FK),
            scrub("bemerkung", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: operativer Freitext-Zettel
            retain("sortier", G_KONFIG),
            retain("angelegt_at", G_ZEIT),
            retain("flaeche_geojson", G_GEO),
            retain("tz_fachaufgabe", G_ENUM),
            retain("tz_organisation", G_ENUM),
            // Eingefrorene Alt-Spalten ohne Schreibweg: Funkgruppen-Label wie
            // `sprechgruppe.bezeichnung` (ebenfalls G_OP_LABEL). Gepinnt in
            // `repo::tests::schwaerzung_nullt_alle_abschnitts_freitexte_und_haelt_die_labels`.
            retain("sprechgruppe_tmo", G_OP_LABEL),
            retain("sprechgruppe_dmo", G_OP_LABEL),
            // Kürzel, Beurteilung und Einschätzung sind Führungsskelett (RETAIN). Der
            // Abschnittsauftrag
            // ist nullabler Freitext und wird, anders als `auftrag.auftrag_text`, nicht ins ETB
            // gesnapshottet.
            retain("kurzbezeichnung", G_OP_LABEL),
            // Funkrufname der Abschnittsleitung (LLH-1134): benennt die Stelle, keine Person
            // (wie `einsatz_einheit.funkrufname`).
            retain("rufname", G_OP_LABEL),
            retain("lagezustand", G_ENUM),
            scrub("abschnittsauftrag", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: operativer Freitext
            // Rhythmus-Vorgabe der Ablösung in Minuten.
            retain("abloesung_rhythmus_minuten", G_KONFIG),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_einheit",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("abschnitt_id", G_FK),
            retain("ueber_einheit_id", G_FK),
            retain("typ_id", G_FK),
            retain("name", G_OP_LABEL),
            retain("fuehrer_id", G_FK),
            // Auflösung (LLH-1079): Zeitpunkt und Benutzer-FK.
            retain("aufgeloest_at", G_ZEIT),
            retain("aufgeloest_von", G_FK),
            // Rücknahme eines Handstatus (LLH-1986): Benutzer-FK, Zeitpunkt, Vorzustand samt
            // „seit“, Zeitachsen-Ereignis.
            retain("status_gesetzt_von", G_FK),
            retain("status_gesetzt_at", G_ZEIT),
            retain("status_vorher_id", G_FK),
            retain("status_vorher_seit", G_ZEIT),
            retain("status_ereignis_id", G_FK),
            // Kennzeichen „nicht übernommen“ und Herkunft „unangemeldet“ (LLH-1075, design.md D3):
            // Zeitpunkte, Benutzer-FK und die Meldung des Eintreffens.
            retain("uebernahme_offen_seit", G_ZEIT),
            retain("uebernommen_at", G_ZEIT),
            retain("uebernommen_von", G_FK),
            retain("uebernahme_meldung_id", G_FK),
            retain("soll_fuehrer", G_ZAEHLER),
            retain("soll_unterfuehrer", G_ZAEHLER),
            retain("soll_mannschaft", G_ZAEHLER),
            // Qualifikationssoll (LLH-1553, Mig 0276): Katalog-Kennungen und Anzahlen, kein Freitext.
            retain("quali_soll", G_KONFIG),
            scrub("bemerkung", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: operativer Freitext-Zettel
            // Der Rufname benennt ein operatives Objekt, keine Person (wie fahrzeug.funkrufname).
            retain("funkrufname", G_OP_LABEL),
            retain("sortier", G_KONFIG),
            retain("angelegt_at", G_ZEIT),
            retain("angelegt_von", G_FK),
            retain("lat", G_GEO),
            retain("lon", G_GEO),
            // Positionsbaustein der Helfer-App (0373): Zeitpunkt und Quelle, kein Personenbezug.
            retain("position_aktualisiert_at", G_ZEIT),
            retain("position_quelle", G_ENUM),
            retain("tz_fachaufgabe", G_ENUM),
            retain("tz_organisation", G_ENUM),
            retain("aktueller_br_id", G_FK),
            retain("status_id", G_FK),
            retain("status_seit", G_ZEIT),
            // Herkunft aus einer Nachforderung (LLH-1383, design.md D7).
            retain("nachforderung_id", G_FK),
            // Wirkung der Übernahme für den Storno (LLH-1388): Kennzeichen „angelegt“ und Belegungs-FK.
            retain("nachforderung_angelegt", G_ENUM),
            retain("nachforderung_belegung_id", G_FK),
            // Weg des Verweises (LLH-1445): am Raum gesetzt oder nicht.
            retain("nachforderung_am_raum", G_ENUM),
            // Kennzeichen „letzte Besetzung festgehalten“ (LLH-1266, Mig 0252).
            retain("besetzung_festgehalten", G_ENUM),
            // Merker „Überfälligkeit dieser Rückmeldung gemeldet“ (LLH-1425, Mig 0255): Verweis
            // auf die Meldung, kein Personenbezug.
            retain("rueckmeldung_ueberfaellig_meldung_id", G_FK),
            // Merker „schon gemeldet“ (LLH-2277, Mig 0418): das Eintreffen, ab dem die Frist
            // einer Einheit ohne Rückmeldung lief, und der Beginn der Dienststrecke, deren
            // Überschreitung gemeldet ist. Zeitpunkte ohne Personenbezug.
            retain("rueckmeldung_ueberfaellig_eintreffen_at", G_ZEIT),
            retain("dienst_zu_lang_beginn_at", G_ZEIT),
            // Vorzustand des Entlassens der ganzen Einheit für die Rücknahme (LLH-2541, Mig 0449,
            // JSON): Kennungen, Zeitpunkt, Benutzer-FK; nach der Frist wertlos.
            scrub("entlassung_vorzustand", Strategie::NullSetzen, Z_EINSATZ),
        ],
    },
    // Letzte Besetzung einer aufgelösten Einheit (LLH-1266, Mig 0252): wer und was beim Auflösen
    // dazugehörte. Nur Verweise, Marke und Menge; Name und Bezeichnung stecken in den
    // Dispositionszeilen und werden dort geschwärzt, wie bei der Besatzung einer Schicht. Die
    // Zuordnung zur Einheit ist Skelett der Führungsdokumentation → RETAIN.
    TabellenRegel {
        tabelle: "einsatz_einheit_letzte_besetzung",
        scoping: Scoping::UeberParent {
            fk: "einheit_id",
            parent: "einsatz_einheit",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einheit_id", G_FK),
            retain("art", G_ENUM),
            retain("personal_id", G_FK),
            retain("fahrzeug_id", G_FK),
            retain("material_id", G_FK),
            retain("ist_fuehrer", G_KONFIG),
            retain("auf_fahrzeug_id", G_FK),
            retain("menge", G_ZAEHLER),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_fahrzeug",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("fahrzeug_id", G_FK),
            retain("status_id", G_FK),
            retain("status_seit", G_ZEIT),
            // Wer zuletzt gewechselt hat, für die Rücknahme (LLH-1781): Benutzer-FK.
            retain("status_gesetzt_von", G_FK),
            retain("status_vorher_id", G_FK),
            retain("status_vorher_seit", G_ZEIT),
            retain("status_ereignis_id", G_FK),
            retain("snap_funkrufname", G_OP_SNAP),
            retain("snap_kennzeichen", G_OP_SNAP),
            retain("snap_fahrzeugtyp", G_OP_SNAP),
            retain("snap_opta", G_OP_SNAP),
            retain("snap_traegerorganisation", G_OP_SNAP),
            scrub("bemerkung", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: operativer Freitext-Zettel
            retain("disponiert_at", G_ZEIT),
            retain("disponiert_von", G_FK),
            // Lebenszustand der Disposition (LLH-1079): Zeitpunkt, Benutzer-FK, Endzustand.
            retain("beendet_at", G_ZEIT),
            retain("beendet_von", G_FK),
            retain("beendet_als", G_ENUM),
            // Letzte Entlassung, überdauert das erneute Disponieren (Storno-Sperre, LLH-1079).
            retain("zuletzt_entlassen_at", G_ZEIT),
            // Vorzustand des letzten Entlassens für die Rücknahme (LLH-2325, JSON): nach der Frist
            // wertlos; trägt beim Personal den eingefrorenen Namen des Einsatzleiters.
            scrub("entlassung_vorzustand", Strategie::NullSetzen, Z_EINSATZ),
            retain("einheit_id", G_FK),
            retain("lat", G_GEO),
            retain("lon", G_GEO),
            // Positionsbaustein der Helfer-App (0373): Zeitpunkt und Quelle, kein Personenbezug.
            retain("position_aktualisiert_at", G_ZEIT),
            retain("position_quelle", G_ENUM),
            retain("tz_fachaufgabe", G_ENUM),
            retain("tz_organisation", G_ENUM),
            retain("aktueller_br_id", G_FK),
            // Zweiter Druck nach verlorener Antwort (LLH-2695): Idempotenzschlüssel der Anlage.
            retain("client_id", G_IDEMPOTENZ),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_material",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("material_id", G_FK),
            retain("einheit_id", G_FK),
            retain("menge", G_ZAEHLER),
            retain("status", G_ENUM),
            // Rücknahme eines Statuswechsels (LLH-1986): Benutzer-FK, Zeitpunkt, Vorzustand.
            retain("status_gesetzt_von", G_FK),
            retain("status_gesetzt_at", G_ZEIT),
            retain("status_vorher", G_ENUM),
            retain("snap_bezeichnung", G_OP_SNAP),
            retain("snap_kategorie", G_OP_SNAP),
            retain("snap_bestandsnummer", G_OP_SNAP),
            retain("snap_traegerorganisation", G_OP_SNAP),
            scrub("bemerkung", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: operativer Freitext-Zettel
            retain("disponiert_at", G_ZEIT),
            retain("disponiert_von", G_FK),
            // Lebenszustand der Disposition (LLH-1079): Zeitpunkt, Benutzer-FK, Endzustand.
            retain("beendet_at", G_ZEIT),
            retain("beendet_von", G_FK),
            retain("beendet_als", G_ENUM),
            // Letzte Entlassung, überdauert das erneute Disponieren (Storno-Sperre, LLH-1079).
            retain("zuletzt_entlassen_at", G_ZEIT),
            // Vorzustand des letzten Entlassens für die Rücknahme (LLH-2325, JSON): nach der Frist
            // wertlos; trägt beim Personal den eingefrorenen Namen des Einsatzleiters.
            scrub("entlassung_vorzustand", Strategie::NullSetzen, Z_EINSATZ),
            retain("uhs_id", G_FK),
            // Material-Modell (LLH-1224): Art der Zeile, ausgegebene Menge, zwei weitere Orte.
            retain("art", G_ENUM),
            retain("ausgegeben", G_ZAEHLER),
            retain("einsatz_fahrzeug_id", G_FK),
            retain("br_id", G_FK),
            // Herkunft aus einer Nachforderung (LLH-1226), nur die Kennung.
            retain("nachforderung_id", G_FK),
            // Zweiter Druck nach verlorener Antwort (LLH-2695): Idempotenzschlüssel der Anlage.
            retain("client_id", G_IDEMPOTENZ),
        ],
    },
    // Entnahmen und Rücklagen eines Verbrauchsguts (LLH-2535): Mengen, Zeiten, Benutzer-FK; kein
    // Freitext. Die Bezeichnung folgt der Regel von `einsatz_material`.
    TabellenRegel {
        tabelle: "einsatz_material_bewegung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("einsatz_material_id", G_FK),
            retain("art", G_ENUM),
            retain("menge", G_ZAEHLER),
            retain("ausgegeben_vorher", G_ZAEHLER),
            retain("ausgegeben_nachher", G_ZAEHLER),
            retain("erfasst_at", G_ZEIT),
            retain("gebucht_at", G_ZEIT),
            retain("gebucht_von", G_FK),
            retain("client_id", G_IDEMPOTENZ),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_mitgliedschaft",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("benutzer_id", G_FK),
            retain("einsatz_rolle", G_ENUM),
            scrub("fuehrungsstelle", Strategie::NullSetzen, Z_EINSATZ),
            // Katalogcode (LFH-549) — kein Personenbezug; die Bezeichnung steht in
            // `fuehrungsstelle` und wird oben genullt.
            retain("fuehrungsfunktion", G_ENUM),
            retain("zugewiesen_at", G_ZEIT),
            retain("rolle_id", G_EINSATZROLLE),
            retain("rolle_name", G_EINSATZROLLE),
            retain("rechte", G_EINSATZROLLE),
        ],
    },
    // Ablösungsschichten: kein Freitext, Namen kommen per Join aus `einsatz_einheit`/
    // `einsatzabschnitt`, nur der Vermerk der entfallenen Planung kopiert einen Einheitsnamen.
    // Alles Struktur, Zeit, Enum oder Einheitsname → RETAIN.
    TabellenRegel {
        tabelle: "einsatz_abloesung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("einheit_id", G_FK),
            retain("abschnitt_id", G_FK),
            retain("beginn_at", G_ZEIT),
            retain("rhythmus_minuten", G_KONFIG),
            retain("rhythmus_quelle", G_ENUM),
            retain("faellig_at", G_ZEIT),
            retain("abloesende_einheit_id", G_FK),
            retain("status", G_ENUM),
            retain("vollzogen_at", G_ZEIT),
            retain("vollzogen_von_id", G_FK),
            retain("vorgaenger_id", G_FK),
            retain("etb_vollzug_id", G_FK),
            retain("angelegt_von_id", G_FK),
            retain("angelegt_at", G_ZEIT),
            // LLH-1122 (Neubau 0212): Art (LLH-1150), Spur des Endes (LLH-1128), Abschnitts-
            // übergabe (LLH-1132). Der Grund ist ein Code-Wert ohne CHECK, kein Freitext.
            retain("art", G_ENUM),
            retain("beendet_at", G_ZEIT),
            retain("beendet_von_id", G_FK),
            retain("beendet_grund", G_KONFIG),
            retain("abschnitt_uebergeben", G_KONFIG),
            retain("abgeloest_abschnitt_vorher_id", G_FK),
            // LLH-1132 (0215): Marke einer beim Vollzug übernommenen Schicht.
            retain("uebernommen_bei_vollzug", G_KONFIG),
            // LLH-1309 (0259): Vermerk der entfallenen Planung. Der Name ist der einer Einheit
            // (operatives Objekt wie `einsatz_einheit.name`), keine Person; der Grund ein
            // Code-Wert mit CHECK. Alle drei bleiben, der CHECK verlangt sie gemeinsam.
            retain("planung_entfallen_at", G_ZEIT),
            retain("planung_entfallen_einheit_name", G_OP_LABEL),
            retain("planung_entfallen_grund", G_ENUM),
            // LLH-1510 (0273): die Entlassung des Vermerks als Verweis auf die Zeitachse, damit
            // ihre Streichung die Planung zurückholen kann.
            retain("planung_entfallen_entlassung_id", G_FK),
            // LLH-1308 (0260): Verbleib der abgelösten Einheit beim Vollzug.
            retain("verbleib", G_ENUM),
            retain("verbleib_br_id", G_FK),
            // LLH-1312 (0262): wie die Schicht begann.
            retain("beginn_quelle", G_ENUM),
            // LLH-1319 (0264): der Vollzug hat die Ablöser-Planung für die Rücknahme gesichert.
            retain("planung_gesichert", G_KONFIG),
            // LLH-1555 (0294): Fälligkeit laut Plan und der Block des Vollzugs.
            retain("faellig_laut_plan", G_KONFIG),
            retain("plan_block_id", G_FK),
        ],
    },
    // Ablöser einer Schicht (LLH-1122, Mig 0212; Vollzug ab LLH-1132): nur Verweise und Zeit.
    TabellenRegel {
        tabelle: "einsatz_abloesung_abloeser",
        scoping: Scoping::UeberParent {
            fk: "abloesung_id",
            parent: "einsatz_abloesung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("abloesung_id", G_FK),
            retain("einheit_id", G_FK),
            retain("abschnitt_vorher_id", G_FK),
            retain("angelegt_at", G_ZEIT),
        ],
    },
    // Belegungsbuchungen eines Vollzugs im Bereitstellungsraum (LLH-1308, Mig 0260): nur
    // Verweise und Zeit, damit die Rücknahme das Gegenstück buchen kann.
    TabellenRegel {
        tabelle: "einsatz_abloesung_br_buchung",
        scoping: Scoping::UeberParent {
            fk: "abloesung_id",
            parent: "einsatz_abloesung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("abloesung_id", G_FK),
            retain("belegung_id", G_FK),
            retain("angelegt_at", G_ZEIT),
        ],
    },
    // Besatzung einer Schicht beim Besatzungswechsel (LLH-1150, Mig 0216): wer ging, wer kam.
    // Nur Verweise, Rolle, Marke und Zeit; die Person (Name) steckt in `einsatz_personal` und wird
    // dort geschwärzt, wie bei der Kräfte-Zeitachse. Die Zuordnung zur Einheit bleibt als Skelett
    // der Führungsdokumentation („wer war wann in welcher Einheit“) → RETAIN.
    TabellenRegel {
        tabelle: "einsatz_abloesung_besatzung",
        scoping: Scoping::UeberParent {
            fk: "abloesung_id",
            parent: "einsatz_abloesung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("abloesung_id", G_FK),
            retain("personal_id", G_FK),
            retain("rolle", G_ENUM),
            retain("einheit_vorher_id", G_FK),
            retain("fahrzeug_vorher_id", G_FK),
            retain("war_fuehrer", G_KONFIG),
            retain("zeitachse_id", G_FK),
            retain("angelegt_at", G_ZEIT),
            retain("einheit_nachher_id", G_FK),
            retain("fahrzeug_nachher_id", G_FK),
            // LLH-1555 (0294): beim Vollzug aus dem Plan in den Einsatz übernommen.
            retain("uebernommen", G_KONFIG),
        ],
    },
    // Helfer des Schichtplans (LLH-1552, Mig 0277): Personen außerhalb des Einsatzes. Name,
    // Telefon und Organisation sind PII; die Qualifikationen sind Katalog-Verweise und ohne Namen
    // anonym.
    TabellenRegel {
        tabelle: "einsatz_plan_helfer",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            // name ist NOT NULL → Platzhalter.
            scrub("name", Strategie::Platzhalter, Z_EINSATZ),
            scrub("telefon", Strategie::NullSetzen, Z_EINSATZ),
            scrub("organisation", Strategie::NullSetzen, Z_EINSATZ),
            retain("qualifikationen", G_KONFIG),
            // Externe Kennung und ihre Herkunft aus dem Einlesen (LLH-1556, Mig 0297)
            // führen zur Person zurück.
            scrub("kennung", Strategie::NullSetzen, Z_EINSATZ),
            scrub("herkunft", Strategie::NullSetzen, Z_EINSATZ),
            retain("angelegt_at", G_ZEIT),
            retain("angelegt_von", G_FK),
            // LLH-1555 (0294): die Kraft, als die der Helfer übernommen wurde.
            retain("einsatz_personal_id", G_FK),
        ],
    },
    // Planblöcke des Schichtplans (LLH-1552, Mig 0277): Posten, Zeit und Soll sind Struktur; die
    // Notiz ist Freitext und kann Namen tragen.
    TabellenRegel {
        tabelle: "einsatz_planschicht",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("posten_art", G_ENUM),
            retain("einheit_id", G_FK),
            retain("uhs_id", G_FK),
            retain("von", G_ZEIT),
            retain("bis", G_ZEIT),
            retain("soll_anzahl", G_ZAEHLER),
            retain("quali_soll", G_KONFIG),
            scrub("notiz", Strategie::NullSetzen, Z_EINSATZ),
            retain("version", G_ZAEHLER),
            retain("angelegt_at", G_ZEIT),
            retain("angelegt_von", G_FK),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
        ],
    },
    // Eingeteilte Personen eines Planblocks (LLH-1552, Mig 0277): nur Verweise; die Namen stecken
    // in `personal`, `einsatz_personal` und `einsatz_plan_helfer` → RETAIN. `id` seit Mig 0320
    // (LLH-1630).
    TabellenRegel {
        tabelle: "einsatz_planschicht_person",
        scoping: Scoping::UeberParent {
            fk: "planschicht_id",
            parent: "einsatz_planschicht",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("planschicht_id", G_FK),
            retain("personal_id", G_FK),
            retain("einsatz_personal_id", G_FK),
            retain("helfer_id", G_FK),
        ],
    },
    // Vollzogene Wechsel aus dem Schichtplan an einer UHS und in der Pause (LLH-1555, Mig 0299):
    // Art, Block, Zeit und Verweise, kein Freitext → RETAIN.
    TabellenRegel {
        tabelle: "einsatz_plan_wechsel",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("planschicht_id", G_FK),
            retain("art", G_ENUM),
            retain("uhs_id", G_FK),
            retain("zeitpunkt", G_ZEIT),
            retain("vollzogen_at", G_ZEIT),
            retain("vollzogen_von", G_FK),
            retain("zurueckgenommen_at", G_ZEIT),
            retain("zurueckgenommen_von", G_FK),
            retain("etb_id", G_FK),
        ],
    },
    // Kräfte eines Wechsels aus dem Plan (LLH-1555, Mig 0299): nur Verweise und Stand davor und
    // danach; der Name steckt in `einsatz_personal` → RETAIN.
    TabellenRegel {
        tabelle: "einsatz_plan_wechsel_person",
        scoping: Scoping::UeberParent {
            fk: "wechsel_id",
            parent: "einsatz_plan_wechsel",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("wechsel_id", G_FK),
            retain("einsatz_personal_id", G_FK),
            retain("rolle", G_ENUM),
            retain("uhs_vorher_id", G_FK),
            retain("status_vorher_id", G_FK),
            retain("status_nachher_id", G_FK),
            retain("zeitachse_id", G_FK),
            retain("uebernommen", G_KONFIG),
        ],
    },
    // Geplanter Besatzungswechsel einer Schicht (LLH-1319, Mig 0264): wer kommen soll und wohin.
    // Nur Verweise und Zeit; der Name steckt in `einsatz_personal` → RETAIN.
    TabellenRegel {
        tabelle: "einsatz_abloesung_besatzung_plan",
        scoping: Scoping::UeberParent {
            fk: "abloesung_id",
            parent: "einsatz_abloesung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("abloesung_id", G_FK),
            retain("personal_id", G_FK),
            retain("einheit_id", G_FK),
            retain("fahrzeug_id", G_FK),
            retain("angelegt_at", G_ZEIT),
        ],
    },
    // Ablöser-Planung vor dem Vollzug (LLH-1319, Mig 0264), damit die Rücknahme sie wiederherstellt.
    // Nur Verweise und Zeit → RETAIN.
    TabellenRegel {
        tabelle: "einsatz_abloesung_planung_vorher",
        scoping: Scoping::UeberParent {
            fk: "abloesung_id",
            parent: "einsatz_abloesung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("abloesung_id", G_FK),
            retain("einheit_id", G_FK),
            retain("angelegt_at", G_ZEIT),
        ],
    },
    // Schichtmodell des Einsatzes (LLH-1122): eine Kopie aus den Stammdaten der Org, Bezeichnung
    // wie „12-h-Schicht“ und Zahlen. Konfiguration ohne Personenbezug → RETAIN.
    TabellenRegel {
        tabelle: "einsatz_schichtmodell",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("bezeichnung", G_KONFIG),
            retain("typ", G_ENUM),
            retain("rhythmus_minuten", G_KONFIG),
            retain("wechselzeiten", G_KONFIG),
            retain("mindestdauer_minuten", G_KONFIG),
            retain("vorwarnung_minuten", G_KONFIG),
            retain("planungsvorlauf_minuten", G_KONFIG),
            retain("geaendert_von_id", G_FK),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    // Kräfte-Zeitachse (LFH-552): Ereignisse je Einheit/Person. Art, Quelle, Zeitpunkte und
    // FKs sind Skelett — die Person steckt in `einsatz_personal` und wird dort geschwärzt.
    // Freitext (Notiz, Streichgrund) → weg. `streichgrund` hängt per CHECK an `gestrichen_at`,
    // deshalb Platzhalter, wenn gesetzt, statt NULL.
    TabellenRegel {
        tabelle: "einsatz_kraft_zeitachse",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("einheit_id", G_FK),
            retain("personal_id", G_FK),
            retain("art", G_ENUM),
            retain("zeitpunkt_at", G_ZEIT),
            retain("quelle", G_ENUM),
            retain("ursprung_id", G_FK),
            scrub("notiz", Strategie::NullSetzen, Z_EINSATZ),
            retain("erfasst_von", G_FK),
            retain("erfasst_at", G_ZEIT),
            retain("gestrichen_at", G_ZEIT),
            retain("gestrichen_von", G_FK),
            scrub("streichgrund", Strategie::PlatzhalterWennGesetzt, Z_EINSATZ),
        ],
    },
    // Betreuung: Mengen, keine Personen — Anzahlen, Kapazitäten, Zustände und Zeitpunkte bleiben
    // als Statistik-Skelett. Die Bezeichnung trägt oft eine Adresse und wird deshalb, anders als
    // `uhs.bezeichnung`, ersetzt. Sammelstelle, Standort und Notiz → NULL. Die ETB-Texte nennen
    // nur Bezeichnung und Zahlen.
    TabellenRegel {
        tabelle: "evakuierungsbezirk",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("abschnitt_id", G_FK),
            // NOT NULL unter partiellem UNIQUE-Index → je Zeile eigener Platzhalter.
            scrub("bezeichnung", Strategie::PlatzhalterMitId, Z_EINSATZ),
            retain("plan_personen", G_ZAEHLER),
            retain("plan_erhebung", G_ENUM),
            retain("raeumung", G_ENUM),
            scrub("sammelstelle", Strategie::NullSetzen, Z_EINSATZ),
            // Koordinate der Sammelstelle (LLH-1121) — Geo-Skelett wie `betreuungsstelle.lat/lon`;
            // eine Sammelstelle ist ein öffentlicher Treffpunkt, keine Privatadresse.
            retain("sammelstelle_lat", G_GEO),
            retain("sammelstelle_lon", G_GEO),
            scrub("notiz", Strategie::NullSetzen, Z_EINSATZ),
            retain("stand_id", G_FK),
            retain("storniert_at", G_ZEIT),
            retain("storniert_von_id", G_FK),
            retain("angelegt_at", G_ZEIT),
            retain("angelegt_von_id", G_FK),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "evakuierung_stand",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("bezirk_id", G_FK),
            retain("einsatz_id", G_SCOPE),
            // Technische UUID der Offline-Queue, kein Personenbezug.
            retain("client_id", G_IDEMPOTENZ),
            retain("evakuiert", G_ZAEHLER),
            retain("erhebung", G_ENUM),
            retain("zeitpunkt_at", G_ZEIT),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von_id", G_FK),
            retain("etb_eintrag_id", G_FK),
            retain("zurueckgenommen_at", G_ZEIT),
            retain("zurueckgenommen_von_id", G_FK),
        ],
    },
    // LLH-1612 (design.md D3): Haushalt der Registrierstelle — Nummer, Bezugsperson (Verweis)
    // und Anlage; Namen und Adressen stehen an der Person und fallen dort.
    TabellenRegel {
        tabelle: "haushalt",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("nummer", G_ZAEHLER),
            retain("bezugsperson_id", G_FK),
            retain("angelegt_at", G_ZEIT),
            retain("angelegt_von_id", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "betreuungsstelle",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("abschnitt_id", G_FK),
            // NOT NULL unter partiellem UNIQUE-Index → je Zeile eigener Platzhalter.
            scrub("bezeichnung", Strategie::PlatzhalterMitId, Z_EINSATZ),
            retain("art", G_ENUM),
            retain("kapazitaet_personen", G_ZAEHLER),
            retain("status", G_ENUM),
            scrub("standort", Strategie::NullSetzen, Z_EINSATZ),
            scrub("notiz", Strategie::NullSetzen, Z_EINSATZ),
            // Leitung (ein Name) und Kontaktweg (eine Rufnummer) der Stelle (LLH-1044).
            scrub("leitung", Strategie::NullSetzen, Z_EINSATZ),
            scrub("kontaktweg", Strategie::NullSetzen, Z_EINSATZ),
            // Koordinate auf der Lagekarte — Geo-Skelett wie `uhs.lat/lon`.
            retain("lat", G_GEO),
            retain("lon", G_GEO),
            // LLH-1612 (design.md D5): gezählt oder namentlich geführt.
            retain("belegungsart", G_ENUM),
            retain("belegung_id", G_FK),
            retain("storniert_at", G_ZEIT),
            retain("storniert_von_id", G_FK),
            retain("angelegt_at", G_ZEIT),
            retain("angelegt_von_id", G_FK),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "betreuungsstelle_belegung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("stelle_id", G_FK),
            retain("einsatz_id", G_SCOPE),
            // Technische UUID der Offline-Queue, kein Personenbezug.
            retain("client_id", G_IDEMPOTENZ),
            // LLH-1612 (design.md D5): von Hand gemeldet oder vom Server aus der Registrierung.
            retain("quelle", G_ENUM),
            retain("belegt", G_ZAEHLER),
            retain("zeitpunkt_at", G_ZEIT),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von_id", G_FK),
            retain("etb_eintrag_id", G_FK),
            retain("zurueckgenommen_at", G_ZEIT),
            retain("zurueckgenommen_von_id", G_FK),
        ],
    },
    // Verpflegung: Mengen, keine Personen — Bedarfe, Sonderkost-Anzahlen und Zeitpunkte bleiben.
    // Die Zeitfenster-Bezeichnung ist ein Mahlzeitname und bleibt; Ort und Bemerkung einer Ausgabe
    // können Adresse oder Name tragen → NULL. Die ETB-Texte nennen beides nicht.
    TabellenRegel {
        tabelle: "verpflegung_zeitfenster",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("bezeichnung", G_OP_LABEL),
            retain("von_at", G_ZEIT),
            retain("bis_at", G_ZEIT),
            retain("bedarf_kraefte", G_ZAEHLER),
            retain("bedarf_betreute", G_ZAEHLER),
            retain("bedarf_weitere", G_ZAEHLER),
            retain("sk_vegetarisch", G_ZAEHLER),
            retain("sk_vegan", G_ZAEHLER),
            retain("sk_ohne_schwein", G_ZAEHLER),
            retain("sk_diaet_allergenarm", G_ZAEHLER),
            retain("sk_saeugling_kleinkind", G_ZAEHLER),
            retain("angelegt_von_id", G_FK),
            retain("angelegt_at", G_ZEIT),
            retain("geaendert_at", G_ZEIT),
            // LLH-1040: warm/kalt/Getränke.
            retain("verpflegungsart", G_ENUM),
        ],
    },
    // LLH-1040, design.md D9: Die Bezeichnung einer Verpflegungsstelle ist ein Einsatzname wie
    // beim Bereitstellungsraum („Feldküche BR Sportplatz“) und steht im ETB — sie bleibt. Anders
    // als bei der Betreuungsstelle benennt sie keine Unterkunft von Betroffenen. Der Standort kann
    // eine Adresse tragen → NULL; die Koordinate bleibt als Geo-Skelett.
    TabellenRegel {
        tabelle: "verpflegungsstelle",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("bezeichnung", G_OP_LABEL),
            retain("art", G_ENUM),
            scrub("standort", Strategie::NullSetzen, Z_EINSATZ),
            retain("lat", G_GEO),
            retain("lon", G_GEO),
            retain("abschnitt_id", G_FK),
            retain("status", G_ENUM),
            retain("aufgeloest_at", G_ZEIT),
            retain("storniert_at", G_ZEIT),
            retain("storniert_von_id", G_FK),
            retain("angelegt_von_id", G_FK),
            retain("angelegt_at", G_ZEIT),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "verpflegung_zeitfenster_stelle",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("zeitfenster_id", G_FK),
            retain("stelle_id", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "verpflegung_ausgabe",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("zeitfenster_id", G_FK),
            retain("zeitpunkt_at", G_ZEIT),
            retain("menge", G_ZAEHLER),
            scrub("ort", Strategie::NullSetzen, Z_EINSATZ),
            scrub("bemerkung", Strategie::NullSetzen, Z_EINSATZ),
            retain("sk_vegetarisch", G_ZAEHLER),
            retain("sk_vegan", G_ZAEHLER),
            retain("sk_ohne_schwein", G_ZAEHLER),
            retain("sk_diaet_allergenarm", G_ZAEHLER),
            retain("sk_saeugling_kleinkind", G_ZAEHLER),
            retain("nachforderung_id", G_FK),
            retain("zurueckgenommen_at", G_ZEIT),
            retain("zurueckgenommen_von_id", G_FK),
            retain("erfasst_von_id", G_FK),
            retain("erfasst_at", G_ZEIT),
            retain("client_id", G_IDEMPOTENZ),
            retain("verpflegungsstelle_id", G_FK),
            // Empfänger (LLH-1055, design.md D10): nur Kennungen; Einheiten- und
            // Abschnittsnamen folgen ihren eigenen Regeln.
            retain("einheit_id", G_FK),
            retain("abschnitt_id", G_FK),
            // Empfänger Betreuungsstelle (LLH-1295): nur die Kennung, die Bezeichnung folgt der
            // Regel von `betreuungsstelle`.
            retain("betreuungsstelle_id", G_FK),
        ],
    },
    // Abgeschlossene Lagebesprechungen. `entschluss` wird gescrubbt wie
    // `lagebericht.abschnitte` und `befehl`, die denselben Entschluss tragen — eine Linie für
    // alle drei (LFH-701, Linie A). Der Wortlaut bleibt im ETB-Eintrag der Besprechung.
    TabellenRegel {
        tabelle: "einsatz_lagebesprechung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("lfd_nr", G_ZAEHLER),
            retain("abgehalten_at", G_ZEIT),
            scrub("entschluss", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            retain("naechste_at", G_ZEIT),
            retain("etb_eintrag_id", G_FK),
            retain("erfasst_von_id", G_FK),
            retain("erfasst_at", G_ZEIT),
        ],
    },
    // Fassungen der Fernmeldepläne (LLH-2604, ADR-0183): `daten` friert Namen, Rufnummern und
    // Adressen der Stellen ein, `aenderungen` nennt sie in Zeilen; beide gehen mit dem Einsatz
    // (leeres JSON statt Text-Platzhalter, damit das Laden nicht bricht). Nummer, gültig ab, Pläne
    // und Ausschnitt bleiben als Skelett: erkennbar bleibt, DASS Fassung 3 ausgegeben wurde.
    TabellenRegel {
        tabelle: "fernmelde_fassung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("nummer", G_ZAEHLER),
            retain("gueltig_ab", G_ZEIT),
            retain("plan_kommunikation", G_ENUM),
            retain("plan_funk", G_ENUM),
            retain("plan_skizze", G_ENUM),
            retain("ausschnitt", G_POLY),
            retain("ausschnitt_name", G_OP_LABEL),
            retain("seit_nummer", G_ZAEHLER),
            scrub("aenderungen", Strategie::LeeresJsonArray, Z_EINSATZ), // REVIEW: Rufnamen, Rufnummern, Namen in Zeilen
            retain("luecken", G_ZAEHLER),
            retain("stand_at", G_ZEIT),
            retain("schema_version", G_KONFIG),
            scrub("daten", Strategie::LeeresJsonObjekt, Z_EINSATZ), // REVIEW: eingefrorenes Netz mit Namen und Rufnummern
            retain("erstellt_von", G_FK),
            retain("erstellt_at", G_ZEIT),
        ],
    },
    // Kommunikationsplan des S6 (LFH-848, design.md D10): die Bezeichnung kann eine Person
    // nennen („Verbindungsperson Herr Beispiel“), Wert und Hinweis tragen Rufnummern und Adressen.
    // Art, Funktion und Mittel bleiben als Skelett: erkennbar bleibt, DASS S2 ein Mobiltelefon
    // hatte, nicht welches.
    TabellenRegel {
        tabelle: "einsatz_kommunikation_stelle",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("stellenart", G_ENUM),
            retain("funktion", G_ENUM),
            scrub("bezeichnung", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: Name einer Verbindungsperson/Stelle
            retain("sortier", G_ZAEHLER),
            retain("geaendert_von_id", G_FK),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_kommunikation_verbindung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("stelle_id", G_FK),
            retain("einsatz_id", G_SCOPE),
            retain("mittel", G_ENUM),
            scrub("wert", Strategie::Platzhalter, Z_EINSATZ), // REVIEW: Rufnummer/Adresse (NOT NULL)
            scrub("hinweis", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: Freitext zur Verbindung
            retain("sortier", G_ZAEHLER),
            retain("geaendert_von_id", G_FK),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    // Verbindungen an Abschnitt, Einheit und eigener Führungsstelle (LLH-1134): wie die
    // Verbindungen des Kommunikationsplans. Der Wert ist eine Rufnummer oder Adresse (NOT NULL →
    // Platzhalter), der Hinweis Freitext; Bezug, Mittel und Reihenfolge sind Skelett.
    TabellenRegel {
        tabelle: "einsatz_verbindung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("bezug", G_ENUM),
            retain("abschnitt_id", G_FK),
            retain("einheit_id", G_FK),
            retain("mittel", G_ENUM),
            scrub("wert", Strategie::Platzhalter, Z_EINSATZ), // REVIEW: Rufnummer/Adresse (NOT NULL)
            scrub("hinweis", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: Freitext zur Verbindung
            retain("sortier", G_ZAEHLER),
        ],
    },
    // Taktische Fernmeldeskizze (LFH-893, design.md D3): Namen und Hinweise gehen (eine
    // Komponente „Repeater Hof Müller“, ein Hinweis „Mast bei Familie Beispiel“, der Name bei
    // „gez.“), Arten, Status und Lage bleiben als Skelett: erkennbar bleibt, DASS die Leitstelle
    // über eine geplante Datenverbindung angebunden war.
    TabellenRegel {
        tabelle: "einsatz_kommunikation_stelle_sprechgruppe",
        scoping: Scoping::UeberParent {
            fk: "stelle_id",
            parent: "einsatz_kommunikation_stelle",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("stelle_id", G_FK),
            retain("sprechgruppe_id", G_FK),
            retain("status", G_ENUM),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "fernmeldeskizze_komponente",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("art", G_ENUM),
            scrub("bezeichnung", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: Freitext (Standort)
            retain("geaendert_von_id", G_FK),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "fernmeldeskizze_komponente_sprechgruppe",
        scoping: Scoping::UeberParent {
            fk: "komponente_id",
            parent: "fernmeldeskizze_komponente",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("komponente_id", G_FK),
            retain("sprechgruppe_id", G_FK),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "fernmeldeskizze_verbindung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("von_art", G_ENUM),
            retain("von_id", G_POLY),
            retain("nach_art", G_ENUM),
            retain("nach_id", G_POLY),
            retain("art", G_ENUM),
            retain("medium", G_ENUM),
            retain("status", G_ENUM),
            retain("verkehr", G_ENUM),
            scrub("hinweis", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: Freitext zur Verbindung
            retain("geaendert_von_id", G_FK),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "fernmeldeskizze_bereich",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            scrub("bezeichnung", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL; Freitext (Ort)
            retain("x", G_GEO),
            retain("y", G_GEO),
            retain("breite", G_GEO),
            retain("hoehe", G_GEO),
            retain("version", G_ZAEHLER),
            retain("geaendert_von_id", G_FK),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "fernmeldeskizze_lage",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain(
                "element",
                "Elementschlüssel der Skizze (fs/ab-/eh-/ks-/ko-/sg- + id, Struktur)",
            ),
            retain("x", G_GEO),
            retain("y", G_GEO),
            retain("breite", G_GEO),
            retain("version", G_ZAEHLER),
            retain("geaendert_von_id", G_FK),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "fernmeldeskizze_schriftfeld",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain(
                "herausgeber",
                "Herausgebende Stelle (Führungsstruktur wie die Einsatzbezeichnung, kein Name)",
            ),
            retain("vs_vermerk", G_ENUM),
            retain("gueltig_ab", G_ZEIT),
            scrub("gez_name", Strategie::NullSetzen, Z_EINSATZ), // Name bei „gez.“ (PII)
            retain("gez_at", G_ZEIT),
            retain("geaendert_von_id", G_FK),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    // Maßgebliche Pegel: Stationsname und Gewässer benennen eine WSV-Messstelle, keine Person.
    TabellenRegel {
        tabelle: "einsatz_pegel",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("station_uuid", G_OP_LABEL),
            retain("name", G_OP_LABEL),
            retain("gewaesser", G_OP_LABEL),
            retain("reihenfolge", G_ZAEHLER),
            retain("gesetzt_von_id", G_FK),
            retain("gesetzt_at", G_ZEIT),
            // Erwarteter Höchststand: Messwert mit Zeitpunkt, kein Personenbezug.
            retain("prognose_cm", G_ZAEHLER),
            retain("prognose_zeit", G_ZEIT),
            retain("prognose_gesetzt_von_id", G_FK),
            retain("prognose_gesetzt_at", G_ZEIT),
        ],
    },
    // Verlauf der amtlichen Wetterwarnungen (LLH-2509): Wortlaut des DWD und die Warnzelle
    // (Gemeinde) der Quelle, keine Person; bleibt wie die Pegel im Skelett.
    TabellenRegel {
        tabelle: "einsatz_wetterwarnung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("kennung", G_ANBIETER),
            retain("stufe", G_ENUM),
            retain("ereignis", G_AMTLICH),
            retain("ueberschrift", G_AMTLICH),
            retain("beschreibung", G_AMTLICH),
            retain("handlungsempfehlung", G_AMTLICH),
            retain("beginn_at", G_ZEIT),
            retain("ende_at", G_ZEIT),
            retain("ausgegeben_at", G_ZEIT),
            retain("warnzelle", G_AMTLICH),
            retain("gesehen_at", G_ZEIT),
            retain("aufgehoben_at", G_ZEIT),
        ],
    },
    // Übung und Übungsuhr (LLH-2715): Zustand und Übungszeit, kein Personenbezug außer dem
    // Verweis auf das anlegende Konto; bleibt im Skelett wie die Lagekennzahlen.
    TabellenRegel {
        tabelle: "uebung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("zustand", G_ENUM),
            retain("uebungszeit_ms", G_ZAEHLER),
            retain("laeuft_seit", G_ZEIT),
            retain("gestartet_at", G_ZEIT),
            retain("beendet_at", G_ZEIT),
            retain("beendet_grund", G_ENUM),
            retain("angelegt_von", G_FK),
            retain("angelegt_at", G_ZEIT),
            retain("geaendert_at", G_ZEIT),
            retain("drehbuch", G_DREHBUCH),
            // Regie (LLH-2717): Schalter und das Konto, unter dem sie Meldungen ablegt.
            retain("selbstlauf", G_KONFIG),
            retain("regie_konto_id", G_FK),
            // Verlauf der Übungsuhr (LLH-2724, Mig 0503): Serverzeiten und Übungszeiten, keine Person.
            retain(
                "uhr_verlauf",
                "Verlauf der Übungsuhr (Zeitpunkte und Übungszeiten, kein Personenbezug)",
            ),
            // Schalter „Sprachmodell formuliert“ (LLH-2723).
            retain("sprachmodell", G_KONFIG),
        ],
    },
    // Rollen des Drehbuchs einer Übung (LLH-2716): Zuordnung zu UHS und Einheiten des Einsatzes.
    TabellenRegel {
        tabelle: "uebung_rolle",
        scoping: Scoping::UeberParent {
            fk: "uebung_id",
            parent: "uebung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("uebung_id", G_FK),
            retain("nr", G_ZAEHLER),
            retain("rolle", G_DREHBUCH),
            retain("art", G_ENUM),
            retain("uhs_id", G_FK),
            retain("einheit_id", G_FK),
            // Gespielte Stelle (LLH-2718, Mig 0495): Konto, Schalter und Lauf des Ablaufmodells.
            // Der Lauf kann festhalten, was die Stelle über ihre Leserouten sah (auch Eingaben der
            // Übenden), und fällt deshalb mit dem Einsatz.
            retain("konto_id", G_FK),
            retain("gespielt", G_KONFIG),
            retain("lauf_ms", G_ZAEHLER),
            retain(
                "zufall",
                "Stand des Zufallsgenerators der gespielten Stelle (Zahl, kein Personenbezug)",
            ),
            scrub("lauf", Strategie::NullSetzen, Z_EINSATZ),
            // Übernahme durch ein echtes Gerät (LLH-2719, Mig 0496): seit wann wieder gespielt.
            retain("gespielt_seit", G_ZEIT),
        ],
    },
    // Einlagen des Drehbuchs einer Übung (LLH-2716): erfundener Übungstext.
    TabellenRegel {
        tabelle: "uebung_einlage",
        scoping: Scoping::UeberParent {
            fk: "uebung_id",
            parent: "uebung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("uebung_id", G_FK),
            retain("nr", G_ZAEHLER),
            retain("zeit_ms", G_ZAEHLER),
            retain("weg", G_ENUM),
            retain("absender_rolle", G_DREHBUCH),
            retain("absender_name", G_DREHBUCH),
            retain("empfaenger", G_DREHBUCH),
            retain("wortlaut", G_DREHBUCH),
            retain("erwartet", G_ENUM),
            retain("erwartet_notiz", G_DREHBUCH),
            retain("notiz", G_DREHBUCH),
            // Regie (LLH-2717): was mit der Einlage geschah, wann und die angelegte Meldung.
            retain("zustand", G_ENUM),
            retain("ausgabe", G_ENUM),
            retain("erledigt_at", G_ZEIT),
            retain("erledigt_uebungszeit_ms", G_ZAEHLER),
            retain("erledigt_von", G_FK),
            retain("meldung_id", G_FK),
            // Auswertung (LLH-2724, Mig 0503): Zuordnung der Regie und von Hand gesetzte
            // Reaktionen. Deren Notiz ist Freitext der Regie und fällt mit dem Einsatz.
            retain("erfasst_meldung_id", G_FK),
            retain("erfasst_etb_id", G_FK),
            retain("erfasst_zuordnung", G_ENUM),
            scrub("reaktion_regie", Strategie::NullSetzen, Z_EINSATZ),
        ],
    },
    // Gewählte Lagekennzahlen (LLH-1371): eine Darstellungsentscheidung, kein Personenbezug.
    TabellenRegel {
        tabelle: "einsatz_lagekennzahl_wahl",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("kennzahl", G_ENUM),
            retain("gewaehlt_von_id", G_FK),
            retain("gewaehlt_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_einstellungen",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("standard_modul", G_KONFIG),
            retain("basemap_modus", G_KONFIG),
            retain("karten_zoom_start", G_KONFIG),
            retain("fachebenen_sichtbar", G_KONFIG),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
            retain("zeitzone", G_KONFIG),
            retain("zeitdarstellung", G_KONFIG),
            retain("einheiten", G_KONFIG),
            retain("koordinatenformat", G_KONFIG),
            retain("pzc_liste", G_KONFIG),
            retain("etb_nummer_praefix", G_KONFIG),
            retain("etb_nummer_start", G_KONFIG),
            retain("meldung_nummer_praefix", G_KONFIG),
            retain("meldung_nummer_start", G_KONFIG),
            retain("auftrag_nummer_praefix", G_KONFIG),
            retain("auftrag_nummer_start", G_KONFIG),
            retain("meldung_bestaetigung_frist_min", G_KONFIG),
            retain("auftrag_quittierung_frist_min", G_KONFIG),
            retain("rueckmeldung_frist_min", G_KONFIG),
            retain("br_wartezeit_schwelle_min", G_KONFIG),
            retain("auto_etb_eintraege", G_KONFIG),
            retain("retention_dauer_tage", G_KONFIG),
            retain("schichtplan_max_dienst_min", G_KONFIG),
            retain("schichtplan_min_ruhe_min", G_KONFIG),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_modul_override",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("modul_key", G_ENUM),
            retain("sichtbar", G_KONFIG),
            retain("benoetigte_rolle", G_ENUM),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
        ],
    },
    // Richtwerte des Unterkunftsrechners je Einsatz (LLH-1520): Zahlen ohne Personenbezug.
    TabellenRegel {
        tabelle: "einsatz_unterkunft_richtwert",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("schluessel", G_ENUM),
            retain("wert", G_KONFIG),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
        ],
    },
    // Kategorie-Fristen (LFH-749): Aufbewahrungsstruktur, die die Schwärzung überleben muss,
    // damit Archivakte und Zustand sie zeigen.
    TabellenRegel {
        tabelle: "einsatz_aufbewahrung_kategorie",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("kategorie", G_ENUM),
            retain("frist_bis", G_ZEIT),
            retain("frist_gesetzt_at", G_ZEIT),
            retain(
                "rechtsgrundlage",
                "Rechtsgrundlage der Frist (Org-Text zur Rechenschaft, kein Personenbezug)",
            ),
            retain("vorgemerkt_at", G_ZEIT),
            retain("geschwaerzt_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "bereitstellungsraum",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("abschnitt_id", G_FK),
            retain("bezeichnung", G_OP_LABEL),
            scrub("standort", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: Freitext-Standort (Adresse möglich)
            scrub("notiz", Strategie::NullSetzen, Z_EINSATZ),    // REVIEW: operativer Freitext-Zettel
            retain("status", G_ENUM),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
            retain("storniert_at", G_ZEIT),
            // Koordinate auf der Lagekarte (LLH-1107) — Geo-Skelett wie `betreuungsstelle.lat/lon`.
            retain("lat", G_GEO),
            retain("lon", G_GEO),
        ],
    },
    TabellenRegel {
        tabelle: "br_belegung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("br_id", G_FK),
            retain("objekt_typ", G_POLY),
            retain("objekt_id", G_POLY),
            retain("art", G_ENUM),
            scrub("notiz", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: operativer Freitext-Zettel
            retain("zeitpunkt_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            // Idempotenzschlüssel des Eintreffens (LLH-1075, design.md D8).
            retain("client_id", G_IDEMPOTENZ),
            // Abruf (LLH-1085, design.md D4/D5): Ziel, Auftrag und Verband sind Bezüge, der
            // Name des Ziel-Abschnitts ein Schnappschuss der Lagestruktur.
            retain("ziel_abschnitt_id", G_FK),
            retain("ziel_anzeige", G_OP_LABEL),
            retain("auftrag_id", G_FK),
            retain("mit_abruf_id", G_FK),
            // Rücknahme eines Austritts (LLH-1924): Bezug auf den Austritt.
            retain("ruecknahme_von", G_FK),
        ],
    },
    TabellenRegel {
        // LFH-999, Plan einer UHS als Hintergrundbild: ganze Zeile löschen. Ein aus den
        // UHS-Dateien übernommenes Bild kann ein Foto aus der Behandlungsstelle sein, und das
        // Skelett braucht den Plan nicht. Das Platz-Layout (`uhs_platz`) bleibt.
        tabelle: "uhs_plan",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("uhs_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("daten", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("mime", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("groesse", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("sha256", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("bild_breite", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("bild_hoehe", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("x", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("y", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("breite", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("helligkeit", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("kontrast", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("nacht_umkehren", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("hinterlegt_von", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("hinterlegt_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("geaendert_at", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    TabellenRegel {
        tabelle: "uhs",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("abschnitt_id", G_FK),
            retain("typ", G_ENUM),
            retain("bezeichnung", G_OP_LABEL),
            scrub("standort", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: „Adresse/Hinweis“-Freitext
            scrub("notiz", Strategie::NullSetzen, Z_EINSATZ),    // REVIEW: operativer Freitext-Zettel
            retain("status", G_ENUM),
            retain("erfasst_at", G_ZEIT),
            retain("erfasst_von", G_FK),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
            retain("storniert_at", G_ZEIT),
            retain("lat", G_GEO),
            retain("lon", G_GEO),
            // Soll-Anzahl und Qualifikationssoll (LLH-1553, Mig 0276): Zahlen und Katalog-Kennungen.
            retain("soll_anzahl", G_ZAEHLER),
            retain("quali_soll", G_KONFIG),
        ],
    },
    TabellenRegel {
        // Kein einsatz_id — scoped über den CASCADE-Parent uhs. Kein Scrub (reines Skelett).
        tabelle: "uhs_platz",
        scoping: Scoping::UeberParent {
            fk: "uhs_id",
            parent: "uhs",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("uhs_id", G_FK),
            retain("typ", G_ENUM),
            retain("bezeichnung", G_OP_LABEL),
            retain("pos_x", G_GEO),
            retain("pos_y", G_GEO),
            retain("verfuegbarkeit", G_ENUM),
            retain("reserviert_fuer_person_id", G_FK),
            retain("storniert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "sprechgruppe",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("org_id", G_FK),
            retain("einsatz_id", G_SCOPE),
            retain("bezeichnung", G_OP_LABEL),
            retain("betriebsart", G_ENUM),
            scrub("hinweis", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: operativer Freitext-Zettel
            // Netz/Sicherheit (LFH-1030): kurze technische Kennzeichnung des Kanals wie
            // `bezeichnung`, kein Lagetext und kein Personenbezug.
            retain("netz", G_OP_LABEL),
            retain("sicherheit", G_OP_LABEL),
            retain("aktiv", G_KONFIG),
            retain("sortier", G_KONFIG),
            retain("angelegt_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_einheit_sprechgruppe",
        scoping: Scoping::UeberParent {
            fk: "einheit_id",
            parent: "einsatz_einheit",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[retain("einheit_id", G_FK), retain("sprechgruppe_id", G_FK)],
    },
    TabellenRegel {
        tabelle: "einsatzabschnitt_sprechgruppe",
        scoping: Scoping::UeberParent {
            fk: "abschnitt_id",
            parent: "einsatzabschnitt",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("abschnitt_id", G_FK),
            retain("sprechgruppe_id", G_FK),
        ],
    },
    // Eigene Führungsstelle (LFH-849): der Rufname ist Führungsstruktur wie an Abschnitt und
    // Einheit; Telefon und weitere Verbindungen stehen in `einsatz_verbindung` (LLH-1134). Art und
    // Bezeichnung (LFH-1181) sind Struktur wie an UHS und Bereitstellungsraum; der Standort kann
    // eine Privatadresse sein („wie Einsatzort“), GPS mit-nullen wie beim Einsatzort.
    TabellenRegel {
        tabelle: "einsatz_fuehrungsstelle",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("rufname", G_OP_LABEL),
            retain("art", G_ENUM),
            retain("bezeichnung", G_OP_LABEL),
            scrub("standort_adresse", Strategie::NullSetzen, Z_EINSATZ),
            scrub("standort_lat", Strategie::NullSetzen, Z_EINSATZ),
            scrub("standort_lon", Strategie::NullSetzen, Z_EINSATZ),
            // Einsatzleiter (LFH-1199): Art, Person (FK) und „seit“ bleiben als anonymer
            // Führungsnachweis; der Name ist PII.
            retain("einsatzleiter_art", G_ENUM),
            retain("einsatzleiter_personal_id", G_FK),
            scrub("einsatzleiter_name", Strategie::NullSetzen, Z_EINSATZ), // REVIEW: Name der Person bzw. des externen Einsatzleiters
            retain("einsatzleiter_seit", G_ZEIT),
        ],
    },
    // Änderungsvermerk je Einzelangabe (LLH-1834, Change `nvhnqynd-konflikt-und-aenderungsvermerk`,
    // design.md D3): wer eine Angabe von Kopf, Einheit oder Führungsstelle zuletzt geändert hat.
    // Der Benutzer ist ein System-Nutzer wie an jeder Einsatztabelle, `feld` ein fester Wire-Name.
    TabellenRegel {
        tabelle: "einsatz_feld_vermerk",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("objekt_art", G_ENUM),
            retain("einheit_id", G_FK),
            retain("feld", G_ENUM),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_fuehrungsstelle_sprechgruppe",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("sprechgruppe_id", G_FK),
        ],
    },
    // Fahrzeuge der eigenen Führungsstelle (LFH-1106): reine Zuordnung, kein Personenbezug.
    TabellenRegel {
        tabelle: "einsatz_fuehrungsstelle_fahrzeug",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("einsatz_fahrzeug_id", G_FK),
        ],
    },
    // ---------- Führungsdokumentation: ETB (RETAIN, Wortlaut) und Führungsmodule ----------
    // Rechtsverbindlich ist allein der ETB-Wortlaut. Die Freitexte der Module darunter werden
    // gescrubbt, ihre Struktur bleibt (LFH-701, Linie A).
    TabellenRegel {
        tabelle: "etb_eintrag",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("lfd_nr", G_ZAEHLER),
            retain("typ", G_ENUM),
            retain("inhalt", G_ETB),
            retain("von", G_ETB),
            retain("an", G_ETB),
            retain("meldeweg", G_ETB),
            retain("veranlassung", G_ETB),
            retain("erfasser_id", G_FK),
            // Funktionskürzel („S2“, „EL“), keine Person. Nicht aus
            // `einsatz_mitgliedschaft.fuehrungsstelle` (Scrub) abgeleitet.
            retain("erfasser_funktion", G_ETB),
            retain("ereigniszeit", G_ZEIT),
            retain("received_at", G_ZEIT),
            retain("erfasst_lokal_at", G_ZEIT),
            retain("client_id", G_IDEMPOTENZ),
            // Stellen der Zeiten im Wortlaut (LLH-2434): gehören zum Wortlaut, kein Personenbezug.
            retain("zeitstellen", G_ETB),
            retain("berichtigt_eintrag_id", G_FK),
            retain("lagebericht_id", G_FK),
            retain("auftrag_id", G_FK),
            retain("meldung_id", G_FK),
            retain("nachforderung_id", G_FK),
            retain("befehl_id", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "meldung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("client_id", G_IDEMPOTENZ),
            retain("lfd_nr", G_ZAEHLER),
            // Führungs-Freitexte (LFH-701, Linie A): Die Führungsdokumentation ist der
            // ETB-Wortlaut (`etb_eintrag.von`/`an`/`inhalt`, G_ETB); die Meldung ist Arbeitsstand.
            scrub("absender", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            scrub("empfaenger", Strategie::NullSetzen, Z_EINSATZ),
            // Katalogcode der Empfängerfunktion (LLH-1214), kein Personenbezug.
            retain("empfaenger_funktion", G_ENUM),
            retain("meldeweg", G_ENUM),
            scrub("inhalt", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            retain("meldungsart", G_ENUM),
            retain("prioritaet", G_ENUM),
            retain("status", G_ENUM),
            retain("bearbeiter_id", G_FK),
            retain("lagerelevant", G_KONFIG),
            retain("ereigniszeit", G_ZEIT),
            retain("eingang_at", G_ZEIT),
            retain("etb_meldung_id", G_FK),
            retain("auftrag_id", G_FK),
            // Nachträglich verknüpft statt erteilt (LLH-2411).
            retain("auftrag_verknuepft_at", G_ZEIT),
            retain("erfasst_von_id", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("live_published_at", G_ZEIT),
            retain("bestaetigung_pflicht", G_KONFIG),
            retain("bestaetigung_frist_at", G_ZEIT),
            retain("eskaliert", G_KONFIG),
            retain("richtung", G_ENUM),
            retain("erledigt_at", G_ZEIT),
            // Erster Wechsel weg von neu bzw. in Bearbeitung (LLH-2724, Mig 0503), nur Zeit.
            retain("gesichtet_at", G_ZEIT),
            retain("bearbeitung_at", G_ZEIT),
            retain("einheit_id", G_FK),
            retain("abschnitt_id", G_FK),
            // Lage-Angaben (LLH-1031, vorher Tabelle `lage_meldung`): der eigene Lage-Text ist
            // Freitext wie der Wortlaut und geht; Verortung, Zeiten und Benutzer bleiben Skelett.
            scrub("lage_text", Strategie::NullSetzen, Z_EINSATZ),
            // Ortstext der Verortung (LLH-2307): eine Adresse ist Freitext und geht wie der Lage-Text.
            scrub("lage_ort", Strategie::NullSetzen, Z_EINSATZ),
            retain("lat", G_GEO),
            retain("lon", G_GEO),
            retain("lage_uebergeben_at", G_ZEIT),
            retain("lage_uebergeben_von_id", G_FK),
            // Kenntnisnahme (LLH-1206): Zeitpunkt und Benutzer-FK, kein Freitext.
            retain("lage_gesehen_at", G_ZEIT),
            retain("lage_gesehen_von_id", G_FK),
            // Merker „Sofortalarm ausgelöst“ (LLH-1380), ein Zeitpunkt.
            retain("sofortalarm_at", G_ZEIT),
            // Herkunft aus einem Vorschlag eines Fremdsystems (LLH-2112): Kennung und Name des
            // Absenders sind Freitext des Fremdsystems und gehen; Adapter und Siegel bleiben.
            retain("herkunft_adapter", G_ENUM),
            scrub("herkunft_kennung", Strategie::NullSetzen, Z_EINSATZ),
            scrub("herkunft_name", Strategie::NullSetzen, Z_EINSATZ),
            retain("herkunft_signiert", G_KONFIG),
        ],
    },
    TabellenRegel {
        tabelle: "auftrag",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            // Führungs-Freitexte (LFH-701, Linie A): `auftrag_text` und `vollzugsmeldung` stehen
            // im ETB-Wortlaut; die Fünf-Punkte-Felder gelangen nie ins ETB und gehen ganz.
            scrub("auftrag_text", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            scrub("absicht", Strategie::NullSetzen, Z_EINSATZ),
            scrub("lage", Strategie::NullSetzen, Z_EINSATZ),
            scrub("ort", Strategie::NullSetzen, Z_EINSATZ),
            // Koordinate des Ziels (LLH-1114) geht mit dem Text: das Ziel kann eine Privatadresse
            // sein, anders als Betreuungs- oder Sammelstelle (dort Geo-Skelett).
            scrub("ort_lat", Strategie::NullSetzen, Z_EINSATZ),
            scrub("ort_lon", Strategie::NullSetzen, Z_EINSATZ),
            scrub("zeit", Strategie::NullSetzen, Z_EINSATZ),
            scrub("mittel", Strategie::NullSetzen, Z_EINSATZ),
            scrub("verbindung", Strategie::NullSetzen, Z_EINSATZ),
            scrub("sicherheit", Strategie::NullSetzen, Z_EINSATZ),
            scrub("weg", Strategie::NullSetzen, Z_EINSATZ), // LLH-1091, wie die Fünf-Punkte-Felder
            retain("prioritaet", G_ENUM),
            retain("frist_at", G_ZEIT),
            retain("erledigungsfrist_at", G_ZEIT), // LLH-2743
            retain("erteilt_at", G_ZEIT),
            retain("in_arbeit_at", G_ZEIT),
            scrub("vollzugsmeldung", Strategie::NullSetzen, Z_EINSATZ),
            retain("abgenommen_at", G_ZEIT),
            retain("abgenommen_von_id", G_FK),
            retain("etb_anordnung_id", G_FK),
            retain("erstellt_von_id", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("richtung", G_ENUM),
            retain("quell_etb_eintrag_id", G_FK),
            retain("lfd_nr", G_ZAEHLER),
            // Aufhebung (LLH-1098): der Grund ist Führungs-Freitext wie `vollzugsmeldung` und
            // steht im ETB-Wortlaut; Zeit und Person bleiben wie bei der Abnahme.
            retain("aufgehoben_at", G_ZEIT),
            retain("aufgehoben_von_id", G_FK),
            scrub("aufhebungsgrund", Strategie::NullSetzen, Z_EINSATZ),
        ],
    },
    TabellenRegel {
        tabelle: "auftrag_empfaenger",
        scoping: Scoping::UeberParent {
            fk: "auftrag_id",
            parent: "auftrag",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("auftrag_id", G_FK),
            retain("empfaenger_typ", G_ENUM),
            retain("abschnitt_id", G_FK),
            retain("einheit_id", G_FK),
            retain("person_id", G_FK),
            retain("fahrzeug_id", G_FK),
            // Empfänger-Klartext kann einen Namen tragen (externe Stelle, Funktionsbezeichnung,
            // bei Typ `person` `einsatz_personal.snap_name`, das selbst gescrubbt wird). Er steht
            // verkettet in `etb_eintrag.an` der Anordnung (LFH-701, Linie A); die Bezeichnung
            // von Einheit/Abschnitt/Fahrzeug bleibt zudem über den Verweis erhalten.
            scrub("funktion_text", Strategie::NullSetzen, Z_EINSATZ),
            // Katalogcode (LFH-549) — kein Personenbezug.
            retain("funktion", G_ENUM),
            retain("extern_kategorie", G_ENUM),
            scrub("extern_bezeichnung", Strategie::NullSetzen, Z_EINSATZ),
            scrub("snap_anzeige", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            retain("quittiert_at", G_ZEIT),
            retain("quittiert_von_id", G_FK),
            // Helfer-App Stufe 2 (0389): an wie viele Helfer-Apps die Zeile ging.
            retain("helfer_gesendet", G_ZAEHLER),
            // Annehmen, Ablehnen, Erledigt je Zeile (LLH-2154, 0397): Zeit und Person bleiben wie
            // bei der Quittung; Grund und Rückmeldung sind Helfer-Freitext wie
            // `auftrag.aufhebungsgrund`.
            retain("angenommen_at", G_ZEIT),
            retain("angenommen_von_id", G_FK),
            retain("abgelehnt_at", G_ZEIT),
            retain("abgelehnt_von_id", G_FK),
            scrub("ablehnungsgrund", Strategie::NullSetzen, Z_EINSATZ),
            retain("erledigt_at", G_ZEIT),
            retain("erledigt_von_id", G_FK),
            scrub("rueckmeldung", Strategie::NullSetzen, Z_EINSATZ),
        ],
    },
    TabellenRegel {
        // Verteiler (LLH-1172): wie `auftrag_empfaenger`, ohne Person und Fahrzeug. Die
        // Klartexte stehen zusätzlich verkettet in `etb_eintrag.an` und im Abschnitt „Verteiler“
        // des Freigabe-Snapshots (`AUSNAHMEN_SYSTEM_ETB`).
        tabelle: "befehl_verteiler",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("befehl_id", G_FK),
            retain("reihenfolge", G_ZAEHLER),
            retain("empfaenger_typ", G_ENUM),
            retain("abschnitt_id", G_FK),
            retain("einheit_id", G_FK),
            retain("funktion", G_ENUM),
            scrub("funktion_text", Strategie::NullSetzen, Z_EINSATZ),
            retain("extern_kategorie", G_ENUM),
            scrub("extern_bezeichnung", Strategie::NullSetzen, Z_EINSATZ),
            scrub("snap_anzeige", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            // Quittung je Empfänger (LLH-1173), wie bei `auftrag_empfaenger`.
            retain("quittiert_at", G_ZEIT),
            retain("quittiert_von_id", G_FK),
        ],
    },
    TabellenRegel {
        // Verteiler (LLH-1172): wie `auftrag_empfaenger`, ohne Person und Fahrzeug. Die
        // Klartexte stehen zusätzlich verkettet in `etb_eintrag.an` und im Abschnitt „Verteiler“
        // des Freigabe-Snapshots (`AUSNAHMEN_SYSTEM_ETB`).
        tabelle: "lagebericht_verteiler",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("lagebericht_id", G_FK),
            retain("reihenfolge", G_ZAEHLER),
            retain("empfaenger_typ", G_ENUM),
            retain("abschnitt_id", G_FK),
            retain("einheit_id", G_FK),
            retain("funktion", G_ENUM),
            scrub("funktion_text", Strategie::NullSetzen, Z_EINSATZ),
            retain("extern_kategorie", G_ENUM),
            scrub("extern_bezeichnung", Strategie::NullSetzen, Z_EINSATZ),
            scrub("snap_anzeige", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            // Quittung je Empfänger (LLH-1173), wie bei `auftrag_empfaenger`.
            retain("quittiert_at", G_ZEIT),
            retain("quittiert_von_id", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "lagebericht",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("vorlage", G_ENUM),
            scrub("titel", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            retain("zeitstand", G_ZEIT),
            retain("status", G_ENUM),
            scrub("abschnitte", Strategie::LeeresJsonArray, Z_EINSATZ), // NOT NULL, JSON
            retain("version", G_ZAEHLER),
            retain("vorgaenger_id", G_FK),
            retain("ersteller_id", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("aktualisiert_at", G_ZEIT),
            retain("freigegeben_von_id", G_FK),
            retain("freigegeben_at", G_ZEIT),
            retain("etb_eintrag_id", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "befehl",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("vorlage", G_ENUM),
            scrub("titel", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            retain("zeitstand", G_ZEIT),
            retain("status", G_ENUM),
            scrub("abschnitte", Strategie::LeeresJsonArray, Z_EINSATZ), // NOT NULL, JSON
            retain("version", G_ZAEHLER),
            retain("vorgaenger_id", G_FK),
            retain("ersteller_id", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("aktualisiert_at", G_ZEIT),
            retain("freigegeben_von_id", G_FK),
            retain("freigegeben_at", G_ZEIT),
            retain("etb_eintrag_id", G_FK),
        ],
    },
    // Informationstelefon: Name, Rückrufnummer und Notiz der Anrufenden sind personenbezogen.
    // `rueckruf` nimmt den Platzhalter, weil ein CHECK ihn bei `status = 'offen'` verlangt.
    TabellenRegel {
        tabelle: "infotelefon_anruf",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("anliegen", G_ENUM),
            scrub("notiz", Strategie::NullSetzen, Z_EINSATZ),
            scrub("anrufer_name", Strategie::NullSetzen, Z_EINSATZ),
            scrub("rueckruf", Strategie::PlatzhalterWennGesetzt, Z_EINSATZ),
            retain("status", G_ENUM),
            retain("eingang_at", G_ZEIT),
            retain("erledigt_von_id", G_FK),
            retain("erledigt_at", G_ZEIT),
            retain("angelegt_von_id", G_FK),
            retain("angelegt_at", G_ZEIT),
            // LLH-2494: Kennung des Geräts für das Nachsenden eines vorgemerkten Anrufs.
            retain("client_id", G_IDEMPOTENZ),
            // LLH-2311: Zähler der Fassungen und die letzte Änderung.
            retain("fassung", G_ZAEHLER),
            retain("bearbeitet_at", G_ZEIT),
            retain("bearbeitet_von_id", G_FK),
        ],
    },
    // LLH-2311: abgelöste Fassungen eines Anrufs, personenbezogen wie der Anruf. `rueckruf` darf
    // hier leer werden: kein Status verlangt ihn.
    TabellenRegel {
        tabelle: "infotelefon_anruf_fassung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("anruf_id", G_FK),
            retain("fassung", G_ZAEHLER),
            retain("anliegen", G_ENUM),
            scrub("notiz", Strategie::NullSetzen, Z_EINSATZ),
            scrub("anrufer_name", Strategie::NullSetzen, Z_EINSATZ),
            scrub("rueckruf", Strategie::NullSetzen, Z_EINSATZ),
            retain("eingang_at", G_ZEIT),
            retain("ersetzt_at", G_ZEIT),
            retain("ersetzt_von_id", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "nachforderung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            scrub("art", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL, Freitext („RTW“, „Dolmetscher“)
            // Führungs-Freitexte (LFH-701, Linie A): Art, Bezeichnung, Adressat und Begründung
            // stehen im ETB-Wortlaut der Anforderung, der Ablehnungsgrund in dem der Ablehnung.
            // Die Bezeichnung (Details) ist seit LLH-1089 optional.
            scrub("bezeichnung", Strategie::PlatzhalterWennGesetzt, Z_EINSATZ),
            retain("anzahl", G_ZAEHLER),
            retain("adressat_kategorie", G_ENUM),
            scrub("adressat_bezeichnung", Strategie::NullSetzen, Z_EINSATZ),
            scrub("begruendung", Strategie::NullSetzen, Z_EINSATZ),
            retain("prioritaet", G_ENUM),
            retain("status", G_ENUM),
            retain("zugesagt_at", G_ZEIT),
            retain("unterwegs_at", G_ZEIT),
            retain("eingetroffen_at", G_ZEIT),
            retain("abgelehnt_at", G_ZEIT),
            scrub("abgelehnt_grund", Strategie::NullSetzen, Z_EINSATZ),
            retain("angefordert_at", G_ZEIT),
            retain("etb_nachforderung_id", G_FK),
            retain("erstellt_von_id", G_FK),
            retain("erstellt_at", G_ZEIT),
            // Betreuungsstelle, für die angefordert wurde (LLH-1082): Verweis als Skelett; die
            // Stelle selbst trägt nach der Schwärzung ihren Platzhalter.
            retain("betreuungsstelle_id", G_FK),
            // Ziel (LLH-1089): Raum und Abschnitt sind Lagestruktur und bleiben als Verweis; ein
            // Ort als Freitext geht wie die übrigen Freitexte (auch im ETB-Wortlaut von Anlage und
            // Änderung, `AUSNAHMEN_SYSTEM_ETB`, LLH-1385). Die Bedarfszeit ist eine Zeit.
            retain("ziel_br_id", G_FK),
            retain("ziel_abschnitt_id", G_FK),
            scrub("ziel_text", Strategie::NullSetzen, Z_EINSATZ),
            retain("benoetigt_bis", G_ZEIT),
            // Zusage (LLH-1097 D12): „Wer“ ist Freitext (Rufnamen fremder Einheiten, aber auch
            // „DRK Musterstadt“) und geht wie der Adressat; Zeit, Menge und der Verweis der
            // Restposition bleiben. Der Grund des Zurückziehens ist Freitext.
            scrub("zusage_rufnamen", Strategie::NullSetzen, Z_EINSATZ),
            retain("eintreffen_erwartet_at", G_ZEIT),
            // Merker der Meldung „Nachforderung überfällig“ (LLH-2277, Mig 0418): die gemeldete Zeit.
            retain("ueberfaellig_gemeldet_fuer_at", G_ZEIT),
            retain("anzahl_angefordert", G_ZAEHLER),
            retain("teilung_aus_id", G_FK),
            retain("zurueckgezogen_at", G_ZEIT),
            scrub("zurueckgezogen_grund", Strategie::NullSetzen, Z_EINSATZ),
            // Idempotenzschlüssel der Anlage (LLH-1526): zufällige UUID ohne Inhalt.
            retain("client_id", G_IDEMPOTENZ),
            // LLH-1573 (design.md D8): die Person, für die angefordert wurde, als Verweis wie die
            // Betreuungsstelle (die Person trägt nach der Schwärzung nur ihre Registriernummer).
            // Die Einsatznummer der Leitstelle ist ein Freitext der Zusage und geht wie „Wer“;
            // sie steht nie im ETB-Wortlaut.
            retain("person_id", G_FK),
            scrub("leitstelle_einsatznummer", Strategie::NullSetzen, Z_EINSATZ),
        ],
    },
    // ---------- Chat / Erinnerungen (Freitexte gescrubbt) ----------
    // Chat- und Erinnerungs-Freitexte tragen Personenbezug und werden entfernt, auch in
    // soft-gelöschten Nachrichten. Heraufgestufte Nachrichten liegen als KOPIE in
    // `etb_eintrag.inhalt` (G_ETB) und bleiben dort als Führungsdokumentation; die Kopie in
    // `auftrag.auftrag_text` wird seit LFH-701 mitgescrubbt (bei Auto-ETB steht sie im ETB der
    // Anordnung).
    TabellenRegel {
        tabelle: "chat_kanal",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            scrub("name", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            scrub("beschreibung", Strategie::NullSetzen, Z_EINSATZ),
            retain("erstellt_von_id", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("archiviert_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "chat_nachricht",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("kanal_id", G_FK),
            retain("autor_id", G_FK),
            scrub("inhalt", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            retain("erstellt_at", G_ZEIT),
            retain("bearbeitet_at", G_ZEIT),
            retain("geloescht_at", G_ZEIT),
            retain("etb_eintrag_id", G_FK),
            retain("auftrag_id", G_FK),
            retain("bezug_typ", G_POLY),
            retain("bezug_id", G_POLY),
        ],
    },
    TabellenRegel {
        // Junction; die `anhang`-Regel (ZeileEinzelnLoeschen, LFH-905) löscht die Verknüpfung im
        // atomaren Vorgang, die Datei danach der Nachlauf (belegt in
        // `repo::tests::schwaerzung_entfernt_chat_und_erinnerungs_freitexte`).
        tabelle: "chat_nachricht_anhang",
        scoping: Scoping::UeberParent {
            fk: "nachricht_id",
            parent: "chat_nachricht",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[retain("nachricht_id", G_FK), retain("anhang_id", G_FK)],
    },
    TabellenRegel {
        // Erwähnungen einer Nachricht (LLH-1220, migrations/0200, design.md D9): ein Nutzer oder
        // ein Katalogcode, kein Freitext. Fällt mit der Nachricht (CASCADE), der `@Name` im Text
        // geht mit `chat_nachricht.inhalt`.
        tabelle: "chat_erwaehnung",
        scoping: Scoping::UeberParent {
            fk: "nachricht_id",
            parent: "chat_nachricht",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("nachricht_id", G_FK),
            retain("benutzer_id", G_FK),
            retain("funktion", G_ENUM),
        ],
    },
    TabellenRegel {
        // Junction (Linker auf `anhang`); die `anhang`-Regel (ZeileEinzelnLoeschen, LFH-905) löscht
        // die Verknüpfung im atomaren Vorgang, der Eintrag bleibt (G_ETB). Der Dateiname steht in
        // keinem ETB-Text. Belegt in
        // `einsatz::repo::tests::schwaerzung_loescht_etb_anhang_und_haelt_den_eintrag`.
        tabelle: "etb_eintrag_anhang",
        scoping: Scoping::UeberParent {
            fk: "eintrag_id",
            parent: "etb_eintrag",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[retain("eintrag_id", G_FK), retain("anhang_id", G_FK)],
    },
    TabellenRegel {
        // Junction (LLH-1175): die Einheiten, an die sich ein Auftragseintrag beim Schreiben
        // richtete, für den ETB-Filter „Einheit“. Nur Verweise, kein Klartext; die Einsatz-
        // Löschung räumt über `etb_eintrag` ab (ON DELETE CASCADE).
        tabelle: "etb_eintrag_einheit",
        scoping: Scoping::UeberParent {
            fk: "eintrag_id",
            parent: "etb_eintrag",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[retain("eintrag_id", G_FK), retain("einheit_id", G_FK)],
    },
    TabellenRegel {
        tabelle: "erinnerung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            scrub("titel", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            scrub("beschreibung", Strategie::NullSetzen, Z_EINSATZ),
            retain("faellig_at", G_ZEIT),
            retain("intervall_minuten", G_KONFIG),
            // Freitext-Empfänger ohne FK, kann einen Personennamen tragen — kein reines
            // Funktionslabel.
            scrub("empfaenger_funktion", Strategie::NullSetzen, Z_EINSATZ),
            // Katalogcode (LFH-549) — kein Personenbezug, überlebt die Schwärzung.
            retain("empfaenger_funktion_code", G_ENUM),
            retain("bezug_typ", G_POLY),
            retain("bezug_id", G_POLY),
            retain("quelle", G_ENUM),
            retain("status", G_ENUM),
            retain("erledigt_at", G_ZEIT),
            retain("zuletzt_ausgeloest_at", G_ZEIT),
            // Letzte Wiederöffnung (ADR-0166): prüft einen vorgemerkten Abschluss beim Nachreichen.
            retain("wieder_geoeffnet_at", G_ZEIT),
            retain("erstellt_von_id", G_FK),
            retain("erstellt_at", G_ZEIT),
        ],
    },
    // „Ich übernehme das“ (Spec Lebenslinie, Regel 21): Bezug, Konto und Zeiten. `stelle` ist die
    // Kurzform aus dem Funktionskatalog („S3“) oder „ohne Stelle“, kein Freitext.
    TabellenRegel {
        tabelle: "uebernahme",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("bezug_typ", G_POLY),
            retain("bezug_id", G_POLY),
            retain("benutzer_id", G_FK),
            retain("stelle", G_ENUM),
            retain("uebernommen_at", G_ZEIT),
            retain("frist_at", G_ZEIT),
            retain("beendet_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        // Programmpunkte der Veranstaltung (LLH-1570): die Bezeichnung ist Freitext und kann
        // einen Namen tragen („Auftritt …“), darum wie der Titel der Erinnerung geschwärzt.
        tabelle: "programmpunkt",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            scrub("bezeichnung", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            retain("zeitpunkt_at", G_ZEIT),
            retain("erstellt_von_id", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("geaendert_at", G_ZEIT),
        ],
    },
    // ---------- Kommunikations-Status / -Zustellung (reines Status-Skelett) ----------
    TabellenRegel {
        tabelle: "kommunikation_status",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("org_id", G_FK),
            retain("einsatz_id", G_SCOPE),
            retain("objekt_typ", G_POLY),
            retain("objekt_id", G_POLY),
            retain("quittiert_at", G_ZEIT),
            retain("quittiert_von_id", G_FK),
            retain("vollzug_status", G_ENUM),
            retain("vollzogen_at", G_ZEIT),
            retain("vollzogen_von_id", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "kommunikation_zustellung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("org_id", G_FK),
            retain("einsatz_id", G_SCOPE),
            retain("objekt_typ", G_POLY),
            retain("objekt_id", G_POLY),
            retain("empfaenger_id", G_FK),
            retain("zugestellt_at", G_ZEIT),
            retain("gelesen_at", G_ZEIT),
        ],
    },
    // ETB-Lesemarke: wer bis wohin gesichtet hat — Struktur, kein Inhalt.
    TabellenRegel {
        tabelle: "etb_lesemarke",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("benutzer_id", G_FK),
            retain("gesichtet_lfd_nr", G_ZAEHLER),
            retain("gesichtet_at", G_ZEIT),
        ],
    },
    // ---------- Demo-Daten (LFH-690) ----------
    // Der Kopf wird über die Spalte `einsatz_id` entdeckt, obwohl sie kein FK ist
    // (`entdecke_einsatz_scoped` prüft den Spaltennamen). Kein Scrub: Struktur, Zeitstempel und
    // ein Mengenbericht, kein Personenbezug.
    TabellenRegel {
        tabelle: "demo_import",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("org_id", G_FK),
            retain(
                "einsatz_id",
                "ID des Demo-Einsatzes, bewusst ohne FK: bleibt nach dem Entfernen als \
                 ID-Sperre stehen (LFH-690 D6), kein Personenbezug",
            ),
            retain("importiert_von", G_FK),
            retain("importiert_at", G_ZEIT),
            retain("entfernt_at", G_ZEIT),
            retain(
                "bericht",
                "Mengenbericht des letzten Demo-Vorgangs (JSON mit Zählern je Stammdatenart, \
                 kein Personenbezug)",
            ),
            retain(
                "szenario",
                "Welche Demo-Lage der Kopf trägt (LLH-1576, fester Katalogwert), kein \
                 Personenbezug",
            ),
        ],
    },
    // ---------- Löschprotokoll der endgültigen Löschung (LFH-750) ----------
    // Wird über die Spalte `einsatz_id` entdeckt (wie `demo_import`, ohne FK). Die Zeile entsteht
    // erst, wenn der Einsatz gelöscht wird; zur Schwärzung eines Einsatzes gibt es sie nie. Kein
    // Scrub: Nummer, Zeitpunkte und Frist, ohne Bezeichnung, Stichwort, Ort und ETB-Text.
    TabellenRegel {
        tabelle: "aufbewahrung_loeschprotokoll",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("org_id", G_FK),
            retain(
                "einsatz_id",
                "ID des endgültig gelöschten Einsatzes, bewusst ohne FK: sperrt ID und \
                 Einsatznummer gegen die Wiedervergabe (LFH-750 D5), kein Personenbezug",
            ),
            // Wie der Einsatz endete (LLH-1494, D7): Skelett gelöscht, verwahrt oder Spiegel
            // abgeräumt; die Gegenstelle ist der Name einer gekoppelten Instanz.
            retain("art", G_ENUM),
            retain("gegenstelle", G_SPIEGEL),
            retain("einsatznummer_intern", G_ZAEHLER),
            retain("nummer_jahr", G_ZAEHLER),
            retain("nummer_lfd", G_ZAEHLER),
            retain("abgeschlossen_at", G_ZEIT),
            retain("geschwaerzt_at", G_ZEIT),
            retain("geloescht_at", G_ZEIT),
            retain("skelett_dauer_tage", G_KONFIG),
            retain("akteur_id", G_FK),
        ],
    },
    // Merker „wird abgeräumt“ (LLH-1494, D6): lebt Sekunden, bis der Einsatz samt Merker geht.
    TabellenRegel {
        tabelle: "einsatz_abraeumen",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("art", G_ENUM),
            retain("gegenstelle", G_SPIEGEL),
            retain("vorgemerkt_at", G_ZEIT),
        ],
    },
    // Letzte Quittung der Verwahrung (LLH-1494, D4/D8): Name der Gegenstelle und ein Grund aus
    // Zählern („Stand 12 von 15“), kein Personenbezug.
    TabellenRegel {
        tabelle: "einsatz_verwahrung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("gegenstelle", G_SPIEGEL),
            retain("grund", G_SPIEGEL),
            retain("quittiert_at", G_ZEIT),
        ],
    },
    // Stand der Annahme einer Verwahrung an der erreichten Seite (LLH-1494, D4): eine Zahl.
    TabellenRegel {
        tabelle: "verwahrung_angenommen",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("stand", G_ZAEHLER),
            retain("angenommen_at", G_ZEIT),
        ],
    },
    // Archiv eines Einsatzes (LLH-1494, D9): age-verschlüsselte Blöcke. Der Klartext darin ist
    // für den Server nicht lesbar; die Schwärzung lässt die Blöcke stehen, ihre Frist
    // (`gueltig_bis`) und das Löschersuchen für den ganzen Einsatz löschen sie.
    TabellenRegel {
        tabelle: "einsatz_archiv",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("block", G_ZAEHLER),
            retain("gueltig_bis", G_ZEIT),
            retain("empfaenger_fingerabdruecke", G_ARCHIV),
            retain("groesse", G_ZAEHLER),
            retain("sha256", G_ARCHIV),
            retain("inhalt", G_ARCHIV),
            retain("angelegt_at", G_ZEIT),
        ],
    },
    // Eingespieltes Archiv (LLH-1494, D10): wann der Einsatz wieder geht und die Prüfsumme der
    // Datei, kein Personenbezug. Geht mit dem Einsatz.
    TabellenRegel {
        tabelle: "einsatz_archiv_eingespielt",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("sha256", G_ARCHIV),
            retain("eingespielt_at", G_ZEIT),
            retain("loeschen_at", G_ZEIT),
        ],
    },
    // Platzhalter-Konten eines eingespielten Archivs (LLH-1494, D10): nur Kennungen. Der Name
    // steht am Konto, das nach dem Einsatz gelöscht wird.
    TabellenRegel {
        tabelle: "archiv_konto",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("benutzer_id", G_FK),
            retain("einsatz_id", G_SCOPE),
        ],
    },
    // Die Marke kommt über die CASCADE-Hülle (`import_id` → `demo_import`) mit; sie zeigt auf
    // Stammdaten der Org, nie auf Einsatzzeilen.
    TabellenRegel {
        tabelle: "demo_herkunft",
        scoping: Scoping::UeberParent {
            fk: "import_id",
            parent: "demo_import",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("import_id", G_FK),
            retain(
                "tabelle",
                "Stammdatenart der Marke (CHECK auf fahrzeug/personal/material/einheit_vorlage, \
                 kein Personenbezug)",
            ),
            retain(
                "datensatz_id",
                "Polymorpher Verweis auf die markierte Stammdatenzeile (Struktur, kein Personenbezug)",
            ),
        ],
    },
    // ---------- Schwärzungsanträge (LFH-751) ----------
    // Der Antrag ist der Nachweis, dass die Organisation einem Löschersuchen nach Art. 17
    // nachgekommen ist (Rechenschaftspflicht, Art. 5 Abs. 2) — er überdauert die Schwärzung.
    // Das Ziel steht nur als Art + ID darin, nie mit Namen.
    TabellenRegel {
        tabelle: "schwaerzung_antrag",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("ziel_art", G_ENUM),
            retain("ziel_id", G_POLY),
            retain("aktenzeichen", G_ANTRAG),
            retain("beantragt_von", G_FK),
            retain("beantragt_at", G_ZEIT),
            retain("faellig_at", G_ZEIT),
            retain("zurueckgenommen_at", G_ZEIT),
            retain("zurueckgenommen_von", G_FK),
            retain("vollzogen_at", G_ZEIT),
        ],
    },
    // ---------- Freigabe für Maschinenzugänge (LLH-1638, migrations/0341_maschinenzugang_freigabe.sql) ----------
    TabellenRegel {
        tabelle: "maschinenzugang_freigabe",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("zugang_id", G_FK),
            retain("einsatz_id", G_SCOPE),
            retain("freigegeben_von", G_FK),
            retain("freigegeben_at", G_ZEIT),
        ],
    },
    // ---------- Vorschläge von Fremdsystemen (LLH-2112, migrations/0395_meldung_vorschlag.sql) ----------
    // Der Text und die Absenderangaben sind Freitext eines Fremdsystems und gehen mit dem
    // Einsatz; Kennungen, Zeiten und Zustand bleiben Skelett.
    TabellenRegel {
        tabelle: "meldung_vorschlag",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("zugang_id", G_FK_MASCHINE),
            retain("external_id", G_IDEMPOTENZ),
            scrub("text", Strategie::NullSetzen, Z_EINSATZ),
            retain("adapter", G_ENUM),
            scrub("absender_kennung", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            scrub("absender_name", Strategie::NullSetzen, Z_EINSATZ),
            retain("signiert", G_KONFIG),
            retain("gesendet_at", G_ZEIT),
            retain("empfangen_at", G_ZEIT),
            retain("status", G_ENUM),
            retain("erledigt_at", G_ZEIT),
            retain("erledigt_von_id", G_FK),
            retain("meldung_id", G_FK),
        ],
    },
    // ---------- Zuschaltung einer Drohnenquelle (LLH-2105, migrations/0373_adapter_einsatz.sql) ----------
    // Ohne Personenbezug: welcher Adapter einem Einsatz zugeschaltet ist, seit wann und ob der
    // Lagemonitor ihn zeigt. Aus der Drohnenlage selbst wird nichts gespeichert.
    TabellenRegel {
        tabelle: "adapter_einsatz",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("adapter_id", G_FK),
            retain("einsatz_id", G_SCOPE),
            retain("zugeschaltet_at", G_ZEIT),
            retain("lagemonitor", G_KONFIG),
        ],
    },
    // ---------- Lagebild für Externe (LLH-1496, migrations/0319) ----------
    TabellenRegel {
        tabelle: "lagebild_freigabe",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            // Der Empfänger ist Freitext („Pressestelle Muster“) und kann eine Person nennen.
            scrub("empfaenger", Strategie::Platzhalter, Z_EINSATZ),
            retain("stufe", G_ENUM),
            retain(
                "schluessel_hash",
                "SHA-256 eines Zufallsschlüssels (Struktur, kein Personenbezug)",
            ),
            retain("gueltig_bis", G_ZEIT),
            retain("angelegt_von", G_FK),
            retain("angelegt_at", G_ZEIT),
            retain("widerrufen_at", G_ZEIT),
            retain("widerrufen_von", G_FK),
        ],
    },
    TabellenRegel {
        tabelle: "lagebild_abruf",
        scoping: Scoping::UeberParent {
            fk: "freigabe_id",
            parent: "lagebild_freigabe",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("freigabe_id", G_FK),
            retain(
                "oeffnung",
                "Zufallskennung einer Öffnung der Seite (kein Personenbezug, keine IP)",
            ),
            retain("begonnen_at", G_ZEIT),
            retain("zuletzt_at", G_ZEIT),
            retain("abrufe", G_ZAEHLER),
        ],
    },
    // ---------- QR-Anzeige des Dokumenten-Eingangs (LLH-2292, migrations/0445) ----------
    TabellenRegel {
        tabelle: "dokument_eingang_anzeige",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("geoeffnet_von_id", G_FK),
            retain("geoeffnet_at", G_ZEIT),
            retain("etb_eintrag_id", G_FK),
            retain("beendet_at", G_ZEIT),
            retain("beendet_von_id", G_FK),
            retain("gesperrt", G_ENUM),
        ],
    },
    TabellenRegel {
        tabelle: "dokument_eingang_code",
        scoping: Scoping::UeberParent {
            fk: "anzeige_id",
            parent: "dokument_eingang_anzeige",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("anzeige_id", G_FK),
            retain(
                "hash",
                "SHA-256 eines Zufallscodes (Struktur, kein Personenbezug)",
            ),
            retain("erzeugt_at", G_ZEIT),
            retain("gueltig_bis", G_ZEIT),
            retain("uploads", G_ZAEHLER),
        ],
    },
    // ---------- Gerätekopplung (LFH-892, migrations/0147; Stellen LFH-1040, 0158;
    // Verpflegungsstelle LLH-1048, 0213; Einheit LLH-1579, 0286) ----------
    TabellenRegel {
        tabelle: "geraet_kopplung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("benutzer_id", G_FK),
            retain("ansicht", G_ENUM),
            retain("uhs_id", G_FK),
            retain(
                "bezeichnung",
                "Gerätename (operatives Label wie „Tablet 1“, kein Personenbezug); bei der \
                 Helfer-Kopplung fest „Helfer“, ihr Name steht in `anzeigename`",
            ),
            retain("erstellt_von", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("laeuft_ab_at", G_ZEIT),
            retain("gekoppelt_at", G_ZEIT),
            retain("letzter_zugriff_at", G_ZEIT),
            retain("widerrufen_at", G_ZEIT),
            retain("widerrufen_von", G_FK),
            retain("betreuungsstelle_id", G_FK),
            retain("bereitstellungsraum_id", G_FK),
            retain("abschnitt_id", G_FK),
            retain("verpflegungsstelle_id", G_FK),
            retain("einheit_id", G_FK),
            // Helfer-App (0373): Zustand, Ziel und Person der Helfer-Kopplung.
            retain("helfer_zustand", G_ENUM),
            retain("einladung_id", G_FK),
            // Den Namen gibt die Kraft selbst ein: er geht mit dem Einsatz.
            scrub("anzeigename", Strategie::NullSetzen, Z_EINSATZ),
            retain("fahrzeug_id", G_FK),
            retain("person_id", G_FK),
            retain("person_gewuenscht", G_KONFIG),
            retain("ortungsgeraet", G_KONFIG),
            retain("pausiert_at", G_ZEIT),
            retain("bestaetigt_at", G_ZEIT),
            retain("bestaetigt_von", G_FK),
            // Profil der Helfergerät-Anmeldung (0415): die Kraft trägt es selbst ein.
            scrub("qualifikationen", Strategie::NullSetzen, Z_EINSATZ),
            scrub("telefon", Strategie::NullSetzen, Z_EINSATZ),
            retain("helfer_geraet_id", G_FK),
            retain("ortung_gewuenscht", G_KONFIG),
            // Vermittlung über den Hub (0417, LLH-2392): Kopplungen und Zähler sind Struktur, die
            // ferne Kennung ein Zufallswert ohne Personenbezug; der quittierte Stand trägt das
            // Profil und fällt mit ihm.
            retain("vermittelt_an", G_FK),
            // Merker der Vorwarnung vor dem Ablauf (LLH-2277, Mig 0418): das Ende, vor dem gewarnt
            // ist.
            retain("vorgewarnt_fuer_ablauf_at", G_ZEIT),
            retain("instanz_kopplung_id", G_FK),
            retain("ferne_kennung", "Zufällige Kennung der vermittelten Kopplung (UUID, kein Personenbezug)"),
            retain("vermittlung_meldung_bis", G_ZAEHLER),
            scrub("vermittlung_quittiert", Strategie::NullSetzen, Z_EINSATZ),
            retain("ende_grund", G_ENUM),
            // Interne Kopplung einer gespielten Stelle (LLH-2718, Mig 0495).
            retain("uebung_rolle_id", G_FK),
        ],
    },
    // Ausgang der Vermittlung am Hub (0417, LLH-2392): Meldungen an das ELW, bis es sie quittiert.
    // `daten` trägt das Profil und die Position der Kraft und fällt mit dem Einsatz.
    TabellenRegel {
        tabelle: "helfer_vermittlung_ausgang",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("instanz_kopplung_id", G_FK),
            retain("einsatz_id", G_SCOPE),
            retain("kopplung_id", G_FK),
            retain("ferne_kennung", "Zufällige Kennung der vermittelten Kopplung (UUID, kein Personenbezug)"),
            retain("art", G_ENUM),
            scrub("daten", Strategie::LeeresJsonObjekt, Z_EINSATZ),
            retain("erstellt_at", G_ZEIT),
        ],
    },
    // Sichtungen der Helfer-App auf dem Weg an das ELW (0473, LLH-2450): Patienten, Nummern und
    // Notizen bis zur Antwort, danach die Quittung; höchstens 24 h. Ganze Zeile löschen, kein
    // Skelett.
    TabellenRegel {
        tabelle: "helfer_sichtung_ausgang",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("instanz_kopplung_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("helfer_geraet_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("kopplung_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ferne_kennung", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("fingerabdruck", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("teil", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("teile", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("daten", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("status", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("grund", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ergebnis", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("erstellt_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("beantwortet_at", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    // Antworten des ELW auf vermittelte Sichtungen (0473, LLH-2450), bis der Hub sie quittiert.
    // Ganze Zeile löschen wie der Ausgang.
    TabellenRegel {
        tabelle: "helfer_sichtung_fern",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("instanz_kopplung_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("meldung_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("status", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("grund", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ergebnis", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("erstellt_at", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    // Helfer-Einladung (Helfer-App, 0373): QR-Code eines Einsatzes, nur sein SHA-256.
    TabellenRegel {
        tabelle: "helfer_einladung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain(
                "code_hash",
                "SHA-256 eines Einladungscodes (technisch, kein Personenbezug)",
            ),
            retain("laeuft_ab_at", G_ZEIT),
            retain("widerrufen_at", G_ZEIT),
            retain("erstellt_von", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("einloesungen", G_ZAEHLER),
            retain(
                "review_zugang",
                "Marke der Review-Einladung (ADR-0158): hält den Review-Einsatz aus Spiegel und \
                 Führungsakte, auch nach der Schwärzung (kein Personenbezug)",
            ),
        ],
    },
    // Push-Anmeldung der Helfer-App (Stufe 2, 0389): Gerätetoken und Schlüssel sind technisch,
    // aber an ein Privatgerät gebunden; die Schwärzung überschreibt sie.
    TabellenRegel {
        tabelle: "helfer_push_anmeldung",
        scoping: Scoping::UeberParent {
            fk: "kopplung_id",
            parent: "geraet_kopplung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("kopplung_id", G_FK),
            retain(
                "kennung",
                "Zufällige Kennung einer Push-Anmeldung (technisch, kein Personenbezug)",
            ),
            scrub("token", Strategie::Platzhalter, Z_EINSATZ),
            retain("umgebung", G_ENUM),
            scrub("schluessel", Strategie::Platzhalter, Z_EINSATZ),
            retain("angelegt_at", G_ZEIT),
            // LLH-2158 (0412): ob iOS der App Critical Alerts erlaubt; technischer Schalter.
            retain(
                "kritisch",
                "Schalter: Gerät erlaubt Critical Alerts (technisch, kein Personenbezug)",
            ),
        ],
    },
    // Helfer-Alarm (LLH-2566, 0453): der Freitext kann Personen nennen und geht mit dem
    // Einsatz; Empfänger, Antworten und Zeitpunkte sind Struktur der Alarmierung, der festgehaltene
    // Gerätename (0466) nicht.
    TabellenRegel {
        tabelle: "helfer_alarm",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("org_id", G_FK),
            scrub("text", Strategie::NullSetzen, Z_EINSATZ),
            retain("ausgeloest_von", G_FK),
            retain("ausgeloest_at", G_ZEIT),
            retain("beendet_at", G_ZEIT),
            retain("beendet_grund", G_ENUM),
        ],
    },
    TabellenRegel {
        tabelle: "helfer_alarm_gruppe",
        scoping: Scoping::UeberParent {
            fk: "alarm_id",
            parent: "helfer_alarm",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[retain("alarm_id", G_FK), retain("gruppe_id", G_FK)],
    },
    TabellenRegel {
        tabelle: "helfer_alarm_empfaenger",
        scoping: Scoping::UeberParent {
            fk: "alarm_id",
            parent: "helfer_alarm",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("alarm_id", G_FK),
            retain("geraet_id", G_FK),
            // LLH-2573 (0466): der Name des Geräts beim Antrag bleibt, wenn das Gerät entfernt
            // wird; er nennt in der Regel die Person.
            scrub("geraet_name", Strategie::Platzhalter, Z_EINSATZ),
            retain("erreichbar", G_ENUM),
            retain("uebergeben_at", G_ZEIT),
            retain("zugestellt_at", G_ZEIT),
            retain("gesehen_at", G_ZEIT),
            retain("antwort", G_ENUM),
            retain("minuten", G_ZAEHLER),
            retain("antwort_at", G_ZEIT),
            retain("kopplung_id", G_FK),
        ],
    },
    TabellenRegel {
        // Kein einsatz_id — scoped über den CASCADE-Parent geraet_kopplung.
        tabelle: "geraet_kopplungscode",
        scoping: Scoping::UeberParent {
            fk: "kopplung_id",
            parent: "geraet_kopplung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("kopplung_id", G_FK),
            retain(
                "code_hash",
                "SHA-256 eines Kopplungscodes (technisch, kein Personenbezug)",
            ),
            retain("laeuft_ab_at", G_ZEIT),
            retain("eingeloest_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "geraet_kopplung_ereignis",
        scoping: Scoping::UeberParent {
            fk: "kopplung_id",
            parent: "geraet_kopplung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("kopplung_id", G_FK),
            retain("ereignis", G_ENUM),
            retain("von", G_FK),
            // Die IP des einlösenden Geräts ist ein Online-Kennzeichen: sie geht mit dem Einsatz.
            scrub("peer_ip", Strategie::NullSetzen, Z_EINSATZ),
            retain("zeitpunkt", G_ZEIT),
        ],
    },
    // ---------- Benachrichtigungen (LLH-1207, migrations/0196, design.md D1) ----------
    // Keine Textspalte: der Text entsteht beim Lesen aus dem Bezug, der selbst gescrubbt wird.
    // Die Zeilen leben kurz (Scheduler: offen 12 h, nach dem Quittieren 24 h) und fallen mit dem
    // Einsatz (CASCADE).
    // Merker der Hinweise zu UHS- und Pausenwechseln (LLH-2277, Mig 0418): je Einsatz und
    // Zeitpunkt des Schichtplans einmal. Nur Zeitpunkte, fällt mit dem Einsatz.
    TabellenRegel {
        tabelle: "plan_wechsel_hinweis",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("minute", G_ZAEHLER),
            retain("gemeldet_at", G_ZEIT),
        ],
    },
    TabellenRegel {
        tabelle: "benachrichtigung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("benutzer_id", G_FK),
            retain("art", G_ENUM),
            retain("stufe", G_ENUM),
            retain("bezug_typ", G_POLY),
            retain("bezug_id", G_POLY),
            retain("ausloeser_id", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("quittiert_at", G_ZEIT),
            retain("erledigt_at", G_ZEIT),
            retain("gerufen_at", G_ZEIT),
            // Die gemeinte Einheit eines Hinweises zur ablösenden Einheit (LLH-1511, 0275): nur
            // die ID, ohne FK; der Name kommt beim Lesen aus `einsatz_einheit.name`.
            retain("einheit_id", G_FK),
            // Die auslösende Untereinheit eines geplanten Verbands (LLH-1509): wie `einheit_id`.
            retain("durch_einheit_id", G_FK),
            // Der Adapter einer Störungsmeldung (LLH-2026, 0363): Org-Stammdatum statt Einsatz;
            // solche Zeilen haben keine `einsatz_id` und fallen mit dem Adapter.
            retain("adapter_id", G_FK),
            // Der Einsatzvorschlag eines Hinweises „Neuer Einsatzvorschlag“ (LLH-1192, 0481):
            // solche Zeilen haben keine `einsatz_id` und fallen mit dem Vorschlag.
            retain("einsatzvorschlag_id", G_FK),
        ],
    },
    // Vorgabe je Funktion (LLH-1421, design.md D2): Einsatz-Konfiguration, keine Person; fällt mit
    // dem Einsatz (CASCADE).
    TabellenRegel {
        tabelle: "benachrichtigung_vorgabe",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("art", G_KONFIG),
            retain("funktion", G_KONFIG),
            retain("stufe", G_KONFIG),
            retain("geaendert_at", G_ZEIT),
            retain("geaendert_von", G_FK),
        ],
    },
    TabellenRegel {
        // Nur Gerätesitzungen sind einsatz-scoped (kopplung_id gesetzt); Personensitzungen nicht.
        tabelle: "session",
        scoping: Scoping::UeberParent {
            fk: "kopplung_id",
            parent: "geraet_kopplung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain(
                "token_hash",
                "SHA-256 des Sitzungstokens (technisch, kein Personenbezug)",
            ),
            retain("benutzer_id", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("expires_at", G_ZEIT),
            retain("hoechstens_bis", G_ZEIT),
            retain("kopplung_id", G_FK),
            retain(
                "kennung",
                "Zufällige öffentliche Sitzungskennung (technisch, kein Personenbezug)",
            ),
            retain("zuletzt_gesehen_at", G_ZEIT),
            retain(
                "geraet",
                "Grobe Geräteklasse wie „Safari · iPadOS“, nie der User-Agent (kein Personenbezug)",
            ),
            retain(
                "anmeldeweg",
                "Anmeldeweg der Sitzung, Wire-Wert von auth::provider::Anmeldeweg (technisch, \
                 kein Personenbezug)",
            ),
            retain("bestaetigt_at", G_ZEIT),
            retain("alter_name_bis", G_ZEIT),
        ],
    },
    // ---------- Web Push (LLH-1223, migrations/0203, design.md D3) ----------
    // Hängt per CASCADE an der Sitzung und damit formal an den Gerätesitzungen. Ein Gerätekonto
    // bekommt aber nie ein Abo (403, Spec `web-push`), Personensitzungen sind nicht
    // einsatz-scoped: im Einsatz-Scope liegt nie eine Zeile. Endet die Kopplung, fällt die
    // Sitzung und mit ihr per CASCADE jedes Abo.
    TabellenRegel {
        tabelle: "web_push_abo",
        scoping: Scoping::UeberParent {
            fk: "session_token_hash",
            parent: "session",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("benutzer_id", G_FK),
            retain("session_token_hash", G_FK),
            retain("endpoint", G_WEB_PUSH),
            retain("p256dh", G_WEB_PUSH),
            retain("auth", G_WEB_PUSH),
            retain("inhalt", G_WEB_PUSH),
            retain("stumm", G_WEB_PUSH),
            retain("erstellt_at", G_ZEIT),
        ],
    },
    // Führung je Einsatz (LLH-1491): Akte und Verlauf. Instanzen, Epochen und handelnde
    // Einsatzkräfte bleiben als Nachweis, wer den Einsatz wann geschrieben hat; der Grund einer
    // Notübernahme und die Erklärung, die ihn trägt, sind Freitext und werden gescrubbt.
    TabellenRegel {
        tabelle: "einsatz_fuehrung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("kennung", G_FUEHRUNG),
            retain("einsatz_id", G_SCOPE),
            retain("org_id", G_FK),
            retain("nummer", G_ZAEHLER),
            retain(
                "bezeichnung",
                "Einsatz-Bezeichnung (operatives Label, Spiegel von einsatz.bezeichnung)",
            ),
            retain(
                "stichwort",
                "Einsatz-Stichwort (operatives Schlagwort, Spiegel von einsatz.stichwort)",
            ),
            retain("status", G_ENUM),
            retain("epoche_zaehler", G_ZAEHLER),
            retain("epoche_instanz", G_FUEHRUNG),
            retain("fuehrer_kennung", G_FUEHRUNG),
            retain("fuehrer_name", G_FUEHRUNG),
            retain("art", G_ENUM),
            scrub("erklaerung", Strategie::NullSetzen, Z_EINSATZ),
            retain("beweis", G_FUEHRUNG),
            scrub("offen", Strategie::NullSetzen, Z_EINSATZ),
            // CHECK (offen IS NULL) = (offen_bruch_at IS NULL): beide fallen gemeinsam.
            scrub("offen_bruch_at", Strategie::NullSetzen, Z_EINSATZ),
            retain("abgabe_schluessel", G_FUEHRUNG),
            retain("anfrage_at", G_ZEIT),
            retain("bruch_at", G_ZEIT),
            retain("stand", G_ZAEHLER),
            retain("geaendert_at", G_ZEIT),
            // LLH-1641: Herkunft nach einem Wechsel und wartende Anfrage, nur Verwaltung.
            retain("herkunft_kopplung_id", G_FK),
            retain("uebernommen_stand", G_SPIEGEL),
            retain("anfrage_von", G_FUEHRUNG),
            // LLH-1678: abgelehnte Anfrage vor Ort, nur die Kennung der Instanz.
            retain("anfrage_abgelehnt", G_FUEHRUNG),
            retain("anfrage_kennung", G_FUEHRUNG),
            retain("anfrage_von_kennung", G_FUEHRUNG),
            retain("anfrage_abgelehnt_kennung", G_FUEHRUNG),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_fuehrung_verlauf",
        scoping: Scoping::UeberParent {
            fk: "fuehrung_id",
            parent: "einsatz_fuehrung",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("fuehrung_id", G_FK),
            retain("epoche_zaehler", G_ZAEHLER),
            retain("epoche_instanz", G_FUEHRUNG),
            retain("art", G_ENUM),
            retain("von_name", G_FUEHRUNG),
            retain("nach_name", G_FUEHRUNG),
            retain(
                "wer",
                "Name der handelnden Einsatzkraft (System-Nutzer, kein Betroffener)",
            ),
            scrub("grund", Strategie::NullSetzen, Z_EINSATZ),
            retain(
                "unterzeichner",
                "Name des unterzeichnenden Org-Admins (System-Nutzer, kein Betroffener)",
            ),
            retain("bruch_at", G_ZEIT),
            retain("at", G_ZEIT),
        ],
    },
    // ---------- Spiegel einer gekoppelten Instanz (LLH-1492) ----------
    // Nur Verwaltung: welche Zeile sich wann geändert hat und wie sie beim Führer heißt. Die
    // gespiegelten Daten selbst stehen in den Tabellen oben und werden dort geschwärzt.
    TabellenRegel {
        tabelle: "einsatz_aenderung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("stand", G_SPIEGEL),
            retain("einsatz_id", G_SCOPE),
            retain("art", G_SPIEGEL),
            retain("schluessel", G_SPIEGEL),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_spiegel",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("kopplung_org_id", G_FK),
            retain("fremde_kennung", G_SPIEGEL),
            retain("stand", G_SPIEGEL),
            retain("freigabestufe", G_ENUM),
            retain("letzter_abgleich_at", G_ZEIT),
            retain("hinweis", G_SPIEGEL),
            retain("beendet_at", G_ZEIT),
            retain("katalog_ab", G_SPIEGEL),
            retain("bruch_offen", G_SPIEGEL),
            // Ob der Spiegel den Abschlusszähler des Führers kennt (LLH-2229).
            retain("abschluss_zaehler_bekannt", G_SPIEGEL),
        ],
    },
    // Bruchstelle beim Führungswechsel (LLH-1641, E6): Inhalte eigener, nicht abgeglichener
    // Zeilen (Freitext, Personendaten), darum mit dem Einsatz weg. Das JSON sagt nicht, welche
    // Kategorie oder Person darin steht; deshalb geht sie bei jeder Schwärzung ganz
    // (`einsatz::repo::nach_schwaerzung_tx`). Am Spiegel laufen diese Wege nicht: Er räumt sie,
    // sobald der Kopf eine hier unbekannte `einsatz.schwaerzung_marke` bringt
    // (`instanz::spiegel::fuehrung::raeume_bruchstelle`, LLH-1649): Kopien und Geklärtes gehen,
    // offene Zeilen ohne Kopie werden weiter gefragt und gehen, sobald sie geklärt sind
    // (`geraeumt`). Mit dem Einsatz geht alles beim Abräumen
    // (Kaskade).
    // Bekannte Schwärzungsmarken eines Einsatzes (LLH-1649): Zufallswerte ohne Inhalt, gehen mit
    // dem Einsatz.
    TabellenRegel {
        tabelle: "einsatz_schwaerzung_marke",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("marke", G_SPIEGEL),
        ],
    },
    TabellenRegel {
        tabelle: "einsatz_bruchstelle",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("art", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("schluessel", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("stand", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("daten", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("entfernt", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("geklaert", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("geraeumt", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("gesichert_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            // Nachreichen (LLH-1646).
            scrub("folge_von", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("erledigt", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("erledigt_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("erledigt_von_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("antrag_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("client_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("nachgereicht_als", Strategie::ZeileLoeschen, Z_EINSATZ),
            // Personen samt Verlauf (LLH-1657).
            scrub("grund", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("notiz_at", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    TabellenRegel {
        tabelle: "spiegel_herkunft",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("art", G_SPIEGEL),
            retain("fremder_schluessel", G_SPIEGEL),
            retain("lokaler_schluessel", G_SPIEGEL),
        ],
    },
    // Neu vergebene IDs am Spiegel (LLH-1893): nur Schlüssel.
    TabellenRegel {
        tabelle: "spiegel_neu_vergeben",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("art", G_SPIEGEL),
            retain("lokaler_schluessel", G_SPIEGEL),
            retain("fremder_schluessel", G_SPIEGEL),
        ],
    },
    // Mitbenutzte Katalogzeilen eines Spiegels (LLH-1629).
    TabellenRegel {
        tabelle: "spiegel_katalog",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("art", G_SPIEGEL),
            retain("fremder_schluessel", G_SPIEGEL),
            retain("lokaler_schluessel", G_SPIEGEL),
        ],
    },
    // Ausgelassene Zeilen eines Spiegels (LLH-2346): nur Schlüssel und Stand.
    TabellenRegel {
        tabelle: "spiegel_ausgelassen",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("art", G_SPIEGEL),
            retain("fremder_schluessel", G_SPIEGEL),
            retain("nachholen_ab", G_SPIEGEL),
        ],
    },
    TabellenRegel {
        tabelle: "spiegel_anhang",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("art", G_SPIEGEL),
            retain("lokaler_schluessel", G_SPIEGEL),
            retain("fremder_schluessel", G_SPIEGEL),
            retain("sha256", G_SPIEGEL),
            retain("groesse", G_ZAEHLER),
            retain("empfangen", G_ZAEHLER),
            retain("angefordert_at", G_ZEIT),
            retain("fertig_at", G_ZEIT),
        ],
    },
    // Stücke eines Inhalts auf dem Weg: Bytes eines Anhangs, darum mit ihm weg.
    TabellenRegel {
        tabelle: "spiegel_anhang_teil",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("art", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("lokaler_schluessel", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ab", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("daten", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    // Anträge tragen Erfassungen (Freitext, Personendaten): mit dem Einsatz geschwärzt.
    TabellenRegel {
        tabelle: "spiegel_antrag",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("art", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("methode", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("pfad_vorlage", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("pfad_parameter", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("pfad_lokal", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("daten", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("daten_lokal", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("benutzer_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("client_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("erfasst_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("zustand", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("grund", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ergebnis_art", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ergebnis_schluessel", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("geaendert_at", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    // Herkunft ausgeführter Anträge beim Führer (LLH-2183): Prüfspur, welche Instanz als welches
    // Konto beantragt hat. Kein Inhalt der Erfassung, keine Betroffenen; bleibt mit dem Skelett.
    TabellenRegel {
        tabelle: "spiegel_antrag_herkunft",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("einsatz_id", G_SCOPE),
            retain("art", G_ENUM),
            retain("ergebnis_art", G_ENUM),
            retain("ergebnis_schluessel", G_FK),
            retain("benutzer_id", G_AUDIT),
            retain("gegenueber_kennung", G_FUEHRUNG),
            retain("gegenueber_name", G_FUEHRUNG),
            retain("kopplung_art", G_ENUM),
            retain("fremde_antrag_id", G_SPIEGEL),
            retain("ausgefuehrt_at", G_ZEIT),
        ],
    },
    // Merker des Speicherhinweises je Einsatz (LLH-2238): nur der Zeitpunkt des letzten
    // Hinweises, keine Person; bleibt mit dem Skelett.
    TabellenRegel {
        tabelle: "einsatz_speicher_hinweis",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("gemeldet_at", G_ZEIT),
        ],
    },
    // Merker des Hinweises zur offenen Bruchstelle je Einsatz (LLH-2486): nur der Zeitpunkt, keine
    // Person; bleibt mit dem Skelett.
    TabellenRegel {
        tabelle: "einsatz_bruchstelle_hinweis",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("einsatz_id", G_SCOPE),
            retain("gemeldet_at", G_ZEIT),
        ],
    },
    // Ausgang der Hinweise an den Hub (LLH-1495, design.md D2): Kennungen und Anzeigenamen von
    // Einsatzkräften, nie Inhalte; mit dem Einsatz weg.
    TabellenRegel {
        tabelle: "hinweis_ausgang",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("kopplung_org_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("daten", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("erstellt_at", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    // Ausgang der Mitarbeit-Nachträge an den Führer (LLH-2007): nur Kennungen einer
    // Mitgliedschaft, nie Inhalte; mit dem Einsatz weg.
    TabellenRegel {
        tabelle: "mitarbeit_nachtrag",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("kopplung_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("schluessel", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("angelegt_at", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    // ---------- Einsatzvorschläge aus Alarmmeldungen (LLH-1192, ADR-0198, `einsatzvorschlag`) ----------
    // Ein angenommener oder verknüpfter Vorschlag trägt die gedeuteten Felder der Leitstelle
    // (Meldender, Telefon, Ort, Meldungstext), die der Einsatz längst übernommen hat. Ganze
    // Zeile löschen, kein Skelett: die Entscheidung steht in der Admin-Spur und im ETB. Meist ist
    // der Vorschlag ohnehin schon nach `alarmuebernahme::AUFBEWAHRUNG_TAGE` gelöscht. Seine
    // Hinweise fallen per CASCADE, Meldungen und ähnliche Vorschläge verlieren nur den Bezug.
    TabellenRegel {
        tabelle: "einsatzvorschlag",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("org_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("quelle_art", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("zugang_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("quelle_name", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("profil", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("external_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("zustand", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("beendet_durch", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("is_test", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatznummer", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("stichwort", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("meldung", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("meldebild", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ort_text", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ort_strasse", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ort_hausnummer", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ort_plz", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ort_gemeinde", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("lat", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("lon", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("alarmiert_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("meldender_name", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("meldender_telefon", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatzmittel", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("zusatz", Strategie::ZeileLoeschen, Z_EINSATZ),
            // Aus einer Veranstaltung (0482): Name, Art, Veranstalter (eine Stelle), Zeitraum.
            scrub("bezeichnung", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("veranstaltung_art", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("veranstalter", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("beginn_geplant_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("ende_geplant_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("quelle_fingerabdruck", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("hinweis_frueher", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("aehnlich_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("letzte_sequence", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("meldungen_anzahl", Strategie::ZeileLoeschen, Z_EINSATZ),
            // Rückmeldungen aus Divera, nur Zahlen (0509).
            scrub("rueckmeldungen", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("entschieden_von", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("entschieden_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("letzte_meldung_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("angelegt_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("geschlossen_at", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    // ---------- Ausgangskorb für E-Mail und Fax (LLH-2093, LLH-2095, `ausgang`) ----------
    // Schnappschuss des Versands: Betreff, Text, Adresse und Name der Stelle sind Freitext der
    // Module (Linie A, LFH-701) und werden geschwärzt; der rechtsverbindliche Wortlaut steht im
    // ETB (G_ETB). Zustand, Fehlercode und Zeiten sind Skelett.
    TabellenRegel {
        tabelle: "ausgang",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("org_id", G_FK),
            retain("einsatz_id", G_SCOPE),
            retain("client_id", G_IDEMPOTENZ),
            retain("quelle_art", G_ENUM),
            retain("quelle_id", G_POLY),
            retain("kanal", G_ENUM),
            retain("externe_stelle_id", G_FK),
            scrub("stelle_bezeichnung", Strategie::Platzhalter, Z_EINSATZ), // NOT NULL
            scrub("adresse", Strategie::Platzhalter, Z_EINSATZ),            // NOT NULL
            scrub("betreff", Strategie::Platzhalter, Z_EINSATZ),            // NOT NULL
            scrub("inhalt", Strategie::Platzhalter, Z_EINSATZ),             // NOT NULL
            retain("zustand", G_ENUM),
            retain("versuche", G_ZAEHLER),
            retain("naechster_versuch_at", G_ZEIT),
            retain("erster_versuch_at", G_ZEIT),
            retain("versuch_begonnen_at", G_ZEIT),
            retain("letzter_versuch_at", G_ZEIT),
            retain("fehler_art", G_ENUM),
            retain("fehler_status", G_ZAEHLER),
            retain("erstellt_von_id", G_FK),
            retain("erstellt_at", G_ZEIT),
            retain("uebergeben_at", G_ZEIT),
            retain("etb_eintrag_id", G_FK),
            // Fax (LLH-2095): die Session-ID von sipgate ist eine technische Kennung des
            // Anbieters ohne Inhalt; Zeiten und Merker sind Skelett.
            retain("anbieter_ref", G_ANBIETER),
            retain("zugestellt_at", G_ZEIT),
            // Lesebestätigung über den Threema-Callback (LLH-2159): eine Zeit, kein Inhalt.
            retain("gelesen_at", G_ZEIT),
            retain("naechste_abfrage_at", G_ZEIT),
            retain("ohne_pdf", G_ENUM),
            retain("anlagen_offen", G_ZAEHLER),
            // Schreibweise der Zeiten des Versands (LLH-2435): Aufzählung ohne Inhalt.
            retain("zeitdarstellung", G_ENUM),
        ],
    },
    // Gesendete Teile eines Versands (LLH-2094): Teilnummer und Event-ID des Homeservers sind
    // Kennungen, kein Inhalt; mit dem Versand weg (ON DELETE CASCADE).
    TabellenRegel {
        tabelle: "ausgang_teil",
        scoping: Scoping::UeberParent {
            fk: "versand_id",
            parent: "ausgang",
        },
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("versand_id", G_AUSGANG_TEIL),
            retain("teil", G_AUSGANG_TEIL),
            retain("event_id", G_AUSGANG_TEIL),
            retain("gesendet_at", G_ZEIT),
        ],
    },
    // ---------- Ausgangsereignisse für Fremdsysteme (LLH-1655, `maschine_ereignis`) ----------
    // Nur Kennungen, Art und Zeitpunkt (`src/AGENTS.md`, Ausgangsereignisse für Fremdsysteme);
    // der Purge-Lauf löscht nach sieben Tagen. Mit dem Einsatz gehen die Zeilen über seinen
    // Inhalt; ein schon geschriebenes Ende bleibt bis zum Purge (Trigger `einsatz_ereignis_d`).
    TabellenRegel {
        tabelle: "maschine_ereignis",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("id", G_PK),
            retain("zugang_id", G_FK_MASCHINE),
            retain("type", G_ENUM),
            retain("einsatz_id", G_SCOPE),
            retain("occurred_at", G_ZEIT),
        ],
    },
    // ---------- Fahrzeugortung aus dem Einwurf (LLH-2091, migrations/0381, ADR-0103) ----------
    // Ganze Zeile löschen: die Kopplung ist eine lokale Betriebsangabe ohne Skelettwert (die
    // Spur steht im ETB), und der Abschluss löscht sie ohnehin. `kennung` ist die Absender-
    // Kennung eines Ortungsgeräts; sie kann ein Gerät der Besatzung benennen und darf nicht
    // bleiben. Ein Platzhalter verletzte zudem `UNIQUE (zugang_id, kennung)` ab der zweiten Zeile.
    TabellenRegel {
        tabelle: "ortung_kopplung",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            scrub("einsatz_fahrzeug_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("einsatz_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("org_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("zugang_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            // Kopplung an einen Zugang des Hubs (LLH-2119, migrations/0387, ADR-0109).
            scrub("instanz_kopplung_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("fremder_zugang_id", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("zugang_name", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("kennung", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("gekoppelt_at", Strategie::ZeileLoeschen, Z_EINSATZ),
            scrub("gekoppelt_von", Strategie::ZeileLoeschen, Z_EINSATZ),
        ],
    },
    TabellenRegel {
        tabelle: "spiegel_ziel",
        scoping: Scoping::EinsatzId,
        zeilenfilter: None,
        person_bezug: None,
        spalten: &[
            retain("kopplung_org_id", G_FK),
            retain("einsatz_id", G_SCOPE),
            retain("stand", G_SPIEGEL),
            // Zahl der Empfänger am Spiegel (LLH-2586), kein Personenbezug.
            retain("aussen_links", G_SPIEGEL),
            retain("aussen_monitore", G_SPIEGEL),
        ],
    },
];

/// Ein Teil eines JSON-Dokuments, der früher fällt als seine Spalte (LFH-1069, Spec
/// `aufbewahrung`, „Datenkategorien über eine zentrale Klassifikation“). Die Spalte selbst folgt
/// der Einsatz-Frist; der Teil gehört einer Kategorie an und wird mit ihr ein leeres JSON-Array
/// (`json_replace`, legt also nie einen fehlenden Schlüssel an). Bei der Einsatz-Schwärzung
/// behandelt die Spalte ihn mit. Gepinnt in `tests::json_teil_haengt_an_einsatz_spalte` und
/// `tests::kategorie_zuordnung_ist_gepinnt`.
#[derive(Debug, Clone, Copy)]
pub struct JsonTeilRegel {
    pub tabelle: &'static str,
    pub spalte: &'static str,
    /// JSON-Pfad des Schlüssels (`$.…`), eine compile-time-Konstante.
    pub schluessel: &'static str,
    pub zuordnung: Zuordnung,
}

/// Teile eingefrorener JSON-Dokumente mit eigener Kategorie. Wer in ein solches Dokument Daten
/// einer Kategorie aufnimmt, trägt den Schlüssel hier ein; kein Guard bemerkt das Fehlen.
pub const JSON_TEILE: &[JsonTeilRegel] = &[JsonTeilRegel {
    // Ein Lage-Stand friert die Angaben der Bilder der Lagekarte ein (Dateiname, Ecken,
    // Hochladender), die mit `anhaenge` fallen (LFH-997); der Stand selbst folgt dem Einsatz.
    tabelle: "lage_snapshot",
    spalte: "daten",
    schluessel: "$.bilder",
    zuordnung: Z_ANHAENGE,
}];

/// Sucht die Klassifikation einer Spalte in der Registry (`None`, wenn nicht erfasst).
pub fn klassifikation_von(tabelle: &str, spalte: &str) -> Option<Klassifikation> {
    TABELLEN
        .iter()
        .find(|t| t.tabelle == tabelle)?
        .spalten
        .iter()
        .find(|s| s.spalte == spalte)
        .map(|s| s.klassifikation)
}

/// Baut die WHERE-Klausel (ohne führendes `WHERE`) für eine Tabellenregel; der einzige
/// Bind-Parameter ist stets die `einsatz_id`.
pub(super) fn where_klausel(regel: &TabellenRegel) -> String {
    let basis = match regel.scoping {
        Scoping::SelbstId => "id = ?".to_string(),
        Scoping::EinsatzId => "einsatz_id = ?".to_string(),
        Scoping::UeberParent { fk, parent } => {
            format!("{fk} IN (SELECT id FROM {parent} WHERE einsatz_id = ?)")
        }
    };
    match regel.zeilenfilter {
        Some(filter) => format!("{basis} AND {filter}"),
        None => basis,
    }
}

/// SET-Zuweisungen eines Spalten-Scrubs in Spaltenreihenfolge und die Zahl der Platzhalter-Binds.
/// Platzhalter-Strategien binden [`SCHWAERZUNG_PLATZHALTER`] in genau dieser Reihenfolge VOR den
/// Bind-Parametern der WHERE-Klausel. `ZeileLoeschen` ist kein Spalten-Scrub (Aufrufer fängt ab).
pub(super) fn set_zuweisungen(scrubs: &[(&'static str, Strategie)]) -> (Vec<String>, usize) {
    let mut sets: Vec<String> = Vec::with_capacity(scrubs.len());
    let mut platzhalter_binds = 0usize;
    for (spalte, strategie) in scrubs {
        match strategie {
            Strategie::NullSetzen => sets.push(format!("{spalte} = NULL")),
            Strategie::Platzhalter => {
                sets.push(format!("{spalte} = ?"));
                platzhalter_binds += 1;
            }
            Strategie::PlatzhalterWennGesetzt => {
                sets.push(format!(
                    "{spalte} = CASE WHEN {spalte} IS NULL THEN NULL ELSE ? END"
                ));
                platzhalter_binds += 1;
            }
            Strategie::PlatzhalterMitId => {
                sets.push(format!("{spalte} = ? || ' ' || id"));
                platzhalter_binds += 1;
            }
            Strategie::LeeresJsonArray => sets.push(format!("{spalte} = '[]'")),
            Strategie::LeeresJsonObjekt => sets.push(format!("{spalte} = '{{}}'")),
            Strategie::ZeileLoeschen | Strategie::ZeileEinzelnLoeschen => {
                unreachable!("ZeileLoeschen ist kein Spalten-Scrub")
            }
        }
    }
    (sets, platzhalter_binds)
}

/// Tabellen, deren Zeilen einer Person einen Behandlungsbezug geben (design.md D3), jeweils
/// über `person_id`. Dazu kommen an `einsatz_person` selbst der Zustand, die PAT-Nummer und eine
/// Kontamination „ja“ (LLH-1326, Change `y18v58dt-pat-kern`, design.md D4) sowie ein Verbleib mit
/// Einsatznummer der Leitstelle (LLH-1568). Ohne `storniert_at`-Filter: auch
/// eine stornierte Sichtung war eine medizinische Einschätzung. Gepinnt in
/// `tests::behandlungsbezug_kennt_jede_personentabelle`.
pub const BEHANDLUNGSBEZUG_TABELLEN: &[&str] = &[
    "person_sichtung",
    "person_verlaufsnotiz",
    "person_uhs_belegung",
    // LLH-1325: ein Transportstand, auch ein aufgehobener (design.md D4).
    "person_transport",
    // LLH-1566: ein Anlass der Hilfeleistung, auch ein aufgehobener.
    "person_anlass",
    // LLH-1324: eine Maßnahme, auch eine aufgehobene.
    "person_massnahme",
    // LLH-1113: eine Verletzung, auch eine aufgehobene.
    "person_verletzung",
];

/// `SELECT` der Personen-IDs mit Behandlungsbezug (ohne Einsatz-Eingrenzung; der Aufrufer grenzt
/// über die Tabellenregel ein).
fn behandlungsbezug_sql() -> String {
    let mut teile = vec![
        "p.zustand IS NOT NULL".to_string(),
        "p.pat_nummer IS NOT NULL".to_string(),
        "p.kontamination = 1".to_string(),
        // LLH-1568: die Einsatznummer der Leitstelle gehört zur Behandlung (Übergabe an den
        // Rettungsdienst); ein Verbleib ohne sie bleibt Personenstamm.
        "EXISTS (SELECT 1 FROM person_verbleib x WHERE x.person_id = p.id \
            AND x.leitstelle_einsatznummer IS NOT NULL)"
            .to_string(),
    ];
    for t in BEHANDLUNGSBEZUG_TABELLEN {
        teile.push(format!(
            "EXISTS (SELECT 1 FROM {t} x WHERE x.person_id = p.id)"
        ));
    }
    format!(
        "SELECT p.id FROM einsatz_person p WHERE {}",
        teile.join(" OR ")
    )
}

/// Was ein Scrub-Lauf erfasst (LFH-749, design.md D2/D3).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Umfang {
    /// Alle Scrub-Spalten, gleich welcher Zuordnung: die Einsatz-Schwärzung.
    Alles,
    /// Nur die Spalten dieser Datenkategorie.
    Kategorie(Datenkategorie),
    /// Der Personenstamm; mit `nur_ohne_behandlungsbezug` nur der Personen ohne
    /// Behandlungsbezug (die Personenauskunft ist geschwärzt, die Behandlung nicht).
    Personenstamm { nur_ohne_behandlungsbezug: bool },
}

impl Umfang {
    fn erfasst(self, zuordnung: Zuordnung) -> bool {
        match self {
            Umfang::Alles => true,
            Umfang::Kategorie(k) => zuordnung == Zuordnung::Kategorie(k),
            Umfang::Personenstamm { .. } => zuordnung == Zuordnung::Personenstamm,
        }
    }
}

/// Treibt den PII-Scrub data-driven aus [`TABELLEN`]: je Tabelle mit `Scrub`-Spalten im
/// [`Umfang`] genau ein `UPDATE` (bzw. `DELETE` bei `ZeileLoeschen`), auf der
/// Transaktions-Verbindung des Aufrufers, damit der Scrub atomar bleibt. `AssertSqlSafe` ist
/// sicher, weil alle Namen compile-time-Konstanten sind; Platzhalter und `einsatz_id` werden
/// gebunden.
pub async fn scrubbe_aus_registry(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    umfang: Umfang,
) -> Result<(), sqlx::Error> {
    for regel in TABELLEN {
        let scrubs: Vec<(&'static str, Strategie)> = regel
            .spalten
            .iter()
            .filter_map(|s| match s.klassifikation {
                Klassifikation::Scrub(strategie, zuordnung) if umfang.erfasst(zuordnung) => {
                    Some((s.spalte, strategie))
                }
                Klassifikation::Scrub(..) | Klassifikation::Retain(_) => None,
            })
            .collect();
        if scrubs.is_empty() {
            continue;
        }

        let mut where_teil = where_klausel(regel);
        if let Umfang::Personenstamm {
            nur_ohne_behandlungsbezug: true,
        } = umfang
        {
            // Der Guard `kategorie_zuordnung_ist_gepinnt` sichert, dass jede Personenstamm-Tabelle
            // ihren Personenbezug nennt; fehlt er doch, schwärzte ein Lauf ohne Filter zu viel.
            let Some(bezug) = regel.person_bezug else {
                return Err(sqlx::Error::Protocol(format!(
                    "Personenstamm-Tabelle {} ohne person_bezug",
                    regel.tabelle
                )));
            };
            where_teil = format!(
                "{where_teil} AND {bezug} NOT IN ({})",
                behandlungsbezug_sql()
            );
        }

        // Einzeln im Nachlauf (LFH-905, LFH-997): hier nur jede Verknüpfung eines Anhangs, die
        // Zeile bleibt für `schwaerzung_nachlauf::entferne_vorgesehene` stehen. Bilder der
        // Lagekarte haben keine Verknüpfung.
        if scrubs
            .iter()
            .any(|(_, s)| *s == Strategie::ZeileEinzelnLoeschen)
        {
            debug_assert!(
                (super::schwaerzung_nachlauf::EINZELN_GELOESCHT.contains(&regel.tabelle)
                    || super::schwaerzung_nachlauf::ist_mit_geloescht(regel.tabelle))
                    && scrubs
                        .iter()
                        .all(|(_, s)| *s == Strategie::ZeileEinzelnLoeschen),
                "ZeileEinzelnLoeschen gilt nur für EINZELN_GELOESCHT und dort für ALLE Scrub-Spalten"
            );
            if regel.tabelle != "anhang" {
                continue;
            }
            let linker = std::iter::once(crate::anhang::repo::CHAT_LINKER)
                .chain(crate::anhang::repo::MODUL_LINKER.iter().map(|l| l.tabelle));
            for tabelle in linker {
                let sql = format!(
                    "DELETE FROM {tabelle} WHERE anhang_id IN \
                     (SELECT id FROM {} WHERE {where_teil})",
                    regel.tabelle
                );
                sqlx::query(sqlx::AssertSqlSafe(sql))
                    .bind(einsatz_id)
                    .execute(&mut *conn)
                    .await?;
            }
            continue;
        }

        // ZeileLoeschen muss für alle Scrub-Spalten der Tabelle gelten, sonst mischte die Registry
        // Zeilenlöschung mit Spalten-Scrub.
        if scrubs.iter().any(|(_, s)| *s == Strategie::ZeileLoeschen) {
            debug_assert!(
                scrubs.iter().all(|(_, s)| *s == Strategie::ZeileLoeschen),
                "ZeileLoeschen muss für ALLE Scrub-Spalten von {} gelten",
                regel.tabelle
            );
            let sql = format!("DELETE FROM {} WHERE {where_teil}", regel.tabelle);
            sqlx::query(sqlx::AssertSqlSafe(sql))
                .bind(einsatz_id)
                .execute(&mut *conn)
                .await?;
            continue;
        }

        let (sets, platzhalter_binds) = set_zuweisungen(&scrubs);
        let sql = format!(
            "UPDATE {} SET {} WHERE {where_teil}",
            regel.tabelle,
            sets.join(", ")
        );
        let mut query = sqlx::query(sqlx::AssertSqlSafe(sql));
        for _ in 0..platzhalter_binds {
            query = query.bind(SCHWAERZUNG_PLATZHALTER);
        }
        query.bind(einsatz_id).execute(&mut *conn).await?;
    }

    // JSON-Teile (LFH-1069): nur wenn der Lauf den Teil erfasst, die Spalte aber nicht — sonst
    // behandelt die Spalte (bei `lage_snapshot` die gelöschte Zeile) ihn schon. Zeilen, deren
    // Teil schon leer ist, bleiben unberührt.
    for teil in JSON_TEILE {
        let spalte_erfasst = klassifikation_von(teil.tabelle, teil.spalte).is_some_and(
            |k| matches!(k, Klassifikation::Scrub(_, zuordnung) if umfang.erfasst(zuordnung)),
        );
        if !umfang.erfasst(teil.zuordnung) || spalte_erfasst {
            continue;
        }
        let Some(regel) = TABELLEN.iter().find(|r| r.tabelle == teil.tabelle) else {
            return Err(sqlx::Error::Protocol(format!(
                "JSON-Teil an unbekannter Tabelle {}",
                teil.tabelle
            )));
        };
        let (tabelle, spalte, schluessel) = (teil.tabelle, teil.spalte, teil.schluessel);
        let sql = format!(
            "UPDATE {tabelle} SET {spalte} = json_replace({spalte}, '{schluessel}', json('[]')) \
             WHERE {} AND json_array_length({spalte}, '{schluessel}') > 0",
            where_klausel(regel)
        );
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .bind(einsatz_id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::{Row, SqlitePool};
    use std::collections::BTreeSet;

    /// Tabellen, die weder Nutz- noch Metadaten der Schwärzung sind (FTS-Schatten,
    /// sqlite-intern, Migrations-Ledger).
    fn ist_relevante_tabelle(name: &str) -> bool {
        !(name.starts_with("sqlite_") || name.contains("_fts") || name == "_sqlx_migrations")
    }

    async fn alle_tabellen(pool: &SqlitePool) -> Vec<String> {
        sqlx::query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
            .fetch_all(pool)
            .await
            .unwrap()
            .iter()
            .map(|r| r.get::<String, _>("name"))
            .filter(|n| ist_relevante_tabelle(n))
            .collect()
    }

    async fn spalten_von(pool: &SqlitePool, tabelle: &str) -> Vec<String> {
        // Tabellenname stammt aus sqlite_master (vertrauenswürdig, kein User-Input).
        let sql = format!("PRAGMA table_info('{tabelle}')");
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .fetch_all(pool)
            .await
            .unwrap()
            .iter()
            .map(|r| r.get::<String, _>("name"))
            .collect()
    }

    /// Ausgehende FKs einer Tabelle als `(referenzierte_tabelle, on_delete)`.
    async fn fks_von(pool: &SqlitePool, tabelle: &str) -> Vec<(String, String)> {
        fk_kanten_von(pool, tabelle)
            .await
            .into_iter()
            .map(|(_, parent, on_delete)| (parent, on_delete))
            .collect()
    }

    /// Entdeckt die einsatz-scoped Tabellenmenge S dynamisch: `{einsatz}` ∪ `{Tabellen mit
    /// einsatz_id}` ∪ transitive Hülle über `ON DELETE CASCADE`-FKs ab S. Der Stammdaten-Teilbaum
    /// bleibt außen vor.
    ///
    /// Die Hülle folgt nur `CASCADE`; dass sie damit nichts verliert, erzwingt GUARD 5
    /// (`guard5_keine_fk_kante_von_aussen_nach_s`).
    async fn entdecke_einsatz_scoped(pool: &SqlitePool) -> BTreeSet<String> {
        let alle = alle_tabellen(pool).await;
        let mut s: BTreeSet<String> = BTreeSet::new();
        s.insert("einsatz".to_string());
        for t in &alle {
            if spalten_von(pool, t).await.iter().any(|c| c == "einsatz_id") {
                s.insert(t.clone());
            }
        }
        loop {
            let mut neu = false;
            for t in &alle {
                if s.contains(t) {
                    continue;
                }
                let fks = fks_von(pool, t).await;
                if fks
                    .iter()
                    .any(|(parent, on_del)| on_del == "CASCADE" && s.contains(parent))
                {
                    s.insert(t.clone());
                    neu = true;
                }
            }
            if !neu {
                break;
            }
        }
        s
    }

    /// GUARD 1: jede Spalte jeder einsatz-scoped Tabelle MUSS klassifiziert sein.
    #[tokio::test]
    async fn jede_einsatz_scoped_spalte_ist_klassifiziert() {
        let pool = crate::db::test_pool().await;
        let s = entdecke_einsatz_scoped(&pool).await;
        let mut fehlend: Vec<(String, String)> = Vec::new();
        for t in &s {
            for c in spalten_von(&pool, t).await {
                if klassifikation_von(t, &c).is_none() {
                    fehlend.push((t.clone(), c));
                }
            }
        }
        assert!(
            fehlend.is_empty(),
            "Unklassifizierte einsatz-scoped Spalten ({}) — jede muss Scrub|Retain sein:\n{}",
            fehlend.len(),
            fehlend
                .iter()
                .map(|(t, c)| format!("  {t}.{c}"))
                .collect::<Vec<_>>()
                .join("\n"),
        );
    }

    /// GUARD 2: kein Registry-Eintrag zeigt auf eine Spalte/Tabelle, die es nicht gibt (sonst
    /// würfe der Scrub NO-SUCH-COLUMN).
    #[tokio::test]
    async fn keine_toten_registry_eintraege() {
        let pool = crate::db::test_pool().await;
        let vorhandene: std::collections::HashMap<&str, BTreeSet<String>> = {
            let mut m = std::collections::HashMap::new();
            for regel in TABELLEN {
                let cols: BTreeSet<String> = spalten_von(&pool, regel.tabelle)
                    .await
                    .into_iter()
                    .collect();
                m.insert(regel.tabelle, cols);
            }
            m
        };
        let mut tot: Vec<String> = Vec::new();
        for regel in TABELLEN {
            let cols = &vorhandene[regel.tabelle];
            if cols.is_empty() {
                tot.push(format!("{} (Tabelle fehlt)", regel.tabelle));
                continue;
            }
            for s in regel.spalten {
                if !cols.contains(s.spalte) {
                    tot.push(format!("{}.{}", regel.tabelle, s.spalte));
                }
            }
        }
        assert!(
            tot.is_empty(),
            "Tote Registry-Einträge:\n  {}",
            tot.join("\n  ")
        );
    }

    /// GUARD 3: die entdeckte Tabellenmenge == Registry-Tabellenmenge (keine Tabelle
    /// nur im einen oder anderen).
    #[tokio::test]
    async fn entdeckte_tabellen_gleich_registry_tabellen() {
        let pool = crate::db::test_pool().await;
        let entdeckt = entdecke_einsatz_scoped(&pool).await;
        let registriert: BTreeSet<String> =
            TABELLEN.iter().map(|t| t.tabelle.to_string()).collect();

        let nur_entdeckt: Vec<&String> = entdeckt.difference(&registriert).collect();
        let nur_registriert: Vec<&String> = registriert.difference(&entdeckt).collect();
        assert!(
            nur_entdeckt.is_empty() && nur_registriert.is_empty(),
            "Tabellenmengen weichen ab.\n  nur entdeckt (fehlen in Registry): {nur_entdeckt:?}\n  \
             nur registriert (nicht mehr einsatz-scoped): {nur_registriert:?}",
        );
    }

    /// GUARD 4: der Stammdaten-/Katalog-Teilbaum darf nie in S landen (sonst irreversibler
    /// Falsch-Scrub).
    #[tokio::test]
    async fn stammdaten_teilbaum_nie_einsatz_scoped() {
        let pool = crate::db::test_pool().await;
        let s = entdecke_einsatz_scoped(&pool).await;
        // Stammdaten/Kataloge ohne CASCADE-FK auf einsatz — dürfen nicht mit-gescrubbt werden.
        for verboten in [
            "benutzer",
            "organisation",
            "personal",
            "fahrzeug",
            "material",
            "einheit_typ",
            // Einheiten-Vorlagen (LLH-1042): Org-Stammdaten; ein künftiger Verweis aus dem
            // Einsatz (Herkunft einer gebildeten Einheit) bleibt NO ACTION und zieht sie nie mit.
            "einheit_vorlage",
            "einheit_vorlage_fahrzeug",
            "einheit_vorlage_personal",
            "einheit_vorlage_material",
            // Verpflegungsplan (LLH-1058): Org-Stammdatum; ein angelegtes Zeitfenster kennt seine
            // Vorlage nicht. Ein künftiger Verweis aus dem Einsatz zöge sie sonst in die Hülle.
            "verpflegung_vorlage",
            // Schichtmodelle (LLH-1122): Org-Stammdatum; der Einsatz hält eine Kopie ohne
            // Verweis. Ein künftiger Verweis aus dem Einsatz zöge sie sonst in die Hülle.
            "schichtmodell",
            // Einsatz-Vorlagen (LLH-1375): Org-Stammdatum; der Einsatz merkt sich die Vorlage
            // nicht, ihre Wirkung sind eigene Zeilen in `einsatz_modul_override`.
            "einsatz_vorlage",
            "einsatz_vorlage_modul_aus",
            // Richtwerte des Unterkunftsrechners je Organisation (LLH-1520): Org-Stammdatum.
            "org_unterkunft_richtwert",
            // Eigene Einsatzrollen (LLH-2282): Org-Stammdatum; die Mitgliedschaft hält einen Abzug
            // ohne Fremdschlüssel. Ein künftiger Verweis aus dem Einsatz zöge sie sonst mit.
            "einsatzrolle",
            "qualifikation",
            // Eigene Zeichenbegriffe (LLH-2579): Org-Stammdatum; ein gesetztes Zeichen speichert
            // sein Zeichen selbst und kennt den Begriff nicht.
            "zeichen_begriff",
            // Drehbücher des Trainingsmodus (LLH-2716): Org-Stammdatum; die Übung hält eine
            // Abschrift und verweist nicht darauf.
            "uebung_drehbuch",
            "karte_registry",
            // Logo der Organisation: hängt an der Org, nicht am Einsatz. Ein späterer FK Richtung
            // Einsatz
            // zöge es still in die Schwärzung — dieser Eintrag macht das rot.
            "org_logo",
        ] {
            assert!(
                !s.contains(verboten),
                "Stammdaten-Tabelle {verboten:?} wurde als einsatz-scoped entdeckt — \
                 die CASCADE-Hülle würde sie irreversibel schwärzen!"
            );
        }
    }

    // ---------- GUARD 5: FK-Kanten von außerhalb S nach S ----------

    /// Begründete Ausnahmen zu GUARD 5, `(tabelle, spalte, grund)`: FK-Kanten aus Tabellen
    /// AUSSERHALB von S nach S, deren Zeilen nicht einsatz-eigen sind und deshalb nicht geschwärzt
    /// werden. Je KANTE, nicht je Tabelle; der Grund ist Pflicht.
    ///
    /// GUARD 5 sieht keine Verweise ohne deklarierten FK (polymorphe `objekt_typ`/`objekt_id`) und
    /// keine `_fts`-Tabellen. Ein Eintrag ohne Querkante gilt selbst als Verstoß
    /// (`guard5_allowlist_hat_keine_toten_eintraege`).
    const FREMDKANTEN_ALLOWLIST: &[(&str, &str, &str)] = &[
        (
            "ios_push_anmeldung",
            "session_token_hash",
            "Die Anmeldung hängt an Konto und Gerät, nicht am Einsatz; der Sitzungsbezug ist nur \
             der Weg zum Abmelden und fällt mit der Sitzung auf NULL (ON DELETE SET NULL). Ein \
             Gerätekonto bekommt nie eine Anmeldung, im Einsatz-Scope liegt keine Zeile.",
        ),
        (
            "android_push_anmeldung",
            "session_token_hash",
            "Wie ios_push_anmeldung (LLH-2633): Anmeldung je Konto und Gerät, nicht am Einsatz; \
             der Sitzungsbezug ist nur der Weg zum Abmelden und fällt mit der Sitzung auf NULL.",
        ),
        (
            "alarmmeldung",
            "vorschlag_id",
            "Die rohe Meldung gehört zur Einwurf-Ablage der Org mit eigener Frist, nicht zum \
             Einsatz; der Vorschlagsbezug ist nur ihr Verlauf und fällt mit dem Vorschlag auf \
             NULL (ON DELETE SET NULL). Annahme und Verknüpfung leeren ihre Rohdaten sofort \
             (`alarmuebernahme::repo::schliessen_tx`, LLH-1192).",
        ),
    ];

    /// Eine FK-Kante aus einer Tabelle außerhalb von S auf eine Tabelle in S.
    #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
    struct FremdKante {
        tabelle: String,
        spalte: String,
        parent: String,
        on_delete: String,
    }

    /// Befund für GUARD 5: jede FK-Kante aus einer Tabelle außerhalb von `s` auf eine Tabelle in
    /// `s`, unabhängig von `on_delete`, abzüglich der Allowlist.
    async fn fremde_fk_auf_scoped(
        pool: &SqlitePool,
        s: &BTreeSet<String>,
        allowlist: &[(&str, &str, &str)],
    ) -> Vec<FremdKante> {
        let mut befund: Vec<FremdKante> = Vec::new();
        for t in alle_tabellen(pool).await {
            if s.contains(&t) {
                continue;
            }
            for (spalte, parent, on_delete) in fk_kanten_von(pool, &t).await {
                let begruendet = allowlist
                    .iter()
                    .any(|(tabelle, sp, _)| *tabelle == t && *sp == spalte);
                if s.contains(&parent) && !begruendet {
                    befund.push(FremdKante {
                        tabelle: t.clone(),
                        spalte,
                        parent,
                        on_delete,
                    });
                }
            }
        }
        befund.sort();
        befund
    }

    /// Ausgehende FKs einer Tabelle als `(spalte, referenzierte_tabelle, on_delete)`.
    /// SQLite meldet eine fehlende ON-DELETE-Angabe als `"NO ACTION"`.
    async fn fk_kanten_von(pool: &SqlitePool, tabelle: &str) -> Vec<(String, String, String)> {
        let sql = format!("PRAGMA foreign_key_list('{tabelle}')");
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .fetch_all(pool)
            .await
            .unwrap()
            .iter()
            .map(|r| {
                (
                    r.get::<String, _>("from"),
                    r.get::<String, _>("table"),
                    r.get::<String, _>("on_delete"),
                )
            })
            .collect()
    }

    /// Allowlist-Einträge ohne Querkante im UNGEFILTERTEN Befund (tot) — gegen den gefilterten sähe
    /// jeder wirksame Eintrag tot aus.
    fn tote_allowlist_eintraege<'a>(
        ungefiltert: &[FremdKante],
        allowlist: &[(&'a str, &'a str, &'a str)],
    ) -> Vec<(&'a str, &'a str)> {
        allowlist
            .iter()
            .filter(|(tabelle, spalte, _)| {
                !ungefiltert
                    .iter()
                    .any(|k| k.tabelle == *tabelle && k.spalte == *spalte)
            })
            .map(|(tabelle, spalte, _)| (*tabelle, *spalte))
            .collect()
    }

    /// GUARD 5: eine neue Tabelle ohne `einsatz_id`, die per `SET NULL` oder ohne ON-DELETE auf S
    /// zeigt, fiele aus S heraus, und ihre PII überlebte die Schwärzung. Deshalb muss jede
    /// FK-Kante nach S aus S kommen oder begründet auf der Allowlist stehen.
    #[tokio::test]
    async fn guard5_keine_fk_kante_von_aussen_nach_s() {
        let pool = crate::db::test_pool().await;
        let s = entdecke_einsatz_scoped(&pool).await;
        let befund = fremde_fk_auf_scoped(&pool, &s, FREMDKANTEN_ALLOWLIST).await;
        assert!(
            befund.is_empty(),
            "FK-Kanten von außerhalb der einsatz-scoped Menge S nach S ({}). Die Zeilen \
             dieser Tabellen hängen an einem Einsatz, liegen aber nicht in S und würden \
             NICHT geschwärzt. Sind die Zeilen einsatz-eigen: (1) eine einsatz_id-Spalte \
             ergänzen oder (2) den FK auf ON DELETE CASCADE umstellen (dann entdeckt die \
             Hülle die Tabelle, GUARD 1/3 verlangen die Klassifikation). Sind sie es NICHT \
             (Stammdaten): (3) die Kante mit Begründung auf FREMDKANTEN_ALLOWLIST setzen — \
             (1)/(2) zögen Stammdaten in die unumkehrbare Schwärzung:\n{}",
            befund.len(),
            befund
                .iter()
                .map(|k| format!(
                    "  {}.{} → {} (ON DELETE {})",
                    k.tabelle, k.spalte, k.parent, k.on_delete
                ))
                .collect::<Vec<_>>()
                .join("\n"),
        );
    }

    /// Wächter zu GUARD 5: kein toter Allowlist-Eintrag.
    #[tokio::test]
    async fn guard5_allowlist_hat_keine_toten_eintraege() {
        let pool = crate::db::test_pool().await;
        let s = entdecke_einsatz_scoped(&pool).await;
        let ungefiltert = fremde_fk_auf_scoped(&pool, &s, &[]).await;
        let tot = tote_allowlist_eintraege(&ungefiltert, FREMDKANTEN_ALLOWLIST);
        for (tabelle, spalte, grund) in FREMDKANTEN_ALLOWLIST {
            assert!(
                !grund.trim().is_empty(),
                "FREMDKANTEN_ALLOWLIST-Eintrag {tabelle}.{spalte} ohne Begründung"
            );
        }
        assert!(
            tot.is_empty(),
            "Tote FREMDKANTEN_ALLOWLIST-Einträge (keine FK-Kante mehr nach S) — streichen: \
             {tot:?}"
        );
    }

    /// Beschränkt einen Befund auf die Sondentabellen, damit die synthetischen Tests auch mit einer
    /// künftigen begründeten Querkante grün bleiben.
    fn nur_sonden(befund: Vec<FremdKante>) -> Vec<FremdKante> {
        befund
            .into_iter()
            .filter(|k| k.tabelle.starts_with("lfh291_sonde_"))
            .collect()
    }

    /// Legt im (je Test eigenen) Pool vier Sondentabellen an: zwei Lecks, die GUARD 5
    /// melden muss, und zwei Kontrollen, die er NICHT melden darf.
    async fn lege_fremdkanten_sonden_an(pool: &SqlitePool) {
        for ddl in [
            // (a) SET NULL auf einen einsatz-scoped Parent OHNE einsatz_id (uhs_platz liegt
            //     nur über den CASCADE-FK auf uhs in S).
            "CREATE TABLE lfh291_sonde_set_null (
                 id INTEGER PRIMARY KEY,
                 platz_id INTEGER REFERENCES uhs_platz(id) ON DELETE SET NULL,
                 freitext TEXT
             )",
            // (b) FK ohne ON-DELETE-Angabe (NO ACTION) auf einsatz_person.
            "CREATE TABLE lfh291_sonde_no_action (
                 id INTEGER PRIMARY KEY,
                 person_id INTEGER REFERENCES einsatz_person(id),
                 freitext TEXT
             )",
            // Kontrolle 1: FK auf eine Tabelle AUSSERHALB von S — keine Querkante.
            "CREATE TABLE lfh291_sonde_extern (
                 id INTEGER PRIMARY KEY,
                 benutzer_id INTEGER REFERENCES benutzer(id) ON DELETE SET NULL
             )",
            // Kontrolle 2: CASCADE-FK nach S — die Hülle nimmt die Tabelle in S auf.
            "CREATE TABLE lfh291_sonde_cascade (
                 id INTEGER PRIMARY KEY,
                 person_id INTEGER NOT NULL REFERENCES einsatz_person(id) ON DELETE CASCADE
             )",
        ] {
            sqlx::query(ddl).execute(pool).await.unwrap();
        }
    }

    /// SET NULL auf einen Parent ohne einsatz_id und ein FK ohne ON-DELETE werden gemeldet; FKs
    /// nach außen und CASCADE-Kinder nicht.
    #[tokio::test]
    async fn guard5_meldet_set_null_und_no_action_kanten_synthetisch() {
        let pool = crate::db::test_pool().await;
        lege_fremdkanten_sonden_an(&pool).await;
        let s = entdecke_einsatz_scoped(&pool).await;
        assert!(s.contains("uhs_platz") && s.contains("einsatz_person"));
        assert!(!s.contains("lfh291_sonde_set_null"));
        assert!(!s.contains("lfh291_sonde_no_action"));
        assert!(!s.contains("lfh291_sonde_extern"));
        assert!(
            s.contains("lfh291_sonde_cascade"),
            "Kontrolle: das CASCADE-Kind gehört zu S"
        );

        let befund = nur_sonden(fremde_fk_auf_scoped(&pool, &s, &[]).await);
        let erwartet = vec![
            FremdKante {
                tabelle: "lfh291_sonde_no_action".into(),
                spalte: "person_id".into(),
                parent: "einsatz_person".into(),
                on_delete: "NO ACTION".into(),
            },
            FremdKante {
                tabelle: "lfh291_sonde_set_null".into(),
                spalte: "platz_id".into(),
                parent: "uhs_platz".into(),
                on_delete: "SET NULL".into(),
            },
        ];
        assert_eq!(befund, erwartet, "genau die zwei Lecks, keine Kontrolle");
    }

    /// Die Allowlist filtert je KANTE: eine zweite Kante derselben Tabelle bleibt sichtbar. Ein
    /// Eintrag ohne passende Querkante ist tot.
    #[tokio::test]
    async fn guard5_allowlist_filtert_je_kante_und_toter_eintrag_wird_gemeldet_synthetisch() {
        let pool = crate::db::test_pool().await;
        lege_fremdkanten_sonden_an(&pool).await;
        // Zwei Kanten nach S an EINER Tabelle: nur die erste ist begründet.
        sqlx::query(
            "CREATE TABLE lfh291_sonde_zwei_kanten (
                 id INTEGER PRIMARY KEY,
                 platz_id INTEGER REFERENCES uhs_platz(id) ON DELETE SET NULL,
                 person_id INTEGER REFERENCES einsatz_person(id) ON DELETE SET NULL,
                 freitext TEXT
             )",
        )
        .execute(&pool)
        .await
        .unwrap();
        let s = entdecke_einsatz_scoped(&pool).await;
        let allowlist: &[(&str, &str, &str)] = &[
            (
                "lfh291_sonde_set_null",
                "platz_id",
                "Sonde: begründete Ausnahme",
            ),
            (
                "lfh291_sonde_zwei_kanten",
                "platz_id",
                "Sonde: nur diese Kante",
            ),
            (
                "lfh291_sonde_extern",
                "benutzer_id",
                "Sonde: hat keine Kante nach S",
            ),
            (
                "lfh291_sonde_no_action",
                "gibt_es_nicht",
                "Sonde: falsche Spalte",
            ),
        ];

        let gefiltert = nur_sonden(fremde_fk_auf_scoped(&pool, &s, allowlist).await);
        let kanten: Vec<(&str, &str)> = gefiltert
            .iter()
            .map(|k| (k.tabelle.as_str(), k.spalte.as_str()))
            .collect();
        assert_eq!(
            kanten,
            vec![
                ("lfh291_sonde_no_action", "person_id"),
                ("lfh291_sonde_zwei_kanten", "person_id"),
            ],
            "die unbegründete zweite Kante derselben Tabelle bleibt gemeldet"
        );

        let ungefiltert = fremde_fk_auf_scoped(&pool, &s, &[]).await;
        assert_eq!(
            tote_allowlist_eintraege(&ungefiltert, allowlist),
            vec![
                ("lfh291_sonde_extern", "benutzer_id"),
                ("lfh291_sonde_no_action", "gibt_es_nicht"),
            ],
            "Einträge mit passender Querkante leben, die übrigen sind tot"
        );
    }

    /// Pinnt die Zuordnung aus design.md D1 (LFH-749): Jede Spalte mit eigener Kategorie oder im
    /// Personenstamm steht hier namentlich, damit eine stille Umhängung — etwa eines
    /// Gesundheitsdatums auf die Einsatz-Frist — rot wird. Dazu: Personenstamm-Tabellen nennen
    /// ihren Personenbezug, und `ZeileLoeschen`-Tabellen gehören geschlossen einer Zuordnung an.
    #[test]
    fn kategorie_zuordnung_ist_gepinnt() {
        use std::collections::BTreeMap;
        let mut ist: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for regel in TABELLEN {
            let mut zuordnungen = BTreeSet::new();
            let mut hat_stamm = false;
            let mut hat_loeschen = false;
            for s in regel.spalten {
                let Klassifikation::Scrub(strategie, zuordnung) = s.klassifikation else {
                    continue;
                };
                hat_loeschen |= matches!(
                    strategie,
                    Strategie::ZeileLoeschen | Strategie::ZeileEinzelnLoeschen
                );
                zuordnungen.insert(format!("{zuordnung:?}"));
                let schluessel = match zuordnung {
                    Zuordnung::Einsatz => continue,
                    Zuordnung::Personenstamm => {
                        hat_stamm = true;
                        "personenstamm".to_string()
                    }
                    Zuordnung::Kategorie(k) => k.as_str().to_string(),
                };
                ist.entry(schluessel)
                    .or_default()
                    .insert(format!("{}.{}", regel.tabelle, s.spalte));
            }
            assert_eq!(
                regel.person_bezug.is_some(),
                hat_stamm,
                "{}: person_bezug genau dann, wenn die Tabelle Personenstamm-Spalten trägt",
                regel.tabelle
            );
            if hat_loeschen {
                assert_eq!(
                    zuordnungen.len(),
                    1,
                    "{}: ZeileLoeschen-Tabelle mit gemischter Zuordnung {zuordnungen:?}",
                    regel.tabelle
                );
            }
        }

        for teil in JSON_TEILE {
            if let Zuordnung::Kategorie(k) = teil.zuordnung {
                ist.entry(k.as_str().to_string())
                    .or_default()
                    .insert(format!(
                        "{}.{}{}",
                        teil.tabelle, teil.spalte, teil.schluessel
                    ));
            }
        }

        let menge = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<BTreeSet<_>>();
        let spalten_von = |tabelle: &str| {
            TABELLEN
                .iter()
                .find(|t| t.tabelle == tabelle)
                .unwrap()
                .spalten
                .iter()
                .map(|s| format!("{tabelle}.{}", s.spalte))
                .collect::<Vec<_>>()
        };
        let mut anhaenge = BTreeSet::new();
        for t in [
            "anhang",
            "einsatz_dokument",
            "dokument_eingang",
            "einsatz_schaden_anhang",
            "einsatz_tier_anhang",
            "uhs_anhang",
            "einsatz_person_anhang",
            "lagebericht_anlage",
            "befehl_anlage",
            "karte_hintergrundbild",
            "karte_hintergrundbild_daten",
            // Eingefrorene Fremdebenen-Inhalte der Stände (LLH-2130).
            "karte_fremdebene_stand",
        ] {
            anhaenge.extend(spalten_von(t));
        }
        anhaenge.insert("lage_snapshot.daten$.bilder".to_string());
        let soll: BTreeMap<String, BTreeSet<String>> = [
            (
                "behandlung".to_string(),
                menge(&[
                    "einsatz_person.anlass",
                    "einsatz_person.pat_nummer",
                    "einsatz_person.transport_fachrichtung",
                    "einsatz_person.transport_pzc_dringlichkeit",
                    "einsatz_person.transport_pzc_dringlichkeit_aus_sk",
                    "einsatz_person.transport_pzc_indikation",
                    "einsatz_person.unvertraeglichkeiten",
                    "einsatz_person.zustand",
                    "person_anlass.anlass",
                    "person_sichtung.blutung_gestoppt",
                    "person_sichtung.grund",
                    "person_sichtung.notiz",
                    "person_transport.fachrichtung",
                    "person_transport.pzc_dringlichkeit",
                    "person_transport.pzc_dringlichkeit_aus_sk",
                    "person_transport.pzc_indikation",
                    "person_uhs_belegung.notiz",
                    "person_verbleib.leitstelle_einsatznummer",
                    "person_verlaufsnotiz.text",
                    "person_verletzung.notiz",
                    "person_verletzung.x",
                    "person_verletzung.y",
                ]),
            ),
            (
                "personenauskunft".to_string(),
                menge(&[
                    "einsatz_person.herkunft_adresse",
                    "einsatz_person.melder_kontakt",
                ]),
            ),
            ("anhaenge".to_string(), anhaenge),
            (
                "personenstamm".to_string(),
                menge(&[
                    "einsatz_person.aktueller_verbleib",
                    "einsatz_person.aktuelles_verbleib_ziel",
                    "einsatz_person.alter_geschaetzt",
                    "einsatz_person.antreff_lat",
                    "einsatz_person.antreff_lon",
                    "einsatz_person.antreff_ort",
                    "einsatz_person.geburtsdatum",
                    "einsatz_person.geschlecht",
                    "einsatz_person.name",
                    "einsatz_person.notiz",
                    "einsatz_person.transport_zielklinik",
                    "einsatz_person.vorname",
                    "person_transport.zielklinik",
                    "person_verbleib.notiz",
                    "person_verbleib.transportmittel",
                    "person_verbleib.ziel",
                ]),
            ),
        ]
        .into_iter()
        .collect();
        assert_eq!(ist, soll, "Zuordnung weicht von design.md D1 ab");
    }

    /// LFH-1069, Spec `aufbewahrung`, „JSON-Teil an einer falschen Spalte“: ein Teil hängt an
    /// einer Scrub-Spalte der Einsatz-Frist und gehört selbst einer Kategorie an — nur dann
    /// fällt er früher als seine Spalte. Sein Schlüssel ist ein einfacher Pfad `$.name` (er
    /// steht unmaskiert im SQL).
    #[test]
    fn json_teil_haengt_an_einsatz_spalte() {
        for teil in JSON_TEILE {
            let ort = format!("{}.{}{}", teil.tabelle, teil.spalte, teil.schluessel);
            assert!(
                matches!(
                    klassifikation_von(teil.tabelle, teil.spalte),
                    Some(Klassifikation::Scrub(_, Zuordnung::Einsatz))
                ),
                "{ort}: Spalte ist keine Scrub-Spalte der Einsatz-Frist"
            );
            assert!(
                matches!(teil.zuordnung, Zuordnung::Kategorie(_)),
                "{ort}: JSON-Teil gehört keiner Kategorie an"
            );
            let name = teil.schluessel.strip_prefix("$.").unwrap_or("");
            assert!(
                !name.is_empty() && name.chars().all(|c| c.is_ascii_lowercase() || c == '_'),
                "{ort}: Schlüssel ist kein einfacher Pfad"
            );
        }
    }

    /// Jede einsatzbezogene Tabelle mit FK auf `einsatz_person` steht im Behandlungsbezug
    /// ([`BEHANDLUNGSBEZUG_TABELLEN`]) oder begründet in `KEIN_BEHANDLUNGSBEZUG` (design.md D3,
    /// Risiko „Prädikat erfasst einen Behandlungsbezug nicht“). Eine neue Personentabelle muss
    /// sich damit entscheiden, statt still als „nur registriert“ zu gelten.
    #[tokio::test]
    async fn behandlungsbezug_kennt_jede_personentabelle() {
        const KEIN_BEHANDLUNGSBEZUG: &[(&str, &str)] = &[
            (
                "person_verbleib",
                "Verbleib: Personenstamm, dient beiden Zwecken; Behandlungsbezug nur mit \
                 Einsatznummer der Leitstelle (LLH-1568, eigene Bedingung in behandlungsbezug_sql)",
            ),
            (
                "person_abgleich",
                "Vermisst-/Gefunden-Abgleich: Personenauskunft",
            ),
            (
                "person_zugriff_audit",
                "Zugriffsprotokoll, kein Bezug zur Person selbst",
            ),
            (
                "einsatz_schaden",
                "Geschädigte Person eines Sachschadens: Personenauskunft",
            ),
            ("einsatz_tier", "Halter eines Tiers: Personenauskunft"),
            (
                "nachforderung",
                "Rettungsmittel für eine Person (LLH-1573): Führungsvorgang; die Versorgung \
                 belegen Sichtung, Verlauf und Belegung",
            ),
            (
                "einsatz_person_anhang",
                "Fotos und Dateien (LFH-757): Kategorie anhaenge, die Zeilen gehen mit ihr und \
                 taugen nicht als stabiles Prädikat; eine Ablage ist kein Behandlungsnachweis",
            ),
            (
                "uhs_platz",
                "Reservierung ohne Belegung ist kein Behandlungsnachweis; eine Belegung steht in \
                 person_uhs_belegung",
            ),
            (
                "haushalt",
                "Haushalt der Registrierstelle (LLH-1612): Bezugsperson als Verweis, kein \
                 Behandlungsnachweis",
            ),
        ];
        let pool = crate::db::test_pool().await;
        let mut ist = BTreeSet::new();
        for t in alle_tabellen(&pool).await {
            let fks: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT \"table\" FROM pragma_foreign_key_list('{t}')"
            )))
            .fetch_all(&pool)
            .await
            .unwrap();
            if t != "einsatz_person" && fks.iter().any(|z| z == "einsatz_person") {
                ist.insert(t);
            }
        }
        let soll: BTreeSet<String> = BEHANDLUNGSBEZUG_TABELLEN
            .iter()
            .copied()
            .chain(KEIN_BEHANDLUNGSBEZUG.iter().map(|(t, _)| *t))
            .map(String::from)
            .collect();
        assert_eq!(
            ist, soll,
            "Tabellen mit FK auf einsatz_person: in BEHANDLUNGSBEZUG_TABELLEN oder \
             KEIN_BEHANDLUNGSBEZUG eintragen"
        );
    }

    /// `ZeileLoeschen` und `ZeileEinzelnLoeschen` gelten (wenn überhaupt) für ALLE
    /// Scrub-Spalten einer Tabelle; `ZeileEinzelnLoeschen` genau für die Tabellen, die der
    /// Nachlauf kennt (`schwaerzung_nachlauf::EINZELN_GELOESCHT`, LFH-905/LFH-997). Eine Tabelle
    /// nur hier oder nur dort bliebe stehen bzw. fiele in einer langen Transaktion.
    #[test]
    fn zeile_loeschen_ist_kohaerent() {
        for strategie in [Strategie::ZeileLoeschen, Strategie::ZeileEinzelnLoeschen] {
            for regel in TABELLEN {
                let hat = regel.spalten.iter().any(
                    |s| matches!(s.klassifikation, Klassifikation::Scrub(st, _) if st == strategie),
                );
                if hat {
                    assert!(
                        regel.spalten.iter().all(|s| matches!(
                            s.klassifikation,
                            Klassifikation::Scrub(st, _) if st == strategie
                        )),
                        "Tabelle {} mischt {strategie:?} mit anderen Strategien",
                        regel.tabelle
                    );
                }
            }
        }
        let einzeln: Vec<&str> = TABELLEN
            .iter()
            .filter(|r| {
                r.spalten.iter().any(|s| {
                    matches!(
                        s.klassifikation,
                        Klassifikation::Scrub(Strategie::ZeileEinzelnLoeschen, _)
                    )
                })
            })
            .map(|r| r.tabelle)
            .collect();
        let mut nachlauf = super::super::schwaerzung_nachlauf::EINZELN_GELOESCHT.to_vec();
        nachlauf.extend(
            super::super::schwaerzung_nachlauf::MIT_GELOESCHT
                .iter()
                .map(|(kind, _)| *kind),
        );
        nachlauf.sort_unstable();
        let mut einzeln = einzeln;
        einzeln.sort_unstable();
        assert_eq!(einzeln, nachlauf);
    }

    /// Der atomare Vorgang löst für `ZeileEinzelnLoeschen` nur die Verknüpfungen von `anhang`
    /// (`scrubbe_aus_registry`). Jede andere Tabelle des Nachlaufs darf deshalb kein Ziel eines
    /// Fremdschlüssels sein, sonst bliebe ein Verweis bis zum Nachlauf erreichbar (LFH-997).
    /// Ausgenommen sind nur die Kinder aus `MIT_GELOESCHT`: sie fallen per CASCADE mit der Zeile
    /// (LFH-936), das prüft [`mit_geloeschte_kinder_fallen_per_cascade`].
    #[tokio::test]
    async fn einzeln_geloeschte_tabellen_ausser_anhang_haben_keine_verweise() {
        let pool = crate::db::test_pool().await;
        for tabelle in super::super::schwaerzung_nachlauf::EINZELN_GELOESCHT
            .iter()
            .filter(|t| **t != "anhang")
        {
            let verweise: Vec<String> = sqlx::query_scalar::<_, String>(
                "SELECT m.name FROM sqlite_master m, pragma_foreign_key_list(m.name) f \
                 WHERE m.type = 'table' AND f.\"table\" = ?",
            )
            .bind(tabelle)
            .fetch_all(&pool)
            .await
            .unwrap()
            .into_iter()
            .filter(|kind| {
                !super::super::schwaerzung_nachlauf::MIT_GELOESCHT
                    .contains(&(kind.as_str(), *tabelle))
            })
            .collect();
            assert!(
                verweise.is_empty(),
                "{tabelle} ist Ziel von {verweise:?}: Verknüpfung in scrubbe_aus_registry lösen"
            );
        }
    }

    /// Bilder der Lagekarte tragen Personenbezug (Drohnen- und Luftbilder, beschriftete Pläne)
    /// und fallen mit der Kategorie `anhaenge`, einzeln im Nachlauf (LFH-997, Spec
    /// `aufbewahrung`, „Bild-Hintergründe der Lagekarte“). Ihre Bytes ebenso (LFH-936).
    #[test]
    fn kartenhintergrund_ist_anhang_und_faellt_einzeln() {
        for tabelle in ["karte_hintergrundbild", "karte_hintergrundbild_daten"] {
            let regel = TABELLEN
                .iter()
                .find(|t| t.tabelle == tabelle)
                .unwrap_or_else(|| panic!("Regel {tabelle}"));
            for s in regel.spalten {
                assert_eq!(
                    s.klassifikation,
                    Klassifikation::Scrub(Strategie::ZeileEinzelnLoeschen, Z_ANHAENGE),
                    "{tabelle}.{}",
                    s.spalte
                );
            }
        }
    }

    /// Ein Kind aus `MIT_GELOESCHT` fällt nur dann mit der Zeile seines Elternteils, wenn sein
    /// Fremdschlüssel `ON DELETE CASCADE` trägt und die Registry es über genau diesen Elternteil
    /// eingrenzt (LFH-936). Ohne CASCADE blieben die Bytes nach dem Nachlauf stehen, oder der
    /// Nachlauf scheiterte am Fremdschlüssel.
    #[tokio::test]
    async fn mit_geloeschte_kinder_fallen_per_cascade() {
        let pool = crate::db::test_pool().await;
        for (kind, parent) in super::super::schwaerzung_nachlauf::MIT_GELOESCHT {
            assert!(
                super::super::schwaerzung_nachlauf::EINZELN_GELOESCHT.contains(parent),
                "{kind}: Elternteil {parent} wird nicht einzeln gelöscht"
            );
            let regel = TABELLEN
                .iter()
                .find(|t| t.tabelle == *kind)
                .unwrap_or_else(|| panic!("Regel {kind}"));
            let Scoping::UeberParent { fk, parent: p } = regel.scoping else {
                panic!("{kind}: Scoping muss UeberParent sein");
            };
            assert_eq!(p, *parent, "{kind}: Scoping über den falschen Elternteil");
            let kaskaden: Vec<(String, String)> = sqlx::query_as(
                "SELECT \"from\", on_delete FROM pragma_foreign_key_list(?) WHERE \"table\" = ?",
            )
            .bind(kind)
            .bind(parent)
            .fetch_all(&pool)
            .await
            .unwrap();
            assert_eq!(
                kaskaden,
                vec![(fk.to_string(), "CASCADE".to_string())],
                "{kind}: Verweis auf {parent} muss genau über {fk} mit CASCADE laufen"
            );
        }
    }
}
