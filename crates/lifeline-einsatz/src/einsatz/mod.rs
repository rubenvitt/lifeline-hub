/// Offene Erfassungen der Bruchstelle des Einsatzes `e` (Alias `eb` für `einsatz_bruchstelle`):
/// entfernt, mit Inhalt, keine Folgezeile, weder nachgereicht noch verworfen (LLH-1646). Bandzähler
/// (`repo`, `spiegel_bruchstelle`) und Abräumen (`abraeumen`, LLH-2486) prüfen dieselbe Bedingung:
/// Was das Band zählt, hält den Spiegel nach der Nachbereitung fest. Vor den `mod`-Zeilen, damit
/// die Untermodule das Makro sehen.
macro_rules! bruchstelle_offen {
    () => {
        "eb.einsatz_id = e.id AND eb.entfernt = 1 AND eb.daten IS NOT NULL \
         AND eb.folge_von IS NULL AND eb.erledigt IS NULL"
    };
}

/// Tabellen der Einträge an einer Person, die als Kette ihrer nachgereichten Person gestellt
/// werden (LLH-1657, K1), als SQL-Liste. Dieselben wie `bruchstelle::ketten_tabellen` (ein Test
/// hält beide gleich).
macro_rules! ketten_tabellen {
    () => {
        "'person_sichtung', 'person_verbleib', 'person_verlaufsnotiz', 'person_transport', \
         'person_anlass', 'person_massnahme', 'person_verletzung'"
    };
}

/// [`ketten_tabellen!`] als Konstante, für den Test an `bruchstelle::ketten_tabellen` in den
/// Fachmodulen (LLH-2699).
#[doc(hidden)]
pub const KETTEN_TABELLEN_SQL: &str = ketten_tabellen!();

/// Eine Kette der Bruchstelle am Einsatz `e` läuft noch (LLH-2611): Ein Eintrag an einer
/// nachgereichten Person wartet darauf, gestellt zu werden, oder die Person hat ihre
/// Nachreich-Notiz noch nicht (wie `bruchstelle::ketten_fortsetzen`). Nur, solange das Nachreichen
/// des Ursprungs höchstens `KETTE_HAELT_STUNDEN` vor `?2` (jetzt) liegt: Eine Kette, deren Person
/// nie im Spiegel ankommt, hält nicht für immer.
macro_rules! kette_laeuft {
    () => {
        concat!(
            "EXISTS (WITH RECURSIVE weg(id, oben) AS ( \
               SELECT id, folge_von FROM einsatz_bruchstelle WHERE einsatz_id = e.id \
                 AND entfernt = 1 AND daten IS NOT NULL AND folge_von IS NOT NULL \
                 AND erledigt IS NULL AND antrag_id IS NULL AND grund IS NULL \
                 AND art IN (",
            ketten_tabellen!(),
            ") UNION SELECT w.id, b.folge_von FROM weg w \
                 JOIN einsatz_bruchstelle b ON b.id = w.oben WHERE b.folge_von IS NOT NULL) \
             SELECT 1 FROM weg w JOIN einsatz_bruchstelle b ON b.id = w.oben \
             WHERE b.folge_von IS NULL AND b.erledigt = 'nachgereicht' \
               AND b.erledigt_at > datetime(?2, '-24 hours')) \
           OR EXISTS (SELECT 1 FROM einsatz_bruchstelle b WHERE b.einsatz_id = e.id \
             AND b.art = 'einsatz_person' AND b.entfernt = 1 AND b.daten IS NOT NULL \
             AND b.erledigt = 'nachgereicht' AND b.notiz_at IS NULL \
             AND b.nachgereicht_als IS NOT NULL \
             AND b.erledigt_at > datetime(?2, '-24 hours'))"
        )
    };
}

/// Wie lange eine laufende Kette der Bruchstelle den Spiegel nach dem Nachreichen ihres
/// Ursprungs höchstens hält (`kette_laeuft`, LLH-2611); steht als Wert im SQL des Makros, ein
/// Test hält beide gleich.
pub const KETTE_HAELT_STUNDEN: i64 = 24;

pub mod abraeumen;
pub mod abschluss;
pub mod archiv;
pub mod aufbewahrung_kategorie;
pub mod berechtigung;
pub mod effektiv;
pub mod einstellungen;
pub mod feld_vermerk;
pub mod fuehrungsstelle;
pub mod funktion;
pub mod kontext;
pub mod lagekennzahl;
pub mod modul;
pub mod modul_override;
pub mod nachbereitung;
pub mod nummer;
pub mod recht;
pub mod repo;
pub mod retention;
pub mod schwaerzung_nachlauf;
pub mod schwaerzung_person;
pub mod schwaerzung_registry;
pub mod skelett_loeschung;
pub mod spiegel_bausteine;
pub mod spiegel_filter;
pub mod verbindungen;
pub mod zaehler;

use crate::benachrichtigung::hinweis_ausgang::IosPushHubSperre;
use crate::fuehrung::Sachgebiet;
use crate::wire_enum::wire_enum;
use serde::Serialize;
use utoipa::ToSchema;

/// SQL-Bedingung „der Einsatz `e` darf die Instanz verlassen“ (ADR-0158): kein Demo-Einsatz
/// (LFH-690) und kein Review-Einsatz. Jede Abfrage, die Einsätze spiegelt, mit einer
/// Führungsakte versieht, Hinweise über einen Hub schickt oder archiviert, nimmt diesen Baustein;
/// eine eigene Bedingung auf `demo_import` verbietet die Prüfung der ADR. Erwartet den Alias `e`.
#[doc(hidden)]
#[macro_export]
macro_rules! __verlaesst_instanz_sql {
    () => {
        concat!(
            "NOT EXISTS (SELECT 1 FROM demo_import d WHERE d.einsatz_id = e.id) AND NOT ",
            $crate::einsatz::review_einsatz_sql!()
        )
    };
}
pub use crate::__verlaesst_instanz_sql as verlaesst_instanz_sql;

/// SQL-Bedingung „der Einsatz `e` ist ein Review-Einsatz“: an ihm hängt eine Einladung mit Marke,
/// auch eine widerrufene. Literal für `concat!` ([`verlaesst_instanz_sql!`]). Die Einladungen
/// selbst verwaltet `helfer::review_zugang` (LLH-2699, ADR-0204).
#[doc(hidden)]
#[macro_export]
macro_rules! __review_einsatz_sql {
    () => {
        "EXISTS (SELECT 1 FROM helfer_einladung rz \
                 WHERE rz.einsatz_id = e.id AND rz.review_zugang = 1)"
    };
}
pub use crate::__review_einsatz_sql as review_einsatz_sql;

/// Höchstlänge der meldenden Stelle nach dem Trimmen (LFH-1194, `src/AGENTS.md`,
/// „Eingabegrenzen“). Gleich [`crate::externe_stelle::BEZEICHNUNG_MAX`]: jede Stelle aus dem
/// Katalog passt hinein. Geprüft nur beim Ändern; ein längerer Altwert bleibt stehen.
pub const MELDENDE_STELLE_MAX: usize = 200;
/// Grund des Notwegs zur Einsatzleitung, in Zeichen (LLH-2283, D2).
pub const NOTWEG_GRUND_MAX: usize = 500;

/// Einsatz-Rolle: voller Zugriff + Einsatz-Administration (anlegen/abschließen/Personen).
pub const EINSATZ_ROLLE_LEITUNG: &str = EinsatzRolle::Einsatzleitung.as_str();
/// Einsatz-Rolle: voller Lese-/Schreibzugriff im Einsatz, keine Administration.
pub const EINSATZ_ROLLE_FUEHRUNG: &str = EinsatzRolle::Fuehrungspersonal.as_str();
/// Einsatz-Rolle: nur lesend.
pub const EINSATZ_ROLLE_BEOBACHTER: &str = EinsatzRolle::Beobachter.as_str();

/// Einsatzort als Text (Adresse oder Freitext, LFH-1175), Zeichen nach dem Trimmen
/// (`src/AGENTS.md`, Eingabegrenzen; Spiegel `frontend/src/api/eingabegrenzen.ts`).
pub const EINSATZORT_MAX: usize = 500;

/// Höchstzahl der Mitglieder, die beim Anlegen mitkommen (LLH-1820), gezählt vor jeder Prüfung
/// (`src/AGENTS.md`, Eingabegrenzen).
pub const MITGLIEDER_MAX: usize = 500;

/// Status eines aktiven Einsatzes.
pub const STATUS_AKTIV: &str = EinsatzStatus::Aktiv.as_str();
/// Status eines abgeschlossenen (read-only) Einsatzes.
pub const STATUS_ABGESCHLOSSEN: &str = EinsatzStatus::Abgeschlossen.as_str();

/// Grobklasse eines Einsatzes (DB-Spalte `einsatzart`, CHECK-validiert).
pub const EINSATZART_REALEINSATZ: &str = Einsatzart::Realeinsatz.as_str();
pub const EINSATZART_UEBUNG: &str = Einsatzart::Uebung.as_str();
pub const EINSATZART_SANITAETSDIENST: &str = Einsatzart::Sanitaetsdienst.as_str();
pub const EINSATZART_BEREITSTELLUNG: &str = Einsatzart::Bereitstellung.as_str();

wire_enum! {
    /// Einsatz-Status (Schema-Anker für die OpenAPI-Union, LFH-120). Wire == `status`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum EinsatzStatus {
        Aktiv => "aktiv",
        Abgeschlossen => "abgeschlossen",
    }
    try_from = |s| format!("Ungültiger EinsatzStatus: {s}");
}

wire_enum! {
    /// Einsatzart (Schema-Anker für die OpenAPI-Union, LFH-120). Wire == `einsatzart`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum Einsatzart {
        Realeinsatz => "realeinsatz",
        Uebung => "uebung",
        Sanitaetsdienst => "sanitaetsdienst",
        Bereitstellung => "bereitstellung",
    }
    try_from = |s| format!("Ungültige Einsatzart: {s}");
}

wire_enum! {
    /// Rolle einer Person innerhalb eines konkreten Einsatzes, seit LLH-2282 die Grundstufe der
    /// Mitgliedschaft. Was sie darf, entscheidet allein die Rechtemenge (`recht::mitgeliefert`,
    /// eigene Rollen `einsatzrolle`); Prädikate auf dem Rollennamen gibt es nicht mehr.
    /// Wird als TEXT in der DB gespeichert und manuell konvertiert (kein sqlx-Enum-Decode).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum EinsatzRolle {
        Einsatzleitung => "einsatzleitung",
        Fuehrungspersonal => "fuehrungspersonal",
        Mitarbeit => "mitarbeit",
        Beobachter => "beobachter",
    }
    try_from = |s| format!("Ungültige EinsatzRolle: {s}");
}

/// Interner Einsatz-Datensatz (alle Spalten der Tabelle `einsatz`).
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Einsatz {
    pub id: i64,
    pub org_id: i64,
    pub bezeichnung: String,
    pub stichwort: Option<String>,
    #[sqlx(try_from = "String")]
    pub status: EinsatzStatus,
    pub begonnen_at: String,
    pub naechste_lagebesprechung_at: Option<String>,
    pub abgeschlossen_at: Option<String>,
    pub abgeschlossen_von: Option<i64>,
    /// Read-only Join (LLH-1814): Anzeigename der Person, die abgeschlossen hat.
    #[sqlx(default)]
    pub abgeschlossen_von_name: Option<String>,
    #[sqlx(try_from = "String")]
    pub einsatzart: Einsatzart,
    pub einsatznummer_intern: Option<String>,
    pub angelegt_at: String,
    pub leitstellen_nr: Option<String>,
    pub einsatzort: Option<String>,
    pub einsatzort_lat: Option<f64>,
    pub einsatzort_lon: Option<f64>,
    pub meldende_stelle: Option<String>,
    pub sachverhalt: Option<String>,
    pub anzahl_betroffene_initial: Option<i64>,
    /// Aufbewahrungsfrist (LFH-130): ab diesem Zeitpunkt ist ein abgeschlossener
    /// Einsatz nicht mehr lesbar. `None` = keine Frist. Greift nie auf aktive Einsätze.
    pub retention_bis: Option<String>,
    /// Ende der Nachbereitung (LLH-1494): danach übergibt die meldende Instanz einen eigenen
    /// Einsatz der verwahrenden und räumt einen Spiegel ab. `None` = keine Nachbereitungsfrist.
    pub nachbereitung_bis: Option<String>,
    /// Letzte Quittung „wartet“ der verwahrenden Gegenstelle (LLH-1494, D8), aus
    /// `einsatz_verwahrung`; nur `laden` füllt sie.
    #[sqlx(default)]
    pub verwahrung_gegenstelle: Option<String>,
    #[sqlx(default)]
    pub verwahrung_grund: Option<String>,
    /// Soft-Delete-Tombstone (LFH-130). Hier nur abgebildet; das Kippen folgt im
    /// Archiv-Feature (LFH-135).
    pub geloescht_at: Option<String>,
    /// Read-only Join-Feld (organisation.name der eigenen Org); via `laden` befüllt.
    pub org_name: String,
    /// Read-only abgeleitet (LFH-640): mindestens ein maßgeblicher Pegel festgelegt. Auslöser
    /// der Lagekennzahl `pegel`, siehe [`lagekennzahl::ableiten`].
    pub pegel_festgelegt: bool,
    /// Read-only abgeleitet (LFH-607): mindestens ein aktiver Evakuierungsbezirk. Auslöser
    /// der Lagekennzahl `evakuiert`, siehe [`lagekennzahl::ableiten`].
    pub evakuierung_angeordnet: bool,
    /// Read-only abgeleitet (LLH-1371): „Nachforderungen offen“ ist am Einsatz gewählt
    /// (`einsatz_lagekennzahl_wahl`). Auslöser der Lagekennzahl `nachforderungen`.
    pub nachforderungen_gewaehlt: bool,
    /// Read-only abgeleitet (LLH-1574): die Reihe „Sanitätsdienst“ ist am Einsatz gewählt
    /// (`einsatz_lagekennzahl_wahl`). Auslöser der Lagekennzahl `sanitaetsdienst`.
    pub sanitaetsdienst_gewaehlt: bool,
    /// Read-only abgeleitet (LFH-996): Schwärzungsstand, `None` bei 0. Siehe
    /// [`EinsatzAnzeige::teilschwaerzungen`] und `teilschwaerzungen_spalte!` in `repo`.
    pub teilschwaerzungen: Option<i64>,
    /// Read-only Join (LLH-1168): der Einsatzleiter der eigenen Führungsstelle, über
    /// `einsatzleiter_spalten!`/`einsatzleiter_joins!` in `repo`.
    #[sqlx(flatten)]
    pub einsatzleiter: fuehrungsstelle::EinsatzleiterSpalten,
    /// Führung je Einsatz (LLH-1491), nur Anzeige: Führt eine andere Instanz, ist der Einsatz hier
    /// ein Spiegel, und dessen Schutz antwortet auf jeden Schreibweg mit 409 (LLH-1641).
    #[sqlx(flatten)]
    pub fuehrung: crate::einsatz::spiegel_bausteine::FuehrungSpalten,
    /// Spiegel-Angaben (LLH-1492).
    #[sqlx(flatten)]
    pub spiegel: crate::einsatz::spiegel_bausteine::SpiegelSpalten,
    /// Die nicht beendete Übung (LLH-2715), über `uebung_spalten!` in `repo`.
    #[sqlx(flatten)]
    pub uebung: crate::uebung::UebungSpalten,
    /// Gesperrte Hubs für iOS-Push (LLH-2074), über `ios_push_hub_gesperrt_spalte!` in `repo`.
    pub ios_push_hub_gesperrt: sqlx::types::Json<Vec<IosPushHubSperre>>,
}

impl EinsatzAnzeige {
    /// Setzt die wirksamen Rechte des Abfragenden und den Namen seiner eigenen Rolle
    /// (`meine_rechte`, `meine_rolle_name`).
    pub fn mit_rechten(
        mut self,
        rechte: &recht::Rechte,
        rolle_name: Option<String>,
    ) -> EinsatzAnzeige {
        self.meine_rechte = rechte.keys();
        self.meine_rolle_name = rolle_name;
        self
    }
}

impl Einsatz {
    /// Ob der Einsatz noch aktiv (beschreibbar) ist.
    pub fn ist_aktiv(&self) -> bool {
        self.status == EinsatzStatus::Aktiv
    }

    /// API-Darstellung inkl. der Einsatz-Rolle des abfragenden Benutzers
    /// (`None`, wenn dieser kein Mitglied ist) und der Führungsstelle seiner Mitgliedschaft.
    pub fn anzeige(
        &self,
        meine_rolle: Option<String>,
        meine_stelle: Option<crate::fuehrung::Funktionsangabe>,
        karte: &crate::fuehrung::Labelkarte,
    ) -> EinsatzAnzeige {
        let MeineFelder {
            fuehrungsstelle: meine_fuehrungsstelle,
            sachgebiete: meine_sachgebiete,
            funktion: meine_funktion,
            funktion_code: meine_funktion_code,
            funktion_bezeichnung: meine_funktion_bezeichnung,
        } = MeineFelder::ableiten(meine_rolle.as_deref(), meine_stelle, karte);
        EinsatzAnzeige {
            id: self.id,
            org_id: self.org_id,
            org_name: self.org_name.clone(),
            bezeichnung: self.bezeichnung.clone(),
            stichwort: self.stichwort.clone(),
            status: self.status.clone(),
            begonnen_at: self.begonnen_at.clone(),
            naechste_lagebesprechung_at: self.naechste_lagebesprechung_at.clone(),
            abgeschlossen_at: self.abgeschlossen_at.clone(),
            abgeschlossen_von: self.abgeschlossen_von,
            abgeschlossen_von_name: self.abgeschlossen_von_name.clone(),
            einsatzart: self.einsatzart.clone(),
            einsatznummer_intern: self.einsatznummer_intern.clone(),
            angelegt_at: self.angelegt_at.clone(),
            leitstellen_nr: self.leitstellen_nr.clone(),
            einsatzort: self.einsatzort.clone(),
            einsatzort_lat: self.einsatzort_lat,
            einsatzort_lon: self.einsatzort_lon,
            meldende_stelle: self.meldende_stelle.clone(),
            sachverhalt: self.sachverhalt.clone(),
            anzahl_betroffene_initial: self.anzahl_betroffene_initial,
            retention_bis: self.retention_bis.clone(),
            nachbereitung_bis: self.nachbereitung_bis.clone(),
            verwahrung: self.verwahrung_gegenstelle.clone().map(|gegenstelle| {
                EinsatzVerwahrungAnzeige {
                    gegenstelle,
                    grund: self.verwahrung_grund.clone(),
                }
            }),
            meine_rolle,
            // Die Rechte kennt erst der Aufrufer (Kontext oder Mitgliedschaft): `mit_rechten`.
            meine_rechte: Vec::new(),
            meine_rolle_name: None,
            meine_fuehrungsstelle,
            meine_sachgebiete,
            meine_funktion,
            meine_funktion_code,
            meine_funktion_bezeichnung,
            lagekennzahlen: lagekennzahl::ableiten(
                self.pegel_festgelegt,
                self.evakuierung_angeordnet,
                self.nachforderungen_gewaehlt,
                self.sanitaetsdienst_gewaehlt,
            ),
            teilschwaerzungen: self.teilschwaerzungen,
            einsatzleiter: self.einsatzleiter.clone().anzeige(),
            fuehrung: self.fuehrung.anzeige(),
            spiegel: self.spiegel.anzeige(),
            bruchstelle_offen: self.spiegel.bruchstelle_ohne_spiegel(),
            ios_push_hub_gesperrt: self.ios_push_hub_gesperrt.0.clone(),
            exercise: self.uebung.anzeige(),
            vermerke: Default::default(),
        }
    }
}

/// Stand der Übergabe an die verwahrende Gegenstelle (LLH-1494, D8): ihre letzte Quittung
/// „wartet“.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EinsatzVerwahrungAnzeige {
    pub gegenstelle: String,
    /// Worauf die Gegenstelle wartet, etwa „1 Anhang fehlt“.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grund: Option<String>,
}

/// Öffentliche Einsatz-Darstellung für API-Antworten,
/// inklusive Org-Angaben und der Rolle des abfragenden Benutzers.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EinsatzAnzeige {
    pub id: i64,
    pub org_id: i64,
    pub org_name: String,
    pub bezeichnung: String,
    pub stichwort: Option<String>,
    pub status: EinsatzStatus,
    pub begonnen_at: String,
    /// Nächste Lagebesprechung als expliziter UTC-Termin; fehlt ohne gesetzten Termin.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub naechste_lagebesprechung_at: Option<String>,
    pub abgeschlossen_at: Option<String>,
    pub abgeschlossen_von: Option<i64>,
    /// Anzeigename der Person, die abgeschlossen hat (LLH-1814, Paneel „Einsatzabschluss“);
    /// fehlt am aktiven Einsatz, ohne Konto und bei einer Gerätesitzung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub abgeschlossen_von_name: Option<String>,
    pub einsatzart: Einsatzart,
    pub einsatznummer_intern: Option<String>,
    pub angelegt_at: String,
    pub leitstellen_nr: Option<String>,
    pub einsatzort: Option<String>,
    pub einsatzort_lat: Option<f64>,
    pub einsatzort_lon: Option<f64>,
    pub meldende_stelle: Option<String>,
    pub sachverhalt: Option<String>,
    pub anzahl_betroffene_initial: Option<i64>,
    /// Aufbewahrungsfrist (LFH-130); `None` = keine Frist gesetzt.
    pub retention_bis: Option<String>,
    /// Ende der Nachbereitung (LLH-1494, UTC); fehlt = keine Nachbereitungsfrist.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nachbereitung_bis: Option<String>,
    /// Die Übergabe an die verwahrende Gegenstelle wartet (LLH-1494); fehlt sonst.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verwahrung: Option<EinsatzVerwahrungAnzeige>,
    #[schema(value_type = Option<EinsatzRolle>)]
    pub meine_rolle: Option<String>,
    /// Wirksame Rechte des Abfragenden in diesem Einsatz als Wire-Schlüssel (LLH-2282), sortiert
    /// nach der Ordnung des Katalogs: bei einer Person die Rechte ihrer Mitgliedschaft (eigene
    /// Rolle: der Abzug, mitgelieferte: ihre Menge), bei einem Gerät die seiner Ansicht ohne
    /// `incident:leadership`. Ohne Mitgliedschaft (Fremdleser) leer. `meine_rolle` bleibt die
    /// Grundstufe; die Oberfläche fragt dieses Feld, nicht die Rolle.
    ///
    /// **Leer ist `[]`, nie `absent`** — an mehreren Stellen gebaut (Detail, Liste, Snapshot),
    /// daher `#[schema(required)]` und kein `skip_serializing_if`.
    #[schema(required)]
    pub meine_rechte: Vec<String>,
    /// Name der eigenen Einsatzrolle der Mitgliedschaft (LLH-2282); fehlt bei einer
    /// mitgelieferten Rolle, einem Gerät und ohne Mitgliedschaft.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meine_rolle_name: Option<String>,
    /// Eigene Führungsstelle in diesem Einsatz als Vorbelegungstext der ETB-Erfassung
    /// (LFH-549): Kürzel eines Katalogwerts („S2“), „Fachberater: THW“ oder der Freitext.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meine_fuehrungsstelle: Option<String>,
    /// Sachgebiet der eigenen Führungsfunktion in diesem Einsatz, höchstens eines (LFH-46;
    /// seit i6k6mzed aus `einsatz_mitgliedschaft.fuehrungsfunktion`, design.md D2).
    ///
    /// **Leer ist `[]`, nie `absent` und nie `null`** — daher `#[schema(required)]` und
    /// KEIN `skip_serializing_if`: das Feld wird an zwei Stellen gebaut (Detail über
    /// `Einsatz::anzeige`, Liste über das Struct-Literal in `repo::liste_fuer`), und ein
    /// Pfad, der auslässt, während der andere `[]` schickt, wäre nach der
    /// Optionalitäts-Norm ab LFH-265 eine Wire-Lüge in die andere Richtung.
    #[schema(required)]
    pub meine_sachgebiete: Vec<Sachgebiet>,
    /// Funktion des abfragenden Benutzers in diesem Einsatz als Klartext für den Kopf
    /// („S2 Lage", „Fachberater: THW", „Einsatzleitung"; LFH-615). Abgeleitet aus der
    /// Führungsfunktion der Mitgliedschaft und `meine_rolle` über `funktion::ableiten` — fehlt,
    /// wenn keine Funktion folgt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meine_funktion: Option<String>,
    /// Katalogcode derselben Funktion wie `meine_funktion` (pkjvl5iy, design.md D1): ganzer
    /// Katalog, ohne Führungsfunktion mit Rolle Einsatzleitung `el`. Daran erkennt „meine
    /// Stelle“ im Überblick die eigenen Vorgänge. Fehlt, wenn keine Funktion folgt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meine_funktion_code: Option<crate::fuehrung::Fuehrungsfunktion>,
    /// Bezeichnung der eigenen Funktion, nur bei Führungshilfspersonal und Fachberater („THW“);
    /// fehlt sonst und nach einer Schwärzung der Mitgliedschaft (pkjvl5iy, design.md D1/D2).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meine_funktion_bezeichnung: Option<String>,
    /// Aktive lagebezogene Kennzahlen (LFH-640): welche Lageplätze des Kennzahlenbands im
    /// Lage-Dashboard belegt sind. Gesetzt nur durch bewusste Entscheidungen (Pegel festgelegt,
    /// Evakuierung angeordnet, gewählt per `lagekennzahl::waehlen`), nie durch Messwerte.
    ///
    /// **Leer ist `[]`, nie `absent`** — wie `meine_sachgebiete` an zwei Stellen gebaut, deshalb
    /// `#[schema(required)]` und kein `skip_serializing_if`.
    #[schema(required)]
    pub lagekennzahlen: Vec<lagekennzahl::Lagekennzahl>,
    /// Schwärzungsstand (LFH-996): vollzogene Personen-Anträge plus geschwärzte
    /// Datenkategorien dieses Einsatzes. Wächst nur; fehlt bei 0. Ein Gerät, das einen höheren
    /// Stand sieht, verwirft jeden älteren Stand des Einsatzes (`frontend/src/offline/AGENTS.md`).
    /// Nennt bewusst weder Person noch Zeitpunkt noch Modul.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub teilschwaerzungen: Option<i64>,
    /// Der Einsatzleiter der eigenen Führungsstelle (LLH-1168), in Liste und Detail dieselbe
    /// Aussage: fehlt, solange keiner erfasst ist. Lesen darf ihn, wer den Einsatz liest (wie
    /// `GET …/command-post`); der Lage-Snapshot friert ihn nicht ein, Gerätesitzungen bekommen
    /// ihn nicht. Herleitung (D1–D3b):
    /// `openspec/changes/archive/2026-10-12-b1tfx66d-einsatzleiter-kommplan-einsatzliste/design.md`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub einsatzleiter: Option<fuehrungsstelle::EinsatzleiterAnzeige>,
    /// Führung je Einsatz (LLH-1491, Spec `instanz-fuehrung`): welche gekoppelte Instanz den
    /// Einsatz schreibt. Fehlt, solange der Einsatz keine Führungsakte hat oder die Führung aus
    /// ist; in Liste und Detail dieselbe Aussage.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fuehrung: Option<crate::einsatz::spiegel_bausteine::EinsatzFuehrung>,
    /// Spiegel einer gekoppelten Instanz (LLH-1492, Spec `einsatz-spiegel`): wer führt, Stand,
    /// Anträge. Fehlt an einem Einsatz, den diese Instanz führt. Am Spiegel schreibt der Client
    /// nur beantragbare Erfassungen (`frontend/src/einsatz/schreibrecht.ts`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spiegel: Option<crate::einsatz::spiegel_bausteine::EinsatzSpiegelAnzeige>,
    /// Offene Erfassungen der Bruchstelle an einem Einsatz, der kein Spiegel mehr ist (LLH-2488):
    /// nach der Verwahrung am Hub oder wenn diese Instanz wieder selbst führt. Sie lassen sich nur
    /// noch lesen und verwerfen (`GET …/breaks`, `…/discard`). Fehlt bei 0 und am Spiegel (dort
    /// `spiegel.bruchstelle`); in Liste und Detail dieselbe Aussage.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bruchstelle_offen: Option<i64>,
    /// Hubs, über die die Hinweise dieses Einsatzes reisen und deren iOS-Push das Push-Relais
    /// gerade sperrt (LLH-2074): iPhones von Hub-Konten bekommen nichts, diese Instanz pusht ihnen
    /// nicht selbst. Die Oberfläche zeigt es Einsatzleitung und Admins der Einsatz-Org. In Liste und
    /// Detail dieselbe Aussage; fehlt, wenn kein Hub gesperrt ist (und am Spiegel).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[schema(required = false)]
    pub ios_push_hub_gesperrt: Vec<IosPushHubSperre>,
    /// Die nicht beendete Übung dieses Einsatzes mit ihrer Uhr (LLH-2715, ADR-0205); fehlt ohne
    /// offene Übung. In Liste und Detail dieselbe Aussage; der Lage-Snapshot friert sie nicht ein.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exercise: Option<crate::uebung::UebungAnzeige>,
    /// Wer welche Kopfangabe zuletzt geändert hat, je Wire-Feldname (LLH-1834, Spec
    /// `aenderungsvermerk`). Nur das Detail und die Antwort des Kopf-PATCH füllen es; es fehlt
    /// in der Liste, an Gerätesitzungen und ohne Änderung seit dem Anlegen.
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    #[schema(required = false, value_type = HashMap<String, crate::einsatz::feld_vermerk::FeldVermerk>)]
    pub vermerke: feld_vermerk::Vermerke,
}

/// Die benutzerbezogenen Felder des Kopfs aus der eigenen Mitgliedschaft (i6k6mzed,
/// design.md D2; Spec `einsatzkopf-live`, „Funktionsfelder folgen der Mitgliedschaft“). Eine
/// Ableitung für Detail (`Einsatz::anzeige`) und Liste (`repo::liste_fuer`).
pub(crate) struct MeineFelder {
    pub fuehrungsstelle: Option<String>,
    pub sachgebiete: Vec<Sachgebiet>,
    pub funktion: Option<String>,
    pub funktion_code: Option<crate::fuehrung::Fuehrungsfunktion>,
    pub funktion_bezeichnung: Option<String>,
}

impl MeineFelder {
    pub(crate) fn ableiten(
        rolle: Option<&str>,
        stelle: Option<crate::fuehrung::Funktionsangabe>,
        karte: &crate::fuehrung::Labelkarte,
    ) -> Self {
        let stelle = stelle.unwrap_or(crate::fuehrung::Funktionsangabe {
            funktion: None,
            text: None,
        });
        let derived = funktion::ableiten(
            stelle.funktion,
            stelle.text.as_deref(),
            rolle.and_then(EinsatzRolle::parse),
            karte,
        );
        let funktion_code = derived.as_ref().map(|f| f.code);
        // Die Bezeichnung nur, wo der Katalog eine verlangt (Führungshilfspersonal, Fachberater);
        // ein Text neben einem Sachgebiet wäre keine (`fuehrung::pruefe_funktion`).
        let funktion_bezeichnung = funktion_code
            .filter(|c| c.bezeichnung_pflicht())
            .and(stelle.text.as_deref())
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_string);
        let funktion = derived.map(|f| f.bezeichnung);
        Self {
            sachgebiete: stelle
                .funktion
                .and_then(|f| f.sachgebiet())
                .into_iter()
                .collect(),
            fuehrungsstelle: repo::vorbelegung(
                karte,
                stelle.funktion.map(|f| f.as_str()),
                stelle.text,
            ),
            funktion,
            funktion_code,
            funktion_bezeichnung,
        }
    }
}

/// Eine Person, die die Einsatzleitung in den Einsatz aufnehmen kann (LFH-1141, Spec
/// `einsatz-zugriff`). Bewusst nur Kennung und Anzeigename: kein Benutzername (Anmeldekennung),
/// keine Rollen, kein Aktiv- oder MFA-Status.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct MitgliedAuswahl {
    pub benutzer_id: i64,
    pub anzeigename: String,
}

/// Mitglied eines Einsatzes für API-Antworten (mit Benutzer-Klartext, ohne Hash).
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct MitgliedAnzeige {
    pub benutzer_id: i64,
    pub anzeigename: String,
    pub benutzername: String,
    /// Grundstufe der Mitgliedschaft (LLH-2282): die mitgelieferte Rolle selbst, bei einer
    /// eigenen die höchste mitgelieferte, deren Rechte ganz in ihr liegen.
    #[sqlx(try_from = "String")]
    pub einsatz_rolle: EinsatzRolle,
    /// Eigene Einsatzrolle der Org (LLH-2282); fehlt bei einer mitgelieferten. Am Spiegel nennt
    /// sie eine Rolle der führenden Instanz und ist nur Auskunft.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rolle_id: Option<i64>,
    /// Name der eigenen Rolle beim Zuweisen bzw. beim letzten Nachführen; bleibt am
    /// abgeschlossenen Einsatz, auch wenn die Rolle später gelöscht oder umbenannt wird.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rolle_name: Option<String>,
    /// Wirksame Rechte der Mitgliedschaft als Wire-Schlüssel (LLH-2282): bei einer eigenen Rolle
    /// ihr Abzug, bei einer mitgelieferten deren Menge, nie leer allein wegen der Herkunft. Am
    /// Spiegel ist es, was die führende Instanz mitgab. Leer ist `[]`.
    #[sqlx(skip)]
    #[schema(required)]
    pub rechte: Vec<String>,
    pub zugewiesen_at: String,
    /// Ob das Konto aktiv ist (LLH-2198). Ein deaktiviertes Konto und der Stellvertreter eines
    /// gespiegelten Einsatzes sind `false`; eine inaktive Einsatzleitung zählt nicht als Leitung.
    pub aktiv: bool,
    /// Führungsstelle als Freitext — oder, bei `fuehrungsfunktion` Führungshilfspersonal/
    /// Fachberater, deren Bezeichnung (Doppelrolle, LFH-549).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fuehrungsstelle: Option<String>,
    /// Katalogcode der Führungsstelle (LFH-549); fehlt bei Freitext.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<crate::fuehrung::Fuehrungsfunktion>)]
    pub fuehrungsfunktion: Option<String>,
    /// Anzeige der Führungsstelle: „S2 Lage“, „Fachberater: THW“ oder der Freitext.
    #[sqlx(skip)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fuehrungsstelle_anzeige: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rolle_parse_und_as_str_roundtrip() {
        for s in [
            EINSATZ_ROLLE_LEITUNG,
            EINSATZ_ROLLE_FUEHRUNG,
            EINSATZ_ROLLE_BEOBACHTER,
        ] {
            assert_eq!(EinsatzRolle::parse(s).unwrap().as_str(), s);
        }
    }

    #[test]
    fn rolle_parse_unbekannt_ist_none() {
        assert!(EinsatzRolle::parse("chef").is_none());
    }

    #[test]
    fn einsatz_ist_aktiv_spiegelt_status() {
        let mut e = Einsatz {
            id: 1,
            org_id: 1,
            org_name: "Orga".into(),
            pegel_festgelegt: false,
            evakuierung_angeordnet: false,
            nachforderungen_gewaehlt: false,
            sanitaetsdienst_gewaehlt: false,
            teilschwaerzungen: None,
            bezeichnung: "Lage".into(),
            stichwort: None,
            status: EinsatzStatus::Aktiv,
            begonnen_at: "2026-05-23".into(),
            naechste_lagebesprechung_at: None,
            abgeschlossen_at: None,
            abgeschlossen_von: None,
            abgeschlossen_von_name: None,
            einsatzart: Einsatzart::Realeinsatz,
            einsatznummer_intern: None,
            angelegt_at: "2026-05-23".into(),
            leitstellen_nr: None,
            einsatzort: None,
            einsatzort_lat: None,
            einsatzort_lon: None,
            meldende_stelle: None,
            sachverhalt: None,
            anzahl_betroffene_initial: None,
            retention_bis: None,
            nachbereitung_bis: None,
            verwahrung_gegenstelle: None,
            verwahrung_grund: None,
            geloescht_at: None,
            einsatzleiter: Default::default(),
            fuehrung: Default::default(),
            spiegel: Default::default(),
            uebung: Default::default(),
            ios_push_hub_gesperrt: Default::default(),
        };
        assert!(e.ist_aktiv());
        e.status = EinsatzStatus::Abgeschlossen;
        assert!(!e.ist_aktiv());
    }
}
