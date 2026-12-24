//! Speicher der Benachrichtigungen (design.md D1): eine Zeile je Empfänger, ohne Text.
//!
//! Jede Lese- und Schreibfunktion außer [`anlegen`], [`quittieren_fuer_bezug`],
//! [`quittieren_fuer_adapter`], [`empfaenger_des_bezugs`], [`quittieren_fuer_bezug_ausser`] und
//! [`aufraeumen`] ist an EINEN
//! Empfänger gebunden, dessen Kennung die Route aus der Sitzung nimmt: eine fremde Zeile ist so
//! unerreichbar (404), nicht nur verboten.

use super::{Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, BenachrichtigungStufe};
use crate::error::AppError;
use chrono::{DateTime, Duration, Utc};
use sqlx::SqlitePool;

/// Wie lange eine unquittierte Benachrichtigung nachgereicht wird und lebt (Spec „Verpasste
/// Benachrichtigungen werden nachgereicht“).
pub const NACHREICHEN_STUNDEN: i64 = 12;

/// Wie lange eine quittierte Zeile bleibt, ehe der Scheduler sie abräumt (design.md D1).
pub const QUITTIERT_AUFBEWAHRUNG_STUNDEN: i64 = 24;

/// Wie lange eine unquittierte Zeile im Verlauf bleibt (LLH-1143, design.md D3): eine Schicht und
/// mehr. Nachgereicht wird sie nur [`NACHREICHEN_STUNDEN`].
pub const VERLAUF_STUNDEN: i64 = 24;

/// Höchstzahl der Zeilen einer Listenantwort, jüngste zuerst. Zwölf Stunden einer Großlage
/// bleiben weit darunter; die Grenze schützt den Server, nicht die Fachlichkeit.
pub const LISTE_MAX: i64 = 200;

/// Eine gespeicherte Benachrichtigung.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Zeile {
    pub id: i64,
    /// Der Einsatz; `None` bei einer Zeile am Adapter (LLH-2026).
    pub einsatz_id: Option<i64>,
    /// Der Adapter einer Störungsmeldung (LLH-2026); sonst `None`.
    pub adapter_id: Option<String>,
    /// Der Einsatzvorschlag eines Hinweises auf ihn (LLH-1192); sonst `None`.
    pub einsatzvorschlag_id: Option<i64>,
    pub benutzer_id: i64,
    pub art: BenachrichtigungArt,
    pub stufe: BenachrichtigungStufe,
    pub bezug_typ: BenachrichtigungBezugTyp,
    pub bezug_id: i64,
    pub erstellt_at: String,
    pub quittiert_at: Option<String>,
    /// Die gemeinte Einheit eines Hinweises zur ablösenden Einheit (LLH-1511); sonst und bei
    /// Zeilen von vor 0275 `None`.
    pub einheit_id: Option<i64>,
    /// Die Untereinheit, deren Ereignis den Hinweis ausgelöst hat (LLH-1509); sonst `None`.
    pub durch_einheit_id: Option<i64>,
}

type RohZeile = (
    i64,
    Option<i64>,
    Option<String>,
    Option<i64>,
    i64,
    String,
    String,
    String,
    i64,
    String,
    Option<String>,
    Option<i64>,
    Option<i64>,
);

const SPALTEN: &str = "id, einsatz_id, adapter_id, einsatzvorschlag_id, benutzer_id, art, stufe, bezug_typ, bezug_id, \
     erstellt_at, quittiert_at, einheit_id, durch_einheit_id";

/// Eine Zeile mit unbekanntem Katalogwert (Datenbank neuer als der Code) fällt weg, statt die
/// ganze Antwort scheitern zu lassen.
fn aus_roh(r: RohZeile) -> Option<Zeile> {
    Some(Zeile {
        id: r.0,
        einsatz_id: r.1,
        adapter_id: r.2,
        einsatzvorschlag_id: r.3,
        benutzer_id: r.4,
        art: BenachrichtigungArt::parse(&r.5)?,
        stufe: BenachrichtigungStufe::parse(&r.6)?,
        bezug_typ: BenachrichtigungBezugTyp::parse(&r.7)?,
        bezug_id: r.8,
        erstellt_at: r.9,
        quittiert_at: r.10,
        einheit_id: r.11,
        durch_einheit_id: r.12,
    })
}

/// Schreibt je Empfänger eine Zeile mit seiner Stufe, alle in einer Transaktion. Eine stille
/// Zeile ist schon gelesen (`quittiert_at = erstellt_at`, LLH-1143 design.md D2): sie steht im
/// Verlauf, zählt nie und wird nie nachgereicht. Liefert `(benutzer_id, stufe, id)`.
pub async fn anlegen(
    pool: &SqlitePool,
    anlass: &Anlass,
    empfaenger: &[(i64, BenachrichtigungStufe)],
) -> Result<Vec<(i64, BenachrichtigungStufe, i64)>, AppError> {
    let jetzt = crate::zeit::jetzt();
    let mut tx = pool.begin().await?;
    let mut zeilen = Vec::with_capacity(empfaenger.len());
    for &(benutzer_id, stufe) in empfaenger {
        let quittiert = (stufe == BenachrichtigungStufe::Still).then_some(&jetzt);
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO benachrichtigung (einsatz_id, adapter_id, einsatzvorschlag_id, \
                 benutzer_id, art, stufe, bezug_typ, bezug_id, ausloeser_id, erstellt_at, \
                 quittiert_at, einheit_id, durch_einheit_id) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(anlass.einsatz_id())
        .bind(anlass.adapter_id())
        .bind(anlass.einsatzvorschlag_id())
        .bind(benutzer_id)
        .bind(anlass.art.as_str())
        .bind(stufe.as_str())
        .bind(anlass.bezug.typ.as_str())
        .bind(anlass.bezug.id)
        .bind(anlass.ausloeser)
        .bind(&jetzt)
        .bind(quittiert)
        .bind(anlass.einheit_id)
        .bind(anlass.durch_einheit_id)
        .fetch_one(&mut *tx)
        .await?;
        zeilen.push((benutzer_id, stufe, id));
    }
    tx.commit().await?;
    Ok(zeilen)
}

/// Die eigene Benachrichtigung `id` von `benutzer_id`; eine fremde oder unbekannte: `None`.
pub async fn laden_eigene(
    pool: &SqlitePool,
    id: i64,
    benutzer_id: i64,
) -> Result<Option<Zeile>, AppError> {
    let sql = format!("SELECT {SPALTEN} FROM benachrichtigung WHERE id = ? AND benutzer_id = ?");
    let roh = sqlx::query_as::<_, RohZeile>(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .bind(benutzer_id)
        .fetch_optional(pool)
        .await?;
    Ok(roh.and_then(aus_roh))
}

/// Die Benachrichtigungen von `benutzer_id` der letzten [`NACHREICHEN_STUNDEN`], jüngste
/// zuerst, höchstens [`LISTE_MAX`]. `offen` nur unquittierte, `einsatz_id` nur die eines Einsatzes.
pub async fn liste(
    pool: &SqlitePool,
    benutzer_id: i64,
    offen: bool,
    einsatz_id: Option<i64>,
    jetzt: DateTime<Utc>,
) -> Result<Vec<Zeile>, AppError> {
    let seit = crate::zeit::formatiere_utc(jetzt - Duration::hours(NACHREICHEN_STUNDEN));
    let sql = format!(
        "SELECT {SPALTEN} FROM benachrichtigung \
         WHERE benutzer_id = ? AND erstellt_at >= ? \
           AND (? = 0 OR quittiert_at IS NULL) \
           AND (? IS NULL OR einsatz_id = ?) \
         ORDER BY erstellt_at DESC, id DESC LIMIT ?"
    );
    let roh = sqlx::query_as::<_, RohZeile>(sqlx::AssertSqlSafe(sql))
        .bind(benutzer_id)
        .bind(seit)
        .bind(offen)
        .bind(einsatz_id)
        .bind(einsatz_id)
        .bind(LISTE_MAX)
        .fetch_all(pool)
        .await?;
    Ok(roh.into_iter().filter_map(aus_roh).collect())
}

/// Der Verlauf von `benutzer_id` im Einsatz (LLH-1143, design.md D3): seine Zeilen, jüngste
/// zuerst, höchstens [`LISTE_MAX`], ohne Zeitfenster (das Aufräumen begrenzt den Bestand).
pub async fn verlauf(
    pool: &SqlitePool,
    benutzer_id: i64,
    einsatz_id: i64,
) -> Result<Vec<Zeile>, AppError> {
    let sql = format!(
        "SELECT {SPALTEN} FROM benachrichtigung WHERE benutzer_id = ? AND einsatz_id = ? \
         ORDER BY erstellt_at DESC, id DESC LIMIT ?"
    );
    let roh = sqlx::query_as::<_, RohZeile>(sqlx::AssertSqlSafe(sql))
        .bind(benutzer_id)
        .bind(einsatz_id)
        .bind(LISTE_MAX)
        .fetch_all(pool)
        .await?;
    Ok(roh.into_iter().filter_map(aus_roh).collect())
}

/// „Alle gelesen“ (LLH-1143, design.md D4): quittiert die offenen eigenen Zeilen im Einsatz bis
/// einschließlich `bis_id`, außer Alarmen. Liefert die jetzt quittierten Zeilen.
pub async fn gelesen_bis(
    pool: &SqlitePool,
    benutzer_id: i64,
    einsatz_id: i64,
    bis_id: i64,
) -> Result<Vec<Zeile>, AppError> {
    let sql = format!(
        "UPDATE benachrichtigung SET quittiert_at = ? \
         WHERE benutzer_id = ? AND einsatz_id = ? AND id <= ? AND quittiert_at IS NULL \
           AND stufe <> 'alarm' \
         RETURNING {SPALTEN}"
    );
    let roh = sqlx::query_as::<_, RohZeile>(sqlx::AssertSqlSafe(sql))
        .bind(crate::zeit::jetzt())
        .bind(benutzer_id)
        .bind(einsatz_id)
        .bind(bis_id)
        .fetch_all(pool)
        .await?;
    Ok(roh.into_iter().filter_map(aus_roh).collect())
}

/// Quittiert die eigene Benachrichtigung. `None`: fremd oder unbekannt. `Some(true)`: jetzt
/// quittiert, `Some(false)`: war es schon (idempotent, kein zweites Ereignis).
pub async fn quittieren(
    pool: &SqlitePool,
    id: i64,
    benutzer_id: i64,
) -> Result<Option<bool>, AppError> {
    let geaendert = sqlx::query(
        "UPDATE benachrichtigung SET quittiert_at = ? \
         WHERE id = ? AND benutzer_id = ? AND quittiert_at IS NULL",
    )
    .bind(crate::zeit::jetzt())
    .bind(id)
    .bind(benutzer_id)
    .execute(pool)
    .await?
    .rows_affected();
    if geaendert > 0 {
        return Ok(Some(true));
    }
    let vorhanden: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM benachrichtigung WHERE id = ? AND benutzer_id = ?")
            .bind(id)
            .bind(benutzer_id)
            .fetch_optional(pool)
            .await?;
    Ok(vorhanden.map(|_| false))
}

/// Quittiert die offenen Zeilen der Art `art` zu den Bezügen `typ`/`ids` im Einsatz, für ALLE
/// Empfänger (LLH-1062: eine gesichtete Meldung ist für jeden erledigt). Die einzige
/// Schreibfunktion außer [`anlegen`] und [`aufraeumen`], die nicht an einen Empfänger gebunden
/// ist: sie nimmt nur, was der Server selbst gemeldet hat, und gibt nichts heraus als das
/// Quittier-Ereignis an den jeweiligen Empfänger. Liefert die jetzt quittierten Zeilen.
pub async fn quittieren_fuer_bezug(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    typ: BenachrichtigungBezugTyp,
    ids: &[i64],
) -> Result<Vec<Zeile>, AppError> {
    let sql = format!(
        "UPDATE benachrichtigung SET quittiert_at = ? \
         WHERE einsatz_id = ? AND art = ? AND bezug_typ = ? AND quittiert_at IS NULL \
           AND bezug_id IN (SELECT value FROM json_each(?)) \
         RETURNING {SPALTEN}"
    );
    let roh = sqlx::query_as::<_, RohZeile>(sqlx::AssertSqlSafe(sql))
        .bind(crate::zeit::jetzt())
        .bind(einsatz_id)
        .bind(art.as_str())
        .bind(typ.as_str())
        .bind(serde_json::to_string(ids).expect("ID-Liste serialisierbar"))
        .fetch_all(pool)
        .await?;
    let mut zeilen: Vec<Zeile> = roh.into_iter().filter_map(aus_roh).collect();
    zeilen.sort_by_key(|z| z.id);
    Ok(zeilen)
}

/// Quittiert die offenen Störungsmeldungen eines Adapters für ALLE Empfänger (LLH-2026): der
/// Adapter läuft wieder, oder ein Admin hat eingegriffen. Wie [`quittieren_fuer_bezug`] nicht an
/// einen Empfänger gebunden. Liefert die jetzt quittierten Zeilen.
pub async fn quittieren_fuer_adapter(
    pool: &SqlitePool,
    adapter_id: &str,
) -> Result<Vec<Zeile>, AppError> {
    let mut conn = pool.acquire().await?;
    Ok(quittieren_fuer_adapter_in(&mut conn, adapter_id).await?)
}

/// Wie [`quittieren_fuer_adapter`] in der Transaktion des Aufrufers: beim Löschen des Adapters,
/// damit ein gescheitertes Löschen auch nichts quittiert.
pub async fn quittieren_fuer_adapter_in(
    conn: &mut sqlx::SqliteConnection,
    adapter_id: &str,
) -> Result<Vec<Zeile>, sqlx::Error> {
    let sql = format!(
        "UPDATE benachrichtigung SET quittiert_at = ? \
         WHERE adapter_id = ? AND quittiert_at IS NULL \
           AND art IN ('adapter_eingriff', 'adapter_gestoert') \
         RETURNING {SPALTEN}"
    );
    let roh = sqlx::query_as::<_, RohZeile>(sqlx::AssertSqlSafe(sql))
        .bind(crate::zeit::jetzt())
        .bind(adapter_id)
        .fetch_all(conn)
        .await?;
    let mut zeilen: Vec<Zeile> = roh.into_iter().filter_map(aus_roh).collect();
    zeilen.sort_by_key(|z| z.id);
    Ok(zeilen)
}

/// Quittiert die offenen Hinweise auf einen Einsatzvorschlag für ALLE Empfänger (LLH-1192): ein
/// Mensch hat entschieden, oder die Quelle hat ihn beendet. In der Transaktion des Aufrufers;
/// die Quittier-Ereignisse stellt er nach dem Commit zu
/// ([`super::quittiert_zustellen_adapter`] gilt für jeden Ort ohne Einsatz).
pub async fn quittieren_fuer_einsatzvorschlag_in(
    conn: &mut sqlx::SqliteConnection,
    vorschlag_id: i64,
) -> Result<Vec<Zeile>, sqlx::Error> {
    let sql = format!(
        "UPDATE benachrichtigung SET quittiert_at = ? \
         WHERE einsatzvorschlag_id = ? AND quittiert_at IS NULL \
         RETURNING {SPALTEN}"
    );
    let roh = sqlx::query_as::<_, RohZeile>(sqlx::AssertSqlSafe(sql))
        .bind(crate::zeit::jetzt())
        .bind(vorschlag_id)
        .fetch_all(conn)
        .await?;
    let mut zeilen: Vec<Zeile> = roh.into_iter().filter_map(aus_roh).collect();
    zeilen.sort_by_key(|z| z.id);
    Ok(zeilen)
}

/// Alle, die zum Bezug `typ`/`id` der Art `art` im Einsatz eine Zeile haben, offen oder
/// quittiert, aufsteigend (LLH-1381: wer den Hinweis schon hatte, bekommt ihn nicht noch einmal).
pub async fn empfaenger_des_bezugs(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    typ: BenachrichtigungBezugTyp,
    id: i64,
) -> Result<Vec<i64>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT DISTINCT benutzer_id FROM benachrichtigung \
         WHERE einsatz_id = ? AND art = ? AND bezug_typ = ? AND bezug_id = ? \
         ORDER BY benutzer_id",
    )
    .bind(einsatz_id)
    .bind(art.as_str())
    .bind(typ.as_str())
    .bind(id)
    .fetch_all(pool)
    .await?)
}

/// Ob zum Bezug `typ`/`id` der Art `art` im Einsatz noch eine unquittierte Zeile steht
/// (LLH-1555: der gebündelte Hinweis eines Wechselzeitpunkts meldet sich nur, solange keiner
/// offen ist).
pub async fn offen_zum_bezug(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    typ: BenachrichtigungBezugTyp,
    id: i64,
) -> Result<bool, AppError> {
    let offen: Option<i64> = sqlx::query_scalar(
        "SELECT 1 FROM benachrichtigung \
         WHERE einsatz_id = ? AND art = ? AND bezug_typ = ? AND bezug_id = ? \
           AND quittiert_at IS NULL LIMIT 1",
    )
    .bind(einsatz_id)
    .bind(art.as_str())
    .bind(typ.as_str())
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(offen.is_some())
}

/// Wie [`quittieren_fuer_bezug`] für EINEN Bezug, aber nur die Zeilen der Empfänger außerhalb
/// von `behalten` (LLH-1381: neu adressiert, die übrigen Empfänger behalten ihren Hinweis).
/// Liefert die jetzt quittierten Zeilen.
pub async fn quittieren_fuer_bezug_ausser(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    typ: BenachrichtigungBezugTyp,
    id: i64,
    behalten: &[i64],
) -> Result<Vec<Zeile>, AppError> {
    let sql = format!(
        "UPDATE benachrichtigung SET quittiert_at = ? \
         WHERE einsatz_id = ? AND art = ? AND bezug_typ = ? AND bezug_id = ? \
           AND quittiert_at IS NULL \
           AND benutzer_id NOT IN (SELECT value FROM json_each(?)) \
         RETURNING {SPALTEN}"
    );
    let roh = sqlx::query_as::<_, RohZeile>(sqlx::AssertSqlSafe(sql))
        .bind(crate::zeit::jetzt())
        .bind(einsatz_id)
        .bind(art.as_str())
        .bind(typ.as_str())
        .bind(id)
        .bind(serde_json::to_string(behalten).expect("ID-Liste serialisierbar"))
        .fetch_all(pool)
        .await?;
    let mut zeilen: Vec<Zeile> = roh.into_iter().filter_map(aus_roh).collect();
    zeilen.sort_by_key(|z| z.id);
    Ok(zeilen)
}

/// Räumt ab (Scheduler, design.md D1): quittierte Zeilen, deren Quittung älter als
/// [`QUITTIERT_AUFBEWAHRUNG_STUNDEN`] ist, und unquittierte, älter als [`VERLAUF_STUNDEN`]
/// (LLH-1143). Liefert die Zahl der gelöschten Zeilen.
///
/// Spiegel gehören dazu (LLH-1495, design.md D8): am Hub entstehen Hinweise an Spiegeln, und
/// `benachrichtigung` wird nicht gespiegelt, hat also keinen Schutz-Trigger.
pub async fn aufraeumen(pool: &SqlitePool, jetzt: DateTime<Utc>) -> Result<u64, AppError> {
    let quittiert_vor =
        crate::zeit::formatiere_utc(jetzt - Duration::hours(QUITTIERT_AUFBEWAHRUNG_STUNDEN));
    let erstellt_vor = crate::zeit::formatiere_utc(jetzt - Duration::hours(VERLAUF_STUNDEN));
    Ok(sqlx::query(
        "DELETE FROM benachrichtigung \
         WHERE (quittiert_at IS NOT NULL AND quittiert_at < ?) \
            OR (quittiert_at IS NULL AND erstellt_at < ?)",
    )
    .bind(quittiert_vor)
    .bind(erstellt_vor)
    .execute(pool)
    .await?
    .rows_affected())
}
