//! Helfer-Alarm (LLH-2566, ADR-0176, Spec `docs/superpowers/specs/2026-12-10-wqcwxcnp-helfer-
//! alarmierung-design.md`): die Leitung ruft freigeschaltete Helfergeräte ganzer Gruppen in einen
//! Einsatz. Ein Alarm geht nur an freigeschaltete Geräte der gewählten Gruppen der Organisation,
//! die keine nicht beendete Kopplung am Einsatz und keinen offenen Alarm dieses Einsatzes haben.
//! Der Alarmtext steht in keinem Log.

use crate::app_zustand::AppState;
use crate::error::AppError;
use crate::helfer::pager::{kuerzen, PagerKlartext, TEXT_MAX_ZEICHEN};
use crate::live::LiveHub;
use crate::wire_enum::wire_enum;
use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

/// So jung muss die Live-Verbindung eines Geräts sein, damit es als erreichbar gilt.
const LIVE_FRIST_SEKUNDEN: i64 = 180;

/// Takt, in dem die Live-Route eines Geräts `live_verbunden_at` fortschreibt und prüft, ob das
/// Gerät noch freigeschaltet ist; deutlich unter [`LIVE_FRIST_SEKUNDEN`].
pub const LIVE_TAKT: std::time::Duration = std::time::Duration::from_secs(60);

/// [`LIVE_FRIST_SEKUNDEN`] als Modifikator für SQLite `datetime('now', …)`.
fn live_frist() -> String {
    format!("-{LIVE_FRIST_SEKUNDEN} seconds")
}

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
/// darf; `?2` ist die Org, `?4` die Frist [`live_frist`]. Spalten: `id`, `erreichbar`.
const EMPFAENGER_SQL: &str = "\
    SELECT DISTINCT g.id AS id, \
           (EXISTS (SELECT 1 FROM helfer_geraet_push p WHERE p.geraet_id = g.id) \
            OR g.live_verbunden_at > datetime('now', ?4)) AS erreichbar \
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
        .bind(live_frist())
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
            .bind(live_frist())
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
        // Der Name bleibt in der Zeile, auch wenn das Gerät später entfernt wird (LLH-2573).
        sqlx::query(
            "INSERT INTO helfer_alarm_empfaenger (alarm_id, geraet_id, geraet_name, erreichbar) \
             SELECT ?1, id, name_bei_antrag, ?3 FROM helfer_geraet WHERE id = ?2",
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
    /// Kennung der Empfängerzeile.
    pub id: i64,
    /// Das Gerät; `null`, seit es entfernt ist (LLH-2573).
    #[schema(required)]
    pub device_id: Option<i64>,
    /// Der Name beim Antrag, beim Auslösen festgehalten.
    pub name: String,
    /// Das Gerät ist inzwischen entfernt; Zeile und Antwort bleiben im Verlauf.
    pub removed: bool,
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
    /// Das Gerät ist dem Einsatz nach der Antwort beigetreten, und die Kopplung läuft noch
    /// (unbestätigt oder bestätigt); nach „Komme nicht“ endet eine unbestätigte, dann `false`.
    pub joined: bool,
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
            "SELECT e.id, e.geraet_id AS device_id, e.geraet_name AS name, \
                    e.geraet_id IS NULL AS removed, e.erreichbar <> 0 AS reachable, \
                    e.uebergeben_at AS handed_over_at, e.zugestellt_at AS delivered_at, \
                    e.gesehen_at AS seen_at, e.antwort AS response, e.minuten AS minutes, \
                    e.antwort_at AS responded_at, \
                    EXISTS (SELECT 1 FROM geraet_kopplung k \
                            WHERE k.id = e.kopplung_id AND k.widerrufen_at IS NULL) AS joined \
             FROM helfer_alarm_empfaenger e \
             WHERE e.alarm_id = ? ORDER BY e.geraet_name COLLATE NOCASE, e.id",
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
    Ok(Some(etb_ende_tx(conn, alarm_id, einsatz_id, von).await?))
}

/// Der ETB-Eintrag zum Ende eines Alarms mit den Zählungen der Antworten (Spec „Ende“).
async fn etb_ende_tx(
    conn: &mut SqliteConnection,
    alarm_id: i64,
    einsatz_id: i64,
    von: i64,
) -> Result<i64, AppError> {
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
    crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, &text).await
}

/// Beendet alle offenen Alarme des Einsatzes (Einsatzabschluss, Führungswechsel); liefert die
/// beendeten Alarme und die Kennungen der ETB-Einträge. Einen Eintrag je Alarm gibt es nur mit
/// `etb_von` (Einsatzabschluss). Beim Führungswechsel nicht: ein Eintrag nach `bekannt_bis` würde
/// zur Bruchstelle und ginge beim Neuaufbau des Spiegels verloren (wie die Fahrzeug-Kopplungen in
/// `instanz::spiegel::fuehrung::werde_spiegel`).
pub async fn beende_alle_im_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    grund: &str,
    etb_von: Option<i64>,
) -> Result<(Vec<i64>, Vec<i64>), AppError> {
    let ids: Vec<i64> = sqlx::query_scalar(
        "UPDATE helfer_alarm SET beendet_at = ?, beendet_grund = ? \
         WHERE einsatz_id = ? AND beendet_at IS NULL RETURNING id",
    )
    .bind(crate::zeit::jetzt())
    .bind(grund)
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut etb_ids = Vec::new();
    if let Some(von) = etb_von {
        for &id in &ids {
            etb_ids.push(etb_ende_tx(conn, id, einsatz_id, von).await?);
        }
    }
    Ok((ids, etb_ids))
}

/// Vermerkt, dass der Alarm dem Gerät übergeben ist (Relais hat angenommen bzw. Ereignis auf eine
/// offene Live-Verbindung geschrieben); der erste Zeitpunkt bleibt. Liefert den Einsatz, wenn sich
/// etwas geändert hat (Live an die Leitung, LLH-2567).
pub async fn markiere_uebergeben(
    pool: &SqlitePool,
    alarm_id: i64,
    geraet_id: i64,
) -> Result<Option<i64>, AppError> {
    let n = sqlx::query(
        "UPDATE helfer_alarm_empfaenger SET uebergeben_at = ? \
         WHERE alarm_id = ? AND geraet_id = ? AND uebergeben_at IS NULL",
    )
    .bind(crate::zeit::jetzt())
    .bind(alarm_id)
    .bind(geraet_id)
    .execute(pool)
    .await?
    .rows_affected();
    if n == 0 {
        return Ok(None);
    }
    Ok(
        sqlx::query_scalar("SELECT einsatz_id FROM helfer_alarm WHERE id = ?")
            .bind(alarm_id)
            .fetch_optional(pool)
            .await?,
    )
}

/// Schreibt `live_verbunden_at` des Geräts fort, solange es freigeschaltet ist; `false`, wenn es
/// gesperrt oder entfernt ist (die Live-Route endet dann).
pub async fn live_melden(pool: &SqlitePool, geraet_id: i64) -> Result<bool, AppError> {
    let n = sqlx::query(
        "UPDATE helfer_geraet SET live_verbunden_at = ? \
         WHERE id = ? AND zustand = 'freigeschaltet'",
    )
    .bind(crate::zeit::jetzt())
    .bind(geraet_id)
    .execute(pool)
    .await?
    .rows_affected();
    Ok(n > 0)
}

/// Stellt einen eben ausgelösten Alarm zu (ADR-0176): live an alle `empfaenger` (Android), per
/// iOS-Push an die mit Push-Anmeldung, und erinnert nach
/// [`ERINNERUNG_NACH_S`](crate::helfer::pager::ERINNERUNG_NACH_S) die ohne Antwort. Fehler loggt
/// es nur; die Anfrage scheitert daran nie.
pub async fn zustellen(
    state: &AppState,
    einsatz_id: i64,
    alarm_id: i64,
    empfaenger: &[(i64, bool)],
) {
    let ids: Vec<i64> = empfaenger.iter().map(|(id, _)| *id).collect();
    state.live.melde_helfer_alarm(ids.clone(), alarm_id);
    if state.live.ios_push().is_none() || ids.is_empty() {
        return;
    }
    if let Err(e) = push_an(&state.pool, &state.live, einsatz_id, alarm_id, &ids, None).await {
        tracing::warn!(einsatz_id, alarm_id, fehler = %e, "Alarm an Helfergeräte nicht gesendet");
    }
    tokio::spawn(erinnern_alarm(
        state.pool.clone(),
        state.live.clone(),
        einsatz_id,
        alarm_id,
        ids,
        crate::helfer::pager::erinnerung_abstaende(&crate::helfer::pager::ERINNERUNG_NACH_S),
    ));
}

/// Schickt den iOS-Push des Alarms an die Anmeldungen der Geräte `geraet_ids` (`w`: Stufe einer
/// Erinnerung). Titel ist das Stichwort, Text Ort und Alarmtext.
async fn push_an(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    alarm_id: i64,
    geraet_ids: &[i64],
    w: Option<u8>,
) -> Result<(), AppError> {
    let Some(ios) = live.ios_push() else {
        return Ok(());
    };
    let anmeldungen = crate::helfer::push::load_device_registrations(pool, geraet_ids).await?;
    if anmeldungen.is_empty() {
        return Ok(());
    }
    let (titel, ort, zusatz): (String, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT COALESCE(NULLIF(TRIM(e.stichwort), ''), e.bezeichnung), \
                NULLIF(TRIM(e.einsatzort), ''), a.text \
         FROM helfer_alarm a JOIN einsatz e ON e.id = a.einsatz_id WHERE a.id = ?",
    )
    .bind(alarm_id)
    .fetch_one(pool)
    .await?;
    let inhalt = [ort, zusatz]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join("\n");
    let klartext = PagerKlartext {
        v: 1,
        s: crate::instanz::name().to_owned(),
        art: "alarm",
        e: einsatz_id,
        t: alarm_id,
        titel,
        text: kuerzen(&inhalt, TEXT_MAX_ZEICHEN),
        w,
    };
    ios.versenden_helfer_alarm(
        alarm_id,
        live.clone(),
        anmeldungen
            .into_iter()
            .map(|a| (a, klartext.clone()))
            .collect(),
    );
    Ok(())
}

/// Erinnert an einen offenen Alarm: wartet je Stufe und schickt den iOS-Push mit `w` = Stufe
/// erneut an die Geräte aus `geraet_ids`, die frisch geprüft noch keine Antwort gegeben haben und
/// freigeschaltet sind, solange der Alarm offen ist. Endet, sobald keines mehr übrig ist. Unter
/// Android erinnert die App selbst. Fehler loggt es nur.
pub async fn erinnern_alarm(
    pool: SqlitePool,
    live: LiveHub,
    einsatz_id: i64,
    alarm_id: i64,
    geraet_ids: Vec<i64>,
    abstaende: Vec<(u8, std::time::Duration)>,
) {
    for (stufe, warte) in abstaende {
        tokio::time::sleep(warte).await;
        let ergebnis = async {
            let offen: Vec<i64> = sqlx::query_scalar(
                "SELECT e.geraet_id FROM helfer_alarm_empfaenger e \
                 JOIN helfer_alarm a ON a.id = e.alarm_id \
                 JOIN helfer_geraet g ON g.id = e.geraet_id \
                 WHERE e.alarm_id = ?1 AND a.beendet_at IS NULL AND e.antwort IS NULL \
                   AND g.zustand = 'freigeschaltet' \
                   AND e.geraet_id IN (SELECT value FROM json_each(?2))",
            )
            .bind(alarm_id)
            .bind(serde_json::to_string(&geraet_ids).unwrap_or_default())
            .fetch_all(&pool)
            .await?;
            if offen.is_empty() {
                return Ok::<bool, AppError>(false);
            }
            push_an(&pool, &live, einsatz_id, alarm_id, &offen, Some(stufe)).await?;
            Ok(true)
        }
        .await;
        match ergebnis {
            Ok(true) => {}
            Ok(false) => return,
            Err(e) => {
                tracing::warn!(einsatz_id, alarm_id, stufe, fehler = %e, "Erinnerung an Helfergeräte fehlgeschlagen");
                return;
            }
        }
    }
}

/// Meldet den Empfängern eines beendeten Alarms das Ende über ihre Live-Route. Fehler loggt es
/// nur: das Gerät erfährt es dann beim nächsten Abruf.
pub async fn melde_ende(pool: &SqlitePool, live: &LiveHub, alarm_id: i64) {
    let ids = sqlx::query_scalar(
        "SELECT geraet_id FROM helfer_alarm_empfaenger \
             WHERE alarm_id = ? AND geraet_id IS NOT NULL",
    )
    .bind(alarm_id)
    .fetch_all(pool)
    .await;
    match ids {
        Ok(ids) => live.melde_helfer_alarm_ende(ids, alarm_id),
        Err(e) => tracing::warn!(alarm_id, fehler = %e, "Ende des Alarms nicht gemeldet"),
    }
}

// ---------- Am Gerät: abrufen, antworten, Zustellnachweis, Probealarm ----------

/// Ein offener Alarm für das Gerät, wie `GET /api/helper-devices/me/alarms` ihn liefert.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct HelferGeraetAlarm {
    pub id: i64,
    pub incident_id: i64,
    /// Stichwort des Einsatzes, ohne Stichwort die Bezeichnung.
    pub keyword: String,
    pub location: Option<String>,
    pub text: Option<String>,
    pub triggered_at: String,
    pub response: Option<AlarmAntwort>,
    pub minutes: Option<i64>,
}

/// Erlaubte Minuten bei `coming_in`.
pub const MINUTEN: [i64; 4] = [5, 10, 15, 30];

/// Die offenen Alarme des Geräts, der jüngste zuerst; setzt `gesehen_at`, wo es fehlt. Dazu die
/// Alarme, die das Gerät damit zum ersten Mal sah (Live an die Leitung, LLH-2567).
pub async fn abrufen(
    pool: &SqlitePool,
    geraet_id: i64,
) -> Result<(Vec<HelferGeraetAlarm>, Vec<i64>), AppError> {
    crate::write_retry!(pool, |conn| {
        let neu: Vec<i64> = sqlx::query_scalar(
            "UPDATE helfer_alarm_empfaenger SET gesehen_at = ? WHERE geraet_id = ? \
             AND gesehen_at IS NULL \
             AND alarm_id IN (SELECT id FROM helfer_alarm WHERE beendet_at IS NULL) \
             RETURNING alarm_id",
        )
        .bind(crate::zeit::jetzt())
        .bind(geraet_id)
        .fetch_all(&mut *conn)
        .await?;
        let liste = sqlx::query_as(
            "SELECT a.id, a.einsatz_id AS incident_id, \
                COALESCE(NULLIF(TRIM(e.stichwort), ''), e.bezeichnung) AS keyword, \
                NULLIF(TRIM(e.einsatzort), '') AS location, a.text, \
                a.ausgeloest_at AS triggered_at, r.antwort AS response, r.minuten AS minutes \
         FROM helfer_alarm_empfaenger r JOIN helfer_alarm a ON a.id = r.alarm_id \
         JOIN einsatz e ON e.id = a.einsatz_id \
         WHERE r.geraet_id = ? AND a.beendet_at IS NULL ORDER BY a.id DESC",
        )
        .bind(geraet_id)
        .fetch_all(&mut *conn)
        .await?;
        Ok((liste, neu))
    })
}

/// Der Alarm eines Geräts: `(Einsatz, beendet)`; 404, wenn das Gerät kein Empfänger ist.
async fn eigener_alarm(
    conn: &mut SqliteConnection,
    alarm_id: i64,
    geraet_id: i64,
) -> Result<(i64, bool), AppError> {
    sqlx::query_as(
        "SELECT a.einsatz_id, a.beendet_at IS NOT NULL FROM helfer_alarm_empfaenger r \
         JOIN helfer_alarm a ON a.id = r.alarm_id WHERE r.alarm_id = ? AND r.geraet_id = ?",
    )
    .bind(alarm_id)
    .bind(geraet_id)
    .fetch_optional(conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Speichert die Antwort des Geräts (die letzte gilt). Bei `not_coming` endet eine noch
/// unbestätigte Kopplung aus diesem Alarm wie die Abmeldung in der App; liefert sie zur Meldung
/// nach dem Commit, mit dem Einsatz des Alarms. 404 fremd; 409 `alarm_ended`.
pub async fn antworten_tx(
    conn: &mut SqliteConnection,
    alarm_id: i64,
    geraet_id: i64,
    antwort: AlarmAntwort,
    minuten: Option<i64>,
) -> Result<(i64, Option<crate::helfer::abmeldung::Abgemeldet>), AppError> {
    let (einsatz_id, beendet) = eigener_alarm(conn, alarm_id, geraet_id).await?;
    if beendet {
        return Err(AppError::ConflictGrund {
            meldung: "Der Alarm ist beendet.".into(),
            grund: "alarm_ended",
        });
    }
    let kopplung_id: Option<i64> = sqlx::query_scalar(
        "UPDATE helfer_alarm_empfaenger SET antwort = ?, minuten = ?, antwort_at = ? \
         WHERE alarm_id = ? AND geraet_id = ? RETURNING kopplung_id",
    )
    .bind(antwort.as_str())
    .bind(minuten)
    .bind(crate::zeit::jetzt())
    .bind(alarm_id)
    .bind(geraet_id)
    .fetch_one(&mut *conn)
    .await?;
    let (AlarmAntwort::NotComing, Some(kopplung_id)) = (antwort, kopplung_id) else {
        return Ok((einsatz_id, None));
    };
    let stand = match crate::helfer::bestaetigung::stand(conn, einsatz_id, kopplung_id).await {
        Ok(s) => s,
        // Die Kopplung gibt es nicht mehr (anderer Einsatz, gelöscht): nichts zu beenden.
        Err(AppError::NotFound) => return Ok((einsatz_id, None)),
        Err(e) => return Err(e),
    };
    if !stand.has_unbestaetigt_zustand() {
        return Ok((einsatz_id, None));
    }
    use crate::helfer::abmeldung::{abmelden_kopplung_tx, EtbBeimAbmelden, KraftBeimAbmelden};
    let konto: i64 = sqlx::query_scalar("SELECT benutzer_id FROM geraet_kopplung WHERE id = ?")
        .bind(kopplung_id)
        .fetch_one(&mut *conn)
        .await?;
    abmelden_kopplung_tx(
        conn,
        einsatz_id,
        kopplung_id,
        konto,
        EtbBeimAbmelden::AusserUnbestaetigt,
        KraftBeimAbmelden::Bleibt,
    )
    .await
    .map(|a| (einsatz_id, a))
}

/// Vermerkt die Zustellung (Notification Service Extension) einmal; ein zweiter Aufruf ändert
/// nichts. Liefert den Einsatz, wenn sich etwas geändert hat (Live an die Leitung). 404 fremd.
/// Schreibt über `write_retry!`: die Extension meldet sich genau dann, wenn auch Antworten und
/// Abrufe schreiben, und soll unter Schreibkonkurrenz nicht mit 500 scheitern (LLH-2573).
pub async fn zugestellt(
    pool: &SqlitePool,
    alarm_id: i64,
    geraet_id: i64,
) -> Result<Option<i64>, AppError> {
    crate::write_retry!(pool, |conn| {
        let (einsatz_id, _) = eigener_alarm(conn, alarm_id, geraet_id).await?;
        let n = sqlx::query(
            "UPDATE helfer_alarm_empfaenger SET zugestellt_at = ? \
             WHERE alarm_id = ? AND geraet_id = ? AND zugestellt_at IS NULL",
        )
        .bind(crate::zeit::jetzt())
        .bind(alarm_id)
        .bind(geraet_id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
        Ok((n > 0).then_some(einsatz_id))
    })
}

/// Mindestabstand zwischen zwei Probealarmen eines Geräts.
const PROBE_ABSTAND: std::time::Duration = std::time::Duration::from_secs(60);

// shortcut: Drossel nur im Speicher und je Prozess (Geräte-IDs zählen über alle Datenbanken);
// Testfalle: Tests im selben Binary teilen die IDs verschiedener Datenbanken; nur ein Test darf
// ein Gerät proben, sonst 429 durch einen fremden Test.
// ein Neustart setzt sie zurück. Eigene Tabelle, wenn Probealarme mehr als ein Komfort werden.
static LETZTE_PROBE: std::sync::LazyLock<
    std::sync::Mutex<std::collections::HashMap<i64, std::time::Instant>>,
> = std::sync::LazyLock::new(Default::default);

/// Nimmt den Eintrag der Drossel für das Gerät zurück.
fn probe_drossel_freigeben(geraet_id: i64) {
    LETZTE_PROBE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&geraet_id);
}

/// Schickt dem Gerät einen Probealarm (`art = "probe"`, `t = 0`) über Live-Strom und Relais;
/// nichts wird gespeichert. 429, wenn der letzte weniger als [`PROBE_ABSTAND`] zurückliegt.
pub async fn probe_senden(state: &AppState, geraet_id: i64) -> Result<(), AppError> {
    {
        let mut letzte = LETZTE_PROBE.lock().unwrap_or_else(|e| e.into_inner());
        let jetzt = std::time::Instant::now();
        if letzte
            .get(&geraet_id)
            .is_some_and(|t| jetzt.duration_since(*t) < PROBE_ABSTAND)
        {
            return Err(AppError::TooManyRequests(
                "Der Probealarm ist gerade erst gesendet worden.".into(),
            ));
        }
        letzte.retain(|_, t| jetzt.duration_since(*t) < PROBE_ABSTAND);
        letzte.insert(geraet_id, jetzt);
    }
    // Alarm 0 gibt es nie: Live-Ereignis `helfer_alarm` mit `alarm_id` 0 und Kollaps-Kennung
    // des Alarms 0 sind die Probe.
    state.live.melde_helfer_alarm(vec![geraet_id], 0);
    let Some(ios) = state.live.ios_push() else {
        return Ok(());
    };
    let anmeldungen =
        match crate::helfer::push::load_device_registrations(&state.pool, &[geraet_id]).await {
            Ok(a) => a,
            Err(e) => {
                // Die Probe ging nicht hinaus: der Eintrag der Drossel fällt, damit ein neuer
                // Versuch nicht erst nach `PROBE_ABSTAND` geht (LLH-2573).
                probe_drossel_freigeben(geraet_id);
                return Err(e);
            }
        };
    let klartext = PagerKlartext {
        v: 1,
        s: crate::instanz::name().to_owned(),
        art: "probe",
        e: 0,
        t: 0,
        titel: "Probealarm".into(),
        text: String::new(),
        w: None,
    };
    ios.versenden_helfer_alarm(
        0,
        state.live.clone(),
        anmeldungen
            .into_iter()
            .map(|a| (a, klartext.clone()))
            .collect(),
    );
    Ok(())
}
