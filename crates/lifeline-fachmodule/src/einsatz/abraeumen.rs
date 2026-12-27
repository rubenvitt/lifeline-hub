//! Abräumen eines Einsatzes nach Verwahrung oder Lebensende (LLH-1494, Change
//! `tkky2noy-archiv-nachbereitung`, design.md D6, D7).
//!
//! Abgeräumt wird ein Einsatz, den diese Instanz nicht mehr halten soll:
//! - **verwahrt**: ein eigener Einsatz, den die verwahrende Gegenstelle angenommen hat (D4);
//! - **spiegel**: ein Spiegel, dessen Führer den Einsatz nicht mehr hat, oder an der meldenden
//!   Seite nach der Nachbereitung (D5).
//!
//! Wer das Abräumen beschließt, setzt in seiner Transaktion den Merker [`vormerken`]
//! (`einsatz_abraeumen`); [`ausfuehren`] löscht nach dem Commit und meldet es live (LLH-1713).
//! Ein Absturz dazwischen lässt den Merker stehen, und Phase R des Purge-Laufs holt nach
//! ([`vorgemerkte`]).
//!
//! Gelöscht wird wie bei der endgültigen Löschung (`skelett_loeschung`): Datei-Inhalte einzeln
//! (LFH-905), dann eine Transaktion mit Protokollzeile, bei einem verwahrten Einsatz dem
//! Löschvermerk der Kennung (`instanz::fuehrung::loeschvermerk`, LLH-1699) und `DELETE FROM einsatz`, dessen Kaskade
//! den Rest nimmt, zuletzt der Rückschrieb des WAL. Gelöscht wird über
//! `instanz::spiegel::loeschen_unter_merker`, damit die Schutz-Trigger eines Spiegels das Löschen
//! nicht abbrechen (der Merker gehört nach ADR-0018 dem Spiegel-Modul).

use crate::error::AppError;
use crate::live::LiveHub;
use crate::wire_enum::wire_enum;
use sqlx::{SqliteConnection, SqlitePool};

wire_enum! {
    #[wire(ohne_serde)]
    /// Warum ein Einsatz abgeräumt wird; zugleich die Art seiner Zeile im Löschprotokoll.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum AbraeumArt {
        Verwahrt => "verwahrt",
        Spiegel => "spiegel",
    }
}

/// Merkt den Einsatz zum Abräumen vor, in der Transaktion des Aufrufers. Ein schon gesetzter
/// Merker bleibt, wie er ist.
pub async fn vormerken(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    art: AbraeumArt,
    gegenstelle: Option<&str>,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO einsatz_abraeumen (einsatz_id, art, gegenstelle) VALUES (?, ?, ?) \
         ON CONFLICT(einsatz_id) DO NOTHING",
    )
    .bind(einsatz_id)
    .bind(art.as_str())
    .bind(gegenstelle)
    .execute(conn)
    .await?;
    Ok(())
}

/// Alle vorgemerkten Einsätze (Phase R holt sie nach).
pub async fn vorgemerkte(pool: &SqlitePool) -> Result<Vec<i64>, AppError> {
    Ok(
        sqlx::query_scalar("SELECT einsatz_id FROM einsatz_abraeumen ORDER BY einsatz_id")
            .fetch_all(pool)
            .await?,
    )
}

/// Spiegel `e` an der meldenden Seite nach der Nachbereitung (D5), mit `sp`/`k` für die
/// Gegenstelle; `?1` ist der Status „abgeschlossen“, `?2` der Zeitpunkt. Grundlage von
/// [`FAELLIGER_SPIEGEL`] und [`WARTET_AUF_BRUCHSTELLE`].
macro_rules! spiegel_nach_nachbereitung {
    () => {
        "FROM einsatz e \
           JOIN einsatz_spiegel sp ON sp.einsatz_id = e.id \
           JOIN instanz_kopplung_org ko ON ko.id = sp.kopplung_org_id \
           JOIN instanz_kopplung k ON k.id = ko.kopplung_id \
         WHERE k.richtung = 'meldet_sich' AND e.status = ?1 \
           AND sp.beendet_at IS NULL AND ko.widerrufen_at IS NULL \
           AND e.nachbereitung_bis GLOB \
               '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9] [0-9][0-9]:[0-9][0-9]:[0-9][0-9]' \
           AND ?2 >= e.nachbereitung_bis \
           AND NOT EXISTS (SELECT 1 FROM einsatz_abraeumen m WHERE m.einsatz_id = e.id)"
    };
}

/// Von welchen Spiegeln ein Einsatz `e` fällig ist: kein Antrag, der aussteht oder zugestellt
/// ist, keine offene Erfassung der Bruchstelle (LLH-2486, dieselbe Bedingung wie der Zähler
/// im Band, `bruchstelle_offen`) und keine Kette der Bruchstelle, die noch Einträge einer
/// nachgereichten Person stellt (LLH-2611, `kette_laeuft`): zwischen der Quittung der Person und
/// dem Stellen ihrer Einträge hält sonst nichts den Spiegel. Auswahl und Vormerken prüfen dieselbe
/// Bedingung, das Vormerken erneut in seiner Schreibtransaktion.
const FAELLIGER_SPIEGEL: &str = concat!(
    spiegel_nach_nachbereitung!(),
    " AND NOT EXISTS (SELECT 1 FROM spiegel_antrag a WHERE a.einsatz_id = e.id \
                      AND a.zustand IN ('ausstehend', 'zugestellt')) \
      AND NOT EXISTS (SELECT 1 FROM einsatz_bruchstelle eb WHERE ",
    bruchstelle_offen!(),
    ") AND NOT (",
    kette_laeuft!(),
    ")"
);

/// Spiegel nach der Nachbereitung, die eine offene Erfassung der Bruchstelle festhält (LLH-2486),
/// und deren Einsatzleitung noch keinen Hinweis hat (`einsatz_bruchstelle_hinweis`). Ein offener
/// Antrag ändert daran nichts: Auch er hält den Spiegel nur, bis seine Antwort da ist.
const WARTET_AUF_BRUCHSTELLE: &str = concat!(
    spiegel_nach_nachbereitung!(),
    " AND EXISTS (SELECT 1 FROM einsatz_bruchstelle eb WHERE ",
    bruchstelle_offen!(),
    ") AND NOT EXISTS (SELECT 1 FROM einsatz_bruchstelle_hinweis h WHERE h.einsatz_id = e.id)"
);

/// Spiegel an der meldenden Seite, deren Nachbereitung zu `jetzt` abgelaufen ist (D5), mit dem
/// Namen der Gegenstelle. Ausgenommen sind Spiegel mit einem Antrag, der noch aussteht oder
/// zugestellt ist: die Antwort des Führers soll ankommen; Spiegel mit einer offenen Erfassung der
/// Bruchstelle: sie ginge sonst ungeklärt verloren (LLH-2486); Spiegel, deren Bruchstelle noch eine
/// Kette stellt (LLH-2611); und ein beendeter Spiegel (Widerruf):
/// er bleibt ohne Kopplung lesbar, kein Führer meldet mehr sein Ende. Ein Spiegel am Hub
/// (erreichte Seite) ist nie dabei; er endet über Verwahrung oder Lebensende.
pub async fn faellige_spiegel(
    pool: &SqlitePool,
    jetzt: &str,
) -> Result<Vec<(i64, String)>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT e.id, k.gegenueber_name {FAELLIGER_SPIEGEL} ORDER BY e.id"
    )))
    .bind(super::STATUS_ABGESCHLOSSEN)
    .bind(jetzt)
    .fetch_all(pool)
    .await?)
}

/// Merkt einen fälligen Spiegel vor, nur wenn er in dieser Transaktion noch fällig ist: ein
/// Widerruf, ein Ende oder ein neuer Antrag zwischen Auswahl und Vormerken lässt ihn stehen.
/// Liefert, ob vorgemerkt wurde.
async fn spiegel_vormerken(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    jetzt: &str,
) -> Result<bool, AppError> {
    let r = sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO einsatz_abraeumen (einsatz_id, art, gegenstelle) \
         SELECT e.id, ?3, k.gegenueber_name {FAELLIGER_SPIEGEL} AND e.id = ?4"
    )))
    .bind(super::STATUS_ABGESCHLOSSEN)
    .bind(jetzt)
    .bind(AbraeumArt::Spiegel.as_str())
    .bind(einsatz_id)
    .execute(conn)
    .await?;
    Ok(r.rows_affected() > 0)
}

/// Phase R des Purge-Laufs: meldet der Einsatzleitung Spiegel, die eine offene Bruchstelle
/// festhält ([`bruchstelle_hinweise`]), merkt fällige Spiegel der meldenden Seite vor (D5) und räumt jeden
/// vorgemerkten Einsatz ab, auch einen, dessen Abräumen nach der Quittung scheiterte, und meldet
/// ihn über `live` (LLH-1713). Liefert die Zahl abgeräumter Einsätze.
pub async fn phase_r(pool: &SqlitePool, live: &LiveHub, jetzt: &str) -> usize {
    bruchstelle_hinweise(pool, live, jetzt).await;
    match faellige_spiegel(pool, jetzt).await {
        Ok(faellig) => {
            for (id, _) in faellig {
                let ergebnis =
                    crate::write_retry!(pool, |conn| { spiegel_vormerken(conn, id, jetzt).await });
                match ergebnis {
                    Ok(true) => tracing::warn!(
                        einsatz_id = id,
                        "Purge Phase R: Spiegel nach der Nachbereitung zum Abräumen vorgemerkt"
                    ),
                    Ok(false) => {}
                    Err(e) => {
                        tracing::error!(
                            einsatz_id = id,
                            "Purge Phase R: Vormerken gescheitert: {e}"
                        )
                    }
                }
            }
        }
        Err(e) => tracing::warn!("Purge Phase R: Abfrage fehlgeschlagen: {e}"),
    }
    alle_vorgemerkten(pool, live).await
}

/// Spiegel, die nach der Nachbereitung wegen einer offenen Erfassung der Bruchstelle stehen
/// bleiben (LLH-2486, Entscheidung Ruben 17.12.2026), bekommen einmal je Einsatz den Hinweis
/// `bruchstelle_offen` an die Einsatzleitung: nachreichen oder verwerfen, sonst bleibt der
/// Spiegel. Der Merker `einsatz_bruchstelle_hinweis` wird gesetzt, bevor gemeldet wird, und nur
/// wer ihn setzt, meldet (wie `speicher::hinweis_pruefen`); er endet mit dem Einsatz. Fehler gehen
/// ins Log, das Abräumen läuft weiter.
async fn bruchstelle_hinweise(pool: &SqlitePool, live: &LiveHub, jetzt: &str) {
    use crate::benachrichtigung::{
        self, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
    };
    let wartend: Vec<i64> = match sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT e.id {WARTET_AUF_BRUCHSTELLE} ORDER BY e.id"
    )))
    .bind(super::STATUS_ABGESCHLOSSEN)
    .bind(jetzt)
    .fetch_all(pool)
    .await
    {
        Ok(ids) => ids,
        Err(e) => {
            tracing::warn!("Purge Phase R: Bruchstellen-Abfrage fehlgeschlagen: {e}");
            return;
        }
    };
    for id in wartend {
        let gesetzt = crate::write_retry!(pool, |conn| {
            bruchstelle_hinweis_merken(conn, id, jetzt).await
        });
        match gesetzt {
            Ok(true) => {
                benachrichtigung::melden(
                    pool,
                    live,
                    Anlass::neu(
                        id,
                        BenachrichtigungArt::BruchstelleOffen,
                        Bezug::neu(BenachrichtigungBezugTyp::Einsatz, id),
                    )
                    .an(Adressat::Einsatzleitung),
                )
                .await;
            }
            Ok(false) => {}
            Err(e) => tracing::warn!(
                einsatz_id = id,
                "Purge Phase R: Hinweis zur Bruchstelle nicht vermerkt: {e}"
            ),
        }
    }
}

/// Setzt den Merker des Hinweises, nur wenn der Spiegel in dieser Transaktion noch wartet und
/// keinen hat. Liefert, ob er gesetzt wurde.
async fn bruchstelle_hinweis_merken(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    jetzt: &str,
) -> Result<bool, AppError> {
    let r = sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO einsatz_bruchstelle_hinweis (einsatz_id, gemeldet_at) \
         SELECT e.id, ?2 {WARTET_AUF_BRUCHSTELLE} AND e.id = ?3"
    )))
    .bind(super::STATUS_ABGESCHLOSSEN)
    .bind(jetzt)
    .bind(einsatz_id)
    .execute(conn)
    .await?;
    Ok(r.rows_affected() > 0)
}

/// Löscht die Datei-Inhalte eines vorgemerkten Einsatzes einzeln, je Zeile eine Transaktion
/// (wie `schwaerzung_nachlauf::entferne_vorgesehene`): die Schreibsperre hält höchstens für
/// einen Inhalt.
async fn dateien_einzeln(pool: &SqlitePool, einsatz_id: i64) -> Result<(), AppError> {
    for tabelle in super::schwaerzung_nachlauf::EINZELN_GELOESCHT {
        let ids: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT id FROM {tabelle} WHERE einsatz_id = ? ORDER BY id"
        )))
        .bind(einsatz_id)
        .fetch_all(pool)
        .await?;
        let sql = format!(
            "DELETE FROM {tabelle} WHERE id = ? AND EXISTS \
             (SELECT 1 FROM einsatz_abraeumen a WHERE a.einsatz_id = {tabelle}.einsatz_id)"
        );
        for id in ids {
            crate::write_retry!(pool, |conn| {
                crate::instanz::spiegel::loeschen_unter_merker(conn, &sql, id).await?;
                Ok(())
            })?;
        }
    }
    Ok(())
}

/// Räumt einen vorgemerkten Einsatz ab (UNUMKEHRBAR): Datei-Inhalte, dann Protokollzeile und
/// Einsatz in einer Transaktion, dann der WAL. `Ok(false)`, wenn kein Merker (mehr) steht.
///
/// Mit `live` meldet es nach dem Commit wie jeder Löschweg (`src/AGENTS.md`, Org-Ereignisse,
/// LLH-1713): `einsatz` an offene Einsatzseiten (sie holen den Kopf und räumen am 404) und
/// `einsatzliste` an die Leser, gelesen VOR dem `DELETE`, weil die Mitgliedschaften mitgehen.
/// `None` nur, wo kein Server läuft (Kommando `archiv einspielen`).
///
/// Die Protokollzeile (D7) übernimmt nur Retain-Spalten des Kopfes. `verwahrt` trägt die Nummer
/// (sie bleibt gesperrt) und, soweit auffindbar, den Akteur aus der Kette des Purge-Audits;
/// `spiegel` trägt keine Nummer, die gehört dem Führer. Beide sperren die ID.
pub async fn ausfuehren(
    pool: &SqlitePool,
    live: Option<&LiveHub>,
    einsatz_id: i64,
) -> Result<bool, AppError> {
    let gesetzt: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM einsatz_abraeumen WHERE einsatz_id = ?)")
            .bind(einsatz_id)
            .fetch_one(pool)
            .await?;
    if !gesetzt {
        return Ok(false);
    }
    dateien_einzeln(pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let leser = crate::write_retry!(pool, |conn| {
        let merker: Option<(String, Option<String>)> =
            sqlx::query_as("SELECT art, gegenstelle FROM einsatz_abraeumen WHERE einsatz_id = ?")
                .bind(einsatz_id)
                .fetch_optional(&mut *conn)
                .await?;
        let Some((art, gegenstelle)) = merker else {
            return Ok(None);
        };
        let verwahrt = art == AbraeumArt::Verwahrt.as_str();
        let akteur = if verwahrt {
            super::repo::ermittle_system_akteur(&mut *conn, einsatz_id).await?
        } else {
            None
        };
        sqlx::query(
            "INSERT INTO aufbewahrung_loeschprotokoll (org_id, einsatz_id, art, gegenstelle, \
                einsatznummer_intern, nummer_jahr, nummer_lfd, abgeschlossen_at, geschwaerzt_at, \
                geloescht_at, akteur_id) \
             SELECT org_id, id, ?2, ?3, \
                CASE WHEN ?4 THEN einsatznummer_intern END, CASE WHEN ?4 THEN nummer_jahr END, \
                CASE WHEN ?4 THEN nummer_lfd END, abgeschlossen_at, geschwaerzt_at, ?5, ?6 \
             FROM einsatz WHERE id = ?1",
        )
        .bind(einsatz_id)
        .bind(&art)
        .bind(&gegenstelle)
        .bind(verwahrt)
        .bind(&jetzt)
        .bind(akteur)
        .execute(&mut *conn)
        .await?;
        // Das Ende der Kennung, für Akten, die ein Gegenüber ohne Spiegel hält (LLH-1699): Ein
        // verwahrter Einsatz ist an dieser Instanz zu Ende. Ein Spiegel nicht unbedingt: Nach der
        // Nachbereitung lebt der Einsatz beim Führer weiter; meldet der Führer ihn gelöscht,
        // vermerkt das `spiegel::lebensende::geloescht_uebernehmen`.
        if verwahrt {
            crate::instanz::fuehrung::loeschvermerk::vermerken_einsatz(&mut *conn, einsatz_id)
                .await?;
        }
        crate::db::fk_pruefung_sicherstellen(&mut *conn, "Abräumen").await?;
        let Some(leser) = crate::live::org::einsatzleser_lesen(&mut *conn, einsatz_id).await?
        else {
            return Err(AppError::Internal(format!(
                "Abräumen von Einsatz {einsatz_id}: Einsatz fehlt"
            )));
        };
        let n = crate::instanz::spiegel::loeschen_unter_merker(
            conn,
            "DELETE FROM einsatz WHERE id = ?",
            einsatz_id,
        )
        .await?;
        if n != 1 {
            return Err(AppError::Internal(format!(
                "Abräumen von Einsatz {einsatz_id}: {n} Zeilen statt 1"
            )));
        }
        Ok(Some(leser))
    })?;
    let geloescht = leser.is_some();
    if let (Some(leser), Some(live)) = (leser, live) {
        live.publiziere_einsatz(einsatz_id, crate::live::LiveEvent::Einsatz);
        leser.melden(live);
    }
    if geloescht {
        match crate::db::wal_zurueckschreiben(pool).await {
            Ok(true) => {}
            Ok(false) => tracing::info!(
                einsatz_id,
                "Abräumen: WAL-Rückschrieb aufgehalten, der Purge-Lauf holt nach"
            ),
            Err(e) => tracing::warn!(einsatz_id, "Abräumen: WAL-Rückschrieb gescheitert: {e}"),
        }
    }
    Ok(geloescht)
}

/// [`ausfuehren`] für jeden vorgemerkten Einsatz, Fehler nur geloggt (der nächste Lauf holt nach).
/// Liefert die Zahl abgeräumter Einsätze.
pub async fn alle_vorgemerkten(pool: &SqlitePool, live: &LiveHub) -> usize {
    let ids = match vorgemerkte(pool).await {
        Ok(ids) => ids,
        Err(e) => {
            tracing::warn!("Abräumen: Merker nicht lesbar: {e}");
            return 0;
        }
    };
    let mut n = 0;
    for id in ids {
        match ausfuehren(pool, Some(live), id).await {
            Ok(true) => n += 1,
            Ok(false) => {}
            Err(e) => tracing::warn!(einsatz_id = id, "Abräumen gescheitert: {e}"),
        }
    }
    n
}

#[cfg(test)]
mod tests;
