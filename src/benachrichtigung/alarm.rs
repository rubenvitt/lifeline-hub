//! Wann ein Alarm für alle erledigt ist (Spec Lebenslinie, Regel 22).
//!
//! „Gesehen“ (`quittiert_at`) sagt jeder Empfänger für sich, „erledigt“ (`erledigt_at`) stellt der
//! Server fest: sobald die Ursache weg ist. Einen Alarm schließt er dabei an keinem Schirm, den
//! quittiert weiter jeder selbst (`src/AGENTS.md`, „Für alle erledigt“); hier entsteht also weder
//! eine Quittung noch ein Ereignis.
//!
//! [`reconcile_tx`] gleicht `erledigt_at` mit dem Stand in der Transaktion des Schreibwegs ab, der
//! ihn geändert hat. Ob die Ursache noch besteht, weiß das Fachmodul. Kehrt sie zurück, etwa mit
//! einem zurückgenommenen Vollzug, ist die jüngste Alarmzeile jedes Empfängers wieder offen, ohne
//! zu rufen: das tut erst der Ablauf der nächsten Übernahme. Meldet sich die Sache stattdessen neu,
//! löst die neue Zeile die alte ab ([`repo::anlegen`]).

use super::repo::{self, Zeile};
use super::BenachrichtigungBezugTyp;
use crate::error::AppError;
use crate::uebernahme::UebernahmeBezugTyp;
use sqlx::SqliteConnection;

/// Die Bezüge, unter denen sich der Alarm einer Sache meldet, die sich übernehmen lässt.
pub(super) const UEBERNEHMBAR: [BenachrichtigungBezugTyp; 5] = [
    BenachrichtigungBezugTyp::Meldung,
    BenachrichtigungBezugTyp::Auftrag,
    BenachrichtigungBezugTyp::Abloesung,
    BenachrichtigungBezugTyp::SchichtplanWechsel,
    BenachrichtigungBezugTyp::Person,
];

pub(super) fn is_uebernehmbar(typ: BenachrichtigungBezugTyp) -> bool {
    UEBERNEHMBAR.contains(&typ)
}

/// Gleicht die Alarme zum Bezug mit dem Stand der Transaktion ab: ist ihre Ursache weg, sind sie
/// für alle erledigt, auch die schon gesehenen; besteht sie, ist der jüngste jedes Empfängers
/// offen. „Gesehen“ bleibt, wie es ist, und es ruft nichts.
pub async fn reconcile_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    // Alarme von davor gehören nicht zu dieser Sache.
    let mut seit = Some(String::new());
    let besteht = match typ {
        UebernahmeBezugTyp::Meldung => {
            crate::meldung::repo::has_alarm_ursache_tx(conn, bezug_id).await?
        }
        UebernahmeBezugTyp::Auftrag => {
            crate::auftrag::repo::has_alarm_ursache_tx(conn, bezug_id, jetzt).await?
        }
        UebernahmeBezugTyp::Abloesung => {
            // Laut Schichtplan trägt eine Zeile alle Schichten eines Zeitpunkts.
            reconcile_wechsel_tx(conn, einsatz_id, None, jetzt).await?;
            seit = crate::abloesung::repo::load_alarm_seit_tx(conn, bezug_id).await?;
            crate::abloesung::repo::has_alarm_ursache_tx(conn, bezug_id, jetzt).await?
        }
        UebernahmeBezugTyp::Person => {
            crate::person::repo::has_alarm_ursache_tx(conn, bezug_id).await?
        }
    };
    let typ = bezug_typ(typ);
    if !besteht {
        return settle_bezug_tx(conn, einsatz_id, typ, bezug_id, jetzt).await;
    }
    let Some(seit) = seit else {
        return Ok(());
    };
    sqlx::query(
        "UPDATE benachrichtigung SET erledigt_at = NULL \
         WHERE erledigt_at IS NOT NULL AND erstellt_at >= ? \
           AND id IN (SELECT MAX(id) FROM benachrichtigung \
                      WHERE einsatz_id = ? AND bezug_typ = ? AND bezug_id = ? \
                        AND stufe = 'alarm' GROUP BY benutzer_id)",
    )
    .bind(seit)
    .bind(einsatz_id)
    .bind(typ.as_str())
    .bind(bezug_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Erledigt die Alarme einer Schicht, deren Zeile gleich gelöscht wird: SQLite kann ihre Kennung
/// neu vergeben.
pub async fn settle_geloeschte_abloesung_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    abloesung_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    reconcile_wechsel_tx(conn, einsatz_id, Some(abloesung_id), jetzt).await?;
    let typ = BenachrichtigungBezugTyp::Abloesung;
    settle_bezug_tx(conn, einsatz_id, typ, abloesung_id, jetzt).await
}

async fn settle_bezug_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: BenachrichtigungBezugTyp,
    bezug_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE benachrichtigung SET erledigt_at = ? \
         WHERE einsatz_id = ? AND bezug_typ = ? AND bezug_id = ? \
           AND stufe = 'alarm' AND erledigt_at IS NULL",
    )
    .bind(jetzt)
    .bind(einsatz_id)
    .bind(typ.as_str())
    .bind(bezug_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// SQL-Bedingung „zum Zeitpunkt des gebündelten Alarms läuft noch eine Schicht laut Plan“, ohne die
/// Schicht `?3`, im Einsatz `?2`. Der Zeitpunkt steht im Bezug: eine verschobene Schicht gehört zu
/// einem anderen.
macro_rules! wechsel_besteht_sql {
    () => {
        concat!(
            "EXISTS (SELECT 1 FROM einsatz_abloesung a \
                     WHERE a.einsatz_id = ?2 AND a.status = 'laufend' \
                       AND a.faellig_laut_plan = 1 AND a.id IS NOT ?3 AND ",
            crate::abloesung::schichtplan::kopplung::wechselminute_sql!(),
            " = benachrichtigung.bezug_id)"
        )
    };
}

/// Wie [`reconcile_tx`] für alle gebündelten Alarme des Einsatzes. Die Schicht `ohne` zählt nicht
/// mehr.
async fn reconcile_wechsel_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ohne: Option<i64>,
    jetzt: &str,
) -> Result<(), AppError> {
    for sql in [
        concat!(
            "UPDATE benachrichtigung SET erledigt_at = ?1 \
             WHERE einsatz_id = ?2 AND bezug_typ = 'schichtplan_wechsel' \
               AND stufe = 'alarm' AND erledigt_at IS NULL AND NOT ",
            wechsel_besteht_sql!()
        ),
        concat!(
            "UPDATE benachrichtigung SET erledigt_at = NULL \
             WHERE ?1 IS NOT NULL AND erledigt_at IS NOT NULL \
               AND id IN (SELECT MAX(id) FROM benachrichtigung \
                          WHERE einsatz_id = ?2 AND bezug_typ = 'schichtplan_wechsel' \
                            AND stufe = 'alarm' GROUP BY benutzer_id, bezug_id) AND ",
            wechsel_besteht_sql!()
        ),
    ] {
        sqlx::query(sql)
            .bind(jetzt)
            .bind(einsatz_id)
            .bind(ohne)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// Macht die nicht erledigten Alarme zum Bezug bei allen Empfängern wieder ungesehen und liefert
/// sie, nach Kennung. Bei einer Schicht laut Plan ist das der gebündelte Alarm ihres Zeitpunkts,
/// ihr eigener nur ohne einen solchen: nie rufen beide.
pub async fn reopen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
    jetzt: &str,
) -> Result<Vec<Zeile>, AppError> {
    if typ == UebernahmeBezugTyp::Abloesung {
        if let Some(minute) =
            crate::abloesung::repo::load_wechselminute(&mut *conn, bezug_id).await?
        {
            let wechsel = BenachrichtigungBezugTyp::SchichtplanWechsel;
            let zeilen = repo::reopen_alarme_tx(conn, einsatz_id, wechsel, minute, jetzt).await?;
            if !zeilen.is_empty() {
                return Ok(zeilen);
            }
        }
    }
    repo::reopen_alarme_tx(conn, einsatz_id, bezug_typ(typ), bezug_id, jetzt).await
}

/// Der Bezug, unter dem sich der Alarm meldet.
fn bezug_typ(typ: UebernahmeBezugTyp) -> BenachrichtigungBezugTyp {
    match typ {
        UebernahmeBezugTyp::Meldung => BenachrichtigungBezugTyp::Meldung,
        UebernahmeBezugTyp::Auftrag => BenachrichtigungBezugTyp::Auftrag,
        UebernahmeBezugTyp::Abloesung => BenachrichtigungBezugTyp::Abloesung,
        UebernahmeBezugTyp::Person => BenachrichtigungBezugTyp::Person,
    }
}
