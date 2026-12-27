//! „Ruft wieder“ (Spec Lebenslinie, Regel 21): Tut sich [`super::FRIST_MINUTEN`] nichts, endet
//! die Übernahme, und ein Alarm, dessen Ursache noch besteht, ruft wieder.
//!
//! Der Ablauf ist keine Handlung eines Menschen und steht deshalb nicht im Tagebuch (Regel 18).

use super::{repo, UebernahmeBezugTyp};
use crate::benachrichtigung::{self, alarm};
use crate::erinnerung::scheduler::isoliert;
use crate::error::AppError;
use crate::live::LiveHub;
use chrono::{DateTime, Utc};
use sqlx::SqlitePool;

/// Eine Übernahme, deren Frist vorbei ist.
#[derive(Debug, Clone, sqlx::FromRow)]
struct Abgelaufen {
    id: i64,
    einsatz_id: i64,
    org_id: i64,
    /// Als Text: ein unbekannter Wert (Datenbank neuer als der Code) trifft nur seine Zeile.
    bezug_typ: String,
    bezug_id: i64,
}

/// Beendet die abgelaufenen Übernahmen und ruft ihre Alarme wieder (Takt des
/// Erinnerungs-Schedulers). Ein Fehler oder eine Panic an einer hält die übrigen nicht auf, wie bei
/// den Erinnerungen (LFH-924).
pub async fn rufe_wieder(pool: &SqlitePool, live: &LiveHub, jetzt: DateTime<Utc>) {
    let jetzt = crate::zeit::formatiere_utc(jetzt);
    let abgelaufen = match list_abgelaufene(pool, &jetzt).await {
        Ok(a) => a,
        Err(e) => {
            tracing::warn!("Abgelaufene Übernahmen nicht lesbar: {e}");
            return;
        }
    };
    for u in abgelaufen {
        let wofuer = format!("Übernahme {}", u.id);
        if let Some(Err(e)) = isoliert(&wofuer, expire(pool, live, &u, &jetzt)).await {
            tracing::warn!(uebernahme_id = u.id, fehler = %e, "Übernahme nicht abgelaufen");
        }
    }
}

/// Nur laufende Einsätze, die hier geführt werden: am Spiegel ruft die führende Instanz.
async fn list_abgelaufene(pool: &SqlitePool, jetzt: &str) -> Result<Vec<Abgelaufen>, AppError> {
    let sql = format!(
        "SELECT u.id, u.einsatz_id, ei.org_id, u.bezug_typ, u.bezug_id \
         FROM uebernahme u JOIN einsatz ei ON ei.id = u.einsatz_id \
         WHERE u.beendet_at IS NULL AND u.frist_at <= ? \
           AND {} \
         ORDER BY u.frist_at, u.id",
        crate::einsatz::spiegel_filter::laeuft_hier("ei")
    );
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .fetch_all(pool)
        .await?)
}

async fn expire(
    pool: &SqlitePool,
    live: &LiveHub,
    u: &Abgelaufen,
    jetzt: &str,
) -> Result<(), AppError> {
    let bezug_typ = UebernahmeBezugTyp::parse(&u.bezug_typ).ok_or_else(|| {
        AppError::Validation(format!("Ungültiger UebernahmeBezugTyp: {}", u.bezug_typ))
    })?;
    let zeilen = crate::write_retry!(pool, |conn| {
        // Inzwischen beendet oder durch eine Handlung verlängert.
        if !repo::expire_tx(conn, u.id, jetzt).await? {
            return Ok(None);
        }
        alarm::reconcile_tx(conn, u.einsatz_id, bezug_typ, u.bezug_id, jetzt).await?;
        Ok(Some(
            alarm::reopen_tx(conn, u.einsatz_id, bezug_typ, u.bezug_id, jetzt).await?,
        ))
    })?;
    if let Some(zeilen) = zeilen {
        bezug_typ.publish(live, u.einsatz_id, u.bezug_id);
        benachrichtigung::publish_wieder(live, u.org_id, u.einsatz_id, &zeilen);
    }
    Ok(())
}
