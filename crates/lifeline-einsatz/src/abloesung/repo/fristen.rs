//! Teil von `abloesung::repo::fristen` in Fach A (LLH-2699, ADR-0204): nur, was Module hier
//! brauchen. Das Modul selbst liegt in `lifeline-fuehrung` und gibt diesen Teil unter demselben
//! Pfad weiter.

use crate::abloesung::schichtplan::kopplung;
use crate::error::AppError;
use sqlx::SqliteConnection;

/// Ob die Schicht noch einen Alarm begründet ([`crate::benachrichtigung::alarm`]): sie läuft und
/// ist fällig.
pub async fn has_alarm_ursache_tx(
    conn: &mut SqliteConnection,
    id: i64,
    jetzt: &str,
) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM einsatz_abloesung \
                        WHERE id = ? AND status = 'laufend' AND faellig_at <= ?)",
    )
    .bind(id)
    .bind(jetzt)
    .fetch_one(&mut *conn)
    .await?)
}

/// Ab wann ein Alarm unter der Kennung der Schicht zu ihr gehört: ab ihrer Anlage, denn SQLite kann
/// die Kennung einer gelöschten neu vergeben. `None`, wenn sie sich gebündelt laut Plan meldet
/// ([`load_wechselminute`]).
pub async fn load_alarm_seit_tx(
    conn: &mut SqliteConnection,
    id: i64,
) -> Result<Option<String>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT angelegt_at FROM einsatz_abloesung WHERE id = ? AND faellig_laut_plan = 0",
    )
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Der Wechselzeitpunkt einer Schicht, die laut Plan fällig ist (LLH-1555 Welle 3), in Minuten
/// seit 1970: der Bezug `schichtplan_wechsel`, unter dem sich alle Schichten dieses Zeitpunkts
/// gebündelt melden. `None` für eine Schicht nach Rangfolge oder eine, die nicht mehr läuft.
pub async fn load_wechselminute<'c, E>(exec: E, id: i64) -> Result<Option<i64>, AppError>
where
    E: sqlx::Executor<'c, Database = sqlx::Sqlite>,
{
    Ok(sqlx::query_scalar(concat!(
        "SELECT ",
        kopplung::wechselminute_sql!(),
        " FROM einsatz_abloesung a \
         WHERE a.id = ? AND a.status = 'laufend' AND a.faellig_laut_plan = 1"
    ))
    .bind(id)
    .fetch_optional(exec)
    .await?)
}

/// Was der Abgleich des Bezugs ([`crate::benachrichtigung::alarm`], LLH-2671) über eine laufende,
/// fällige Schicht wissen muss.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AlarmStand {
    /// Ab da gehört ein Alarm zu ihr ([`load_alarm_seit_tx`]).
    pub angelegt_at: String,
    /// Laut Plan der Zeitpunkt, unter dem sie sich gebündelt meldet ([`load_wechselminute`]).
    pub wechselminute: Option<i64>,
    /// Die Minute ihrer Fälligkeit.
    pub faellig_minute: i64,
    /// Ihre Fälligkeitsfrist hat zu dieser Fälligkeit schon ausgelöst.
    pub ausgeloest: bool,
}

/// Der [`AlarmStand`] der Schicht; `None`, wenn sie nicht läuft oder zu `jetzt` nicht fällig ist.
pub async fn load_alarm_stand_tx(
    conn: &mut SqliteConnection,
    id: i64,
    jetzt: &str,
) -> Result<Option<AlarmStand>, AppError> {
    let stand: Option<(String, Option<i64>, i64, bool)> = sqlx::query_as(concat!(
        "SELECT a.angelegt_at, \
                CASE WHEN a.faellig_laut_plan = 1 THEN ",
        kopplung::wechselminute_sql!(),
        " END, \
                CAST(strftime('%s', a.faellig_at) AS INTEGER) / 60, \
                EXISTS (SELECT 1 FROM erinnerung f \
                        WHERE f.einsatz_id = a.einsatz_id AND f.quelle = 'auto_frist' \
                          AND f.status = 'offen' AND f.bezug_typ = 'abloesung' \
                          AND f.bezug_id = a.id AND f.zuletzt_ausgeloest_at >= f.faellig_at) \
         FROM einsatz_abloesung a \
         WHERE a.id = ? AND a.status = 'laufend' AND a.faellig_at <= ?"
    ))
    .bind(id)
    .bind(jetzt)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(stand.map(
        |(angelegt_at, wechselminute, faellig_minute, ausgeloest)| AlarmStand {
            angelegt_at,
            wechselminute,
            faellig_minute,
            ausgeloest,
        },
    ))
}

/// Lässt die offene Fälligkeitsfrist der Schicht noch einmal auslösen: Der nächste Takt meldet sie
/// (LLH-2671, Ruben 28.12.: eine Schicht, die laut Plan nur die Vorwarnung bekam, alarmiert nach
/// dem Wechsel zur eigenen Frist einmal).
pub async fn melde_faelligkeit_neu_tx(
    conn: &mut SqliteConnection,
    id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE erinnerung SET zuletzt_ausgeloest_at = NULL \
         WHERE quelle = 'auto_frist' AND status = 'offen' AND bezug_typ = 'abloesung' \
           AND bezug_id = ?",
    )
    .bind(id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}
