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
//! löst die neue Zeile die alte ab ([`repo::anlegen`]). Endet die Ursache, bevor der Alarm
//! geschrieben ist, entsteht er schon erledigt ([`reconcile_neue_tx`]).

use super::repo::{self, Zeile};
use super::{BenachrichtigungArt, BenachrichtigungBezugTyp, TakeoverReference};
use crate::einsatz::Einsatz;
use crate::error::AppError;
use crate::instanz::signatur::UHR_TOLERANZ_S;
use crate::uebernahme::UebernahmeBezugTyp;
use chrono::{Duration, Utc};
use sqlx::{SqliteConnection, SqlitePool};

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

/// Alarmarten, deren Ende der Server nicht einträgt. Nur sie enden mit „Gesehen“ (Spec Lebenslinie,
/// Regel 22), sonst stünden sie ewig offen; jede andere bleibt bis `erledigt_at`:
/// - `FuehrungUngueltig` meldet etwas Abgeschlossenes: Die Übernahme ist schon verworfen oder
///   aufgehoben, und es führt, wer vorher geführt hat. Danach endet nichts mehr.
/// - `Unwetter` erkennt der Browser und meldet es nie hierher. Dort bleibt es offen, bis die
///   Warnung endet (`frontend/src/wetter/offeneUnwetter.ts`).
const ENDET_MIT_GESEHEN: [BenachrichtigungArt; 2] = [
    BenachrichtigungArt::FuehrungUngueltig,
    BenachrichtigungArt::Unwetter,
];

/// Ob ein Alarm der Art in diesem Einsatz mit „Gesehen“ endet. Ändert sich seine Ursache hier nicht
/// mehr, tut das jeder: im abgeschlossenen Einsatz und am Spiegel, dessen Abgleich beendet ist. Am
/// laufenden Spiegel nicht, dort kommt das Ende mit dem Stand ([`is_vorbei_am_spiegel`]).
pub fn ends_when_seen(art: BenachrichtigungArt, einsatz: &Einsatz) -> bool {
    !einsatz.ist_aktiv()
        || (einsatz.spiegel.spiegel_ist && einsatz.spiegel.spiegel_beendet_at.is_some())
        || ENDET_MIT_GESEHEN.contains(&art)
}

/// Ob ein Alarm an diesem Spiegel vorbei ist, obwohl `erledigt_at` leer ist: Das trägt nur ein
/// Schreibweg ein, und den gibt es dort nicht. Die Sache selbst kommt aber mit dem Abgleich, auch
/// ihre Bestätigung. Geschrieben wird nichts: Hinkt der Stand hinter dem Alarm her, steht dieser mit
/// der nächsten Lieferung wieder da. Ein Einsatz, der hier geführt wird, ist nie „vorbei“.
///
/// Gerufen hat die Uhr des Führers. Geht die eigene nach, liegt die Frist hier noch vorn, obwohl er
/// zu Recht ruft: Als fällig gilt deshalb auch, was es binnen [`UHR_TOLERANZ_S`] wird, der größten
/// Abweichung, mit der die Kopplung noch arbeitet. Erst eine weiter verschobene Frist beendet ihn.
/// Grenze: Steht die Zeile dann noch da, zeigt sie der Spiegel schon bis zu [`UHR_TOLERANZ_S`] vor
/// der neuen Fälligkeit wieder.
pub(crate) async fn is_vorbei_am_spiegel(
    pool: &SqlitePool,
    einsatz: &Einsatz,
    typ: BenachrichtigungBezugTyp,
    bezug_id: i64,
) -> Result<bool, AppError> {
    if !einsatz.spiegel.spiegel_ist {
        return Ok(false);
    }
    let bezuege = load_uebernehmbar(pool, einsatz.id, typ, bezug_id).await?;
    if typ == BenachrichtigungBezugTyp::SchichtplanWechsel {
        // Genannt sind nur laufende Schichten.
        return Ok(bezuege.is_empty());
    }
    let Some(bezug) = bezuege.first() else {
        return Ok(false);
    };
    let bis = crate::zeit::formatiere_utc(Utc::now() + Duration::seconds(UHR_TOLERANZ_S));
    let mut conn = pool.acquire().await?;
    Ok(!has_ursache_tx(&mut conn, bezug.reference_type, bezug_id, &bis).await?)
}

/// Ob die Sache noch einen Alarm begründet; das weiß ihr Fachmodul.
async fn has_ursache_tx(
    conn: &mut SqliteConnection,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
    jetzt: &str,
) -> Result<bool, AppError> {
    match typ {
        UebernahmeBezugTyp::Meldung => {
            crate::meldung::repo::has_alarm_ursache_tx(conn, bezug_id).await
        }
        UebernahmeBezugTyp::Auftrag => {
            crate::auftrag::repo::has_alarm_ursache_tx(conn, bezug_id, jetzt).await
        }
        UebernahmeBezugTyp::Abloesung => {
            crate::abloesung::repo::has_alarm_ursache_tx(conn, bezug_id, jetzt).await
        }
        UebernahmeBezugTyp::Person => {
            crate::person::repo::has_alarm_ursache_tx(conn, bezug_id).await
        }
    }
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
    if typ == UebernahmeBezugTyp::Abloesung {
        // Laut Schichtplan trägt eine Zeile alle Schichten eines Zeitpunkts.
        reconcile_wechsel_tx(conn, einsatz_id, None, jetzt).await?;
        seit = crate::abloesung::repo::load_alarm_seit_tx(conn, bezug_id).await?;
    }
    let besteht = has_ursache_tx(conn, typ, bezug_id, jetzt).await?;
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

/// Gleicht eben geschriebene Alarme ab, in derselben Transaktion: zwischen dem Commit der Sache und
/// dem Melden kann ihre Ursache geendet haben, und danach käme kein Schreibweg mehr, der sie
/// erledigt. Nur im laufenden Einsatz, der hier geführt wird: am Spiegel kann der Stand der Sache
/// hinter dem Alarm her sein; das holt [`reconcile_einsatz_tx`] mit der Führung nach.
pub(super) async fn reconcile_neue_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: BenachrichtigungBezugTyp,
    bezug_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    let sql = format!(
        "SELECT EXISTS (SELECT 1 FROM einsatz ei WHERE ei.id = ? AND {})",
        crate::einsatz::spiegel_filter::laeuft_hier("ei")
    );
    let laeuft_hier: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(einsatz_id)
        .fetch_one(&mut *conn)
        .await?;
    if !laeuft_hier {
        return Ok(());
    }
    let typ = match typ {
        BenachrichtigungBezugTyp::Meldung => UebernahmeBezugTyp::Meldung,
        BenachrichtigungBezugTyp::Auftrag => UebernahmeBezugTyp::Auftrag,
        BenachrichtigungBezugTyp::Abloesung => UebernahmeBezugTyp::Abloesung,
        BenachrichtigungBezugTyp::Person => UebernahmeBezugTyp::Person,
        BenachrichtigungBezugTyp::SchichtplanWechsel => {
            return reconcile_wechsel_tx(conn, einsatz_id, None, jetzt).await;
        }
        _ => return Ok(()),
    };
    reconcile_tx(conn, einsatz_id, typ, bezug_id, jetzt).await
}

/// Gleicht die nicht erledigten Alarme eines Einsatzes ab, den diese Instanz ab jetzt führt: Am
/// Spiegel kennt sie das Ende einer Ursache nur aus dem gelieferten Stand, kein Schreibweg hat dort
/// ihre Alarme erledigt. Wie [`reconcile_neue_tx`] nur im laufenden Einsatz, der hier geführt wird.
pub async fn reconcile_einsatz_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    let bezuege: Vec<(String, i64)> = sqlx::query_as(
        "SELECT DISTINCT bezug_typ, bezug_id FROM benachrichtigung \
         WHERE einsatz_id = ? AND stufe = 'alarm' AND erledigt_at IS NULL \
         ORDER BY bezug_typ, bezug_id",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    for (typ, bezug_id) in bezuege {
        if let Some(typ) = BenachrichtigungBezugTyp::parse(&typ) {
            reconcile_neue_tx(conn, einsatz_id, typ, bezug_id, jetzt).await?;
        }
    }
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
/// einem anderen. `$zusatz` schränkt die Schicht `a` weiter ein.
macro_rules! wechsel_besteht_sql {
    ($zusatz:expr) => {
        concat!(
            "EXISTS (SELECT 1 FROM einsatz_abloesung a \
                     WHERE a.einsatz_id = ?2 AND a.status = 'laufend' \
                       AND a.faellig_laut_plan = 1 AND a.id IS NOT ?3 AND ",
            crate::abloesung::schichtplan::kopplung::wechselminute_sql!(),
            " = benachrichtigung.bezug_id",
            $zusatz,
            ")"
        )
    };
}

/// SQL-Bedingung „die Fälligkeit der Schicht `a` hat schon ausgelöst“. Eine Rücknahme öffnet die
/// alte Frist samt Auslösung wieder; eine neue oder verschobene Schicht hat noch keine.
macro_rules! faelligkeit_ausgeloest_sql {
    () => {
        " AND (SELECT f.zuletzt_ausgeloest_at FROM erinnerung f \
               WHERE f.einsatz_id = a.einsatz_id AND f.quelle = 'auto_frist' \
                 AND f.bezug_typ = 'abloesung' AND f.bezug_id = a.id \
               ORDER BY f.status = 'offen' DESC, f.id DESC LIMIT 1) IS NOT NULL"
    };
}

/// Wie [`reconcile_tx`] für alle gebündelten Alarme des Einsatzes. Die Schicht `ohne` zählt nicht
/// mehr.
///
/// Wieder offen ist ein Alarm nur für eine Schicht, die ihre Fälligkeit schon gemeldet hat. Eine
/// erst danach zum selben Zeitpunkt dazugekommene meldet sich selbst: fände sie den alten Alarm
/// offen, schwiege sie (`offen_zum_bezug`), auch bei dem, der den alten schon gesehen hat.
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
            wechsel_besteht_sql!("")
        ),
        concat!(
            "UPDATE benachrichtigung SET erledigt_at = NULL \
             WHERE ?1 IS NOT NULL AND erledigt_at IS NOT NULL \
               AND id IN (SELECT MAX(id) FROM benachrichtigung \
                          WHERE einsatz_id = ?2 AND bezug_typ = 'schichtplan_wechsel' \
                            AND stufe = 'alarm' GROUP BY benutzer_id, bezug_id) AND ",
            wechsel_besteht_sql!(faelligkeit_ausgeloest_sql!())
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

/// Was sich zu einem Alarm übernehmen lässt: die Sache selbst, bei einem gebündelten Wechsel jede
/// laufende Schicht seines Zeitpunkts.
pub(crate) async fn load_uebernehmbar(
    pool: &SqlitePool,
    einsatz_id: i64,
    typ: BenachrichtigungBezugTyp,
    bezug_id: i64,
) -> Result<Vec<TakeoverReference>, AppError> {
    let reference_type = match typ {
        BenachrichtigungBezugTyp::Meldung => UebernahmeBezugTyp::Meldung,
        BenachrichtigungBezugTyp::Auftrag => UebernahmeBezugTyp::Auftrag,
        BenachrichtigungBezugTyp::Abloesung | BenachrichtigungBezugTyp::SchichtplanWechsel => {
            UebernahmeBezugTyp::Abloesung
        }
        BenachrichtigungBezugTyp::Person => UebernahmeBezugTyp::Person,
        _ => return Ok(Vec::new()),
    };
    let ids = if typ == BenachrichtigungBezugTyp::SchichtplanWechsel {
        sqlx::query_scalar(concat!(
            "SELECT a.id FROM einsatz_abloesung a \
             WHERE a.einsatz_id = ? AND a.status = 'laufend' AND a.faellig_laut_plan = 1 AND ",
            crate::abloesung::schichtplan::kopplung::wechselminute_sql!(),
            " = ? ORDER BY a.id",
        ))
        .bind(einsatz_id)
        .bind(bezug_id)
        .fetch_all(pool)
        .await?
    } else {
        vec![bezug_id]
    };
    Ok(ids
        .into_iter()
        .map(|reference_id| TakeoverReference {
            reference_type,
            reference_id,
        })
        .collect())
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
