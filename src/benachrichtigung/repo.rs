//! Speicher der Benachrichtigungen (design.md D1): eine Zeile je Empfänger, ohne Text.
//!
//! Jede Lese- und Schreibfunktion außer [`anlegen`], [`quittieren_fuer_bezug`],
//! [`quittieren_fuer_adapter`], [`quittieren_fuer_einsatzvorschlag_in`],
//! [`empfaenger_des_bezugs`], [`offen_zum_bezug`], [`quittieren_fuer_bezug_ausser`],
//! [`reopen_alarme_tx`] und [`aufraeumen`] ist an EINEN
//! Empfänger gebunden, dessen Kennung die Route aus der Sitzung nimmt: eine fremde Zeile ist so
//! unerreichbar (404), nicht nur verboten.
//!
//! `quittiert_at` heißt „gesehen“ und gilt für den Empfänger der Zeile. `erledigt_at` heißt: der
//! Anlass ist für alle vorbei, oder ein neuerer Alarm derselben Sache hat die Zeile abgelöst
//! ([`anlegen`]). Es entsteht nur, wo der Server den Anlass beendet ([`settle_for_all`], Alarme in
//! [`super::alarm`]) oder die Zeile ablöst, nie beim eigenen Quittieren. `gerufen_at` nennt den
//! letzten Wiederruf eines Alarms ([`reopen_alarme_tx`]); Fristen zählen ab ihm, sonst ab
//! `erstellt_at`.

use super::{Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, BenachrichtigungStufe};
use crate::error::AppError;
use chrono::{DateTime, Duration, Utc};
use sqlx::{QueryBuilder, Sqlite, SqliteConnection, SqlitePool};

/// Wie lange eine unquittierte Benachrichtigung nachgereicht wird und lebt (Spec „Verpasste
/// Benachrichtigungen werden nachgereicht“).
pub const NACHREICHEN_STUNDEN: i64 = 12;

/// Wie lange eine quittierte Zeile bleibt, ehe der Scheduler sie abräumt (design.md D1).
pub const QUITTIERT_AUFBEWAHRUNG_STUNDEN: i64 = 24;

/// Wie lange eine unquittierte Zeile im Verlauf bleibt (LLH-1143, design.md D3): eine Schicht und
/// mehr. Nachgereicht wird sie nur [`NACHREICHEN_STUNDEN`]. Ein nicht erledigter Alarm bleibt
/// länger ([`aufraeumen`]).
pub const VERLAUF_STUNDEN: i64 = 24;

/// Höchstzahl der Zeilen einer Listenantwort, jüngste zuerst. Zwölf Stunden einer Großlage
/// bleiben weit darunter; die Grenze schützt den Server, nicht die Fachlichkeit.
pub const LISTE_MAX: i64 = 200;

/// Höchstzahl der offenen Alarme (je Sache einer) einer Antwort; die Antwort nennt daneben die
/// ganze Zahl.
pub const OFFENE_ALARME_MAX: usize = 100;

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
    /// „Gesehen“: gilt nur für `benutzer_id`.
    pub quittiert_at: Option<String>,
    /// Der Anlass ist für alle Empfänger vorbei, oder die Zeile ist von einem neueren Alarm
    /// derselben Sache abgelöst; unabhängig von „gesehen“.
    pub erledigt_at: Option<String>,
    /// Zuletzt wieder gerufen; `None`, solange es beim ersten Ruf (`erstellt_at`) blieb.
    pub gerufen_at: Option<String>,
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
    Option<String>,
    Option<String>,
);

const SPALTEN: &str = "id, einsatz_id, adapter_id, einsatzvorschlag_id, benutzer_id, art, stufe, bezug_typ, bezug_id, \
     erstellt_at, quittiert_at, einheit_id, durch_einheit_id, erledigt_at, gerufen_at";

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
        erledigt_at: r.13,
        gerufen_at: r.14,
    })
}

/// Schreibt je Empfänger eine Zeile mit seiner Stufe, alle in einer Transaktion. Eine stille
/// Zeile ist schon gelesen (`quittiert_at = erstellt_at`, LLH-1143 design.md D2): sie steht im
/// Verlauf, zählt nie und wird nie nachgereicht. Liefert `(benutzer_id, stufe, id)`.
///
/// Ein Alarm zu einer Sache, die sich übernehmen lässt, löst den früheren dieses Empfängers zu ihr
/// ab, etwa die Eskalation die Sofortmeldung: je Empfänger und Sache steht höchstens eine
/// Alarmzeile offen, und nur sie ruft wieder. Hat die Ursache inzwischen geendet, ist auch sie
/// schon erledigt ([`super::alarm::reconcile_neue_tx`]).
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
        if stufe == BenachrichtigungStufe::Alarm && super::alarm::is_uebernehmbar(anlass.bezug.typ)
        {
            sqlx::query(
                "UPDATE benachrichtigung SET erledigt_at = ? \
                 WHERE einsatz_id = ? AND benutzer_id = ? AND bezug_typ = ? AND bezug_id = ? \
                   AND stufe = 'alarm' AND erledigt_at IS NULL AND id <> ?",
            )
            .bind(&jetzt)
            .bind(anlass.einsatz_id())
            .bind(benutzer_id)
            .bind(anlass.bezug.typ.as_str())
            .bind(anlass.bezug.id)
            .bind(id)
            .execute(&mut *tx)
            .await?;
        }
        zeilen.push((benutzer_id, stufe, id));
    }
    let hat_alarm = zeilen.iter().any(|z| {
        z.1 == BenachrichtigungStufe::Alarm && super::alarm::is_uebernehmbar(anlass.bezug.typ)
    });
    if let (true, Some(einsatz_id)) = (hat_alarm, anlass.einsatz_id()) {
        let bezug = &anlass.bezug;
        super::alarm::reconcile_neue_tx(&mut tx, einsatz_id, bezug.typ, bezug.id, &jetzt).await?;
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

/// Die Benachrichtigungen von `benutzer_id`, die in den letzten [`NACHREICHEN_STUNDEN`] gerufen
/// haben, zuletzt gerufene zuerst, höchstens [`LISTE_MAX`]. `offen` nur unquittierte, `einsatz_id`
/// nur die eines Einsatzes.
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
         WHERE benutzer_id = ? AND COALESCE(gerufen_at, erstellt_at) >= ? \
           AND (? = 0 OR quittiert_at IS NULL) \
           AND (? IS NULL OR einsatz_id = ?) \
         ORDER BY COALESCE(gerufen_at, erstellt_at) DESC, id DESC LIMIT ?"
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

/// Die offenen Alarmzeilen des Nutzers im Einsatz, jüngste zuerst, ohne Zeitfenster und Obergrenze:
/// [`anlegen`] hält je Sache höchstens eine offen.
///
/// Offen ist ein Alarm bis `erledigt_at`, auch gesehen, solange ihn jemand übernehmen kann (Spec
/// Lebenslinie, Regel 22). Kann das niemand, weil es die Sache nicht hergibt oder der Einsatz
/// abgeschlossen ist, stellt auch niemand mehr fest, dass er erledigt ist: dann endet er mit
/// „Gesehen“.
pub async fn offene_alarme(
    pool: &SqlitePool,
    benutzer_id: i64,
    einsatz_id: i64,
) -> Result<Vec<Zeile>, AppError> {
    let uebernehmbar = super::alarm::UEBERNEHMBAR.map(|t| format!("'{}'", t.as_str()));
    let sql = format!(
        "SELECT {SPALTEN} FROM benachrichtigung \
         WHERE benutzer_id = ? AND einsatz_id = ? AND stufe = 'alarm' AND erledigt_at IS NULL \
           AND (quittiert_at IS NULL \
                OR (bezug_typ IN ({}) \
                    AND EXISTS (SELECT 1 FROM einsatz ei \
                                WHERE ei.id = benachrichtigung.einsatz_id AND ei.status = 'aktiv'))) \
         ORDER BY erstellt_at DESC, id DESC",
        uebernehmbar.join(", ")
    );
    let roh = sqlx::query_as::<_, RohZeile>(sqlx::AssertSqlSafe(sql))
        .bind(benutzer_id)
        .bind(einsatz_id)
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

/// Der Anlass der Zeilen in `scope` (Bedingung nach `WHERE`) ist für alle Empfänger vorbei:
/// `erledigt_at` an jeder, auch an der schon gesehenen, und die ungesehenen quittiert. Liefert die
/// jetzt quittierten Zeilen nach Kennung; nur sie brauchen ein Quittier-Ereignis.
async fn settle_for_all(
    conn: &mut SqliteConnection,
    scope: impl Fn(&mut QueryBuilder<Sqlite>),
) -> Result<Vec<Zeile>, sqlx::Error> {
    let jetzt = crate::zeit::jetzt();
    let mut ungesehen = QueryBuilder::<Sqlite>::new("UPDATE benachrichtigung SET quittiert_at = ");
    ungesehen.push_bind(&jetzt);
    ungesehen.push(", erledigt_at = COALESCE(erledigt_at, ");
    ungesehen.push_bind(&jetzt);
    ungesehen.push(") WHERE quittiert_at IS NULL AND ");
    scope(&mut ungesehen);
    ungesehen.push(" RETURNING ").push(SPALTEN);
    let roh: Vec<RohZeile> = ungesehen.build_query_as().fetch_all(&mut *conn).await?;

    let mut gesehen = QueryBuilder::<Sqlite>::new("UPDATE benachrichtigung SET erledigt_at = ");
    gesehen.push_bind(&jetzt);
    gesehen.push(" WHERE erledigt_at IS NULL AND ");
    scope(&mut gesehen);
    gesehen.build().execute(&mut *conn).await?;
    Ok(sortiert(roh))
}

/// Macht die nicht erledigten Alarme zum Bezug bei allen Empfängern wieder ungesehen, auch die, die
/// es noch waren: jeder hört sie noch einmal ([`super::alarm::reopen_tx`]). `jetzt` ist der
/// Zeitpunkt dieses Rufs.
pub(super) async fn reopen_alarme_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: BenachrichtigungBezugTyp,
    bezug_id: i64,
    jetzt: &str,
) -> Result<Vec<Zeile>, AppError> {
    let sql = format!(
        "UPDATE benachrichtigung SET quittiert_at = NULL, gerufen_at = ? \
         WHERE einsatz_id = ? AND bezug_typ = ? AND bezug_id = ? \
           AND stufe = 'alarm' AND erledigt_at IS NULL \
         RETURNING {SPALTEN}"
    );
    let roh = sqlx::query_as::<_, RohZeile>(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(einsatz_id)
        .bind(typ.as_str())
        .bind(bezug_id)
        .fetch_all(&mut *conn)
        .await?;
    Ok(sortiert(roh))
}

/// `RETURNING` ordnet nicht.
fn sortiert(roh: Vec<RohZeile>) -> Vec<Zeile> {
    let mut zeilen: Vec<Zeile> = roh.into_iter().filter_map(aus_roh).collect();
    zeilen.sort_by_key(|z| z.id);
    zeilen
}

/// Quittiert die offenen Zeilen der Art `art` zu den Bezügen `typ`/`ids` im Einsatz, für ALLE
/// Empfänger (LLH-1062: eine gesichtete Meldung ist für jeden erledigt). Sie nimmt nur, was der
/// Server selbst gemeldet hat, und gibt nichts heraus als das Quittier-Ereignis an den jeweiligen
/// Empfänger. Liefert die jetzt quittierten Zeilen.
pub async fn quittieren_fuer_bezug(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    typ: BenachrichtigungBezugTyp,
    ids: &[i64],
) -> Result<Vec<Zeile>, AppError> {
    let ids = serde_json::to_string(ids).expect("ID-Liste serialisierbar");
    crate::write_retry!(pool, |conn| {
        let zeilen = settle_for_all(conn, |q| {
            q.push("einsatz_id = ").push_bind(einsatz_id);
            q.push(" AND art = ").push_bind(art.as_str());
            q.push(" AND bezug_typ = ").push_bind(typ.as_str());
            q.push(" AND bezug_id IN (SELECT value FROM json_each(")
                .push_bind(&ids)
                .push("))");
        });
        Ok(zeilen.await?)
    })
}

/// Quittiert die offenen Störungsmeldungen eines Adapters für ALLE Empfänger (LLH-2026): der
/// Adapter läuft wieder, oder ein Admin hat eingegriffen. Wie [`quittieren_fuer_bezug`] nicht an
/// einen Empfänger gebunden. Liefert die jetzt quittierten Zeilen.
pub async fn quittieren_fuer_adapter(
    pool: &SqlitePool,
    adapter_id: &str,
) -> Result<Vec<Zeile>, AppError> {
    crate::write_retry!(pool, |conn| {
        Ok(quittieren_fuer_adapter_in(conn, adapter_id).await?)
    })
}

/// Wie [`quittieren_fuer_adapter`] in der Transaktion des Aufrufers: beim Löschen des Adapters,
/// damit ein gescheitertes Löschen auch nichts quittiert.
pub async fn quittieren_fuer_adapter_in(
    conn: &mut SqliteConnection,
    adapter_id: &str,
) -> Result<Vec<Zeile>, sqlx::Error> {
    settle_for_all(conn, |q| {
        q.push("adapter_id = ").push_bind(adapter_id);
        q.push(" AND art IN ('adapter_eingriff', 'adapter_gestoert')");
    })
    .await
}

/// Quittiert die offenen Hinweise auf einen Einsatzvorschlag für ALLE Empfänger (LLH-1192): ein
/// Mensch hat entschieden, oder die Quelle hat ihn beendet. In der Transaktion des Aufrufers;
/// die Quittier-Ereignisse stellt er nach dem Commit zu
/// ([`super::quittiert_zustellen_adapter`] gilt für jeden Ort ohne Einsatz).
pub async fn quittieren_fuer_einsatzvorschlag_in(
    conn: &mut SqliteConnection,
    vorschlag_id: i64,
) -> Result<Vec<Zeile>, sqlx::Error> {
    settle_for_all(conn, |q| {
        q.push("einsatzvorschlag_id = ").push_bind(vorschlag_id);
    })
    .await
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

/// Ob zum Bezug `typ`/`id` der Art `art` im Einsatz noch eine unquittierte, nicht erledigte Zeile
/// steht (LLH-1555: der gebündelte Hinweis eines Wechselzeitpunkts meldet sich nur, solange keiner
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
           AND quittiert_at IS NULL AND erledigt_at IS NULL LIMIT 1",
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
    let behalten = serde_json::to_string(behalten).expect("ID-Liste serialisierbar");
    crate::write_retry!(pool, |conn| {
        let zeilen = settle_for_all(conn, |q| {
            q.push("einsatz_id = ").push_bind(einsatz_id);
            q.push(" AND art = ").push_bind(art.as_str());
            q.push(" AND bezug_typ = ").push_bind(typ.as_str());
            q.push(" AND bezug_id = ").push_bind(id);
            q.push(" AND benutzer_id NOT IN (SELECT value FROM json_each(")
                .push_bind(&behalten)
                .push("))");
        });
        Ok(zeilen.await?)
    })
}

/// Räumt ab (Scheduler, design.md D1): quittierte Zeilen, deren Quittung älter als
/// [`QUITTIERT_AUFBEWAHRUNG_STUNDEN`] ist, und unquittierte, deren letzter Ruf älter als
/// [`VERLAUF_STUNDEN`] ist (LLH-1143). Liefert die Zahl der gelöschten Zeilen.
///
/// Ein nicht erledigter Alarm zu einer Sache, die sich übernehmen lässt, bleibt, solange der
/// Einsatz läuft und hier geführt wird, gleich wie alt und ob gesehen (Spec Lebenslinie, Regel 22):
/// er kann wieder rufen ([`crate::uebernahme::ablauf`]).
///
/// Spiegel gehören dazu (LLH-1495, design.md D8): am Hub entstehen Hinweise an Spiegeln, und
/// `benachrichtigung` wird nicht gespiegelt, hat also keinen Schutz-Trigger.
pub async fn aufraeumen(pool: &SqlitePool, jetzt: DateTime<Utc>) -> Result<u64, AppError> {
    let quittiert_vor =
        crate::zeit::formatiere_utc(jetzt - Duration::hours(QUITTIERT_AUFBEWAHRUNG_STUNDEN));
    let gerufen_vor = crate::zeit::formatiere_utc(jetzt - Duration::hours(VERLAUF_STUNDEN));
    let uebernehmbar = super::alarm::UEBERNEHMBAR.map(|t| format!("'{}'", t.as_str()));
    let sql = format!(
        "DELETE FROM benachrichtigung \
         WHERE ((quittiert_at IS NOT NULL AND quittiert_at < ?) \
             OR (quittiert_at IS NULL AND COALESCE(gerufen_at, erstellt_at) < ?)) \
           AND NOT (stufe = 'alarm' AND erledigt_at IS NULL AND bezug_typ IN ({}) \
                    AND EXISTS (SELECT 1 FROM einsatz ei \
                                WHERE ei.id = benachrichtigung.einsatz_id AND {}))",
        uebernehmbar.join(", "),
        crate::einsatz::spiegel_filter::laeuft_hier("ei")
    );
    Ok(sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(quittiert_vor)
        .bind(gerufen_vor)
        .execute(pool)
        .await?
        .rows_affected())
}
