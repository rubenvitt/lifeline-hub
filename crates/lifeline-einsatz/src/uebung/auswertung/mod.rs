//! Auswertung der Übung (LLH-2724, Trainingsmodus 10/11, ADR-0205): je Einlage und je Meldung
//! einer gespielten Stelle, wann sie einging, erfasst, gesichtet, bearbeitet und erledigt wurde,
//! ob die erwartete Reaktion kam, und wie lange das in Übungszeit dauerte.
//!
//! Gerechnet wird bei jedem Lesen frisch aus den Daten des Einsatzes ([`regeln`]); gespeichert
//! sind nur die Entscheidungen der Regie (Zuordnung „erfasst“, von Hand gesetzte Reaktion,
//! Mig 0500). Die Auswertung nennt nie, wer etwas getan hat: Sie liest Konten nur, um Übende vom
//! Trainingsmodus zu unterscheiden, und gibt nur Nummern, Stellen und Zeiten aus.

mod regeln;
#[cfg(test)]
mod tests;

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use utoipa::ToSchema;

use super::drehbuch::format::{Einlageweg, Reaktion};
use super::einlage::{EinlageAusgabe, EinlageZustand};
use super::uhr::Uhrverlauf;
use super::{format_ms, parse_ms, UebungZustand, Uebungseinsatz};
use crate::error::AppError;
use crate::wire_enum::wire_enum;

/// Fenster für den Vorschlag „erfasst“ nach dem Vorlesen, in Übungszeit.
pub const ERFASST_FENSTER_MS: i64 = 15 * 60_000;
/// Fenster für eine erwartete Reaktion ohne Verknüpfung, in Übungszeit ab dem Eingang.
pub const REAKTION_FENSTER_MS: i64 = 30 * 60_000;
/// Höchstlänge der Notiz an einer von Hand gesetzten Reaktion.
pub const NOTIZ_MAX: usize = 500;
/// Wie viele der längsten Zeiten die Zusammenfassung nennt.
pub const LAENGSTE: usize = 5;
/// Länge der Textvorschau einer Meldung.
const VORSCHAU: usize = 80;

/// Kennzeichen einer Antwort einer gespielten Stelle auf eine Rückfrage (LLH-2722): Sie ist kein
/// Ereignis, auf das jemand reagieren muss. Steht im Wortlaut als „{Stelle}: Zu Ihrer Anfrage
/// Nr. N: …“. Sobald `spieler::rueckfrage::ANTWORT_PRAEFIX` auf alpha liegt, gilt dieser.
pub const ANTWORT_KENNZEICHEN: &str = ": Zu Ihrer Anfrage Nr. ";

wire_enum! {
    /// Stand einer erwarteten Reaktion.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum ReaktionStand {
        Erfuellt => "erfuellt",
        Offen => "offen",
        /// Zählt nicht: die Einlage lief nicht, oder die App selbst hat die Meldung angelegt.
        Entfaellt => "entfaellt",
    }
}

wire_enum! {
    /// Woher ein Stand kommt: aus der Regel oder von der Regie gesetzt.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum AuswertungHerkunft {
        Regel => "regel",
        Regie => "regie",
        /// Die Einlage ging digital ein; die Meldung legte die App an.
        Digital => "digital",
    }
}

wire_enum! {
    /// Art eines Nachweises; die Oberfläche zeigt ihn als „Meldung 12“, „ETB 34“ usw.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, ToSchema)]
    pub enum NachweisArt {
        Meldung => "meldung",
        Etb => "etb",
        Auftrag => "auftrag",
        Nachforderung => "nachforderung",
        /// Die Lage der Meldung wurde übergeben bzw. die Meldung trägt einen Ort.
        Lage => "lage",
        Gefahr => "gefahr",
        Zone => "zone",
        Zeichen => "zeichen",
    }
}

/// Ein Nachweis: Art, Kennung und laufende Nummer, sonst nichts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct Nachweis {
    pub kind: NachweisArt,
    pub id: i64,
    /// Laufende Nummer im Einsatz, wo es eine gibt (Meldung, ETB, Auftrag).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub no: Option<i64>,
}

/// Ein Schritt eines Vorgangs: Serverzeit, Übungszeit und die Dauer seit dem Eingang.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct AuswertungSchritt {
    /// Serverzeitpunkt (UTC, RFC 3339).
    pub at: String,
    /// Übungszeit in diesem Moment; fehlt vor dem Start.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exercise_time_ms: Option<i64>,
    /// Übungszeit seit dem Eingang (ohne Pausen); fehlt beim Eingang selbst.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub after_ms: Option<i64>,
}

/// „Erfasst“ einer eingespielten Einlage.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct AuswertungErfasst {
    /// `digital`: die App legte die Meldung an; `regel`: Vorschlag des Servers; `regie`:
    /// Entscheidung der Regie.
    pub source: AuswertungHerkunft,
    /// Die erfasste Meldung bzw. der ETB-Eintrag; fehlt: nicht erfasst.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub record: Option<Nachweis>,
    /// Wann sie angelegt wurde (beim Sprechzettel).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub step: Option<AuswertungSchritt>,
}

/// Eine erwartete Reaktion mit Stand, Herkunft und Nachweis.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct AuswertungReaktion {
    pub kind: Reaktion,
    pub state: ReaktionStand,
    pub source: AuswertungHerkunft,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub proof: Option<Nachweis>,
    /// Notiz der Regie zur Handsetzung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// Eine Einlage in der Auswertung.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct AuswertungEinlage {
    pub nr: i64,
    /// Geplante Übungszeit.
    pub at_ms: i64,
    pub channel: Einlageweg,
    /// Absender: die zugeordnete Stelle, sonst die Rolle, sonst der freie Name.
    pub from: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expect_note: Option<String>,
    pub state: EinlageZustand,
    /// Der Weg, auf dem sie einging (nur eingespielt).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<EinlageAusgabe>,
    /// Eingegangen (digital) bzw. vorgelesen (Sprechzettel).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub received: Option<AuswertungSchritt>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub captured: Option<AuswertungErfasst>,
    /// Die Meldung, an der die folgenden Schritte hängen.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub report: Option<Nachweis>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seen: Option<AuswertungSchritt>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub in_progress: Option<AuswertungSchritt>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub done: Option<AuswertungSchritt>,
    pub reactions: Vec<AuswertungReaktion>,
}

/// Eine Meldung einer gespielten Stelle an die Übenden.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct AuswertungEreignis {
    pub report: Nachweis,
    /// Die Stelle (UHS oder Einheit des Einsatzes, sonst die Rolle).
    pub station: String,
    /// Anfang des Wortlauts.
    pub text: String,
    pub received: AuswertungSchritt,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seen: Option<AuswertungSchritt>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub in_progress: Option<AuswertungSchritt>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub done: Option<AuswertungSchritt>,
}

/// Eine der längsten Zeiten: Dauer und Vorgang (Einlage bzw. Stelle und Meldung).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct AuswertungLaengste {
    pub ms: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inject_nr: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub station: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub report_no: Option<i64>,
}

/// Median und längste Zeiten bis zu einem Schritt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct AuswertungKennzahl {
    /// Wie viele Vorgänge den Schritt erreichten.
    pub count: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub median_ms: Option<i64>,
    /// Die längsten, längste zuerst, höchstens fünf.
    pub longest: Vec<AuswertungLaengste>,
}

/// Zusammenfassung der Übung.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct AuswertungZusammenfassung {
    pub injects: i64,
    /// Digital eingespielt.
    pub digital: i64,
    /// Vorgelesen (Sprechzettel).
    pub read_out: i64,
    pub skipped: i64,
    /// Noch nicht bzw. nie gelaufen.
    pub not_run: i64,
    /// Meldungen gespielter Stellen.
    pub events: i64,
    /// Erwartete Reaktionen eingespielter Einlagen (ohne „entfällt“).
    pub reactions_expected: i64,
    pub reactions_met: i64,
    /// Eingespielte Einlagen und Ereignisse, die nicht erledigt sind.
    pub open_items: i64,
    pub to_seen: AuswertungKennzahl,
    pub to_done: AuswertungKennzahl,
}

/// Kopf der ausgewerteten Übung.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct AuswertungUebung {
    pub id: i64,
    pub state: UebungZustand,
    /// Titel des Drehbuchs; fehlt bei einer Übung ohne Drehbuch.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<String>,
    /// Übungszeit jetzt bzw. beim Ende.
    pub exercise_time_ms: i64,
}

/// Was die Regie als „erfasst“ zuordnen kann: Meldungen und ETB-Einträge der Übenden während der
/// Übung (ETB-Einträge, die zu einer Meldung gehören, über diese).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct AuswertungKandidat {
    pub record: Nachweis,
    /// Absender, wie die Übenden ihn erfassten.
    pub from: String,
    /// Anfang des Wortlauts.
    pub text: String,
    pub step: AuswertungSchritt,
    /// Die Einlage, der sie zugeordnet oder vorgeschlagen ist.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inject_nr: Option<i64>,
}

/// Die Auswertung einer Übung (`GET …/exercises/{uid}/evaluation`).
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct UebungAuswertung {
    pub exercise: AuswertungUebung,
    /// Ob die Regie hier zuordnen und setzen kann (aktiver Übungseinsatz an dieser Instanz).
    pub editable: bool,
    /// `false`: Die Übung lief vor dem Update; Übungszeiten sind Wanduhr-Näherungen.
    pub clock_exact: bool,
    pub summary: AuswertungZusammenfassung,
    /// Nach geplanter Übungszeit. Solange die Übung nicht beendet ist, ohne offene Einlagen.
    pub injects: Vec<AuswertungEinlage>,
    /// Nach Eingang.
    pub events: Vec<AuswertungEreignis>,
    pub candidates: Vec<AuswertungKandidat>,
}

/// Eine Übung des Einsatzes für die Auswahl (`GET …/exercises`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct UebungEintrag {
    pub id: i64,
    pub state: UebungZustand,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<String>,
    pub injects: i64,
}

/// Zuordnung „erfasst“ durch die Regie (`PUT …/injects/{nr}/captured`): genau eines der Felder
/// oder keines (zurück zum Vorschlag).
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ErfasstZuordnung {
    #[serde(default)]
    pub report_id: Option<i64>,
    #[serde(default)]
    pub etb_id: Option<i64>,
    /// „Nicht erfasst“.
    #[serde(default)]
    pub none: bool,
}

/// Reaktion von Hand (`PUT …/injects/{nr}/reactions/{kind}`); `met` fehlt: zurück zur Regel.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ReaktionSetzen {
    #[serde(default)]
    pub met: Option<bool>,
    #[serde(default)]
    pub note: Option<String>,
}

/// Eine von Hand gesetzte Reaktion, wie sie in `uebung_einlage.reaktion_regie` steht.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Handsetzung {
    met: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    note: Option<String>,
    at: String,
}

fn rfc3339(t: DateTime<Utc>) -> String {
    t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn vorschau(text: &str) -> String {
    let eine_zeile = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if eine_zeile.chars().count() <= VORSCHAU {
        return eine_zeile;
    }
    let mut kurz: String = eine_zeile.chars().take(VORSCHAU - 1).collect();
    kurz.push('…');
    kurz
}

// ── Lesen ────────────────────────────────────────────────────────────────────────────────────

#[derive(sqlx::FromRow)]
struct UebungRoh {
    id: i64,
    zustand: String,
    uebungszeit_ms: i64,
    laeuft_seit: Option<String>,
    gestartet_at: Option<String>,
    beendet_at: Option<String>,
    drehbuch: Option<String>,
    uhr_verlauf: Option<String>,
}

impl UebungRoh {
    fn zustand(&self) -> Result<UebungZustand, AppError> {
        UebungZustand::parse(&self.zustand)
            .ok_or_else(|| AppError::Internal(format!("Ungültiger Übungszustand {}", self.zustand)))
    }

    fn titel(&self) -> Option<String> {
        self.drehbuch
            .as_deref()
            .and_then(|d| super::drehbuch::repo::aus_speicher(d).ok())
            .map(|d| d.title)
    }
}

/// Die Übungen des Einsatzes, neueste zuerst.
pub async fn uebungen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Vec<UebungEintrag>, AppError> {
    let zeilen: Vec<(
        i64,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        i64,
    )> = sqlx::query_as(
        "SELECT u.id, u.zustand, u.drehbuch, u.gestartet_at, u.beendet_at, \
                    (SELECT COUNT(*) FROM uebung_einlage e WHERE e.uebung_id = u.id) \
             FROM uebung u WHERE u.einsatz_id = ? ORDER BY u.id DESC",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    zeilen
        .into_iter()
        .map(|(id, zustand, drehbuch, start, ende, injects)| {
            let roh = UebungRoh {
                id,
                zustand,
                uebungszeit_ms: 0,
                laeuft_seit: None,
                gestartet_at: start,
                beendet_at: ende,
                drehbuch,
                uhr_verlauf: None,
            };
            Ok(UebungEintrag {
                id,
                state: roh.zustand()?,
                title: roh.titel(),
                started_at: roh.gestartet_at.as_deref().and_then(parse_ms).map(rfc3339),
                ended_at: roh.beendet_at.as_deref().and_then(parse_ms).map(rfc3339),
                injects,
            })
        })
        .collect()
}

async fn uebung_roh(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    uebung_id: i64,
) -> Result<UebungRoh, AppError> {
    sqlx::query_as::<_, UebungRoh>(
        "SELECT id, zustand, uebungszeit_ms, laeuft_seit, gestartet_at, beendet_at, drehbuch, \
                uhr_verlauf FROM uebung WHERE id = ? AND einsatz_id = ?",
    )
    .bind(uebung_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Liest alles, was [`regeln::auswerten`] braucht.
async fn daten(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    uebung: &UebungRoh,
    jetzt: DateTime<Utc>,
) -> Result<regeln::Daten, AppError> {
    let uhr = Uhrverlauf::aus_spalten(
        uebung.uhr_verlauf.as_deref(),
        uebung.gestartet_at.as_deref(),
        uebung.beendet_at.as_deref(),
        uebung.uebungszeit_ms,
    );
    // Konten des Trainingsmodus im ganzen Einsatz: Stellen aller Übungen und die Regie.
    let training: HashSet<i64> = sqlx::query_scalar::<_, i64>(
        "SELECT ur.konto_id FROM uebung_rolle ur JOIN uebung u ON u.id = ur.uebung_id \
         WHERE u.einsatz_id = ? AND ur.konto_id IS NOT NULL \
         UNION SELECT regie_konto_id FROM uebung WHERE einsatz_id = ? AND regie_konto_id IS NOT NULL",
    )
    .bind(einsatz_id)
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?
    .into_iter()
    .collect();
    let rollen: Vec<(String, Option<String>, Option<i64>)> = sqlx::query_as(
        "SELECT r.rolle, COALESCE(h.bezeichnung, ee.name), r.konto_id FROM uebung_rolle r \
         LEFT JOIN uhs h ON h.id = r.uhs_id \
         LEFT JOIN einsatz_einheit ee ON ee.id = r.einheit_id \
         WHERE r.uebung_id = ?",
    )
    .bind(uebung.id)
    .fetch_all(&mut *conn)
    .await?;
    let mut stellen = HashMap::new();
    let mut rollen_stelle = HashMap::new();
    for (rolle, stelle, konto) in rollen {
        let name = stelle.unwrap_or_else(|| rolle.clone());
        if let Some(konto) = konto {
            stellen.insert(konto, name.clone());
        }
        rollen_stelle.insert(rolle, name);
    }
    let einlagen = sqlx::query_as::<_, regeln::EinlageRoh>(
        "SELECT nr, zeit_ms, weg, absender_rolle, absender_name, empfaenger, wortlaut, erwartet, \
                erwartet_notiz, zustand, erledigt_at, erledigt_uebungszeit_ms, meldung_id, \
                erfasst_meldung_id, erfasst_etb_id, erfasst_zuordnung, reaktion_regie \
         FROM uebung_einlage WHERE uebung_id = ? ORDER BY zeit_ms, nr",
    )
    .bind(uebung.id)
    .fetch_all(&mut *conn)
    .await?;
    let meldungen = sqlx::query_as::<_, regeln::MeldungRoh>(
        "SELECT id, lfd_nr, absender, inhalt, erfasst_von_id, erstellt_at, gesichtet_at, \
                bearbeitung_at, erledigt_at, etb_meldung_id, auftrag_id, lage_uebergeben_at, \
                lage_uebergeben_von_id, lat IS NOT NULL AND lon IS NOT NULL AS mit_ort \
         FROM meldung WHERE einsatz_id = ? ORDER BY erstellt_at, id",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    // Nur von Hand geschriebene Einträge: Systemeinträge („Einheit gebildet“) und Berichtigungen
    // sind keine Reaktion der Übenden.
    let etb = sqlx::query_as::<_, regeln::EtbRoh>(
        "SELECT id, lfd_nr, von, inhalt, erfasser_id, received_at, meldung_id FROM etb_eintrag \
         WHERE einsatz_id = ? AND typ NOT IN ('system', 'berichtigung') \
         ORDER BY received_at, id",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    let objekte = |sql: &'static str| sqlx::query_as::<_, regeln::ObjektRoh>(sql).bind(einsatz_id);
    let auftraege = objekte(
        "SELECT id, lfd_nr AS nr, erstellt_von_id AS von, erstellt_at AS at FROM auftrag \
         WHERE einsatz_id = ? ORDER BY erstellt_at, id",
    )
    .fetch_all(&mut *conn)
    .await?;
    let nachforderungen = objekte(
        "SELECT id, NULL AS nr, erstellt_von_id AS von, erstellt_at AS at FROM nachforderung \
         WHERE einsatz_id = ? ORDER BY erstellt_at, id",
    )
    .fetch_all(&mut *conn)
    .await?;
    let gefahren = objekte(
        "SELECT id, NULL AS nr, erstellt_von AS von, erstellt_at AS at FROM gefahrengebiet \
         WHERE einsatz_id = ? ORDER BY erstellt_at, id",
    )
    .fetch_all(&mut *conn)
    .await?;
    let zonen = objekte(
        "SELECT id, NULL AS nr, erstellt_von AS von, erstellt_at AS at FROM lage_zone \
         WHERE einsatz_id = ? ORDER BY erstellt_at, id",
    )
    .fetch_all(&mut *conn)
    .await?;
    let zeichen = objekte(
        "SELECT id, NULL AS nr, erstellt_von AS von, erstellt_at AS at FROM freies_zeichen \
         WHERE einsatz_id = ? ORDER BY erstellt_at, id",
    )
    .fetch_all(&mut *conn)
    .await?;
    Ok(regeln::Daten {
        uhr,
        start: uebung.gestartet_at.as_deref().and_then(parse_ms),
        ende: uebung.beendet_at.as_deref().and_then(parse_ms),
        jetzt,
        beendet: uebung.zustand()? == UebungZustand::Beendet,
        training,
        stellen,
        rollen: rollen_stelle,
        einlagen,
        meldungen,
        etb,
        auftraege,
        nachforderungen,
        gefahren,
        zonen,
        zeichen,
    })
}

/// Die Auswertung der Übung `uebung_id` des Einsatzes; 404, wenn sie nicht zu ihm gehört.
pub async fn auswerten(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    uebung_id: i64,
    jetzt: DateTime<Utc>,
) -> Result<UebungAuswertung, AppError> {
    let uebung = uebung_roh(conn, einsatz_id, uebung_id).await?;
    let daten = daten(conn, einsatz_id, &uebung, jetzt).await?;
    let editable = super::check_uebungseinsatz(conn, einsatz_id).await.is_ok();
    let stand = super::uebungszeit_ms(
        uebung.uebungszeit_ms,
        uebung.laeuft_seit.as_deref().and_then(parse_ms),
        jetzt,
    );
    let kopf = AuswertungUebung {
        id: uebung.id,
        state: uebung.zustand()?,
        title: uebung.titel(),
        started_at: uebung
            .gestartet_at
            .as_deref()
            .and_then(parse_ms)
            .map(rfc3339),
        ended_at: uebung.beendet_at.as_deref().and_then(parse_ms).map(rfc3339),
        exercise_time_ms: stand,
    };
    Ok(regeln::auswerten(&daten, kopf, editable))
}

// ── Schreiben (Regie) ────────────────────────────────────────────────────────────────────────

/// Die eingespielte Einlage `nr` der Übung; sonst 404 (fremd) bzw. 422 (nicht eingespielt).
async fn eingespielte_einlage(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    uebung_id: i64,
    nr: i64,
) -> Result<(i64, Option<i64>, String, Option<String>), AppError> {
    uebung_roh(conn, uebungseinsatz.einsatz_id(), uebung_id).await?;
    let zeile: Option<(i64, String, Option<i64>, String, Option<String>)> = sqlx::query_as(
        "SELECT id, zustand, meldung_id, erwartet, reaktion_regie FROM uebung_einlage \
         WHERE uebung_id = ? AND nr = ?",
    )
    .bind(uebung_id)
    .bind(nr)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((id, zustand, meldung_id, erwartet, regie)) = zeile else {
        return Err(AppError::NotFound);
    };
    if zustand != EinlageZustand::Eingespielt.as_str() {
        return Err(AppError::UnprocessableEntity(
            "Die Einlage ist nicht eingespielt".into(),
        ));
    }
    Ok((id, meldung_id, erwartet, regie))
}

/// Ordnet einer vorgelesenen Einlage die erfasste Meldung bzw. den ETB-Eintrag zu, setzt „nicht
/// erfasst“ oder kehrt zum Vorschlag zurück. Nur beim Sprechzettel; der Verweis muss zum Einsatz
/// gehören und darf keiner anderen Einlage der Übung zugeordnet sein (422).
pub async fn erfasst_setzen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    uebung_id: i64,
    nr: i64,
    zuordnung: &ErfasstZuordnung,
) -> Result<(), AppError> {
    let (id, meldung_id, _, _) = eingespielte_einlage(conn, uebungseinsatz, uebung_id, nr).await?;
    if meldung_id.is_some() {
        return Err(AppError::UnprocessableEntity(
            "Die Einlage ging digital ein; die App hat die Meldung angelegt".into(),
        ));
    }
    let gesetzt = [
        zuordnung.report_id.is_some(),
        zuordnung.etb_id.is_some(),
        zuordnung.none,
    ]
    .iter()
    .filter(|b| **b)
    .count();
    if gesetzt > 1 {
        return Err(AppError::Validation(
            "Meldung, ETB-Eintrag oder „nicht erfasst“, nur eines".into(),
        ));
    }
    let einsatz_id = uebungseinsatz.einsatz_id();
    if let Some(m) = zuordnung.report_id {
        let da: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM meldung WHERE id = ? AND einsatz_id = ?)",
        )
        .bind(m)
        .bind(einsatz_id)
        .fetch_one(&mut *conn)
        .await?;
        if !da {
            return Err(AppError::UnprocessableEntity(
                "Die Meldung gehört nicht zum Einsatz".into(),
            ));
        }
    }
    if let Some(e) = zuordnung.etb_id {
        let da: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM etb_eintrag WHERE id = ? AND einsatz_id = ? \
             AND typ NOT IN ('system', 'berichtigung'))",
        )
        .bind(e)
        .bind(einsatz_id)
        .fetch_one(&mut *conn)
        .await?;
        if !da {
            return Err(AppError::UnprocessableEntity(
                "Der ETB-Eintrag gehört nicht zum Einsatz".into(),
            ));
        }
    }
    if zuordnung.report_id.is_some() || zuordnung.etb_id.is_some() {
        let andere: Option<i64> = sqlx::query_scalar(
            "SELECT nr FROM uebung_einlage WHERE uebung_id = ?1 AND id <> ?2 \
             AND ((?3 IS NOT NULL AND (erfasst_meldung_id = ?3 OR meldung_id = ?3)) \
                  OR (?4 IS NOT NULL AND erfasst_etb_id = ?4)) LIMIT 1",
        )
        .bind(uebung_id)
        .bind(id)
        .bind(zuordnung.report_id)
        .bind(zuordnung.etb_id)
        .fetch_optional(&mut *conn)
        .await?;
        if let Some(andere) = andere {
            return Err(AppError::UnprocessableEntity(format!(
                "Schon der Einlage {andere} zugeordnet"
            )));
        }
    }
    let art = if gesetzt == 0 {
        None
    } else if zuordnung.none {
        Some("keine")
    } else {
        Some("regie")
    };
    sqlx::query(
        "UPDATE uebung_einlage SET erfasst_meldung_id = ?, erfasst_etb_id = ?, \
         erfasst_zuordnung = ? WHERE id = ?",
    )
    .bind(zuordnung.report_id)
    .bind(zuordnung.etb_id)
    .bind(art)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Setzt eine erwartete Reaktion von Hand auf erfüllt oder offen, mit Notiz; ohne `met` gilt
/// wieder die Regel. Nur für eine Reaktion, die die Einlage erwartet (422).
pub async fn reaktion_setzen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    uebung_id: i64,
    nr: i64,
    art: Reaktion,
    setzen: &ReaktionSetzen,
    jetzt: DateTime<Utc>,
) -> Result<(), AppError> {
    let (id, _, erwartet, regie) =
        eingespielte_einlage(conn, uebungseinsatz, uebung_id, nr).await?;
    let erwartet: Vec<String> = serde_json::from_str(&erwartet).unwrap_or_default();
    if !erwartet.iter().any(|r| r == art.as_str()) {
        return Err(AppError::UnprocessableEntity(
            "Die Einlage erwartet diese Reaktion nicht".into(),
        ));
    }
    let notiz = setzen
        .note
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .map(str::to_string);
    if notiz
        .as_ref()
        .is_some_and(|n| n.chars().count() > NOTIZ_MAX)
    {
        return Err(AppError::Validation(format!(
            "Die Notiz hat höchstens {NOTIZ_MAX} Zeichen"
        )));
    }
    let mut stand: HashMap<String, Handsetzung> = regie
        .as_deref()
        .and_then(|r| serde_json::from_str(r).ok())
        .unwrap_or_default();
    match setzen.met {
        Some(met) => {
            stand.insert(
                art.as_str().to_string(),
                Handsetzung {
                    met,
                    note: notiz,
                    at: format_ms(jetzt),
                },
            );
        }
        None => {
            stand.remove(art.as_str());
        }
    }
    let neu = if stand.is_empty() {
        None
    } else {
        // Sortiert, damit derselbe Stand dieselbe Zeichenkette ergibt.
        let sortiert: std::collections::BTreeMap<_, _> = stand.into_iter().collect();
        Some(serde_json::to_string(&sortiert).map_err(|e| AppError::Internal(e.to_string()))?)
    };
    sqlx::query("UPDATE uebung_einlage SET reaktion_regie = ? WHERE id = ?")
        .bind(neu)
        .bind(id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}
