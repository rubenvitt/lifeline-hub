//! Benachrichtigung zum Status einer Nachforderung (LLH-1216, Change
//! `kcjecn9e-benachrichtigungskonzept`, Spec `benachrichtigungen`, „Status einer Nachforderung“).
//!
//! Beide Schreibwege des Status (`…/status` und `…/ablehnen` in `routes/nachforderung.rs`) rufen
//! [`status_gewechselt`] nach dem Commit und nur, wenn ihr UPDATE den Status tatsächlich geändert
//! hat. Gemeldet wird der Wechsel in zugesagt, unterwegs, eingetroffen und abgelehnt, auch als
//! Rücknahme um eine Stufe; der Wechsel zurück auf „angefordert“ bleibt still. Wer etwas bekommt,
//! entscheidet [`crate::benachrichtigung::melden`] (`src/AGENTS.md`, Benachrichtigungen); hier
//! steht nur, wer gemeint ist: der Ersteller und S4.
//!
//! Das Absetzen (`POST …/requests`) meldet S4 über [`abgesetzt`] „Nachforderung angefordert“
//! (LLH-2277): S4 führt die Versorgung und soll von einer neuen Nachforderung erfahren, ohne
//! ins Board zu schauen. Der Ersteller bekommt ihn als Auslöser nicht.

use super::NachforderungStatus;
use crate::benachrichtigung::{
    melden, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
};
use crate::fuehrung::Fuehrungsfunktion;
use crate::live::LiveHub;
use sqlx::SqlitePool;

/// Der Bezug, der den neuen Status trägt; `None` für „angefordert“ und „zurückgezogen“ (kein
/// Hinweis: die eigene Führung handelt selbst, LLH-1097 design.md D8). Gegenstück:
/// `benachrichtigung::text::nachforderung_status`.
pub const fn bezug_typ(status: NachforderungStatus) -> Option<BenachrichtigungBezugTyp> {
    match status {
        NachforderungStatus::Angefordert => None,
        NachforderungStatus::Zugesagt => Some(BenachrichtigungBezugTyp::NachforderungZugesagt),
        NachforderungStatus::Unterwegs => Some(BenachrichtigungBezugTyp::NachforderungUnterwegs),
        NachforderungStatus::Eingetroffen => {
            Some(BenachrichtigungBezugTyp::NachforderungEingetroffen)
        }
        NachforderungStatus::Abgelehnt => Some(BenachrichtigungBezugTyp::NachforderungAbgelehnt),
        NachforderungStatus::Zurueckgezogen => None,
    }
}

/// Die Nachforderung `nachforderung_id` ist abgesetzt: S4 bekommt den Hinweis „Nachforderung
/// angefordert“ (Bezug [`BenachrichtigungBezugTyp::NachforderungAngefordert`]), der Ersteller als
/// Auslöser nicht.
pub async fn abgesetzt(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    nachforderung_id: i64,
    ersteller_id: i64,
) {
    melden(
        pool,
        live,
        Anlass::neu(
            einsatz_id,
            BenachrichtigungArt::NachforderungStatus,
            Bezug::neu(
                BenachrichtigungBezugTyp::NachforderungAngefordert,
                nachforderung_id,
            ),
        )
        .von(ersteller_id)
        .an(Adressat::Funktion(Fuehrungsfunktion::S4)),
    )
    .await;
}

/// Die Nachforderung `nachforderung_id` ist in `neu` gewechselt: Ersteller und S4 bekommen den
/// Hinweis „Nachforderung <Status>“, der Auslöser nicht.
pub async fn status_gewechselt(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    nachforderung_id: i64,
    neu: NachforderungStatus,
    ersteller_id: i64,
    ausloeser_id: i64,
) {
    let Some(typ) = bezug_typ(neu) else {
        return;
    };
    melden(
        pool,
        live,
        Anlass::neu(
            einsatz_id,
            BenachrichtigungArt::NachforderungStatus,
            Bezug::neu(typ, nachforderung_id),
        )
        .von(ausloeser_id)
        .an(Adressat::Nutzer(ersteller_id))
        .an(Adressat::Funktion(Fuehrungsfunktion::S4)),
    )
    .await;
}

/// „Nachforderung überfällig“ (LLH-2277, Entwurf 3a): ein Lauf für den Zeitpunkt `jetzt` über
/// alle laufenden, nicht gespiegelten Einsätze. Überfällig heißt wie im Board
/// (`ist_ueberfaellig_sql!`): zugesagt oder unterwegs, das erwartete Eintreffen liegt vor `jetzt`.
/// Je erwarteter Zeit genau einmal: der Merker `nachforderung.ueberfaellig_gemeldet_fuer_at` hält
/// die gemeldete Zeit, gesetzt per Vergleich VOR dem Melden; eine neue Zeit meldet beim nächsten
/// Verstreichen wieder. An Ersteller und S4 wie die Statushinweise, ohne Auslöser. Liefert die
/// Zahl der Meldungen.
///
/// Der Entwurf nannte eine automatische Frist am Bezug; der Merker an der Zeile leistet dasselbe
/// (einmal je Zeit, kein Eintrag unter „Erinnerungen fällig“), ohne jeden Schreibweg des Status
/// eine Frist pflegen zu lassen.
pub async fn ueberfaellige_melden(
    pool: &SqlitePool,
    live: &LiveHub,
    jetzt: chrono::DateTime<chrono::Utc>,
) -> usize {
    let jetzt_s = crate::zeit::formatiere_utc(jetzt);
    let faellig: Vec<(i64, i64, i64, String)> = match sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT n.id, n.einsatz_id, n.erstellt_von_id, n.eintreffen_erwartet_at \
         FROM nachforderung n JOIN einsatz e ON e.id = n.einsatz_id \
         WHERE e.status = 'aktiv' AND e.geloescht_at IS NULL AND e.geschwaerzt_at IS NULL \
           AND {} \
           AND n.status IN ('zugesagt', 'unterwegs') AND n.eintreffen_erwartet_at IS NOT NULL \
           AND n.eintreffen_erwartet_at < ? \
           AND n.ueberfaellig_gemeldet_fuer_at IS NOT n.eintreffen_erwartet_at \
         ORDER BY n.id",
        crate::einsatz::spiegel_filter::nicht_gespiegelt("e.id")
    )))
    .bind(&jetzt_s)
    .fetch_all(pool)
    .await
    {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("Überfällige Nachforderungen nicht geprüft: {e}");
            return 0;
        }
    };
    let mut anzahl = 0;
    for (id, einsatz_id, ersteller_id, eta) in faellig {
        let gemerkt = sqlx::query(
            "UPDATE nachforderung SET ueberfaellig_gemeldet_fuer_at = ?1 \
             WHERE id = ?2 AND ueberfaellig_gemeldet_fuer_at IS NOT ?1",
        )
        .bind(&eta)
        .bind(id)
        .execute(pool)
        .await;
        match gemerkt {
            Ok(r) if r.rows_affected() == 1 => {}
            Ok(_) => continue,
            Err(e) => {
                tracing::warn!(nachforderung_id = id, fehler = %e, "Merker nicht gesetzt");
                continue;
            }
        }
        melden(
            pool,
            live,
            Anlass::neu(
                einsatz_id,
                BenachrichtigungArt::NachforderungUeberfaellig,
                Bezug::neu(BenachrichtigungBezugTyp::Nachforderung, id),
            )
            .an(Adressat::Nutzer(ersteller_id))
            .an(Adressat::Funktion(Fuehrungsfunktion::S4)),
        )
        .await;
        anzahl += 1;
    }
    anzahl
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::benachrichtigung::text::nachforderung_status;

    #[test]
    fn bezug_und_status_sind_gegenstuecke() {
        for status in NachforderungStatus::ALLE {
            match bezug_typ(status) {
                Some(typ) => assert_eq!(nachforderung_status(typ), Some(status)),
                // „angefordert“ trägt nur das Absetzen (LLH-2277), kein Wechsel.
                None if status == NachforderungStatus::Angefordert => assert_eq!(
                    nachforderung_status(BenachrichtigungBezugTyp::NachforderungAngefordert),
                    Some(status)
                ),
                None => assert!(matches!(
                    status,
                    NachforderungStatus::Angefordert | NachforderungStatus::Zurueckgezogen
                )),
            }
        }
        let mit_status = BenachrichtigungBezugTyp::ALLE
            .iter()
            .filter(|t| nachforderung_status(**t).is_some())
            .count();
        assert_eq!(mit_status, 5);
    }
}
