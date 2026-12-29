//! Bausteine von Spiegel und Führung, die Fach A braucht (LLH-2699, ADR-0204): was Einsatzkopf
//! und Einsatzliste aus `einsatz_spiegel` und der Führungsakte lesen, und die kleinen SQL- und
//! Löschbausteine, die Einsatz, Archiv und Konten mit der Kopplung teilen. Die Abläufe von
//! Spiegel und Führung liegen in `instanz` (Fachmodule darüber), das diese Bausteine weitergibt.

use crate::wire_enum::wire_enum;
use serde::Deserialize;

use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

use crate::einsatz::schwaerzung_registry::{self as registry, Scoping};
use crate::error::AppError;
use SpiegelKategorie as K;

/// Schließt Stellvertreter fremder Konten aus (design.md D5, Nachtrag 10.11.2026): sie sind keine
/// Personen dieser Instanz, erscheinen in keiner Verwaltung und werden nie Mitglied. Ebenso die
/// Platzhalter-Konten eines eingespielten Archivs (LLH-1494, `archiv_konto`). Erwartet den Alias
/// `b` für `benutzer`.
pub const OHNE_STELLVERTRETER: &str =
    "NOT EXISTS (SELECT 1 FROM spiegel_konto sk WHERE sk.benutzer_id = b.id) \
     AND NOT EXISTS (SELECT 1 FROM archiv_konto ak WHERE ak.benutzer_id = b.id)";

/// Spiegel-Angaben eines Einsatzes aus `einsatz_spiegel` (Spec `einsatz-spiegel`, „Der Spiegel
/// zeigt seine Herkunft und seinen Stand“), gelesen von Einsatzkopf und Einsatzliste.
#[derive(Debug, Clone, Default, sqlx::FromRow)]
pub struct SpiegelSpalten {
    pub spiegel_ist: bool,
    pub spiegel_gegenstelle: Option<String>,
    pub spiegel_abgleich_at: Option<String>,
    pub spiegel_beendet_at: Option<String>,
    /// Eingespieltes Archiv (LLH-1494): wann es wieder geht.
    pub spiegel_archiv_bis: Option<String>,
    pub spiegel_ausstehend: i64,
    pub spiegel_abgelehnt: i64,
    pub spiegel_bruchstelle: i64,
}

/// Ein Spiegel, wie der Client ihn zeigt (Hinweisband).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EinsatzSpiegelAnzeige {
    /// Name der führenden Instanz.
    pub gegenstelle: String,
    /// Letzter erfolgreicher Abgleich (UTC); fehlt vor dem ersten.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub letzter_abgleich_at: Option<String>,
    /// Der Abgleich ist beendet (Widerruf); der Spiegel bleibt lesbar.
    pub beendet: bool,
    /// Aus dem Archiv eingespielt (LLH-1494, D10): bis wann der Einsatz hier bleibt (UTC). Dann
    /// ist `gegenstelle` „Archiv“.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archiv_bis: Option<String>,
    pub antraege_ausstehend: i64,
    pub antraege_abgelehnt: i64,
    /// Eigene Erfassungen dieser Instanz aus der Zeit, als sie führte, die der neue Führer nicht
    /// kannte (Bruchstelle, LLH-1641 E6): hier entfernt, in `einsatz_bruchstelle` gesichert. Nur
    /// offene, also weder nachgereicht noch verworfen (LLH-1646).
    pub bruchstelle: i64,
}

impl SpiegelSpalten {
    pub fn anzeige(&self) -> Option<EinsatzSpiegelAnzeige> {
        self.spiegel_ist.then(|| EinsatzSpiegelAnzeige {
            gegenstelle: match (&self.spiegel_gegenstelle, &self.spiegel_archiv_bis) {
                (Some(g), _) => g.clone(),
                (None, Some(_)) => crate::einsatz::archiv::GEGENSTELLE.into(),
                (None, None) => "Gegenstelle".into(),
            },
            letzter_abgleich_at: self.spiegel_abgleich_at.clone(),
            beendet: self.spiegel_beendet_at.is_some(),
            archiv_bis: self.spiegel_archiv_bis.clone(),
            antraege_ausstehend: self.spiegel_ausstehend,
            antraege_abgelehnt: self.spiegel_abgelehnt,
            bruchstelle: self.spiegel_bruchstelle,
        })
    }

    /// Offene Erfassungen der Bruchstelle an einem Einsatz, der kein Spiegel mehr ist (LLH-2488):
    /// nach der Verwahrung am Hub oder wenn die Instanz wieder selbst führt. Am Spiegel stehen sie
    /// in [`EinsatzSpiegelAnzeige::bruchstelle`]; ohne offene Erfassung nichts.
    pub fn bruchstelle_ohne_spiegel(&self) -> Option<i64> {
        (!self.spiegel_ist && self.spiegel_bruchstelle > 0).then_some(self.spiegel_bruchstelle)
    }
}

/// Die Führung im Einsatzkopf (`EinsatzAnzeige.fuehrung`): fehlt ohne Akte oder ohne Schalter.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinsatzFuehrung {
    /// Diese Instanz führt den Einsatz.
    pub fuehrend: bool,
    /// Name der führenden Instanz.
    pub bei: String,
    pub epoche: i64,
    /// Eine Notübernahme gegen diese Instanz wartet auf die Einsatzleitung.
    pub offen: bool,
    /// Die Kopplung zur führenden Instanz ist beendet: ein Mensch kann die Führung zurückholen
    /// (LLH-1850, `repo::fuehrung_beendet_sql`).
    pub beendet: bool,
}

/// Spalten der Führung am geladenen Einsatz (`einsatz::repo`, Makros `fuehrung_spalten!` und
/// `fuehrung_joins!`). Nur Anzeige: Geschützt ist ein Einsatz, den eine andere Instanz führt, als
/// Spiegel (LLH-1641, ADR-0018/0020).
#[derive(Debug, Clone, Default, PartialEq, Eq, sqlx::FromRow)]
pub struct FuehrungSpalten {
    /// Die Akte nennt eine andere Instanz als Führer.
    pub fuehrung_fremd: bool,
    pub fuehrung_epoche: Option<i64>,
    pub fuehrung_fuehrer: Option<String>,
    pub fuehrung_offen: bool,
    /// Die Kopplung zur führenden Instanz ist beendet (LLH-1850).
    pub fuehrung_beendet: bool,
}

impl FuehrungSpalten {
    pub fn anzeige(&self) -> Option<EinsatzFuehrung> {
        Some(EinsatzFuehrung {
            fuehrend: !self.fuehrung_fremd,
            bei: self.fuehrung_fuehrer.clone()?,
            epoche: self.fuehrung_epoche?,
            offen: self.fuehrung_offen,
            beendet: self.fuehrung_beendet,
        })
    }
}

/// Ob die Führung an dieser Instanz eingeschaltet ist (`LIFELINE_FUEHRUNG`).
pub async fn is_enabled(pool: &SqlitePool) -> Result<bool, AppError> {
    Ok(
        sqlx::query_scalar::<_, i64>("SELECT fuehrung_an FROM instanz_identitaet")
            .fetch_optional(pool)
            .await?
            .unwrap_or(0)
            == 1,
    )
}

/// 404, wenn die Führung aus ist (Spec „Führung nur mit eingeschaltetem Schalter“).
pub async fn fordere_enabled(pool: &SqlitePool) -> Result<(), AppError> {
    if is_enabled(pool).await? {
        Ok(())
    } else {
        Err(AppError::NotFound)
    }
}

/// SQL-Ausdruck „Führung beendet“ über die Akte mit dem Alias `ef` (LLH-1850, Change
/// `cdel60wv-fuehrung-rueckholen-nach-widerruf`, D2): Der Einsatz liegt hier als Spiegel, und zwar
/// über eine widerrufene Zuordnung einer Standardkopplung zu der Instanz, die die Akte als Führer
/// nennt; eine geltende Zuordnung der Org zu ihr gibt es nicht. So bleibt ein Spiegel stehen, wenn
/// der Widerruf bei ausgeschaltetem Schalter kam (LLH-1704); ein Mensch holt ihn zurück
/// (`instanz::fuehrung::repo::zurueckholen`). An die Zuordnung des Spiegels gebunden, damit eine
/// alte, fremde Kopplung zum Führer nicht zählt, wenn der Einsatz über einen Hub kommt (Review
/// LLH-1850). Den Verweis lässt `spiegel::fuehrung::richte_aus` dafür stehen. Der Einsatzkopf
/// (`einsatz::repo`, `fuehrung_spalten!`) und `instanz::fuehrung::repo::find_fuehrung_beendet`
/// lesen denselben Ausdruck. Eine unbekannte Art zählt nicht (wie `KopplungZeile::art`: vor Ort).
// Über die Crate-Grenze (LLH-2699): `#[macro_export]` legt das Makro an die Wurzel, der `pub use`
// gibt es unter diesem Pfad weiter.
#[doc(hidden)]
#[macro_export]
macro_rules! __fuehrung_beendet_sql {
    () => {
        "(ef.fuehrer_kennung <> (SELECT kennung FROM instanz_identitaet) \
          AND EXISTS (SELECT 1 FROM einsatz_spiegel bsp \
              JOIN instanz_kopplung_org bo ON bo.id = bsp.kopplung_org_id \
              JOIN instanz_kopplung bk ON bk.id = bo.kopplung_id \
              WHERE bsp.einsatz_id = ef.einsatz_id AND bk.gegenueber_kennung = ef.fuehrer_kennung \
              AND bo.widerrufen_at IS NOT NULL AND bk.art = 'standard') \
          AND NOT EXISTS (SELECT 1 FROM instanz_kopplung_org bo \
              JOIN instanz_kopplung bk ON bk.id = bo.kopplung_id \
              WHERE bo.org_id = ef.org_id AND bk.gegenueber_kennung = ef.fuehrer_kennung \
              AND bo.widerrufen_at IS NULL))"
    };
}
pub use crate::__fuehrung_beendet_sql as fuehrung_beendet_sql;

/// Löscht unter dem Merker der Übernahme (LLH-1494): das Abräumen eines Einsatzes
/// (`einsatz::abraeumen`) geht durch die Schutz-Trigger eines Spiegels. Nur `DELETE`, in der
/// Transaktion des Aufrufers; liefert die Zahl gelöschter Zeilen.
pub async fn loeschen_unter_merker(
    conn: &mut sqlx::SqliteConnection,
    sql: &str,
    id: i64,
) -> Result<u64, crate::error::AppError> {
    if !sql.starts_with("DELETE FROM ") {
        return Err(crate::error::AppError::Internal(
            "loeschen_unter_merker: nur DELETE".into(),
        ));
    }
    sqlx::query("INSERT OR IGNORE INTO spiegel_uebernahme (id) VALUES (1)")
        .execute(&mut *conn)
        .await?;
    let n = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()))
        .bind(id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
    sqlx::query("DELETE FROM spiegel_uebernahme")
        .execute(&mut *conn)
        .await?;
    Ok(n)
}

/// Hält das Ende der Kennung fest. Ein vorhandener Vermerk bekommt den neuen Zeitpunkt.
pub async fn vermerken(
    conn: &mut SqliteConnection,
    kennung: &str,
    org_id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO fuehrung_loeschvermerk (kennung, org_id, vermerkt_at) VALUES (?, ?, ?) \
         ON CONFLICT (kennung) DO UPDATE SET org_id = excluded.org_id, \
            vermerkt_at = excluded.vermerkt_at",
    )
    .bind(kennung)
    .bind(org_id)
    .bind(crate::zeit::jetzt())
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Hält das Ende des Einsatzes fest, bevor seine Zeile gelöscht wird. Ohne Kennung (nie
/// geliefert, keine Akte, Demo-Einsatz) entsteht kein Vermerk: Kein Gegenüber kennt ihn.
pub async fn vermerken_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<(), AppError> {
    let kopf: Option<(Option<String>, i64)> =
        sqlx::query_as("SELECT kennung, org_id FROM einsatz WHERE id = ?")
            .bind(einsatz_id)
            .fetch_optional(&mut *conn)
            .await?;
    if let Some((Some(kennung), org_id)) = kopf {
        vermerken(conn, &kennung, org_id).await?;
    }
    Ok(())
}

/// Erlaubte Abweichung der Uhren beider Seiten.
pub const UHR_TOLERANZ_S: i64 = 300;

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
    // Übung und Übungsuhr (LLH-2715): die andere Seite sieht die Uhr.
    g("uebung", K::Fuehrung),
    // Rollen und Einlagen der Drehbuch-Abschrift (LLH-2716).
    g("uebung_rolle", K::Fuehrung),
    g("uebung_einlage", K::Fuehrung),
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

/// Größter Inhalt, den ein Spiegel holt (LLH-1630): die Upload-Grenze der Anhänge
/// (`anhang::MAX_GROESSE`, 25 MiB) mit Luft. Am Spiegel liegen alle Stücke bis zum Schluss in
/// `spiegel_anhang_teil` und der fertige Inhalt einmal im Speicher; ohne Grenze bestimmte die
/// Gegenseite, wie viel das ist.
pub const INHALT_MAX: i64 = 32 * 1024 * 1024;

wire_enum! {
    /// Kategorie einer gespiegelten Zeile (Spec `einsatz-spiegel`, „Kategorie je Zeile“). Auf der
    /// Leitung steht sie an jeder Zeile, damit sparsamere Freigabestufen später ohne Protokollbruch
    /// kommen können (Entscheidung 14).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, ToSchema)]
    pub enum SpiegelKategorie {
        Fuehrung => "fuehrung",
        Etb => "etb",
        Lage => "lage",
        Kraefte => "kraefte",
        Personen => "personen",
        Betreuung => "betreuung",
        Kommunikation => "kommunikation",
        Anhaenge => "anhaenge",
    }
}
