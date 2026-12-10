//! Helfer-Alarm (LLH-2566, ADR-0176, Spec `docs/superpowers/specs/2026-12-10-wqcwxcnp-helfer-
//! alarmierung-design.md`): die Leitung ruft freigeschaltete Helfergeräte ganzer Gruppen in einen
//! Einsatz. Ein Alarm geht nur an freigeschaltete Geräte der gewählten Gruppen der Organisation,
//! die keine nicht beendete Kopplung am Einsatz und keinen offenen Alarm dieses Einsatzes haben.
//! Der Alarmtext steht in keinem Log.

use crate::error::AppError;
use crate::wire_enum::wire_enum;
use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

/// So jung muss die Live-Verbindung eines Geräts sein, damit es als erreichbar gilt.
const LIVE_FRIST_SEKUNDEN: i64 = 180;

wire_enum! {
    /// Antwort eines Geräts auf einen Alarm.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum AlarmAntwort {
        /// Das Gerät kommt sofort.
        Coming => "coming",
        /// Das Gerät kommt in `minutes` Minuten.
        ComingIn => "coming_in",
        /// Das Gerät kommt nicht.
        NotComing => "not_coming",
    }
    sqlx = |s| format!("Ungültige Alarmantwort: {s}");
}

/// Geräte der Organisation in den Gruppen aus dem JSON-Array `?1`, die ein Alarm an `?3` erreichen
/// darf; `?2` ist die Org. Spalten: `id`, `erreichbar`.
const EMPFAENGER_SQL: &str = "\
    SELECT DISTINCT g.id AS id, \
           (EXISTS (SELECT 1 FROM helfer_geraet_push p WHERE p.geraet_id = g.id) \
            OR g.live_verbunden_at > datetime('now', '-180 seconds')) AS erreichbar \
    FROM helfer_geraet g \
    JOIN helfer_geraet_gruppe gg ON gg.geraet_id = g.id \
    WHERE gg.gruppe_id IN (SELECT value FROM json_each(?1)) \
      AND g.org_id = ?2 AND g.zustand = 'freigeschaltet' \
      AND NOT EXISTS (SELECT 1 FROM geraet_kopplung k WHERE k.helfer_geraet_id = g.id \
            AND k.einsatz_id = ?3 AND k.ansicht = 'helfer' AND k.helfer_zustand <> 'abgelehnt' \
            AND k.widerrufen_at IS NULL \
            AND k.laeuft_ab_at > datetime('now')) \
      AND NOT EXISTS (SELECT 1 FROM helfer_alarm_empfaenger e \
            JOIN helfer_alarm a ON a.id = e.alarm_id \
            WHERE e.geraet_id = g.id AND a.einsatz_id = ?3 AND a.beendet_at IS NULL)";

/// Erreichbarkeit einer Gruppe für den nächsten Alarm.
#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct Erreichbarkeit {
    pub group_id: i64,
    pub name: String,
    /// Geräte, die der Alarm träfe.
    pub devices: i64,
    /// Davon mit Push-Weg oder frischer Live-Verbindung.
    pub reachable: i64,
}

/// Je Gruppe der Organisation: Geräte, die ein Alarm träfe, und die erreichbaren davon.
pub async fn erreichbarkeit(
    pool: &SqlitePool,
    org_id: i64,
    einsatz_id: i64,
) -> Result<Vec<Erreichbarkeit>, AppError> {
    let sql = format!(
        "SELECT gr.id AS group_id, gr.name AS name, \
                COUNT(e.id) AS devices, COALESCE(SUM(e.erreichbar), 0) AS reachable \
         FROM helfer_gruppe gr \
         LEFT JOIN (SELECT gg.gruppe_id AS gid, x.id AS id, x.erreichbar AS erreichbar \
                    FROM helfer_geraet_gruppe gg JOIN ({EMPFAENGER_SQL}) x ON x.id = gg.geraet_id \
                   ) e ON e.gid = gr.id \
         WHERE gr.org_id = ?2 GROUP BY gr.id ORDER BY gr.name COLLATE NOCASE, gr.id"
    );
    let alle: Vec<i64> = sqlx::query_scalar("SELECT id FROM helfer_gruppe WHERE org_id = ?")
        .bind(org_id)
        .fetch_all(pool)
        .await?;
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(serde_json::to_string(&alle).unwrap_or_default())
        .bind(org_id)
        .bind(einsatz_id)
        .fetch_all(pool)
        .await?)
}

/// Die Empfänger eines Alarms an die Gruppen: `(geraet_id, erreichbar)`, je Gerät einmal. Eine
/// Gruppe fremder Org oder unbekannt ist 404.
pub async fn empfaenger(
    conn: &mut SqliteConnection,
    org_id: i64,
    einsatz_id: i64,
    gruppen: &[i64],
) -> Result<Vec<(i64, bool)>, AppError> {
    let json = serde_json::to_string(gruppen).unwrap_or_default();
    let bekannt: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM helfer_gruppe WHERE org_id = ?2 \
         AND id IN (SELECT value FROM json_each(?1))",
    )
    .bind(&json)
    .bind(org_id)
    .fetch_one(&mut *conn)
    .await?;
    let verschieden = gruppen
        .iter()
        .collect::<std::collections::BTreeSet<_>>()
        .len() as i64;
    if bekannt != verschieden {
        return Err(AppError::NotFound);
    }
    let zeilen: Vec<(i64, bool)> =
        sqlx::query_as(sqlx::AssertSqlSafe(format!("{EMPFAENGER_SQL} ORDER BY id")))
            .bind(json)
            .bind(org_id)
            .bind(einsatz_id)
            .fetch_all(&mut *conn)
            .await?;
    Ok(zeilen)
}

/// Ergebnis von [`ausloesen_tx`].
#[derive(Debug)]
pub struct AlarmAusgeloest {
    pub alarm_id: i64,
    pub empfaenger: Vec<(i64, bool)>,
    pub etb_id: i64,
}

/// Legt Alarm, Gruppen und Empfängerzeilen an und schreibt den ETB-Eintrag, alles in der
/// Transaktion des Aufrufers.
pub async fn ausloesen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    org_id: i64,
    von: i64,
    gruppen: &[i64],
    text: Option<&str>,
) -> Result<AlarmAusgeloest, AppError> {
    let empfaenger = empfaenger(conn, org_id, einsatz_id, gruppen).await?;
    let alarm_id: i64 = sqlx::query_scalar(
        "INSERT INTO helfer_alarm (einsatz_id, org_id, text, ausgeloest_von, ausgeloest_at) \
         VALUES (?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(org_id)
    .bind(text)
    .bind(von)
    .bind(crate::zeit::jetzt())
    .fetch_one(&mut *conn)
    .await?;
    sqlx::query(
        "INSERT INTO helfer_alarm_gruppe (alarm_id, gruppe_id) \
         SELECT ?1, value FROM json_each(?2) GROUP BY value",
    )
    .bind(alarm_id)
    .bind(serde_json::to_string(gruppen).unwrap_or_default())
    .execute(&mut *conn)
    .await?;
    for (geraet_id, erreichbar) in &empfaenger {
        sqlx::query(
            "INSERT INTO helfer_alarm_empfaenger (alarm_id, geraet_id, erreichbar) VALUES (?, ?, ?)",
        )
        .bind(alarm_id)
        .bind(geraet_id)
        .bind(erreichbar)
        .execute(&mut *conn)
        .await?;
    }
    let namen: Vec<String> = sqlx::query_scalar(
        "SELECT g.name FROM helfer_alarm_gruppe ag JOIN helfer_gruppe g ON g.id = ag.gruppe_id \
         WHERE ag.alarm_id = ? ORDER BY g.name COLLATE NOCASE, g.id",
    )
    .bind(alarm_id)
    .fetch_all(&mut *conn)
    .await?;
    let text = format!(
        "Helfer alarmiert: Gruppen {}, {} Geräte, davon {} erreichbar",
        namen.join(", "),
        empfaenger.len(),
        empfaenger.iter().filter(|(_, e)| *e).count()
    );
    let startwert = crate::einsatz::einstellungen::laden_oder_default(&mut *conn, einsatz_id)
        .await?
        .etb_startwert();
    let etb_id = crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, &text).await?;
    Ok(AlarmAusgeloest {
        alarm_id,
        empfaenger,
        etb_id,
    })
}

/// Ein Empfänger in der Übersicht der Leitung.
#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct AlarmEmpfaengerAnzeige {
    pub device_id: i64,
    /// Der Name beim Antrag.
    pub name: String,
    pub reachable: bool,
    #[schema(required)]
    pub handed_over_at: Option<String>,
    #[schema(required)]
    pub delivered_at: Option<String>,
    #[schema(required)]
    pub seen_at: Option<String>,
    #[schema(required)]
    pub response: Option<AlarmAntwort>,
    #[schema(required)]
    pub minutes: Option<i64>,
    #[schema(required)]
    pub responded_at: Option<String>,
    /// Das Gerät ist dem Einsatz nach der Antwort beigetreten.
    pub confirmed_coupling: bool,
}

/// Ein Alarm mit Gruppen und Empfängern.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct HelferAlarmAnzeige {
    pub id: i64,
    #[schema(required)]
    pub text: Option<String>,
    pub triggered_at: String,
    pub triggered_by: String,
    #[schema(required)]
    pub ended_at: Option<String>,
    pub groups: Vec<String>,
    pub recipients: Vec<AlarmEmpfaengerAnzeige>,
}

#[derive(sqlx::FromRow)]
struct AlarmZeile {
    id: i64,
    text: Option<String>,
    ausgeloest_at: String,
    anzeigename: String,
    beendet_at: Option<String>,
}

/// Die Alarme des Einsatzes, der jüngste zuerst.
pub async fn liste(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Vec<HelferAlarmAnzeige>, AppError> {
    let alarme: Vec<AlarmZeile> = sqlx::query_as(
        "SELECT a.id, a.text, a.ausgeloest_at, b.anzeigename, a.beendet_at FROM helfer_alarm a \
         JOIN benutzer b ON b.id = a.ausgeloest_von WHERE a.einsatz_id = ? ORDER BY a.id DESC",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut aus = Vec::with_capacity(alarme.len());
    for a in alarme {
        let groups = sqlx::query_scalar(
            "SELECT g.name FROM helfer_alarm_gruppe ag JOIN helfer_gruppe g ON g.id = ag.gruppe_id \
             WHERE ag.alarm_id = ? ORDER BY g.name COLLATE NOCASE, g.id",
        )
        .bind(a.id)
        .fetch_all(pool)
        .await?;
        let recipients = sqlx::query_as(
            "SELECT e.geraet_id AS device_id, g.name_bei_antrag AS name, e.erreichbar <> 0 AS reachable, \
                    e.uebergeben_at AS handed_over_at, e.zugestellt_at AS delivered_at, \
                    e.gesehen_at AS seen_at, e.antwort AS response, e.minuten AS minutes, \
                    e.antwort_at AS responded_at, e.kopplung_id IS NOT NULL AS confirmed_coupling \
             FROM helfer_alarm_empfaenger e JOIN helfer_geraet g ON g.id = e.geraet_id \
             WHERE e.alarm_id = ? ORDER BY g.name_bei_antrag COLLATE NOCASE, e.geraet_id",
        )
        .bind(a.id)
        .fetch_all(pool)
        .await?;
        aus.push(HelferAlarmAnzeige {
            id: a.id,
            text: a.text,
            triggered_at: a.ausgeloest_at,
            triggered_by: a.anzeigename,
            ended_at: a.beendet_at,
            groups,
            recipients,
        });
    }
    Ok(aus)
}

/// Beendet einen Alarm des Einsatzes; ETB-Eintrag nur, wenn ein Mensch beendet (`von`). `None`,
/// wenn er schon beendet war (oder nicht zum Einsatz gehört) oder kein Eintrag nötig ist.
pub async fn beenden_tx(
    conn: &mut SqliteConnection,
    alarm_id: i64,
    einsatz_id: i64,
    grund: &str,
    von: Option<i64>,
) -> Result<Option<i64>, AppError> {
    let n = sqlx::query(
        "UPDATE helfer_alarm SET beendet_at = ?, beendet_grund = ? \
         WHERE id = ? AND einsatz_id = ? AND beendet_at IS NULL",
    )
    .bind(crate::zeit::jetzt())
    .bind(grund)
    .bind(alarm_id)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    let Some(von) = von.filter(|_| n > 0) else {
        return Ok(None);
    };
    let (komme, nicht, offen): (i64, i64, i64) = sqlx::query_as(
        "SELECT COALESCE(SUM(antwort IN ('coming', 'coming_in')), 0), \
                COALESCE(SUM(antwort = 'not_coming'), 0), COALESCE(SUM(antwort IS NULL), 0) \
         FROM helfer_alarm_empfaenger WHERE alarm_id = ?",
    )
    .bind(alarm_id)
    .fetch_one(&mut *conn)
    .await?;
    let text =
        format!("Helfer-Alarm beendet: {komme} kommen, {nicht} kommen nicht, {offen} ohne Antwort");
    let startwert = crate::einsatz::einstellungen::laden_oder_default(&mut *conn, einsatz_id)
        .await?
        .etb_startwert();
    Ok(Some(
        crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, &text).await?,
    ))
}

/// Beendet alle offenen Alarme des Einsatzes ohne ETB-Eintrag (Einsatzabschluss, Führungswechsel);
/// liefert die beendeten Alarme.
pub async fn beende_alle_im_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    grund: &str,
) -> Result<Vec<i64>, AppError> {
    Ok(sqlx::query_scalar(
        "UPDATE helfer_alarm SET beendet_at = ?, beendet_grund = ? \
         WHERE einsatz_id = ? AND beendet_at IS NULL RETURNING id",
    )
    .bind(crate::zeit::jetzt())
    .bind(grund)
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?)
}
