//! Hinweis „Wechsel fällig“ an UHS und Pause (LLH-2277, Entwurf
//! `/mnt/project-files/LLH-2277/entwurf.md` 6, Spec `benachrichtigungen`, „Wechsel fällig“).
//!
//! Zur geplanten Zeit eines Wechsels an einer UHS oder eines Beginns oder Endes der Pause meldet
//! der Scheduler einen **Hinweis** (Eingang, kein Alarm) an alle mit dem Modul Ablösung,
//! **gebündelt je Zeitpunkt** über den Bezug `schichtplan_wechsel` (Minute seit 1970, wie die
//! Wechsel-Leiste). Die Detailzeile zählt, was zum Zeitpunkt wechselt (`benachrichtigung::text`).
//!
//! - **Einmal je Zeitpunkt:** der Merker `plan_wechsel_hinweis` (Einsatz, Minute) wird VOR dem
//!   Melden per `INSERT OR IGNORE` gesetzt.
//! - **Mit einem Einheitenwechsel zum selben Zeitpunkt** meldet sich der Zeitpunkt nur einmal:
//!   Vorwarnung bzw. Fälligkeit der Ablösung (`erinnerung::benachrichtigung`) tragen ihn dann.
//!   Erkannt an einer laut Plan fälligen Schicht der Minute oder an einem schon gemeldeten
//!   Hinweis der Ablösung zu ihr.
//! - **Nur frisch:** ein Zeitpunkt, der länger als [`FENSTER_MINUTEN`] zurückliegt, meldet sich
//!   nicht mehr (Neustart, nachträglich geplanter Block); die Leiste zeigt ihn weiter offen.
//! - **Erledigt** ist der Hinweis für alle, sobald am Zeitpunkt kein Wechsel an UHS und Pause
//!   mehr offen ist ([`nach_vollzug`]).

use chrono::{DateTime, Duration, Utc};
use sqlx::{SqliteConnection, SqlitePool};

use super::vollzug::WechselArt;
use super::wechselpunkte::{self, BlockGrenzen, PlanWechselEintragArt, PlanWechselStand};
use super::Posten;
use crate::benachrichtigung::{
    self, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
};
use crate::error::AppError;
use crate::live::LiveHub;

/// So lange nach dem Zeitpunkt meldet sich ein noch nicht gemeldeter Wechsel noch.
pub const FENSTER_MINUTEN: i64 = 60;

fn minute(t: DateTime<Utc>) -> i64 {
    t.timestamp().div_euclid(60)
}

/// Die Blöcke des Plans eines Einsatzes, soweit die Wechselpunkte sie brauchen.
pub(crate) async fn grenzen_laden(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Vec<BlockGrenzen>, AppError> {
    let zeilen: Vec<(i64, String, Option<i64>, Option<i64>, String, String)> = sqlx::query_as(
        "SELECT id, posten_art, einheit_id, uhs_id, von, bis FROM einsatz_planschicht \
         WHERE einsatz_id = ?",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(zeilen
        .into_iter()
        .filter_map(|(id, art, einheit, uhs, von, bis)| {
            Some(BlockGrenzen {
                id,
                posten: Posten::aus_spalten(&art, einheit, uhs)?,
                von: crate::zeit::parse_utc(&von)?,
                bis: crate::zeit::parse_utc(&bis)?,
            })
        })
        .collect())
}

fn ist_uhs_oder_pause(art: PlanWechselEintragArt) -> bool {
    matches!(
        art,
        PlanWechselEintragArt::Uhs
            | PlanWechselEintragArt::PauseBeginn
            | PlanWechselEintragArt::PauseEnde
    )
}

/// Ein Lauf für `jetzt` über alle laufenden Einsätze; liefert die Zahl der Meldungen. Ein Fehler
/// in einem Einsatz wird geloggt und hält die anderen nicht auf.
pub async fn faellige_melden(pool: &SqlitePool, live: &LiveHub, jetzt: DateTime<Utc>) -> usize {
    // Spiegel bleiben aus (LLH-1492, design.md D10): ihre Hinweise kommen vom Führer.
    let einsaetze: Vec<i64> = match sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT id FROM einsatz WHERE status = 'aktiv' AND geloescht_at IS NULL \
           AND geschwaerzt_at IS NULL AND {} \
           AND EXISTS (SELECT 1 FROM einsatz_planschicht p \
                       WHERE p.einsatz_id = einsatz.id AND p.posten_art IN ('uhs', 'pause')) \
         ORDER BY id",
        crate::einsatz::spiegel_filter::nicht_gespiegelt("einsatz.id")
    )))
    .fetch_all(pool)
    .await
    {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("Wechsel an UHS und Pause nicht geprüft: {e}");
            return 0;
        }
    };
    let mut anzahl = 0;
    for einsatz_id in einsaetze {
        match melden_fuer(pool, live, einsatz_id, jetzt).await {
            Ok(n) => anzahl += n,
            Err(e) => {
                tracing::warn!(einsatz_id, fehler = %e, "Wechsel an UHS und Pause nicht geprüft")
            }
        }
    }
    anzahl
}

/// Die Minuten der fälligen Zeitpunkte eines Einsatzes, die sich jetzt melden: ein Wechsel an UHS
/// oder Pause ist offen, keine laut Plan fällige Schicht teilt den Zeitpunkt.
async fn faellige_minuten(
    pool: &SqlitePool,
    einsatz_id: i64,
    jetzt: DateTime<Utc>,
) -> Result<Vec<i64>, AppError> {
    let mut conn = pool.acquire().await?;
    let grenzen = grenzen_laden(&mut conn, einsatz_id).await?;
    let stand = super::repo::wechsel_stand(&mut conn, einsatz_id).await?;
    let ab = minute(jetzt - Duration::minutes(FENSTER_MINUTEN));
    let bis = minute(jetzt);
    Ok(wechselpunkte::wechselpunkte(&grenzen, &stand, jetzt)
        .into_iter()
        .filter(|p| p.minute >= ab && p.minute <= bis)
        .filter(|p| {
            p.eintraege
                .iter()
                .any(|e| ist_uhs_oder_pause(e.art) && e.stand == PlanWechselStand::Offen)
        })
        .filter(|p| {
            !p.eintraege.iter().any(|e| {
                e.art == PlanWechselEintragArt::Einheit && e.stand == PlanWechselStand::Offen
            })
        })
        .map(|p| p.minute)
        .collect())
}

async fn melden_fuer(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    jetzt: DateTime<Utc>,
) -> Result<usize, AppError> {
    let mut anzahl = 0;
    for m in faellige_minuten(pool, einsatz_id, jetzt).await? {
        // Hat die Ablösung den Zeitpunkt schon gemeldet, trägt ihr Hinweis ihn.
        let abloesung: Option<i64> = sqlx::query_scalar(
            "SELECT 1 FROM benachrichtigung \
             WHERE einsatz_id = ? AND bezug_typ = ? AND bezug_id = ? \
               AND art IN (?, ?) LIMIT 1",
        )
        .bind(einsatz_id)
        .bind(BenachrichtigungBezugTyp::SchichtplanWechsel.as_str())
        .bind(m)
        .bind(BenachrichtigungArt::AbloesungVorwarnung.as_str())
        .bind(BenachrichtigungArt::AbloesungFaellig.as_str())
        .fetch_optional(pool)
        .await?;
        if abloesung.is_some() {
            continue;
        }
        let gemerkt = sqlx::query(
            "INSERT OR IGNORE INTO plan_wechsel_hinweis (einsatz_id, minute, gemeldet_at) \
             VALUES (?, ?, ?)",
        )
        .bind(einsatz_id)
        .bind(m)
        .bind(crate::zeit::formatiere_utc(jetzt))
        .execute(pool)
        .await?
        .rows_affected()
            == 1;
        if !gemerkt {
            continue;
        }
        benachrichtigung::melden(
            pool,
            live,
            Anlass::neu(
                einsatz_id,
                BenachrichtigungArt::PlanWechselFaellig,
                Bezug::neu(BenachrichtigungBezugTyp::SchichtplanWechsel, m),
            )
            .an(Adressat::ModulLeser("abloesung")),
        )
        .await;
        anzahl += 1;
    }
    Ok(anzahl)
}

/// Nach dem Vollzug eines Wechsels an UHS oder Pause: ist am Zeitpunkt des Wechsels nichts mehr
/// an UHS und Pause offen, ist der Hinweis für alle erledigt. Fehler werden geloggt; der Vollzug
/// ist schon committet.
pub async fn nach_vollzug(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    block_id: i64,
    art: WechselArt,
) {
    let ergebnis: Result<Option<i64>, AppError> = async {
        let mut conn = pool.acquire().await?;
        let grenzen = grenzen_laden(&mut conn, einsatz_id).await?;
        let Some(block) = grenzen.iter().find(|b| b.id == block_id) else {
            return Ok(None);
        };
        let t = match art {
            WechselArt::PauseEnde => block.bis,
            WechselArt::Uhs | WechselArt::PauseBeginn => block.von,
        };
        let stand = super::repo::wechsel_stand(&mut conn, einsatz_id).await?;
        // Die Leiste rechnet um `t`: so liegt der Zeitpunkt sicher im Fenster.
        let offen = wechselpunkte::wechselpunkte(&grenzen, &stand, t)
            .into_iter()
            .filter(|p| p.minute == minute(t))
            .flat_map(|p| p.eintraege)
            .any(|e| ist_uhs_oder_pause(e.art) && e.stand == PlanWechselStand::Offen);
        Ok((!offen).then_some(minute(t)))
    }
    .await;
    match ergebnis {
        Ok(Some(m)) => {
            benachrichtigung::erledigen(
                pool,
                live,
                einsatz_id,
                BenachrichtigungArt::PlanWechselFaellig,
                BenachrichtigungBezugTyp::SchichtplanWechsel,
                &[m],
            )
            .await;
        }
        Ok(None) => {}
        Err(e) => {
            tracing::warn!(einsatz_id, block_id, fehler = %e, "Hinweis zum Wechsel nicht erledigt")
        }
    }
}
