//! Teil von `abloesung::repo::fristen` in Fach A (LLH-2699, ADR-0204): nur, was Module hier
//! brauchen. Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben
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
