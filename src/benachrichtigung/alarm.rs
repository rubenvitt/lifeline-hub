//! Wann ein Alarm für alle erledigt ist (Spec Lebenslinie, Regel 22).
//!
//! „Gesehen“ (`quittiert_at`) sagt jeder Empfänger für sich, „erledigt“ (`erledigt_at`) stellt der
//! Server fest: sobald die Ursache weg ist. Einen Alarm schließt er dabei an keinem Schirm, den
//! quittiert weiter jeder selbst (ADR-0027); hier entsteht also weder eine Quittung noch ein
//! Ereignis.
//!
//! [`reconcile_tx`] prüft den Stand in der Transaktion des Schreibwegs, der ihn geändert hat. Ob die
//! Ursache noch besteht, weiß das Fachmodul. Kommt sie zurück, meldet sie sich mit neuen Zeilen;
//! eine erledigte Zeile wird nicht wieder offen.

use super::repo::{self, Zeile};
use super::BenachrichtigungBezugTyp;
use crate::error::AppError;
use crate::uebernahme::UebernahmeBezugTyp;
use sqlx::SqliteConnection;

/// Erledigt die Alarme zum Bezug, deren Ursache nach dem Stand der Transaktion weg ist, auch die
/// schon gesehenen. Besteht sie noch, ändert sich nichts.
pub async fn reconcile_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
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
            crate::abloesung::repo::has_alarm_ursache_tx(conn, bezug_id, jetzt).await?
        }
        UebernahmeBezugTyp::Person => {
            crate::person::repo::has_alarm_ursache_tx(conn, bezug_id).await?
        }
    };
    if besteht {
        return Ok(());
    }
    reconcile_bezug_tx(conn, einsatz_id, bezug_typ(typ), bezug_id, jetzt).await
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
    reconcile_bezug_tx(conn, einsatz_id, typ, abloesung_id, jetzt).await
}

async fn reconcile_bezug_tx(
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

/// Erledigt die gebündelten Alarme des Einsatzes, zu deren Zeitpunkt keine Schicht mehr laut Plan
/// läuft. Der Zeitpunkt steht im Bezug: eine verschobene Schicht gehört zu einem anderen. Die
/// Schicht `ohne` zählt nicht mehr.
async fn reconcile_wechsel_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ohne: Option<i64>,
    jetzt: &str,
) -> Result<(), AppError> {
    sqlx::query(concat!(
        "UPDATE benachrichtigung SET erledigt_at = ?1 \
         WHERE einsatz_id = ?2 AND bezug_typ = 'schichtplan_wechsel' \
           AND stufe = 'alarm' AND erledigt_at IS NULL \
           AND NOT EXISTS (SELECT 1 FROM einsatz_abloesung a \
                           WHERE a.einsatz_id = ?2 AND a.status = 'laufend' \
                             AND a.faellig_laut_plan = 1 AND a.id IS NOT ?3 AND ",
        crate::abloesung::schichtplan::kopplung::wechselminute_sql!(),
        " = benachrichtigung.bezug_id)"
    ))
    .bind(jetzt)
    .bind(einsatz_id)
    .bind(ohne)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Macht die nicht erledigten Alarme zum Bezug bei allen Empfängern wieder ungesehen und liefert
/// sie, nach Kennung. Bei einer Schicht laut Plan ist das der gebündelte Alarm ihres Zeitpunkts.
pub async fn reopen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
) -> Result<Vec<Zeile>, AppError> {
    let mut zeilen = repo::reopen_alarme_tx(conn, einsatz_id, bezug_typ(typ), bezug_id).await?;
    if typ == UebernahmeBezugTyp::Abloesung {
        if let Some(minute) =
            crate::abloesung::repo::load_wechselminute(&mut *conn, bezug_id).await?
        {
            let wechsel = BenachrichtigungBezugTyp::SchichtplanWechsel;
            zeilen.extend(repo::reopen_alarme_tx(conn, einsatz_id, wechsel, minute).await?);
        }
    }
    Ok(zeilen)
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
