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
use crate::einsatz::spiegel_bausteine::UHR_TOLERANZ_S;
use crate::einsatz::Einsatz;
use crate::error::AppError;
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
pub async fn is_vorbei_am_spiegel(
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
    reconcile_mit_tx(conn, einsatz_id, typ, bezug_id, jetzt, false).await
}

/// [`reconcile_tx`] für eine Schicht, die bei gleicher Fälligkeit zwischen „laut Plan“ und eigener
/// Frist gekippt ist (LLH-2671): Bekam sie laut Plan keinen Alarm, meldet ihre Fälligkeit einmal
/// nach. Nur dieser Weg darf das; eine Rücknahme öffnet die alte Frist samt Auslösung, ohne sie zu
/// wiederholen, auch wenn deren Auslösung niemanden erreichte.
pub async fn reconcile_nach_bezugswechsel_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    bezug_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    reconcile_mit_tx(
        conn,
        einsatz_id,
        UebernahmeBezugTyp::Abloesung,
        bezug_id,
        jetzt,
        true,
    )
    .await
}

async fn reconcile_mit_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
    jetzt: &str,
    nachmelden: bool,
) -> Result<(), AppError> {
    // Alarme von davor gehören nicht zu dieser Sache.
    let mut seit = Some(String::new());
    if typ == UebernahmeBezugTyp::Abloesung {
        // Vor dem Abgleich der gebündelten: der folgt dem Bezug, den die Schicht jetzt hat.
        follow_bezug_tx(conn, einsatz_id, bezug_id, jetzt, nachmelden).await?;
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
        // Laut Plan: der Alarm steht am Zeitpunkt.
        if let Some(minute) =
            crate::abloesung::repo::load_wechselminute(&mut *conn, bezug_id).await?
        {
            let wechsel = BenachrichtigungBezugTyp::SchichtplanWechsel;
            one_per_empfaenger_tx(conn, einsatz_id, wechsel, minute, jetzt).await?;
        }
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
    if typ == BenachrichtigungBezugTyp::Abloesung {
        one_per_empfaenger_tx(conn, einsatz_id, typ, bezug_id, jetzt).await?;
    }
    Ok(())
}

/// Hängt die offenen Alarme einer laufenden, fälligen Schicht an den Bezug, unter dem sie sich
/// jetzt meldet (LLH-2671): Wechselt sie bei gleicher Fälligkeit zwischen „laut Plan“ und eigener
/// Frist, hat ihre Frist schon ausgelöst und meldet nichts mehr, der Alarm stünde am alten Bezug.
///
/// Die Zeilen wandern mit „Gesehen“ und letztem Ruf; es entsteht kein Ereignis, also ruft nichts.
/// Laut Plan gehen die eigenen an den Zeitpunkt. Mit eigener Frist kommen die des Zeitpunkts an die
/// Schicht, als Kopie, solange dort noch andere Schichten laut Plan laufen. Gab es laut Plan keinen,
/// weil nach der Vorwarnung die Fälligkeit schwieg, löst sie einmal nach (Ruben 28.12.), aber nur
/// mit `nachmelden`, also nach einem echten Wechsel ([`reconcile_nach_bezugswechsel_tx`]). Doppelte
/// Zeilen eines Empfängers räumt [`one_per_empfaenger_tx`] nach dem Abgleich ab.
async fn follow_bezug_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
    jetzt: &str,
    nachmelden: bool,
) -> Result<(), AppError> {
    let Some(stand) = crate::abloesung::repo::load_alarm_stand_tx(conn, id, jetzt).await? else {
        return Ok(());
    };
    if let Some(minute) = stand.wechselminute {
        sqlx::query(
            "UPDATE benachrichtigung SET bezug_typ = 'schichtplan_wechsel', bezug_id = ? \
             WHERE einsatz_id = ? AND bezug_typ = 'abloesung' AND bezug_id = ? \
               AND stufe = 'alarm' AND erledigt_at IS NULL AND erstellt_at >= ?",
        )
        .bind(minute)
        .bind(einsatz_id)
        .bind(id)
        .bind(&stand.angelegt_at)
        .execute(&mut *conn)
        .await?;
        return Ok(());
    }
    // Hat die Schicht schon einen eigenen, erledigt oder nicht, gilt der: den öffnet der Abgleich.
    let eigene: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM benachrichtigung \
                        WHERE einsatz_id = ? AND bezug_typ = 'abloesung' AND bezug_id = ? \
                          AND stufe = 'alarm' AND erstellt_at >= ?)",
    )
    .bind(einsatz_id)
    .bind(id)
    .bind(&stand.angelegt_at)
    .fetch_one(&mut *conn)
    .await?;
    if eigene {
        return Ok(());
    }
    // Der Zeitpunkt, zu dem sie laut Plan gehörte: ihre Fälligkeit oder bis zur Toleranz davor
    // (`wechselminute_sql!`).
    let toleranz = crate::abloesung::schichtplan::kopplung::WECHSEL_TOLERANZ_MINUTEN;
    let minuten: Vec<i64> = sqlx::query_scalar(
        "SELECT DISTINCT bezug_id FROM benachrichtigung \
         WHERE einsatz_id = ? AND bezug_typ = 'schichtplan_wechsel' AND bezug_id BETWEEN ? AND ? \
           AND stufe = 'alarm' AND erledigt_at IS NULL AND erstellt_at >= ? ORDER BY bezug_id",
    )
    .bind(einsatz_id)
    .bind(stand.faellig_minute - toleranz)
    .bind(stand.faellig_minute)
    .bind(&stand.angelegt_at)
    .fetch_all(&mut *conn)
    .await?;
    if minuten.is_empty() {
        if nachmelden && stand.ausgeloest {
            crate::abloesung::repo::melde_faelligkeit_neu_tx(conn, id).await?;
        }
        return Ok(());
    }
    for minute in minuten {
        let andere: bool = sqlx::query_scalar(concat!(
            "SELECT ",
            wechsel_besteht_sql!(""),
            " FROM (SELECT ?4 AS bezug_id) AS benachrichtigung"
        ))
        .bind(jetzt)
        .bind(einsatz_id)
        .bind(id)
        .bind(minute)
        .fetch_one(&mut *conn)
        .await?;
        let sql = if andere {
            "INSERT INTO benachrichtigung (einsatz_id, benutzer_id, art, stufe, bezug_typ, \
                 bezug_id, ausloeser_id, erstellt_at, quittiert_at, einheit_id, durch_einheit_id, \
                 gerufen_at) \
             SELECT einsatz_id, benutzer_id, art, stufe, 'abloesung', ?3, ausloeser_id, \
                    erstellt_at, quittiert_at, einheit_id, durch_einheit_id, gerufen_at \
             FROM benachrichtigung \
             WHERE einsatz_id = ?1 AND bezug_typ = 'schichtplan_wechsel' AND bezug_id = ?2 \
               AND stufe = 'alarm' AND erledigt_at IS NULL"
        } else {
            "UPDATE benachrichtigung SET bezug_typ = 'abloesung', bezug_id = ?3 \
             WHERE einsatz_id = ?1 AND bezug_typ = 'schichtplan_wechsel' AND bezug_id = ?2 \
               AND stufe = 'alarm' AND erledigt_at IS NULL"
        };
        sqlx::query(sql)
            .bind(einsatz_id)
            .bind(minute)
            .bind(id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// Je Empfänger höchstens eine offene Alarmzeile zum Bezug, wie nach [`repo::anlegen`]: Bleibt die
/// jüngste; war eine der übrigen ungesehen, ist sie es auch. Nötig nur, wo Zeilen den Bezug
/// wechseln ([`follow_bezug_tx`]).
async fn one_per_empfaenger_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: BenachrichtigungBezugTyp,
    bezug_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    for sql in [
        "UPDATE benachrichtigung SET quittiert_at = NULL \
         WHERE id IN (SELECT MAX(id) FROM benachrichtigung \
                      WHERE einsatz_id = ?2 AND bezug_typ = ?3 AND bezug_id = ?4 \
                        AND stufe = 'alarm' AND erledigt_at IS NULL \
                      GROUP BY benutzer_id \
                      HAVING COUNT(*) > 1 AND SUM(quittiert_at IS NULL) > 0)",
        "UPDATE benachrichtigung SET erledigt_at = ?1 \
         WHERE einsatz_id = ?2 AND bezug_typ = ?3 AND bezug_id = ?4 \
           AND stufe = 'alarm' AND erledigt_at IS NULL \
           AND id NOT IN (SELECT MAX(id) FROM benachrichtigung \
                          WHERE einsatz_id = ?2 AND bezug_typ = ?3 AND bezug_id = ?4 \
                            AND stufe = 'alarm' AND erledigt_at IS NULL \
                          GROUP BY benutzer_id)",
    ] {
        sqlx::query(sql)
            .bind(jetzt)
            .bind(einsatz_id)
            .bind(typ.as_str())
            .bind(bezug_id)
            .execute(&mut *conn)
            .await?;
    }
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
pub async fn load_uebernehmbar(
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
