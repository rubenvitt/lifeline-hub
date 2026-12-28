//! Teil von `alarmuebernahme::repo` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen.
//! Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad
//! weiter.

use crate::error::AppError;
use sqlx::{SqliteConnection, SqlitePool};

/// Die Org und das Test-Kennzeichen eines Vorschlags (für Hinweise); `None`, wenn es ihn nicht
/// (mehr) gibt.
pub async fn org_von(pool: &SqlitePool, id: i64) -> Result<Option<i64>, AppError> {
    Ok(
        sqlx::query_scalar("SELECT org_id FROM einsatzvorschlag WHERE id = ?")
            .bind(id)
            .fetch_optional(pool)
            .await?,
    )
}

/// Prädikat „Vorschlag `v` ist abgelaufen“: eine Alarmmeldung 12 Stunden nach der letzten
/// Meldung, eine Veranstaltung mit ihrem Ende. Die Stunden stehen als Literal und müssen
/// `ABLAUF_STUNDEN` gleichen (Test `ablaufpraedikat_nutzt_ablauf_stunden`).
#[macro_export]
macro_rules! __abgelaufen_sql {
    () => {
        "(v.zustand = 'offen' AND CASE WHEN v.ende_geplant_at IS NULL \
         THEN v.letzte_meldung_at < datetime(?1, '-12 hours') \
         ELSE v.ende_geplant_at < datetime(?1) END)"
    };
}
pub use crate::__abgelaufen_sql as abgelaufen_sql;

/// Wie viele Vorschläge einer Org offen und nicht abgelaufen sind, ohne Probealarme. Der Hub
/// nennt die Zahl gekoppelten ELW (LLH-1679, ADR-0202), nie die Vorschläge selbst.
pub async fn zahl_offen(
    conn: &mut SqliteConnection,
    org_id: i64,
    jetzt: &str,
) -> Result<i64, AppError> {
    let sql = format!(
        "SELECT COUNT(*) FROM einsatzvorschlag v \
         WHERE v.org_id = ?2 AND v.zustand = 'offen' AND v.is_test = 0 AND NOT {abgelaufen}",
        abgelaufen = abgelaufen_sql!(),
    );
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(org_id)
        .fetch_one(&mut *conn)
        .await?)
}
