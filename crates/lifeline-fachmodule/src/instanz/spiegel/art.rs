//! Welche Tabellen eines Einsatzes gespiegelt werden (design.md D1, D3, D10).
//!
//! Die Menge der Einsatztabellen kennt die Schwärzungs-Registry
//! ([`crate::einsatz::schwaerzung_registry::TABELLEN`]). Jede Tabelle dort steht hier genau
//! einmal: in [`GESPIEGELT`] mit ihrer Kategorie oder in [`AUSGENOMMEN`] mit Grund. Wie eine
//! Zeile ihren Einsatz findet, sagt das Scoping der Registry; ihren Schlüssel liest
//! [`schluessel`] aus dem Schema.
//!
//! Log- und Schutz-Trigger entstehen aus [`trigger_sql`]; die Migration enthält seine Ausgabe,
//! und der Test `trigger_passen_zur_beschreibung` vergleicht beides. Wer eine Einsatztabelle neu
//! anlegt oder neu baut, legt ihre Trigger in derselben Migration an (`src/AGENTS.md`,
//! Instanzkopplung).

use super::SpiegelKategorie as K;
use crate::einsatz::schwaerzung_registry::{self as registry, Scoping};
use sqlx::SqliteConnection;

/// Eine gespiegelte Tabelle.
#[derive(Debug, Clone, Copy)]
pub struct Gespiegelt {
    pub tabelle: &'static str,
    pub kategorie: K,
}

const fn g(tabelle: &'static str, kategorie: K) -> Gespiegelt {
    Gespiegelt { tabelle, kategorie }
}

/// Die gespiegelten Tabellen (D3). Reihenfolge ohne Bedeutung; die Übernahme ordnet selbst.
pub const GESPIEGELT: &[Gespiegelt] = &[
    // Führung
    g("einsatz", K::Fuehrung),
    g("einsatz_mitgliedschaft", K::Fuehrung),
    g("einsatz_einstellungen", K::Fuehrung),
    g("einsatz_modul_override", K::Fuehrung),
    g("einsatz_fuehrungsstelle", K::Fuehrung),
    g("einsatz_fuehrungsstelle_sprechgruppe", K::Fuehrung),
    g("einsatz_fuehrungsstelle_fahrzeug", K::Fuehrung),
    g("einsatz_feld_vermerk", K::Fuehrung),
    g("einsatz_lagebesprechung", K::Fuehrung),
    g("einsatz_lagekennzahl_wahl", K::Fuehrung),
    g("einsatzabschnitt", K::Fuehrung),
    g("einsatzabschnitt_sprechgruppe", K::Fuehrung),
    g("erinnerung", K::Fuehrung),
    g("programmpunkt", K::Fuehrung),
    g("benachrichtigung_vorgabe", K::Fuehrung),
    g("uebernahme", K::Fuehrung),
    // ETB
    g("etb_eintrag", K::Etb),
    g("etb_eintrag_einheit", K::Etb),
    // Lage
    g("lage_zone", K::Lage),
    g("gefahrengebiet", K::Lage),
    g("gefahr_bewertung", K::Lage),
    g("freies_zeichen", K::Lage),
    g("karte_hintergrundbild", K::Lage),
    g("karte_fremdebene", K::Lage),
    g("karten_ansicht", K::Lage),
    g("lage_snapshot", K::Lage),
    g("einsatz_pegel", K::Lage),
    g("einsatz_wetterwarnung", K::Lage),
    g("einsatz_schaden", K::Lage),
    g("einsatz_tier", K::Lage),
    // Kräfte
    g("einsatz_einheit", K::Kraefte),
    g("einsatz_einheit_letzte_besetzung", K::Kraefte),
    g("einsatz_einheit_sprechgruppe", K::Kraefte),
    g("einsatz_fahrzeug", K::Kraefte),
    g("einsatz_material", K::Kraefte),
    g("einsatz_material_bewegung", K::Kraefte),
    g("einsatz_personal", K::Kraefte),
    g("einsatz_abloesung", K::Kraefte),
    g("einsatz_abloesung_abloeser", K::Kraefte),
    g("einsatz_abloesung_br_buchung", K::Kraefte),
    g("einsatz_abloesung_besatzung", K::Kraefte),
    g("einsatz_abloesung_besatzung_plan", K::Kraefte),
    g("einsatz_abloesung_planung_vorher", K::Kraefte),
    g("einsatz_plan_helfer", K::Kraefte),
    g("einsatz_planschicht", K::Kraefte),
    g("einsatz_planschicht_person", K::Kraefte),
    g("einsatz_plan_wechsel", K::Kraefte),
    g("einsatz_plan_wechsel_person", K::Kraefte),
    g("einsatz_schichtmodell", K::Kraefte),
    g("einsatz_kraft_zeitachse", K::Kraefte),
    g("bereitstellungsraum", K::Kraefte),
    g("br_belegung", K::Kraefte),
    // Personen (Art. 9)
    g("einsatz_person", K::Personen),
    g("person_anlass", K::Personen),
    g("person_transport", K::Personen),
    g("person_sichtung", K::Personen),
    g("person_massnahme", K::Personen),
    g("person_verletzung", K::Personen),
    g("person_verlaufsnotiz", K::Personen),
    g("person_verbleib", K::Personen),
    g("person_uhs_belegung", K::Personen),
    g("person_abgleich", K::Personen),
    g("uhs", K::Personen),
    g("uhs_platz", K::Personen),
    // Betreuung
    g("evakuierungsbezirk", K::Betreuung),
    g("evakuierung_stand", K::Betreuung),
    g("haushalt", K::Betreuung),
    g("betreuungsstelle", K::Betreuung),
    g("betreuungsstelle_belegung", K::Betreuung),
    g("verpflegung_zeitfenster", K::Betreuung),
    g("verpflegungsstelle", K::Betreuung),
    g("verpflegung_zeitfenster_stelle", K::Betreuung),
    g("verpflegung_ausgabe", K::Betreuung),
    g("einsatz_unterkunft_richtwert", K::Betreuung),
    // Kommunikation und Fernmeldewesen
    g("meldung", K::Kommunikation),
    g("auftrag", K::Kommunikation),
    g("auftrag_empfaenger", K::Kommunikation),
    g("befehl", K::Kommunikation),
    g("befehl_verteiler", K::Kommunikation),
    g("lagebericht", K::Kommunikation),
    g("lagebericht_verteiler", K::Kommunikation),
    g("nachforderung", K::Kommunikation),
    g("infotelefon_anruf", K::Kommunikation),
    g("infotelefon_anruf_fassung", K::Kommunikation),
    g("chat_kanal", K::Kommunikation),
    g("chat_nachricht", K::Kommunikation),
    g("chat_erwaehnung", K::Kommunikation),
    g("kommunikation_status", K::Kommunikation),
    g("kommunikation_zustellung", K::Kommunikation),
    g("sprechgruppe", K::Kommunikation),
    g("einsatz_verbindung", K::Kommunikation),
    g("einsatz_kommunikation_stelle", K::Kommunikation),
    g("einsatz_kommunikation_verbindung", K::Kommunikation),
    g(
        "einsatz_kommunikation_stelle_sprechgruppe",
        K::Kommunikation,
    ),
    g("fernmeldeskizze_komponente", K::Kommunikation),
    g("fernmeldeskizze_komponente_sprechgruppe", K::Kommunikation),
    g("fernmeldeskizze_verbindung", K::Kommunikation),
    g("fernmeldeskizze_bereich", K::Kommunikation),
    // Fassungen der Fernmeldepläne (LLH-2604): ausgegeben am Führer, angesehen am Spiegel.
    g("fernmelde_fassung", K::Kommunikation),
    g("fernmeldeskizze_lage", K::Kommunikation),
    g("fernmeldeskizze_schriftfeld", K::Kommunikation),
    // Anhänge und ihre Verknüpfungen
    g("anhang", K::Anhaenge),
    g("karte_hintergrundbild_daten", K::Anhaenge),
    g("karte_fremdebene_daten", K::Anhaenge),
    g("karte_fremdebene_stand", K::Anhaenge),
    g("uhs_plan", K::Anhaenge),
    g("einsatz_dokument", K::Anhaenge),
    g("dokument_eingang", K::Anhaenge),
    g("einsatz_schaden_anhang", K::Anhaenge),
    g("einsatz_tier_anhang", K::Anhaenge),
    g("uhs_anhang", K::Anhaenge),
    g("einsatz_person_anhang", K::Anhaenge),
    g("lagebericht_anlage", K::Anhaenge),
    g("befehl_anlage", K::Anhaenge),
    g("etb_eintrag_anhang", K::Anhaenge),
    g("chat_nachricht_anhang", K::Anhaenge),
];

/// Einsatztabellen, die nicht gespiegelt werden, mit Grund (D3).
pub const AUSGENOMMEN: &[(&str, &str)] = &[
    (
        "ortung_kopplung",
        "Lokale Betriebsangabe der führenden Seite (ADR-0103, ADR-0109): die Position kommt über das Einsatzfahrzeug in den Spiegel",
    ),
    (
        "helfer_vermittlung_ausgang",
        "Meldungen des Hubs an das ELW gehören zu dieser Kopplung und werden quittiert (LLH-2392)",
    ),
    (
        "helfer_sichtung_ausgang",
        "Sichtungen der Helfer-App auf dem Weg an das ELW gehören zu dieser Kopplung und werden quittiert (LLH-2450)",
    ),
    (
        "helfer_sichtung_fern",
        "Antworten des ELW auf vermittelte Sichtungen gehören zu dieser Kopplung und werden quittiert (LLH-2450)",
    ),
    (
        "ausgang",
        "Zustellung ist an die Instanz mit Anbindung und Geheimnis gebunden; der Versand steht über das ETB im Spiegel",
    ),
    (
        "meldung_vorschlag",
        "Vorschläge von Fremdsystemen hängen an der Instanz des Zugangs (LLH-2112)",
    ),
    (
        "einsatzvorschlag",
        "Einsatzvorschläge aus Alarmmeldungen hängen an der Instanz des Zugangs; Annahme und Verknüpfung stehen über das ETB im Spiegel (LLH-1192)",
    ),
    (
        "ausgang_teil",
        "Gesendete Teile eines Versands gehören zur Zustellung der Instanz mit Anbindung, wie `ausgang`",
    ),
    (
        "person_zugriff_audit",
        "Zugriffsprotokoll: jede Instanz protokolliert ihre eigenen Zugriffe",
    ),
    (
        "anhang_zugriff_audit",
        "Zugriffsprotokoll: jede Instanz protokolliert ihre eigenen Zugriffe",
    ),
    ("etb_lesemarke", "Lesestand einer Person an dieser Instanz"),
    (
        "maschinenzugang_freigabe",
        "Zugänge von Fremdsystemen hängen an einer Instanz (LLH-1638, ADR-0113)",
    ),
    (
        "lagebild_freigabe",
        "Externe Links gelten an der Instanz, die sie ausgibt (LLH-1496)",
    ),
    (
        "lagebild_abruf",
        "Externe Links gelten an der Instanz, die sie ausgibt (LLH-1496)",
    ),
    (
        "dokument_eingang_anzeige",
        "QR-Zugang gilt an der Instanz, die ihn zeigt (LLH-2292, ADR-0173)",
    ),
    (
        "dokument_eingang_code",
        "QR-Zugang gilt an der Instanz, die ihn zeigt (LLH-2292, ADR-0173)",
    ),
    (
        "benachrichtigung",
        "Zustellstand je Instanz: jede Instanz führt ihre eigenen Hinweise (Nachtrag 10.11.2026)",
    ),
    (
        "hinweis_ausgang",
        "Ausgang der Hinweise an den Hub; der Anlass reist im Paket (LLH-1495)",
    ),
    (
        "plan_wechsel_hinweis",
        "Merker, welcher Wechselpunkt sich an dieser Instanz schon gemeldet hat; Hinweise führt jede Instanz selbst (LLH-2277)",
    ),
    (
        "einsatz_speicher_hinweis",
        "Merker des Speicherhinweises der Instanz, die die Dateien hält (LLH-2238)",
    ),
    (
        "einsatz_bruchstelle_hinweis",
        "Merker des Hinweises zur offenen Bruchstelle; die Bruchstelle gilt an der abgelösten Instanz (LLH-2486)",
    ),
    (
        "mitarbeit_nachtrag",
        "Ausgang der Mitarbeit-Nachträge an den Führer; der Nachtrag reist im Paket (LLH-2007)",
    ),
    (
        "maschine_ereignis",
        "Ausgang an Fremdsysteme gilt an der Instanz, die ihn ausgibt (LLH-1655)",
    ),
    (
        "adapter_einsatz",
        "Adapter samt Zugangsdaten hängen an einer Instanz; ihre Zuschaltung ebenso (LLH-2105)",
    ),
    ("geraet_kopplung", "Geräte hängen an einer Instanz"),
    ("geraet_kopplungscode", "Geräte hängen an einer Instanz"),
    ("geraet_kopplung_ereignis", "Geräte hängen an einer Instanz"),
    (
        "helfer_push_anmeldung",
        "Push-Anmeldungen hängen an einer Helfer-Kopplung dieser Instanz",
    ),
    (
        "helfer_einladung",
        "Helfer koppeln sich an der Instanz, die einlädt",
    ),
    (
        "helfer_alarm",
        "Alarme hängen an den Helfergeräten dieser Instanz (LLH-2566)",
    ),
    (
        "helfer_alarm_gruppe",
        "Alarme hängen an den Helfergeräten dieser Instanz (LLH-2566)",
    ),
    (
        "helfer_alarm_empfaenger",
        "Alarme hängen an den Helfergeräten dieser Instanz (LLH-2566)",
    ),
    ("session", "Sitzungen hängen an einer Instanz"),
    (
        "web_push_abo",
        "Push-Abos hängen an einer Sitzung dieser Instanz",
    ),
    ("demo_import", "Demo-Daten werden nicht gespiegelt (D6)"),
    ("demo_herkunft", "Demo-Daten werden nicht gespiegelt (D6)"),
    (
        "aufbewahrung_loeschprotokoll",
        "Löschprotokoll dieser Instanz; das Lebensende kommt als eigene Nachricht (LLH-1494)",
    ),
    (
        "einsatz_abraeumen",
        "Merker dieser Instanz für das Abräumen",
    ),
    (
        "einsatz_verwahrung",
        "Stand der Übergabe an dieser Instanz; die Quittung kommt im Paket",
    ),
    (
        "einsatz_archiv",
        "Archiv der verwahrenden Instanz; verschlüsselt an die Schlüssel ihrer Org (LLH-1494)",
    ),
    (
        "einsatz_archiv_eingespielt",
        "Eingespieltes Archiv dieser Instanz; der Einsatz ist ein beendeter Spiegel (LLH-1494)",
    ),
    (
        "archiv_konto",
        "Platzhalter-Konten eines eingespielten Archivs an dieser Instanz (LLH-1494)",
    ),
    (
        "verwahrung_angenommen",
        "Stand der Annahme an der verwahrenden Instanz; nur sie vergleicht ihn",
    ),
    (
        "schwaerzung_antrag",
        "Löschersuchen wirkt beim Führer; die Schwärzung kommt über das Log",
    ),
    (
        "einsatz_aufbewahrung_kategorie",
        "Fristen gelten am Führer; zur Verwahrung kommen sie mit dem Lebensende (LLH-1494)",
    ),
    ("einsatz_aenderung", "Verwaltung des Spiegels selbst"),
    ("einsatz_spiegel", "Verwaltung des Spiegels selbst"),
    ("spiegel_herkunft", "Verwaltung des Spiegels selbst"),
    ("spiegel_neu_vergeben", "Verwaltung des Spiegels selbst"),
    ("spiegel_katalog", "Verwaltung des Spiegels selbst"),
    ("spiegel_ausgelassen", "Verwaltung des Spiegels selbst"),
    ("spiegel_ziel", "Verwaltung des Spiegels selbst"),
    ("spiegel_anhang", "Verwaltung des Spiegels selbst"),
    (
        "spiegel_antrag",
        "Anträge gehen als Antrag zum Führer, nicht als Zeile",
    ),
    (
        "spiegel_antrag_herkunft",
        "Herkunft eines ausgeführten Antrags; bleibt beim Führer (LLH-2183)",
    ),
    (
        "spiegel_anhang_teil",
        "Inhalt auf dem Weg; gilt erst in seiner Zeile",
    ),
    (
        "einsatz_fuehrung",
        "Führungsakten tauscht die Meldung selbst aus (LLH-1491); jede Instanz führt ihre Sicht",
    ),
    (
        "einsatz_fuehrung_verlauf",
        "Verlauf der Führungsakte; reist mit ihr über die Meldung (LLH-1491)",
    ),
    (
        "einsatz_schwaerzung_marke",
        "Schwärzungsmarken, die diese Instanz kannte (LLH-1649); die aktuelle reist am Kopf",
    ),
    (
        "einsatz_bruchstelle",
        "Sicherung der eigenen Seite beim Führungswechsel (LLH-1641); bleibt an dieser Instanz",
    ),
];

/// Die Kategorie einer gespiegelten Tabelle.
pub fn kategorie(tabelle: &str) -> Option<K> {
    GESPIEGELT
        .iter()
        .find(|g| g.tabelle == tabelle)
        .map(|g| g.kategorie)
}

/// Wie eine Zeile der Tabelle ihren Einsatz findet (aus der Schwärzungs-Registry).
pub fn scoping(tabelle: &str) -> Scoping {
    registry::TABELLEN
        .iter()
        .find(|r| r.tabelle == tabelle)
        .map(|r| r.scoping)
        .unwrap_or_else(|| panic!("{tabelle} fehlt in der Schwärzungs-Registry"))
}

/// Wie eine Zeile ihrer Tabelle eindeutig heißt (D1).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Schluessel {
    /// Eine Primärschlüsselspalte, als Text.
    Spalte(String),
    /// Mehrere Primärschlüsselspalten, als JSON-Array.
    Spalten(Vec<String>),
    /// Kein deklarierter Primärschlüssel: die `rowid`.
    Rowid,
}

impl Schluessel {
    /// Ausdruck für den Schlüssel der Zeile `zeile` (`NEW`, `OLD` oder ein Alias).
    pub fn ausdruck(&self, zeile: &str) -> String {
        match self {
            Schluessel::Spalte(s) => format!("CAST({zeile}.{s} AS TEXT)"),
            Schluessel::Spalten(s) => {
                let teile: Vec<String> = s.iter().map(|s| format!("{zeile}.{s}")).collect();
                format!("json_array({})", teile.join(", "))
            }
            Schluessel::Rowid => format!("CAST({zeile}.rowid AS TEXT)"),
        }
    }

    /// Bedingung „Zeile hat diesen Schlüssel“ mit genau einem `?` (der Schlüssel als Text). Eine
    /// Spalte und die rowid vergleicht sie direkt, damit SQLite den Index nimmt (ein `CAST` liest
    /// die ganze Tabelle); der Text wird dabei nach der Affinität der Spalte gewandelt.
    pub fn gleich(&self, zeile: &str) -> String {
        self.gleich_wie(zeile, "?")
    }

    /// Wie [`Self::gleich`], aber mit dem Schlüssel als Text aus `wert` (etwa einer Spalte einer
    /// äußeren Abfrage) statt aus einem Parameter.
    pub fn gleich_wie(&self, zeile: &str, wert: &str) -> String {
        match self {
            Schluessel::Spalte(s) => format!("{zeile}.{s} = {wert}"),
            Schluessel::Rowid => format!("{zeile}.rowid = {wert}"),
            Schluessel::Spalten(_) => format!("{} = {wert}", self.ausdruck(zeile)),
        }
    }
}

/// Ob `name` ein Bezeichner ist, wie ihn die Migrationen vergeben (`^[a-z_][a-z0-9_]*$`). Nur
/// solche Namen aus einem Schema setzt der Spiegel in SQL ein (LLH-2186): ein Name mit `"` oder
/// Leerzeichen verließe sonst seine Stelle im Text.
pub fn ist_bezeichner(name: &str) -> bool {
    let mut zeichen = name.bytes();
    zeichen
        .next()
        .is_some_and(|b| b.is_ascii_lowercase() || b == b'_')
        && zeichen.all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

/// Prüft einen Namen aus dem Schema mit [`ist_bezeichner`]; sonst ein Fehler mit Tabelle und
/// Namen.
pub fn pruefe_bezeichner(tabelle: &str, name: &str) -> Result<(), sqlx::Error> {
    if ist_bezeichner(name) {
        Ok(())
    } else {
        Err(sqlx::Error::Protocol(format!(
            "Schema: Spalte {name:?} in {tabelle} ist kein zulässiger Bezeichner"
        )))
    }
}

/// `name` in doppelten Anführungszeichen, ein enthaltenes `"` verdoppelt.
pub fn angefuehrt(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// Liest den Primärschlüssel einer Tabelle aus dem Schema. Ein Schlüsselname, der kein
/// Bezeichner ist ([`ist_bezeichner`]), ist ein Fehler: [`Schluessel::ausdruck`] setzt ihn
/// ohne Anführung ein, so wie die Trigger der Migrationen ihn tragen.
pub async fn schluessel(
    conn: &mut SqliteConnection,
    tabelle: &str,
) -> Result<Schluessel, sqlx::Error> {
    let mut pk: Vec<(i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT pk, name FROM pragma_table_info('{tabelle}') WHERE pk > 0"
    )))
    .fetch_all(conn)
    .await?;
    for (_, name) in &pk {
        pruefe_bezeichner(tabelle, name)?;
    }
    pk.sort();
    Ok(match pk.len() {
        0 => Schluessel::Rowid,
        1 => Schluessel::Spalte(pk.remove(0).1),
        _ => Schluessel::Spalten(pk.into_iter().map(|(_, n)| n).collect()),
    })
}

/// Ausdruck für die `einsatz_id` der Zeile `zeile` nach dem Scoping der Tabelle.
pub fn einsatz_ausdruck(scoping: Scoping, zeile: &str) -> String {
    match scoping {
        Scoping::SelbstId => format!("{zeile}.id"),
        Scoping::EinsatzId => format!("{zeile}.einsatz_id"),
        Scoping::UeberParent { fk, parent } => {
            format!("(SELECT einsatz_id FROM {parent} WHERE id = {zeile}.{fk})")
        }
    }
}

/// Log- und Schutz-Trigger einer gespiegelten Tabelle (D1, D10), so wie sie in der Migration
/// stehen. Der Schutz greift erst mit der Tabelle `einsatz_spiegel`; deshalb liefert
/// `mit_schutz = false` nur die Log-Trigger.
pub fn trigger_sql(tabelle: &str, sc: Scoping, k: &Schluessel, mit_schutz: bool) -> String {
    let t = tabelle;
    let (en, eo) = (einsatz_ausdruck(sc, "NEW"), einsatz_ausdruck(sc, "OLD"));
    let (kn, ko) = (k.ausdruck("NEW"), k.ausdruck("OLD"));
    let gibt = |e: &str| format!("EXISTS (SELECT 1 FROM einsatz WHERE id = {e})");
    let mut sql = String::new();
    let frei = "NOT EXISTS (SELECT 1 FROM spiegel_uebernahme)";
    // Eine ID, die SQLite nach dem Löschen neu vergibt, ist eine neue Zeile (LLH-1893): Legt diese
    // Instanz sie selbst an, fällt eine Herkunft unter dieser ID in ihrem Einsatz. In einem
    // anderen Einsatz bleibt sie (LLH-2228, die Herkunft ist je Einsatz eindeutig): Dort trägt
    // die Löschung der alten Zeile mit ihr den Schlüssel des Gegenübers
    // (`fuehrung::gegen_hinaus`). Stand die ID in diesem Einsatz schon im Log, merkt sich
    // `spiegel_neu_vergeben` die Neuvergabe samt dem fremden Schlüssel der alten Zeile: Ihre
    // Löschung hat die neue Zeile im Log verdrängt, und nur so ersetzt die neue sie beim
    // Gegenüber (`fuehrung::gegen_hinaus`). Eine weitere Neuvergabe behält ihn. Nur für den
    // Ersatzschlüssel `id`; eine neue Einsatz-ID vergibt `einsatz::repo::naechste_id` nie neu.
    let merken = if sc != Scoping::SelbstId && *k == Schluessel::Spalte("id".into()) {
        format!(
            "INSERT OR REPLACE INTO spiegel_neu_vergeben (einsatz_id, art, lokaler_schluessel, \
             fremder_schluessel) SELECT {en}, '{t}', {kn}, COALESCE((SELECT fremder_schluessel \
             FROM spiegel_herkunft WHERE einsatz_id = {en} AND art = '{t}' AND lokaler_schluessel = {kn}), \
             (SELECT fremder_schluessel FROM spiegel_neu_vergeben WHERE einsatz_id = {en} AND art = '{t}' \
             AND lokaler_schluessel = {kn})) WHERE {frei} AND EXISTS (SELECT 1 FROM einsatz_aenderung \
             WHERE einsatz_id = {en} AND art = '{t}' AND schluessel = {kn});\n    \
             DELETE FROM spiegel_herkunft WHERE {frei} AND einsatz_id = {en} AND art = '{t}' \
             AND lokaler_schluessel = {kn};\n    "
        )
    } else {
        String::new()
    };
    // Das Log ist je Einsatz eindeutig: eine Kennung, die SQLite nach dem Löschen neu vergibt,
    // verdrängt die Löschung in einem anderen Einsatz nicht.
    sql.push_str(&format!(
        "CREATE TRIGGER {t}_spiegellog_i AFTER INSERT ON {t} WHEN {gn} BEGIN\n    \
         {merken}DELETE FROM einsatz_aenderung WHERE einsatz_id = {en} AND art = '{t}' AND schluessel = {kn};\n    \
         INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) VALUES ({en}, '{t}', {kn});\nEND;\n",
        gn = gibt(&en)
    ));
    sql.push_str(&format!(
        "CREATE TRIGGER {t}_spiegellog_u AFTER UPDATE ON {t} BEGIN\n    \
         DELETE FROM einsatz_aenderung WHERE art = '{t}' AND ((einsatz_id = {eo} AND schluessel = {ko}) \
         OR (einsatz_id = {en} AND schluessel = {kn}));\n    \
         INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT {eo}, '{t}', {ko} \
         WHERE ({ko} IS NOT {kn} OR {eo} IS NOT {en}) AND {go};\n    \
         INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT {en}, '{t}', {kn} \
         WHERE {gn};\nEND;\n",
        go = gibt(&eo),
        gn = gibt(&en)
    ));
    if sc == Scoping::SelbstId {
        // Mit dem Einsatz gehen seine Logzeilen; die Kinder, die per CASCADE folgen, finden
        // ihren Einsatz nicht mehr und schreiben nichts.
        sql.push_str(&format!(
            "CREATE TRIGGER {t}_spiegellog_d AFTER DELETE ON {t} BEGIN\n    \
             DELETE FROM einsatz_aenderung WHERE einsatz_id = OLD.id;\nEND;\n"
        ));
    } else {
        // Folgt ein Kind seinem Elternteil per CASCADE, ist das Elternteil schon fort: dann
        // nennt dessen eben geschriebene Löschung im Log den Einsatz.
        let eo = match sc {
            Scoping::UeberParent { fk, parent } => format!(
                "COALESCE({eo}, (SELECT einsatz_id FROM einsatz_aenderung WHERE art = '{parent}' \
                 AND schluessel = CAST(OLD.{fk} AS TEXT) ORDER BY stand DESC LIMIT 1))"
            ),
            _ => eo.clone(),
        };
        sql.push_str(&format!(
            "CREATE TRIGGER {t}_spiegellog_d AFTER DELETE ON {t} BEGIN\n    \
             DELETE FROM einsatz_aenderung WHERE einsatz_id = {eo} AND art = '{t}' AND schluessel = {ko};\n    \
             INSERT INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT {eo}, '{t}', {ko} \
             WHERE {go};\nEND;\n",
            go = gibt(&eo)
        ));
    }
    if mit_schutz {
        let spiegel =
            |e: &str| format!("EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = {e})");
        let abbruch = format!(
            "BEGIN SELECT RAISE(ABORT, '{}'); END;\n",
            super::SCHUTZ_NACHRICHT
        );
        sql.push_str(&format!(
            "CREATE TRIGGER {t}_spiegelschutz_i BEFORE INSERT ON {t} WHEN {frei} AND {sn} {abbruch}",
            sn = spiegel(&en)
        ));
        sql.push_str(&format!(
            "CREATE TRIGGER {t}_spiegelschutz_u BEFORE UPDATE ON {t} WHEN {frei} AND ({so} OR {sn}) {abbruch}",
            so = spiegel(&eo),
            sn = spiegel(&en)
        ));
        sql.push_str(&format!(
            "CREATE TRIGGER {t}_spiegelschutz_d BEFORE DELETE ON {t} WHEN {frei} AND {so} {abbruch}",
            so = spiegel(&eo)
        ));
    }
    sql
}

/// Grundstock (D1): trägt jede bestehende Zeile der Tabelle einmal ins Log ein.
pub fn grundstock_sql(tabelle: &str, sc: Scoping, k: &Schluessel) -> String {
    let e = einsatz_ausdruck(sc, "z");
    format!(
        "INSERT OR IGNORE INTO einsatz_aenderung (einsatz_id, art, schluessel) SELECT {e}, '{tabelle}', {k} \
         FROM {tabelle} AS z WHERE EXISTS (SELECT 1 FROM einsatz WHERE id = {e});\n",
        k = k.ausdruck("z")
    )
}

/// Alle Trigger und der Grundstock als Text der Migration, für [`GESPIEGELT`] in dieser
/// Reihenfolge. Nur für den Generator-Test und das Erzeugen der Migration.
pub async fn migration_sql(
    conn: &mut SqliteConnection,
    mit_schutz: bool,
) -> Result<String, sqlx::Error> {
    let mut sql = String::new();
    let mut grundstock = String::new();
    for g in GESPIEGELT {
        let k = schluessel(conn, g.tabelle).await?;
        sql.push_str(&format!("-- {}\n", g.tabelle));
        sql.push_str(&trigger_sql(g.tabelle, scoping(g.tabelle), &k, mit_schutz));
        grundstock.push_str(&grundstock_sql(g.tabelle, scoping(g.tabelle), &k));
    }
    sql.push_str("\n-- Grundstock (D1): jede bestehende Zeile einmal als geändert.\n");
    sql.push_str(&grundstock);
    Ok(sql)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    /// LLH-2186: Nur Namen, wie die Migrationen sie vergeben, gelten als Bezeichner; die
    /// Anführung verdoppelt ein `"`, damit kein Name seine Stelle im SQL verlässt.
    #[test]
    fn nur_namen_der_migrationen_sind_bezeichner() {
        for gut in ["id", "einsatz_id", "_x", "spalte2"] {
            assert!(ist_bezeichner(gut), "{gut}");
        }
        for schlecht in ["", "2a", "Id", "a b", "a\"b", "a;b", "a-b", "ä", "a)"] {
            assert!(!ist_bezeichner(schlecht), "{schlecht}");
        }
        assert_eq!(angefuehrt("id"), "\"id\"");
        assert_eq!(angefuehrt("a\"b"), "\"a\"\"b\"");
    }

    /// LLH-2186: Ein Primärschlüssel, dessen Name kein Bezeichner ist, ist ein Fehler, denn
    /// [`Schluessel::ausdruck`] setzt ihn ohne Anführung ein.
    #[tokio::test]
    async fn ein_schluessel_mit_fremdem_namen_ist_ein_fehler() {
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        sqlx::query("CREATE TABLE fremd (\"a\"\" OR 1=1 --\" INTEGER PRIMARY KEY)")
            .execute(&mut *conn)
            .await
            .unwrap();
        assert!(schluessel(&mut conn, "fremd").await.is_err());
        assert_eq!(
            schluessel(&mut conn, "etb_eintrag").await.unwrap(),
            Schluessel::Spalte("id".into())
        );
    }

    #[test]
    fn jede_einsatztabelle_ist_eingeordnet() {
        let registry: HashSet<&str> = registry::TABELLEN.iter().map(|r| r.tabelle).collect();
        let mut gesehen = HashSet::new();
        for t in GESPIEGELT
            .iter()
            .map(|g| g.tabelle)
            .chain(AUSGENOMMEN.iter().map(|(t, _)| *t))
        {
            assert!(gesehen.insert(t), "{t} steht doppelt");
            assert!(
                registry.contains(t),
                "{t} kennt die Schwärzungs-Registry nicht"
            );
        }
        for t in &registry {
            assert!(
                gesehen.contains(t),
                "{t} ist weder gespiegelt noch ausgenommen (spiegel::art)"
            );
        }
    }

    #[test]
    fn spiegel_registry_kennt_ausgang_teil() {
        assert!(
            AUSGENOMMEN.iter().any(|(t, _)| *t == "ausgang_teil"),
            "ausgang_teil gehört wie ausgang zu den Ausgenommenen"
        );
    }

    #[test]
    fn eine_eltern_tabelle_wird_mitgespiegelt() {
        for g in GESPIEGELT {
            if let Scoping::UeberParent { parent, .. } = scoping(g.tabelle) {
                assert!(
                    kategorie(parent).is_some(),
                    "{} hängt an {parent}, das nicht gespiegelt wird",
                    g.tabelle
                );
            }
        }
    }

    /// Org 1, ein Konto, ein Einsatz mit einer UHS und einem Platz (Kind über die Elternzeile).
    async fn einsatz_mit_uhs(pool: &sqlx::SqlitePool) -> (i64, i64, i64) {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Org')")
            .execute(pool)
            .await
            .unwrap();
        let konto: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, \
             aktiv, erstellt_at, org_rolle) VALUES (1, 'A', 'a' || abs(random()), 'x', 'keiner', 1, \
             '2026-11-10 00:00:00', 'keine') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let einsatz: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let uhs: i64 = sqlx::query_scalar(
            "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
             VALUES (?, 'sonstige', 'UHS 1', ?, ?) RETURNING id",
        )
        .bind(einsatz)
        .bind(konto)
        .bind(konto)
        .fetch_one(pool)
        .await
        .unwrap();
        let platz: i64 = sqlx::query_scalar(
            "INSERT INTO uhs_platz (uhs_id, typ, bezeichnung) VALUES (?, 'bett', 'Bett 1') RETURNING id",
        )
        .bind(uhs)
        .fetch_one(pool)
        .await
        .unwrap();
        (einsatz, uhs, platz)
    }

    /// Markiert einen Einsatz als Spiegel, wie es nur die Übernahme tut: unter dem Merker.
    async fn als_spiegel(pool: &sqlx::SqlitePool, einsatz: i64) {
        let mut tx = pool.begin().await.unwrap();
        sqlx::query("INSERT INTO spiegel_uebernahme (id) VALUES (1)")
            .execute(&mut *tx)
            .await
            .unwrap();
        let fehler = sqlx::query(
            "INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung) VALUES (?, 'x/' || ?)",
        )
        .bind(einsatz)
        .bind(einsatz)
        .execute(&mut *tx)
        .await;
        fehler.unwrap();
        sqlx::query("DELETE FROM spiegel_uebernahme")
            .execute(&mut *tx)
            .await
            .unwrap();
        tx.commit().await.unwrap();
    }

    async fn stand(pool: &sqlx::SqlitePool, art: &str, schluessel: i64) -> Option<(i64, i64)> {
        sqlx::query_as(
            "SELECT stand, einsatz_id FROM einsatz_aenderung WHERE art = ? AND schluessel = ?",
        )
        .bind(art)
        .bind(schluessel.to_string())
        .fetch_optional(pool)
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn jede_aenderung_erhoeht_den_stand_und_haelt_eine_zeile() {
        let pool = crate::db::test_pool().await;
        let (einsatz, uhs, platz) = einsatz_mit_uhs(&pool).await;
        let (s1, e) = stand(&pool, "uhs_platz", platz)
            .await
            .expect("Anlegen loggt");
        assert_eq!(
            e, einsatz,
            "Kind findet seinen Einsatz über die Elternzeile"
        );
        sqlx::query("UPDATE uhs_platz SET bezeichnung = 'Bett 2' WHERE id = ?")
            .bind(platz)
            .execute(&pool)
            .await
            .unwrap();
        let (s2, _) = stand(&pool, "uhs_platz", platz).await.unwrap();
        assert!(s2 > s1, "Ändern erhöht den Stand");
        // Schwärzen ist ein UPDATE wie jedes andere.
        sqlx::query("UPDATE einsatz SET sachverhalt = NULL WHERE id = ?")
            .bind(einsatz)
            .execute(&pool)
            .await
            .unwrap();
        assert!(stand(&pool, "einsatz", einsatz).await.unwrap().0 > s2);
        let zeilen: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM einsatz_aenderung WHERE art = 'uhs_platz' AND schluessel = ?",
        )
        .bind(platz.to_string())
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(zeilen, 1, "je Zeile genau eine Logzeile");
        sqlx::query("DELETE FROM uhs_platz WHERE id = ?")
            .bind(platz)
            .execute(&pool)
            .await
            .unwrap();
        let (s3, _) = stand(&pool, "uhs_platz", platz)
            .await
            .expect("Löschen loggt");
        assert!(s3 > s2, "hartes Löschen erhöht den Stand");
        // Löschen der Elternzeile nimmt die Kinder per CASCADE mit, ohne Fehler.
        sqlx::query("INSERT INTO uhs_platz (uhs_id, typ, bezeichnung) VALUES (?, 'bett', 'B')")
            .bind(uhs)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("DELETE FROM uhs WHERE id = ?")
            .bind(uhs)
            .execute(&pool)
            .await
            .unwrap();
        assert!(stand(&pool, "uhs", uhs).await.is_some());
        // Mit dem Einsatz gehen seine Logzeilen.
        sqlx::query("DELETE FROM einsatz WHERE id = ?")
            .bind(einsatz)
            .execute(&pool)
            .await
            .unwrap();
        let rest: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_aenderung WHERE einsatz_id = ?")
                .bind(einsatz)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(rest, 0);
    }

    /// Review LLH-1492: SQLite vergibt die Kennung einer gelöschten Zeile neu. Das Log ist je
    /// Einsatz eindeutig, damit die Löschung im einen Einsatz nicht verschwindet, und ein Kind,
    /// das seinem Elternteil per CASCADE folgt, loggt seine Löschung über dessen Logzeile.
    #[tokio::test]
    async fn neu_vergebene_kennung_verdraengt_keine_loeschung_und_kinder_folgen_dem_elternteil() {
        let pool = crate::db::test_pool().await;
        let (a, uhs_a, platz) = einsatz_mit_uhs(&pool).await;
        let (b, uhs_b, _) = einsatz_mit_uhs(&pool).await;
        let log = |einsatz: i64, art: &'static str, schluessel: i64| {
            let pool = pool.clone();
            async move {
                sqlx::query_scalar::<_, i64>(
                    "SELECT COUNT(*) FROM einsatz_aenderung WHERE einsatz_id = ? AND art = ? \
                     AND schluessel = ?",
                )
                .bind(einsatz)
                .bind(art)
                .bind(schluessel.to_string())
                .fetch_one(&pool)
                .await
                .unwrap()
            }
        };
        sqlx::query("DELETE FROM uhs_platz WHERE id = ?")
            .bind(platz)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO uhs_platz (id, uhs_id, typ, bezeichnung) VALUES (?, ?, 'bett', 'N')",
        )
        .bind(platz)
        .bind(uhs_b)
        .execute(&pool)
        .await
        .unwrap();
        assert_eq!(log(a, "uhs_platz", platz).await, 1, "Löschung in A bleibt");
        assert_eq!(log(b, "uhs_platz", platz).await, 1, "neue Zeile in B");

        let kind: i64 = sqlx::query_scalar(
            "INSERT INTO uhs_platz (uhs_id, typ, bezeichnung) VALUES (?, 'bett', 'K') RETURNING id",
        )
        .bind(uhs_a)
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query("DELETE FROM uhs WHERE id = ?")
            .bind(uhs_a)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(
            log(a, "uhs_platz", kind).await,
            1,
            "das Kind loggt seine Löschung beim Einsatz des Elternteils"
        );
    }

    /// Herkunft und Merker einer Zeile von `uhs_platz` (Ersatzschlüssel `id`).
    async fn herkunft_und_merker(
        pool: &sqlx::SqlitePool,
        platz: i64,
    ) -> (i64, Option<(i64, Option<String>)>) {
        let herkunft: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM spiegel_herkunft WHERE art = 'uhs_platz' \
             AND lokaler_schluessel = ?",
        )
        .bind(platz.to_string())
        .fetch_one(pool)
        .await
        .unwrap();
        let merker = sqlx::query_as(
            "SELECT einsatz_id, fremder_schluessel FROM spiegel_neu_vergeben WHERE art = 'uhs_platz' \
             AND lokaler_schluessel = ?",
        )
        .bind(platz.to_string())
        .fetch_optional(pool)
        .await
        .unwrap();
        (herkunft, merker)
    }

    /// Löscht den Platz, hält eine Herkunft auf ihn fest und legt unter derselben ID einen neuen
    /// an, auf Wunsch unter dem Merker der Übernahme.
    async fn platz_neu_vergeben(
        pool: &sqlx::SqlitePool,
        einsatz: i64,
        uhs: i64,
        platz: i64,
        unter_merker: bool,
    ) {
        sqlx::query(
            "INSERT INTO spiegel_herkunft (einsatz_id, art, fremder_schluessel, lokaler_schluessel) \
             VALUES (?, 'uhs_platz', '77', ?)",
        )
        .bind(einsatz)
        .bind(platz.to_string())
        .execute(pool)
        .await
        .unwrap();
        sqlx::query("DELETE FROM uhs_platz WHERE id = ?")
            .bind(platz)
            .execute(pool)
            .await
            .unwrap();
        let mut tx = pool.begin().await.unwrap();
        if unter_merker {
            sqlx::query("INSERT INTO spiegel_uebernahme (id) VALUES (1)")
                .execute(&mut *tx)
                .await
                .unwrap();
        }
        sqlx::query(
            "INSERT INTO uhs_platz (id, uhs_id, typ, bezeichnung) VALUES (?, ?, 'bett', 'Neu')",
        )
        .bind(platz)
        .bind(uhs)
        .execute(&mut *tx)
        .await
        .unwrap();
        sqlx::query("DELETE FROM spiegel_uebernahme")
            .execute(&mut *tx)
            .await
            .unwrap();
        tx.commit().await.unwrap();
    }

    /// LLH-1893: Eine Zeile, die diese Instanz unter einer schon vergebenen ID anlegt, ist nicht
    /// die Zeile, auf die eine ältere Herkunft zeigt. Die Herkunft fällt, und der Merker hält die
    /// Neuvergabe mit dem fremden Schlüssel der alten Zeile fest; eine weitere Neuvergabe behält
    /// ihn.
    #[tokio::test]
    async fn neu_vergebene_id_raeumt_die_herkunft_und_setzt_den_merker() {
        let pool = crate::db::test_pool().await;
        let (einsatz, uhs, platz) = einsatz_mit_uhs(&pool).await;
        platz_neu_vergeben(&pool, einsatz, uhs, platz, false).await;
        let erwartet = (0, Some((einsatz, Some("77".to_string()))));
        assert_eq!(herkunft_und_merker(&pool, platz).await, erwartet);
        sqlx::query("DELETE FROM uhs_platz WHERE id = ?")
            .bind(platz)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO uhs_platz (id, uhs_id, typ, bezeichnung) VALUES (?, ?, 'bett', 'Neu 2')",
        )
        .bind(platz)
        .bind(uhs)
        .execute(&pool)
        .await
        .unwrap();
        assert_eq!(herkunft_und_merker(&pool, platz).await, erwartet);
    }

    /// Unter dem Merker der Übernahme hält die Übernahme die Herkunft selbst nach.
    #[tokio::test]
    async fn unter_dem_merker_bleibt_die_herkunft() {
        let pool = crate::db::test_pool().await;
        let (einsatz, uhs, platz) = einsatz_mit_uhs(&pool).await;
        platz_neu_vergeben(&pool, einsatz, uhs, platz, true).await;
        assert_eq!(herkunft_und_merker(&pool, platz).await, (1, None));
    }

    /// Eine ID, die in diesem Einsatz noch nie vergeben war, setzt keinen Merker; Tabellen mit
    /// natürlichem Schlüssel und der Einsatz selbst kennen ihn gar nicht.
    #[tokio::test]
    async fn erste_vergabe_setzt_keinen_merker() {
        let pool = crate::db::test_pool().await;
        let (einsatz, _, platz) = einsatz_mit_uhs(&pool).await;
        assert_eq!(herkunft_und_merker(&pool, platz).await, (0, None));
        let merker: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM spiegel_neu_vergeben WHERE einsatz_id = ?")
                .bind(einsatz)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(merker, 0);
    }

    /// LLH-2228: Vergibt diese Instanz die ID in einem anderen Einsatz neu, bleibt die Herkunft
    /// der gelöschten Zeile in ihrem Einsatz stehen; nur mit ihr trägt deren Löschung dort den
    /// Schlüssel des Gegenübers. Eine Zeile, die unter dem Merker in einem dritten Einsatz unter
    /// derselben ID ankommt, bekommt ihre Herkunft daneben.
    #[tokio::test]
    async fn neuvergabe_in_anderem_einsatz_laesst_die_herkunft_stehen() {
        let pool = crate::db::test_pool().await;
        let (a, _, platz) = einsatz_mit_uhs(&pool).await;
        let (b, uhs_b, _) = einsatz_mit_uhs(&pool).await;
        let (c, uhs_c, _) = einsatz_mit_uhs(&pool).await;
        sqlx::query(
            "INSERT INTO spiegel_herkunft (einsatz_id, art, fremder_schluessel, lokaler_schluessel) \
             VALUES (?, 'uhs_platz', '77', ?)",
        )
        .bind(a)
        .bind(platz.to_string())
        .execute(&pool)
        .await
        .unwrap();
        let herkunft = |pool: sqlx::SqlitePool| async move {
            sqlx::query_as::<_, (i64, String)>(
                "SELECT einsatz_id, fremder_schluessel FROM spiegel_herkunft \
                 WHERE art = 'uhs_platz' AND lokaler_schluessel = ? ORDER BY einsatz_id",
            )
            .bind(platz.to_string())
            .fetch_all(&pool)
            .await
            .unwrap()
        };
        for uhs in [uhs_b, uhs_c] {
            sqlx::query("DELETE FROM uhs_platz WHERE id = ?")
                .bind(platz)
                .execute(&pool)
                .await
                .unwrap();
            let unter_merker = uhs == uhs_c;
            let mut tx = pool.begin().await.unwrap();
            if unter_merker {
                sqlx::query("INSERT INTO spiegel_uebernahme (id) VALUES (1)")
                    .execute(&mut *tx)
                    .await
                    .unwrap();
            }
            sqlx::query(
                "INSERT INTO uhs_platz (id, uhs_id, typ, bezeichnung) VALUES (?, ?, 'bett', 'Neu')",
            )
            .bind(platz)
            .bind(uhs)
            .execute(&mut *tx)
            .await
            .unwrap();
            if unter_merker {
                // So legt die Übernahme die Herkunft einer neuen Zeile an (`uebernehmen`).
                sqlx::query(
                    "INSERT OR REPLACE INTO spiegel_herkunft (einsatz_id, art, \
                     fremder_schluessel, lokaler_schluessel) VALUES (?, 'uhs_platz', '88', ?)",
                )
                .bind(c)
                .bind(platz.to_string())
                .execute(&mut *tx)
                .await
                .unwrap();
                sqlx::query("DELETE FROM spiegel_uebernahme")
                    .execute(&mut *tx)
                    .await
                    .unwrap();
            }
            tx.commit().await.unwrap();
        }
        assert_eq!(
            herkunft(pool.clone()).await,
            [(a, "77".to_string()), (c, "88".to_string())]
        );
        let merker: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM spiegel_neu_vergeben WHERE einsatz_id IN (?, ?)",
        )
        .bind(b)
        .bind(c)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(merker, 0, "in B und C stand die ID nie im Log");
    }

    /// LLH-2228 (Review vor dem PR): Ordnet `uebernimm_gegen` in A eine Zeile unter einer ID zu, die
    /// in X schon eine Herkunft trägt (die gelöschte Zeile von X, ID in A neu vergeben), bleibt die
    /// Herkunft in X stehen; mit ihr trägt die Löschung in X den Schlüssel des Gegenübers.
    #[tokio::test]
    async fn uebernimm_gegen_raeumt_nur_im_eigenen_einsatz() {
        let pool = crate::db::test_pool().await;
        let (x, _, _) = einsatz_mit_uhs(&pool).await;
        let (a, uhs_a, _) = einsatz_mit_uhs(&pool).await;
        sqlx::query(
            "INSERT INTO spiegel_herkunft (einsatz_id, art, fremder_schluessel, lokaler_schluessel) \
             VALUES (?, 'uhs', 'f1', ?)",
        )
        .bind(x)
        .bind(uhs_a.to_string())
        .execute(&pool)
        .await
        .unwrap();
        let schema = crate::instanz::spiegel::schema::schema().await.unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let zugeordnet = crate::instanz::spiegel::fuehrung::uebernimm_gegen(
            &mut conn,
            a,
            schema.tabelle("uhs").unwrap(),
            "f2",
            &uhs_a.to_string(),
        )
        .await
        .unwrap();
        assert!(zugeordnet);
        let herkunft: Vec<(i64, String)> = sqlx::query_as(
            "SELECT einsatz_id, fremder_schluessel FROM spiegel_herkunft WHERE art = 'uhs' \
             AND lokaler_schluessel = ? ORDER BY einsatz_id",
        )
        .bind(uhs_a.to_string())
        .fetch_all(&mut *conn)
        .await
        .unwrap();
        assert_eq!(herkunft, [(x, "f1".to_string()), (a, "f2".to_string())]);
    }

    /// LLH-2228 (Review vor dem PR): Eine Herkunft, die in A stehen bleibt, während die lokale ID
    /// in B neu vergeben ist, bildet einen Verweis in A nicht auf die Zeile in B ab.
    #[tokio::test]
    async fn herkunft_auf_eine_zeile_eines_anderen_einsatzes_bildet_nicht_ab() {
        use crate::instanz::spiegel::abbildung::einsatz_lokal_hier;
        let pool = crate::db::test_pool().await;
        let (a, uhs_a, _) = einsatz_mit_uhs(&pool).await;
        let (_, uhs_b, _) = einsatz_mit_uhs(&pool).await;
        for (fremd, lokal) in [("f-a", uhs_a), ("f-b", uhs_b)] {
            sqlx::query(
                "INSERT INTO spiegel_herkunft (einsatz_id, art, fremder_schluessel, \
                 lokaler_schluessel) VALUES (?, 'uhs', ?, ?)",
            )
            .bind(a)
            .bind(fremd)
            .bind(lokal.to_string())
            .execute(&pool)
            .await
            .unwrap();
        }
        let mut conn = pool.acquire().await.unwrap();
        assert_eq!(
            einsatz_lokal_hier(&mut conn, a, "uhs", "f-a")
                .await
                .unwrap(),
            Some(uhs_a.to_string())
        );
        assert_eq!(
            einsatz_lokal_hier(&mut conn, a, "uhs", "f-b")
                .await
                .unwrap(),
            None,
            "die Zeile liegt in B"
        );
        assert_eq!(
            einsatz_lokal_hier(&mut conn, a, "einsatz", "x")
                .await
                .unwrap(),
            None
        );
    }

    #[tokio::test]
    async fn ein_spiegel_ist_nur_unter_dem_merker_schreibbar() {
        let pool = crate::db::test_pool().await;
        let (einsatz, uhs, platz) = einsatz_mit_uhs(&pool).await;
        als_spiegel(&pool, einsatz).await;
        let spiegel: i64 = sqlx::query_scalar("SELECT spiegel FROM einsatz WHERE id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(
            spiegel, 1,
            "einsatz.spiegel folgt der Zeile in einsatz_spiegel"
        );
        let fehler = |r: Result<sqlx::sqlite::SqliteQueryResult, sqlx::Error>| {
            let e = r.expect_err("am Spiegel gesperrt");
            assert!(
                e.to_string()
                    .contains(crate::instanz::spiegel::SCHUTZ_NACHRICHT),
                "{e}"
            );
        };
        fehler(
            sqlx::query("UPDATE uhs_platz SET bezeichnung = 'X' WHERE id = ?")
                .bind(platz)
                .execute(&pool)
                .await,
        );
        fehler(
            sqlx::query("INSERT INTO uhs_platz (uhs_id, typ, bezeichnung) VALUES (?, 'bett', 'B')")
                .bind(uhs)
                .execute(&pool)
                .await,
        );
        fehler(
            sqlx::query("DELETE FROM uhs WHERE id = ?")
                .bind(uhs)
                .execute(&pool)
                .await,
        );
        fehler(
            sqlx::query("UPDATE einsatz SET bezeichnung = 'X' WHERE id = ?")
                .bind(einsatz)
                .execute(&pool)
                .await,
        );
        let mut tx = pool.begin().await.unwrap();
        sqlx::query("INSERT INTO spiegel_uebernahme (id) VALUES (1)")
            .execute(&mut *tx)
            .await
            .unwrap();
        sqlx::query("UPDATE uhs_platz SET bezeichnung = 'X' WHERE id = ?")
            .bind(platz)
            .execute(&mut *tx)
            .await
            .expect("unter dem Merker schreibbar");
        sqlx::query("DELETE FROM spiegel_uebernahme")
            .execute(&mut *tx)
            .await
            .unwrap();
        tx.commit().await.unwrap();
        // Ein anderer Einsatz bleibt frei.
        let (_, _, frei) = einsatz_mit_uhs(&pool).await;
        sqlx::query("UPDATE uhs_platz SET bezeichnung = 'Y' WHERE id = ?")
            .bind(frei)
            .execute(&pool)
            .await
            .expect("eigener Einsatz schreibbar");
    }

    /// Erzeugt den Trigger-Teil der Migration (nur von Hand):
    /// `SPIEGEL_SQL=<pfad> cargo test --lib spiegel::art::tests::erzeuge_migration -- --ignored`
    #[tokio::test]
    #[ignore]
    async fn erzeuge_migration() {
        let pfad = std::env::var("SPIEGEL_SQL").expect("SPIEGEL_SQL setzen");
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        std::fs::write(pfad, migration_sql(&mut conn, true).await.unwrap()).unwrap();
    }

    /// Leerraum vereinheitlicht; `sqlite_master` speichert den Trigger ohne das letzte `;`.
    fn normal(sql: &str) -> String {
        let s = sql.split_whitespace().collect::<Vec<_>>().join(" ");
        s.trim_end_matches(';').to_string()
    }

    #[tokio::test]
    async fn jede_gespiegelte_tabelle_hat_einen_primaerschluessel() {
        // Die rowid einer Tabelle ohne Primärschlüssel darf `VACUUM` neu vergeben; dann zeigte die
        // Herkunft am Spiegel auf eine andere Zeile (LLH-1630, Migration 0320). Eine neue
        // gespiegelte Tabelle bekommt deshalb `id INTEGER PRIMARY KEY` oder einen mehrspaltigen
        // Schlüssel.
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        let mut ohne = Vec::new();
        for g in GESPIEGELT {
            if schluessel(&mut conn, g.tabelle).await.unwrap() == Schluessel::Rowid {
                ohne.push(g.tabelle);
            }
        }
        assert!(
            ohne.is_empty(),
            "gespiegelt ohne Primärschlüssel (rowid ist über VACUUM nicht stabil): {ohne:?}"
        );
    }

    /// Jede gespiegelte Tabelle hat genau die Trigger, die der Generator erzeugt (ein Neubau einer
    /// Tabelle verliert sie still), und kein anderer Trigger schreibt ins Log.
    #[tokio::test]
    async fn trigger_passen_zur_beschreibung() {
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        let trigger: Vec<(String, String, String)> = sqlx::query_as(
            "SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'trigger' \
             AND (name LIKE '%\\_spiegellog\\__' ESCAPE '\\' OR name LIKE '%\\_spiegelschutz\\__' ESCAPE '\\')",
        )
        .fetch_all(&mut *conn)
        .await
        .unwrap();
        let mut erwartet = Vec::new();
        for g in GESPIEGELT {
            let k = schluessel(&mut conn, g.tabelle).await.unwrap();
            for teil in
                trigger_sql(g.tabelle, scoping(g.tabelle), &k, true).split("CREATE TRIGGER ")
            {
                if teil.trim().is_empty() {
                    continue;
                }
                let name = teil.split_whitespace().next().unwrap().to_string();
                erwartet.push((name, normal(&format!("CREATE TRIGGER {teil}"))));
            }
        }
        for (name, sql) in &erwartet {
            let ist = trigger.iter().find(|(n, _, _)| n == name);
            let Some((_, _, ist)) = ist else {
                panic!(
                    "Trigger {name} fehlt; Migration mit `spiegel::art::trigger_sql` nachziehen"
                );
            };
            assert_eq!(&normal(ist), sql, "Trigger {name} weicht vom Generator ab");
        }
        for (name, tbl, _) in &trigger {
            assert!(
                erwartet.iter().any(|(n, _)| n == name),
                "{name} an {tbl} gehört zu keiner gespiegelten Tabelle"
            );
        }
    }
}
