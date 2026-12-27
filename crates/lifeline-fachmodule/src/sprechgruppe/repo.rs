use super::{Sprechgruppe, SprechgruppeAnzeige, SprechgruppeAuchLokal};
use crate::error::AppError;
use sqlx::{SqliteConnection, SqlitePool};
use std::collections::HashMap;

/// Spaltenliste für `SELECT` in der Reihenfolge von `Sprechgruppe` (FromRow).
const SPALTEN: &str =
    "id, org_id, einsatz_id, bezeichnung, betriebsart, hinweis, netz, sicherheit, aktiv, sortier, \
     angelegt_at";

/// Editierbare Katalog-Felder einer Sprechgruppe.
#[derive(Debug)]
pub struct KatalogDaten<'a> {
    pub bezeichnung: &'a str,
    pub betriebsart: &'a str,
    pub hinweis: Option<&'a str>,
    pub netz: Option<&'a str>,
    pub sicherheit: Option<&'a str>,
    pub sortier: i64,
}

/// Übersetzt einen Unique-Verstoß auf dem Katalog-Index in `Conflict`.
fn sprechgruppe_conflict<T>(e: sqlx::Error) -> Result<T, AppError> {
    if let sqlx::Error::Database(db) = &e {
        if db.is_unique_violation() {
            return Err(AppError::Conflict(
                "Sprechgruppe mit dieser Bezeichnung und Betriebsart ist in dieser Organisation bereits aktiv".into(),
            ));
        }
    }
    Err(e.into())
}

/// Einsätze, die die Katalog-Sprechgruppe mit der id `sg` (SQL-Ausdruck) nutzen. Dieselbe Liste wie
/// im Trigger `sprechgruppe_spiegelkatalog_u` (Migration 0315): über diese Verweise liefert der
/// Führer eine Katalogzeile an den Spiegel.
fn nutzende_einsaetze(sg: &str) -> String {
    format!(
        "SELECT einsatz_id FROM einsatz_fuehrungsstelle_sprechgruppe WHERE sprechgruppe_id = {sg} \
         UNION SELECT a.einsatz_id FROM einsatzabschnitt_sprechgruppe x \
             JOIN einsatzabschnitt a ON a.id = x.abschnitt_id WHERE x.sprechgruppe_id = {sg} \
         UNION SELECT h.einsatz_id FROM einsatz_einheit_sprechgruppe x \
             JOIN einsatz_einheit h ON h.id = x.einheit_id WHERE x.sprechgruppe_id = {sg} \
         UNION SELECT s.einsatz_id FROM einsatz_kommunikation_stelle_sprechgruppe x \
             JOIN einsatz_kommunikation_stelle s ON s.id = x.stelle_id WHERE x.sprechgruppe_id = {sg} \
         UNION SELECT k.einsatz_id FROM fernmeldeskizze_komponente_sprechgruppe x \
             JOIN fernmeldeskizze_komponente k ON k.id = x.komponente_id WHERE x.sprechgruppe_id = {sg} \
         UNION SELECT einsatz_id FROM fernmeldeskizze_lage WHERE element = 'sg-' || {sg}"
    )
}

/// Katalog-Sprechgruppe `k` und gleichnamige Einsatz-Sprechgruppe `l` im Einsatz `e` kollidieren
/// am Spiegel (LLH-1645): Der Spiegel nimmt für eine Katalogzeile ohne Gegenstück eine
/// gleichnamige Einsatz-Sprechgruppe oder legt eine an, und `idx_sprechgruppe_einsatz_lokal`
/// lässt keine zweite zu. Es zählt eine aktive Katalog-Sprechgruppe in einem laufenden Einsatz
/// (sie kann jederzeit zugeordnet werden) und jede, die der Einsatz nutzt (sie wird geliefert,
/// auch deaktiviert oder nach Abschluss). Gespiegelte Einsätze liefern nicht weiter.
fn kollision_sql() -> String {
    format!(
        "k.einsatz_id IS NULL AND l.org_id = k.org_id AND l.einsatz_id = e.id \
         AND l.betriebsart = k.betriebsart AND l.bezeichnung = k.bezeichnung \
         AND NOT EXISTS (SELECT 1 FROM einsatz_spiegel sp WHERE sp.einsatz_id = e.id) \
         AND (k.aktiv = 1 AND e.abgeschlossen_at IS NULL OR e.id IN ({}))",
        nutzende_einsaetze("k.id")
    )
}

/// Höchstzahl Einsätze, die eine Ablehnung beim Namen nennt.
const EINSAETZE_IN_MELDUNG: usize = 3;

/// Lehnt eine Katalog-Sprechgruppe ab, deren Name (Betriebsart und Bezeichnung) in einem Einsatz
/// schon eine Einsatz-Sprechgruppe trägt (LLH-1645, Richtung Katalog). Läuft in der Transaktion
/// nach dem Schreiben, damit Anlegen und jeder Teil-Patch denselben Endstand prüfen.
async fn pruefe_katalogname(conn: &mut SqliteConnection, id: i64) -> Result<(), AppError> {
    let treffer: Vec<(String, String, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT k.bezeichnung, k.betriebsart, e.bezeichnung \
         FROM sprechgruppe k, sprechgruppe l, einsatz e \
         WHERE k.id = ? AND {} ORDER BY e.id",
        kollision_sql()
    )))
    .bind(id)
    .fetch_all(&mut *conn)
    .await?;
    let Some((bezeichnung, betriebsart, _)) = treffer.first() else {
        return Ok(());
    };
    let mut einsaetze: Vec<String> = treffer
        .iter()
        .take(EINSAETZE_IN_MELDUNG)
        .map(|(_, _, e)| format!("„{e}“"))
        .collect();
    if treffer.len() > EINSAETZE_IN_MELDUNG {
        einsaetze.push(format!("{} weiteren", treffer.len() - EINSAETZE_IN_MELDUNG));
    }
    let wo = match einsaetze.len() {
        1 => format!("im Einsatz {}", einsaetze[0]),
        n => format!(
            "in den Einsätzen {} und {}",
            einsaetze[..n - 1].join(", "),
            einsaetze[n - 1]
        ),
    };
    Err(AppError::Conflict(format!(
        "„{bezeichnung}“ ({betriebsart}) ist {wo} als Einsatz-Sprechgruppe angelegt"
    )))
}

/// Katalog-Sprechgruppe mit gleichem Namen, die eine neue Einsatz-Sprechgruppe im Einsatz
/// `einsatz_id` am Spiegel kollidieren ließe (LLH-1645, Richtung Einsatz): aktiv, oder im Einsatz
/// noch genutzt.
async fn katalog_gleichen_namens(
    conn: &mut SqliteConnection,
    org_id: i64,
    einsatz_id: i64,
    bezeichnung: &str,
    betriebsart: &str,
) -> Result<Option<i64>, AppError> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT k.id FROM sprechgruppe k \
         WHERE k.org_id = ?1 AND k.einsatz_id IS NULL AND k.betriebsart = ?2 \
           AND k.bezeichnung = ?3 AND (k.aktiv = 1 OR ?4 IN ({})) \
         ORDER BY k.aktiv DESC, k.id LIMIT 1",
        nutzende_einsaetze("k.id")
    )))
    .bind(org_id)
    .bind(betriebsart)
    .bind(bezeichnung)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Lädt eine Sprechgruppe der eigenen Org; `NotFound`, falls unbekannt oder fremde Org.
pub async fn laden(pool: &SqlitePool, org_id: i64, id: i64) -> Result<Sprechgruppe, AppError> {
    sqlx::query_as::<_, Sprechgruppe>(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM sprechgruppe WHERE id = ? AND org_id = ?"
    )))
    .bind(id)
    .bind(org_id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)
}

/// Alle Katalog-Sprechgruppen der Org (`einsatz_id IS NULL`), sortiert nach
/// `betriebsart, sortier, bezeichnung`. `nur_aktive` filtert auf `aktiv = 1`.
pub async fn liste_katalog(
    pool: &SqlitePool,
    org_id: i64,
    nur_aktive: bool,
) -> Result<Vec<Sprechgruppe>, AppError> {
    let sql = if nur_aktive {
        format!(
            "SELECT {SPALTEN} FROM sprechgruppe \
             WHERE org_id = ? AND einsatz_id IS NULL AND aktiv = 1 \
             ORDER BY betriebsart, sortier, bezeichnung"
        )
    } else {
        format!(
            "SELECT {SPALTEN} FROM sprechgruppe \
             WHERE org_id = ? AND einsatz_id IS NULL \
             ORDER BY betriebsart, sortier, bezeichnung"
        )
    };
    sqlx::query_as::<_, Sprechgruppe>(sqlx::AssertSqlSafe(&*sql))
        .bind(org_id)
        .fetch_all(pool)
        .await
        .map_err(Into::into)
}

/// Legt eine Katalog-Sprechgruppe an (`einsatz_id` bleibt NULL).
/// Dublette (org_id, betriebsart, bezeichnung) unter aktiven → `Conflict`.
pub async fn anlegen_katalog(
    pool: &SqlitePool,
    org_id: i64,
    daten: KatalogDaten<'_>,
) -> Result<Sprechgruppe, AppError> {
    // Schreiben und Namensprüfung in EINER Schreibtransaktion (`crates/lifeline-kern/src/tx.rs`).
    let id = crate::write_retry!(pool, |conn| {
        let ergebnis = sqlx::query_scalar::<_, i64>(
            "INSERT INTO sprechgruppe \
                 (org_id, bezeichnung, betriebsart, hinweis, netz, sicherheit, sortier) \
             VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(org_id)
        .bind(daten.bezeichnung)
        .bind(daten.betriebsart)
        .bind(daten.hinweis)
        .bind(daten.netz)
        .bind(daten.sicherheit)
        .bind(daten.sortier)
        .fetch_one(&mut *conn)
        .await;
        let id = match ergebnis {
            Ok(id) => id,
            Err(e) => return sprechgruppe_conflict(e),
        };
        pruefe_katalogname(conn, id).await?;
        Ok(id)
    })?;
    laden(pool, org_id, id).await
}

/// Teil-Patch (Tri-State): äußere `Option` = „im Patch?“; bei den nullable Spalten `hinweis`,
/// `netz` und `sicherheit` setzt `Some(None)` NULL.
#[derive(Debug, Default)]
pub struct KatalogPatch<'a> {
    pub bezeichnung: Option<&'a str>,
    pub betriebsart: Option<&'a str>,
    pub hinweis: Option<Option<&'a str>>,
    pub netz: Option<Option<&'a str>>,
    pub sicherheit: Option<Option<&'a str>>,
    pub sortier: Option<i64>,
}

/// Teil-Patch einer Katalog-Sprechgruppe (org-scoped, `einsatz_id IS NULL`). `NotFound` bei
/// fremder Org oder einsatz-lokaler Sprechgruppe, `Conflict` bei Dublette.
///
/// Flag/Wert-Paare statt Vollersatz: so lässt sich `hinweis` wieder auf NULL setzen, und ein
/// nicht gesendetes Feld (etwa `sortier`, das das Formular nicht mitschickt) bleibt stehen.
/// Nummerierte Parameter, damit eine verschobene Bind-Kette `bezeichnung`↔`betriebsart` nicht
/// still vertauscht (`patche_katalog_setzt_jede_spalte_an_ihren_platz`).
pub async fn patche_katalog(
    pool: &SqlitePool,
    org_id: i64,
    id: i64,
    patch: KatalogPatch<'_>,
) -> Result<Sprechgruppe, AppError> {
    crate::write_retry!(pool, |conn| {
        let vorher: Option<(String, String)> = sqlx::query_as(
            "SELECT bezeichnung, betriebsart FROM sprechgruppe \
             WHERE id = ? AND org_id = ? AND einsatz_id IS NULL",
        )
        .bind(id)
        .bind(org_id)
        .fetch_optional(&mut *conn)
        .await?;
        let Some(vorher) = vorher else {
            return Err(AppError::NotFound);
        };
        let ergebnis = sqlx::query(
            "UPDATE sprechgruppe SET \
            bezeichnung = CASE WHEN ?1 IS NULL THEN bezeichnung ELSE ?2 END, \
            betriebsart = CASE WHEN ?3 IS NULL THEN betriebsart ELSE ?4 END, \
            hinweis = CASE WHEN ?5 IS NULL THEN hinweis ELSE ?6 END, \
            sortier = CASE WHEN ?7 IS NULL THEN sortier ELSE ?8 END, \
            netz = CASE WHEN ?9 IS NULL THEN netz ELSE ?10 END, \
            sicherheit = CASE WHEN ?11 IS NULL THEN sicherheit ELSE ?12 END \
         WHERE id = ?13 AND org_id = ?14 AND einsatz_id IS NULL",
        )
        .bind(patch.bezeichnung.map(|_| 1_i64))
        .bind(patch.bezeichnung)
        .bind(patch.betriebsart.map(|_| 1_i64))
        .bind(patch.betriebsart)
        .bind(patch.hinweis.map(|_| 1_i64))
        .bind(patch.hinweis.and_then(|v| v))
        .bind(patch.sortier.map(|_| 1_i64))
        .bind(patch.sortier)
        .bind(patch.netz.map(|_| 1_i64))
        .bind(patch.netz.and_then(|v| v))
        .bind(patch.sicherheit.map(|_| 1_i64))
        .bind(patch.sicherheit.and_then(|v| v))
        .bind(id)
        .bind(org_id)
        .execute(&mut *conn)
        .await;
        if let Err(e) = ergebnis {
            return sprechgruppe_conflict(e);
        }
        // Nur ein neuer Name kann ein Paar stiften (LLH-1645): Hinweis, Netz, Sicherheit und
        // Sortierung bleiben auch an einer Katalogzeile mit Altbestand pflegbar.
        let nachher = (
            patch.bezeichnung.unwrap_or(&vorher.0),
            patch.betriebsart.unwrap_or(&vorher.1),
        );
        if nachher != (vorher.0.as_str(), vorher.1.as_str()) {
            pruefe_katalogname(conn, id).await?;
        }
        Ok(())
    })?;
    laden(pool, org_id, id).await
}

/// Freie Angaben einer einsatz-lokalen Sprechgruppe neben Bezeichnung und Betriebsart.
#[derive(Debug, Default, Clone, Copy)]
pub struct Zusatz<'a> {
    pub hinweis: Option<&'a str>,
    pub netz: Option<&'a str>,
    pub sicherheit: Option<&'a str>,
}

/// Legt eine einsatz-lokale Sprechgruppe an, idempotent: trifft die Zeile den Unique-Index
/// `(einsatz_id, betriebsart, bezeichnung)`, kommt der vorhandene Eintrag zurück. Trägt eine
/// Katalog-Sprechgruppe den Namen (aktiv oder im Einsatz genutzt), `Conflict` (LLH-1645): sonst
/// fiele das Paar am Spiegel auf eine Zeile. Das `bool` sagt, ob die Zeile wirklich neu eingefügt
/// wurde (LLH-2413): nur dann meldet die Route das Live-Ereignis.
pub async fn anlegen_einsatz_lokal(
    pool: &SqlitePool,
    org_id: i64,
    einsatz_id: i64,
    bezeichnung: &str,
    betriebsart: &str,
    zusatz: Zusatz<'_>,
) -> Result<(Sprechgruppe, bool), AppError> {
    // Prüfung und Einfügen in EINER Schreibtransaktion (`crates/lifeline-kern/src/tx.rs`).
    crate::write_retry!(pool, |conn| {
        if katalog_gleichen_namens(conn, org_id, einsatz_id, bezeichnung, betriebsart)
            .await?
            .is_some()
        {
            return Err(AppError::Conflict(format!(
                "Sprechgruppe „{bezeichnung}“ ({betriebsart}) steht schon im Katalog"
            )));
        }
        let eingefuegt = sqlx::query(
            "INSERT INTO sprechgruppe \
             (org_id, einsatz_id, bezeichnung, betriebsart, hinweis, netz, sicherheit) \
         VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
        )
        .bind(org_id)
        .bind(einsatz_id)
        .bind(bezeichnung)
        .bind(betriebsart)
        .bind(zusatz.hinweis)
        .bind(zusatz.netz)
        .bind(zusatz.sicherheit)
        .execute(&mut *conn)
        .await?
        .rows_affected()
            > 0;

        let sg = sqlx::query_as::<_, Sprechgruppe>(sqlx::AssertSqlSafe(format!(
            "SELECT {SPALTEN} FROM sprechgruppe \
         WHERE org_id = ? AND einsatz_id = ? AND betriebsart = ? AND bezeichnung = ?",
        )))
        .bind(org_id)
        .bind(einsatz_id)
        .bind(betriebsart)
        .bind(bezeichnung)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(AppError::NotFound)?;
        Ok((sg, eingefuegt))
    })
}

/// Teil-Patch einer einsatz-lokalen Sprechgruppe (LLH-2413), Tri-State wie [`KatalogPatch`],
/// aber ohne `sortier`.
#[derive(Debug, Default)]
pub struct LokalPatch<'a> {
    pub bezeichnung: Option<&'a str>,
    pub betriebsart: Option<&'a str>,
    pub hinweis: Option<Option<&'a str>>,
    pub netz: Option<Option<&'a str>>,
    pub sicherheit: Option<Option<&'a str>>,
}

/// Übersetzt einen Unique-Verstoß auf dem Einsatz-Index in `Conflict` (anders als
/// [`sprechgruppe_conflict`], dessen Text vom Katalog spricht).
fn lokal_conflict<T>(e: sqlx::Error, bezeichnung: &str, betriebsart: &str) -> Result<T, AppError> {
    if let sqlx::Error::Database(db) = &e {
        if db.is_unique_violation() {
            return Err(AppError::Conflict(format!(
                "Sprechgruppe „{bezeichnung}“ ({betriebsart}) gibt es in diesem Einsatz schon"
            )));
        }
    }
    Err(e.into())
}

/// Lädt die einsatz-lokale Sprechgruppe `id` dieses Einsatzes; Katalogzeile, fremder Einsatz oder
/// fremde Org sind `NotFound`.
async fn lade_einsatz_lokal(
    conn: &mut SqliteConnection,
    org_id: i64,
    einsatz_id: i64,
    id: i64,
) -> Result<Sprechgruppe, AppError> {
    sqlx::query_as::<_, Sprechgruppe>(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM sprechgruppe WHERE id = ? AND org_id = ? AND einsatz_id = ?"
    )))
    .bind(id)
    .bind(org_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Ändert eine einsatz-lokale Sprechgruppe (LLH-2413). Die `id` bleibt, damit Zuordnungen und Lage
/// halten. Ein neuer Name, der im Einsatz oder im Katalog schon vorkommt, ist `Conflict`; das
/// `bool` sagt, ob sich eine Spalte wirklich geändert hat (nur dann meldet die Route live).
pub async fn aendere_einsatz_lokal(
    pool: &SqlitePool,
    org_id: i64,
    einsatz_id: i64,
    id: i64,
    patch: LokalPatch<'_>,
) -> Result<(Sprechgruppe, bool), AppError> {
    crate::write_retry!(pool, |conn| {
        let vorher = lade_einsatz_lokal(conn, org_id, einsatz_id, id).await?;
        let bezeichnung = patch.bezeichnung.unwrap_or(&vorher.bezeichnung);
        let betriebsart = patch.betriebsart.unwrap_or(vorher.betriebsart.as_str());
        let name_aendert =
            bezeichnung != vorher.bezeichnung || betriebsart != vorher.betriebsart.as_str();
        if name_aendert
            && katalog_gleichen_namens(conn, org_id, einsatz_id, bezeichnung, betriebsart)
                .await?
                .is_some()
        {
            return Err(AppError::Conflict(format!(
                "Sprechgruppe „{bezeichnung}“ ({betriebsart}) steht schon im Katalog"
            )));
        }
        let ergebnis = sqlx::query(
            "UPDATE sprechgruppe SET \
            bezeichnung = CASE WHEN ?1 IS NULL THEN bezeichnung ELSE ?2 END, \
            betriebsart = CASE WHEN ?3 IS NULL THEN betriebsart ELSE ?4 END, \
            hinweis = CASE WHEN ?5 IS NULL THEN hinweis ELSE ?6 END, \
            netz = CASE WHEN ?7 IS NULL THEN netz ELSE ?8 END, \
            sicherheit = CASE WHEN ?9 IS NULL THEN sicherheit ELSE ?10 END \
         WHERE id = ?11 AND org_id = ?12 AND einsatz_id = ?13",
        )
        .bind(patch.bezeichnung.map(|_| 1_i64))
        .bind(patch.bezeichnung)
        .bind(patch.betriebsart.map(|_| 1_i64))
        .bind(patch.betriebsart)
        .bind(patch.hinweis.map(|_| 1_i64))
        .bind(patch.hinweis.and_then(|v| v))
        .bind(patch.netz.map(|_| 1_i64))
        .bind(patch.netz.and_then(|v| v))
        .bind(patch.sicherheit.map(|_| 1_i64))
        .bind(patch.sicherheit.and_then(|v| v))
        .bind(id)
        .bind(org_id)
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await;
        if let Err(e) = ergebnis {
            return lokal_conflict(e, bezeichnung, betriebsart);
        }
        let nachher = lade_einsatz_lokal(conn, org_id, einsatz_id, id).await?;
        let geaendert = (&nachher.bezeichnung, nachher.betriebsart, &nachher.hinweis)
            != (&vorher.bezeichnung, vorher.betriebsart, &vorher.hinweis)
            || nachher.netz != vorher.netz
            || nachher.sicherheit != vorher.sicherheit;
        Ok((nachher, geaendert))
    })
}

/// Entfernt eine einsatz-lokale Sprechgruppe (LLH-2413), nur ohne Teilnehmer: Abschnitt, Einheit,
/// Führungsstelle, externe Stelle und Komponente müssen sie vorher gelöst haben, sonst `Conflict`
/// (ohne Zahl, ohne Namen). Die Lage in der Fernmeldeskizze räumt der Pfad selbst ab. Katalogzeile,
/// fremder Einsatz oder schon entfernt sind `NotFound`.
pub async fn entferne_einsatz_lokal(
    pool: &SqlitePool,
    org_id: i64,
    einsatz_id: i64,
    id: i64,
) -> Result<(), AppError> {
    crate::write_retry!(pool, |conn| {
        lade_einsatz_lokal(conn, org_id, einsatz_id, id).await?;
        let hat_teilnehmer: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM einsatz_fuehrungsstelle_sprechgruppe \
                            WHERE sprechgruppe_id = ?1) \
                 OR EXISTS(SELECT 1 FROM einsatzabschnitt_sprechgruppe WHERE sprechgruppe_id = ?1) \
                 OR EXISTS(SELECT 1 FROM einsatz_einheit_sprechgruppe WHERE sprechgruppe_id = ?1) \
                 OR EXISTS(SELECT 1 FROM einsatz_kommunikation_stelle_sprechgruppe \
                            WHERE sprechgruppe_id = ?1) \
                 OR EXISTS(SELECT 1 FROM fernmeldeskizze_komponente_sprechgruppe \
                            WHERE sprechgruppe_id = ?1)",
        )
        .bind(id)
        .fetch_one(&mut *conn)
        .await?;
        if hat_teilnehmer {
            return Err(AppError::Conflict(
                "Die Sprechgruppe ist noch Stellen zugeordnet. Erst die Zuordnungen lösen.".into(),
            ));
        }
        crate::fernmeldewesen::fernmeldeskizze::vergiss(
            conn,
            einsatz_id,
            crate::fernmeldewesen::fernmeldeskizze::Element::Sprechgruppe(id),
        )
        .await?;
        sqlx::query("DELETE FROM sprechgruppe WHERE id = ? AND org_id = ? AND einsatz_id = ?")
            .bind(id)
            .bind(org_id)
            .bind(einsatz_id)
            .execute(&mut *conn)
            .await?;
        Ok(())
    })
}

/// Alle Paare aus Katalog-Sprechgruppe und gleichnamiger Einsatz-Sprechgruppe der Org, die am
/// Spiegel kollidieren (LLH-1645, Altbestand vor der Sperre), je Katalog-Sprechgruppe nach Einsatz
/// sortiert. Nur erkannt, nie umbenannt.
pub async fn liste_auch_lokal(
    pool: &SqlitePool,
    org_id: i64,
) -> Result<Vec<SprechgruppeAuchLokal>, AppError> {
    sqlx::query_as::<_, SprechgruppeAuchLokal>(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT k.id AS sprechgruppe_id, e.id AS einsatz_id, e.bezeichnung AS einsatz \
         FROM sprechgruppe k, sprechgruppe l, einsatz e \
         WHERE k.org_id = ? AND {} ORDER BY k.id, e.id",
        kollision_sql()
    )))
    .bind(org_id)
    .fetch_all(pool)
    .await
    .map_err(Into::into)
}

/// Gibt den aktiven Katalog (`einsatz_id IS NULL AND aktiv = 1`) **plus** alle
/// einsatz-lokalen Sprechgruppen dieses Einsatzes zurück, sortiert nach
/// `betriebsart, sortier, bezeichnung`.
pub async fn liste_fuer_einsatz(
    pool: &SqlitePool,
    org_id: i64,
    einsatz_id: i64,
) -> Result<Vec<Sprechgruppe>, AppError> {
    sqlx::query_as::<_, Sprechgruppe>(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM sprechgruppe \
         WHERE org_id = ? AND (einsatz_id IS NULL AND aktiv = 1 OR einsatz_id = ?) \
         ORDER BY betriebsart, sortier, bezeichnung",
    )))
    .bind(org_id)
    .bind(einsatz_id)
    .fetch_all(pool)
    .await
    .map_err(Into::into)
}

/// Prüft, ob alle `ids` zur `org_id` als Katalog-Eintrag (`einsatz_id IS NULL`)
/// **oder** als einsatz-lokale Sprechgruppe mit genau diesem `einsatz_id` gehören.
/// Jede ID, die diese Bedingung nicht erfüllt, ergibt `UnprocessableEntity`. Das Paar mit einer
/// gleichnamigen Einsatz-Sprechgruppe (409) prüft maßgeblich die Schreibtransaktion
/// ([`zuordnen_tx`], [`ersetzen_tx`], LLH-1650): Vorab auf eigener Verbindung könnte eine
/// gleichzeitig angelegte Einsatz-Sprechgruppe durchrutschen.
pub(crate) async fn pruefe_zuordenbar(
    pool: &SqlitePool,
    org_id: i64,
    einsatz_id: i64,
    ids: &[i64],
) -> Result<(), AppError> {
    if ids.is_empty() {
        return Ok(());
    }
    // Eine Abfrage für die ganze Liste (LFH-937, design.md D5); die erste fehlende ID der
    // Eingabe steht im 422 wie zuvor.
    let zuordenbar: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM sprechgruppe \
         WHERE id IN (SELECT value FROM json_each(?)) AND org_id = ? \
           AND (einsatz_id IS NULL OR einsatz_id = ?)",
    )
    .bind(crate::kraefte_disposition::ids_json(ids))
    .bind(org_id)
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    if let Some(id) = ids.iter().find(|id| !zuordenbar.contains(id)) {
        return Err(AppError::UnprocessableEntity(format!(
            "Sprechgruppe {id} ist für diese Organisation/diesen Einsatz nicht zuordenbar"
        )));
    }
    Ok(())
}

/// LLH-1645: Eine Katalog-Sprechgruppe, die der Einsatz noch nicht nutzt, darf kein Paar mit
/// einer gleichnamigen Einsatz-Sprechgruppe stiften (etwa eine deaktivierte, die der Picker
/// nicht zeigt, oder ein Paar aus dem Altbestand). Schon genutzte bleiben zuordenbar. Maßgeblich
/// ist der Aufruf in der Schreibtransaktion der Zuordnung (LLH-1650): Unter BEGIN IMMEDIATE sieht
/// sie eine gleichzeitig angelegte Einsatz-Sprechgruppe, oder deren Anlegen sieht danach die
/// Nutzung. Ein Aufrufer, der vorher anderes schreibt, prüft zusätzlich vorab (Einheit-PATCH,
/// LLH-1692; Abschnitt-PATCH, LLH-1880), damit der vorhersehbare Fall nichts halb speichert.
pub(crate) async fn pruefe_kein_lokales_paar(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    ids: &[i64],
) -> Result<(), AppError> {
    if ids.is_empty() {
        return Ok(());
    }
    let paar: Option<(String, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT k.bezeichnung, k.betriebsart FROM sprechgruppe k \
         WHERE k.id IN (SELECT value FROM json_each(?1)) AND k.einsatz_id IS NULL \
           AND EXISTS (SELECT 1 FROM sprechgruppe l WHERE l.einsatz_id = ?2 \
                       AND l.betriebsart = k.betriebsart AND l.bezeichnung = k.bezeichnung) \
           AND ?2 NOT IN ({}) \
         ORDER BY k.id LIMIT 1",
        nutzende_einsaetze("k.id")
    )))
    .bind(crate::kraefte_disposition::ids_json(ids))
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some((bezeichnung, betriebsart)) = paar {
        return Err(AppError::Conflict(format!(
            "„{bezeichnung}“ ({betriebsart}) ist in diesem Einsatz schon als Einsatz-Sprechgruppe angelegt"
        )));
    }
    Ok(())
}

/// Wer eine Sprechgruppe trägt (Zuordnungen aus 0073 und 0145). Eine Zuordnung entsteht und
/// vergeht für alle Wege — PATCH mit `sprechgruppe_ids` als ganze Menge und die Einzel-Endpunkte
/// `PUT/DELETE …/sprechgruppen/{sg}` (LFH-893, design.md D5) — nur über [`zuordnen_tx`] und
/// [`loesen_tx`]. Die IDs prüft der Aufrufer vorher ([`pruefe_zuordenbar`], 422); dass der
/// Datensatz zum Einsatz gehört, ebenfalls. Das Paar mit einer gleichnamigen
/// Einsatz-Sprechgruppe (409) prüfen [`zuordnen_tx`] und [`ersetzen_tx`] selbst (LLH-1650).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Zuordnungsziel {
    Abschnitt(i64),
    Einheit(i64),
    /// Die eigene Führungsstelle; die id ist die des Einsatzes.
    Fuehrungsstelle(i64),
}

impl Zuordnungsziel {
    /// Tabelle, Bezugsspalte und Bezugs-id. Compile-time-Konstanten → `AssertSqlSafe` sicher.
    fn ort(self) -> (&'static str, &'static str, i64) {
        match self {
            Zuordnungsziel::Abschnitt(id) => ("einsatzabschnitt_sprechgruppe", "abschnitt_id", id),
            Zuordnungsziel::Einheit(id) => ("einsatz_einheit_sprechgruppe", "einheit_id", id),
            Zuordnungsziel::Fuehrungsstelle(id) => {
                ("einsatz_fuehrungsstelle_sprechgruppe", "einsatz_id", id)
            }
        }
    }
}

/// Ordnet dem Ziel eine Sprechgruppe des Einsatzes `einsatz_id` zu, idempotent. `true`, wenn die
/// Zuordnung neu ist. Prüft vorher in derselben Transaktion das Paar mit einer gleichnamigen
/// Einsatz-Sprechgruppe ([`pruefe_kein_lokales_paar`], 409, LLH-1650).
pub async fn zuordnen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ziel: Zuordnungsziel,
    sprechgruppe_id: i64,
) -> Result<bool, AppError> {
    pruefe_kein_lokales_paar(conn, einsatz_id, &[sprechgruppe_id]).await?;
    let (tabelle, spalte, bezug) = ziel.ort();
    let r = sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT OR IGNORE INTO {tabelle} ({spalte}, sprechgruppe_id) VALUES (?, ?)"
    )))
    .bind(bezug)
    .bind(sprechgruppe_id)
    .execute(&mut *conn)
    .await?;
    Ok(r.rows_affected() > 0)
}

/// Löst eine Zuordnung, idempotent. `true`, wenn es sie gab.
pub async fn loesen_tx(
    conn: &mut SqliteConnection,
    ziel: Zuordnungsziel,
    sprechgruppe_id: i64,
) -> Result<bool, AppError> {
    let (tabelle, spalte, bezug) = ziel.ort();
    let r = sqlx::query(sqlx::AssertSqlSafe(format!(
        "DELETE FROM {tabelle} WHERE {spalte} = ? AND sprechgruppe_id = ?"
    )))
    .bind(bezug)
    .bind(sprechgruppe_id)
    .execute(&mut *conn)
    .await?;
    Ok(r.rows_affected() > 0)
}

/// Ersetzt die Zuordnung des Ziels durch genau `ids` (PATCH mit `sprechgruppe_ids`): löst, was
/// nicht mehr dazugehört, und ordnet den Rest zu — in zwei Anweisungen, unabhängig von der
/// Länge der Liste (LFH-937, design.md D5). Dieselben Zeilen wie [`loesen_tx`]/[`zuordnen_tx`]
/// je ID; Dubletten in `ids` schaden nicht (`INSERT OR IGNORE`). Prüft vorher in derselben
/// Transaktion das Paar mit einer gleichnamigen Einsatz-Sprechgruppe
/// ([`pruefe_kein_lokales_paar`], 409, LLH-1650).
pub async fn ersetzen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ziel: Zuordnungsziel,
    ids: &[i64],
) -> Result<(), AppError> {
    pruefe_kein_lokales_paar(conn, einsatz_id, ids).await?;
    let (tabelle, spalte, bezug) = ziel.ort();
    let ids = crate::kraefte_disposition::ids_json(ids);
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "DELETE FROM {tabelle} WHERE {spalte} = ? \
           AND sprechgruppe_id NOT IN (SELECT value FROM json_each(?))"
    )))
    .bind(bezug)
    .bind(&ids)
    .execute(&mut *conn)
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT OR IGNORE INTO {tabelle} ({spalte}, sprechgruppe_id) \
         SELECT ?, value FROM json_each(?)"
    )))
    .bind(bezug)
    .bind(&ids)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Prüft, dass das Ziel zum Einsatz gehört; fremd oder unbekannt → 404.
async fn pruefe_ziel(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ziel: Zuordnungsziel,
) -> Result<(), AppError> {
    let (sql, id) = match ziel {
        Zuordnungsziel::Abschnitt(id) => (
            "SELECT 1 FROM einsatzabschnitt WHERE id = ? AND einsatz_id = ?",
            id,
        ),
        Zuordnungsziel::Einheit(id) => (
            "SELECT 1 FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
            id,
        ),
        Zuordnungsziel::Fuehrungsstelle(id) if id == einsatz_id => return Ok(()),
        Zuordnungsziel::Fuehrungsstelle(_) => return Err(AppError::NotFound),
    };
    let da: Option<i64> = sqlx::query_scalar(sql)
        .bind(id)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?;
    da.map(|_| ()).ok_or(AppError::NotFound)
}

/// Einzel-Zuordnung `PUT …/sprechgruppen/{sg}` (LFH-893, design.md D5): dieselbe Prüfung wie der
/// PATCH ([`pruefe_zuordenbar`], 422) und dieselbe Zuordnung ([`zuordnen_tx`]). Idempotent;
/// `true`, wenn die Zuordnung neu ist. Ein fremdes Ziel ist 404.
pub async fn einzeln_zuordnen(
    pool: &SqlitePool,
    org_id: i64,
    einsatz_id: i64,
    ziel: Zuordnungsziel,
    sprechgruppe_id: i64,
) -> Result<bool, AppError> {
    // Erst das Ziel (404), dann die Sprechgruppe (422) — und das Ziel in der Transaktion noch
    // einmal, gegen ein gleichzeitiges Löschen.
    pruefe_ziel(&mut *pool.acquire().await?, einsatz_id, ziel).await?;
    pruefe_zuordenbar(pool, org_id, einsatz_id, &[sprechgruppe_id]).await?;
    crate::write_retry!(pool, |conn| {
        pruefe_ziel(conn, einsatz_id, ziel).await?;
        zuordnen_tx(conn, einsatz_id, ziel, sprechgruppe_id).await
    })
}

/// Einzel-Lösung `DELETE …/sprechgruppen/{sg}`: idempotent über [`loesen_tx`]; `true`, wenn es
/// die Zuordnung gab. Ein fremdes Ziel ist 404.
pub async fn einzeln_loesen(
    pool: &SqlitePool,
    einsatz_id: i64,
    ziel: Zuordnungsziel,
    sprechgruppe_id: i64,
) -> Result<bool, AppError> {
    crate::write_retry!(pool, |conn| {
        pruefe_ziel(conn, einsatz_id, ziel).await?;
        loesen_tx(conn, ziel, sprechgruppe_id).await
    })
}

/// Ersetzt die Sprechgruppen-Zuordnung eines Abschnitts vollständig.
/// Validiert jede ID gegen `org_id`/`einsatz_id` — fremde oder falsche Einsätze → `UnprocessableEntity`.
pub async fn setze_abschnitt_sprechgruppen(
    pool: &SqlitePool,
    org_id: i64,
    einsatz_id: i64,
    abschnitt_id: i64,
    ids: &[i64],
) -> Result<(), AppError> {
    pruefe_zuordenbar(pool, org_id, einsatz_id, ids).await?;
    // Lesen, dann schreiben: unter einem aufgeschobenen `BEGIN` scheiterte das neben den
    // Einzel-Zuordnungen am Sperr-Upgrade (SQLITE_BUSY → 503). `write_retry!` öffnet mit
    // BEGIN IMMEDIATE und versucht erneut (Muster `einsatz::fuehrungsstelle`).
    crate::write_retry!(pool, |conn| {
        ersetzen_tx(
            conn,
            einsatz_id,
            Zuordnungsziel::Abschnitt(abschnitt_id),
            ids,
        )
        .await
    })
}

/// Lädt alle Sprechgruppen eines Abschnitts, sortiert nach `betriebsart, sortier, bezeichnung`.
pub async fn lade_abschnitt_sprechgruppen(
    pool: &SqlitePool,
    abschnitt_id: i64,
) -> Result<Vec<Sprechgruppe>, AppError> {
    sqlx::query_as::<_, Sprechgruppe>(
        "SELECT sg.id, sg.org_id, sg.einsatz_id, sg.bezeichnung, sg.betriebsart, \
                sg.hinweis, sg.netz, sg.sicherheit, sg.aktiv, sg.sortier, sg.angelegt_at \
         FROM sprechgruppe sg \
         JOIN einsatzabschnitt_sprechgruppe eas ON eas.sprechgruppe_id = sg.id \
         WHERE eas.abschnitt_id = ? \
         ORDER BY sg.betriebsart, sg.sortier, sg.bezeichnung",
    )
    .bind(abschnitt_id)
    .fetch_all(pool)
    .await
    .map_err(Into::into)
}

/// Zeile der Sprechgruppen-Sammelabfragen: eine Sprechgruppe samt der Einheit bzw.
/// dem Abschnitt, an der/dem sie hängt.
#[derive(sqlx::FromRow)]
struct SprechgruppeMitBezug {
    bezug_id: i64,
    #[sqlx(flatten)]
    sprechgruppe: Sprechgruppe,
}

/// Ersetzt die Sprechgruppen-Zuordnung einer Einheit vollständig.
/// Validiert jede ID gegen `org_id`/`einsatz_id` — fremde oder falsche Einsätze → `UnprocessableEntity`.
pub async fn setze_einheit_sprechgruppen(
    pool: &SqlitePool,
    org_id: i64,
    einsatz_id: i64,
    einheit_id: i64,
    ids: &[i64],
) -> Result<(), AppError> {
    pruefe_zuordenbar(pool, org_id, einsatz_id, ids).await?;
    // Lesen, dann schreiben: unter einem aufgeschobenen `BEGIN` scheiterte das neben den
    // Einzel-Zuordnungen am Sperr-Upgrade (SQLITE_BUSY → 503). `write_retry!` öffnet mit
    // BEGIN IMMEDIATE und versucht erneut (Muster `einsatz::fuehrungsstelle`).
    crate::write_retry!(pool, |conn| {
        ersetzen_tx(conn, einsatz_id, Zuordnungsziel::Einheit(einheit_id), ids).await
    })
}

/// Lädt alle Sprechgruppen einer Einheit, sortiert nach `betriebsart, sortier, bezeichnung`.
pub async fn lade_einheit_sprechgruppen(
    pool: &SqlitePool,
    einheit_id: i64,
) -> Result<Vec<Sprechgruppe>, AppError> {
    sqlx::query_as::<_, Sprechgruppe>(
        "SELECT sg.id, sg.org_id, sg.einsatz_id, sg.bezeichnung, sg.betriebsart, \
                sg.hinweis, sg.netz, sg.sicherheit, sg.aktiv, sg.sortier, sg.angelegt_at \
         FROM sprechgruppe sg \
         JOIN einsatz_einheit_sprechgruppe ees ON ees.sprechgruppe_id = sg.id \
         WHERE ees.einheit_id = ? \
         ORDER BY sg.betriebsart, sg.sortier, sg.bezeichnung",
    )
    .bind(einheit_id)
    .fetch_all(pool)
    .await
    .map_err(Into::into)
}

/// Sprechgruppen ALLER Einheiten eines Einsatzes in EINER Abfrage, je `einheit_id`; Einheiten
/// ohne Zuordnung fehlen. Das globale `ORDER BY` erhält die Sortierung je Gruppe wie
/// `lade_einheit_sprechgruppen`.
pub async fn lade_einheit_sprechgruppen_map(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<HashMap<i64, Vec<SprechgruppeAnzeige>>, AppError> {
    let zeilen = sqlx::query_as::<_, SprechgruppeMitBezug>(
        "SELECT ees.einheit_id AS bezug_id, \
                sg.id AS id, sg.org_id AS org_id, sg.einsatz_id AS einsatz_id, \
                sg.bezeichnung AS bezeichnung, sg.betriebsart AS betriebsart, \
                sg.hinweis AS hinweis, sg.netz AS netz, sg.sicherheit AS sicherheit, sg.aktiv AS aktiv, sg.sortier AS sortier, \
                sg.angelegt_at AS angelegt_at \
         FROM sprechgruppe sg \
         JOIN einsatz_einheit_sprechgruppe ees ON ees.sprechgruppe_id = sg.id \
         JOIN einsatz_einheit e ON e.id = ees.einheit_id \
         WHERE e.einsatz_id = ? \
         ORDER BY sg.betriebsart, sg.sortier, sg.bezeichnung",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    Ok(gruppiere(zeilen))
}

/// Sprechgruppen ALLER Abschnitte eines Einsatzes in EINER Abfrage, je `abschnitt_id`;
/// Sortierung wie `lade_abschnitt_sprechgruppen`.
pub async fn lade_abschnitt_sprechgruppen_map(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<HashMap<i64, Vec<SprechgruppeAnzeige>>, AppError> {
    let zeilen = sqlx::query_as::<_, SprechgruppeMitBezug>(
        "SELECT eas.abschnitt_id AS bezug_id, \
                sg.id AS id, sg.org_id AS org_id, sg.einsatz_id AS einsatz_id, \
                sg.bezeichnung AS bezeichnung, sg.betriebsart AS betriebsart, \
                sg.hinweis AS hinweis, sg.netz AS netz, sg.sicherheit AS sicherheit, sg.aktiv AS aktiv, sg.sortier AS sortier, \
                sg.angelegt_at AS angelegt_at \
         FROM sprechgruppe sg \
         JOIN einsatzabschnitt_sprechgruppe eas ON eas.sprechgruppe_id = sg.id \
         JOIN einsatzabschnitt a ON a.id = eas.abschnitt_id \
         WHERE a.einsatz_id = ? \
         ORDER BY sg.betriebsart, sg.sortier, sg.bezeichnung",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    Ok(gruppiere(zeilen))
}

/// Gruppiert die Sammelzeilen je Bezug in Ergebnisreihenfolge, damit das `ORDER BY` je Gruppe
/// erhalten bleibt.
fn gruppiere(zeilen: Vec<SprechgruppeMitBezug>) -> HashMap<i64, Vec<SprechgruppeAnzeige>> {
    let mut map: HashMap<i64, Vec<SprechgruppeAnzeige>> = HashMap::new();
    for z in zeilen {
        map.entry(z.bezug_id)
            .or_default()
            .push(z.sprechgruppe.anzeige());
    }
    map
}

/// Deaktiviert eine Katalog-Sprechgruppe (Soft-Delete `aktiv = 0`).
/// Nur für Katalog-Einträge (`einsatz_id IS NULL`); rows_affected == 0 → `NotFound`.
pub async fn deaktiviere(pool: &SqlitePool, org_id: i64, id: i64) -> Result<(), AppError> {
    let resultat = sqlx::query(
        "UPDATE sprechgruppe SET aktiv = 0 WHERE id = ? AND org_id = ? AND einsatz_id IS NULL",
    )
    .bind(id)
    .bind(org_id)
    .execute(pool)
    .await?;

    if resultat.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::SqlitePool;
    async fn org(pool: &SqlitePool, id: i64) {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (?, 'Orga')")
            .bind(id)
            .execute(pool)
            .await
            .unwrap();
    }
    fn daten<'a>(bez: &'a str, ba: &'a str) -> KatalogDaten<'a> {
        KatalogDaten {
            bezeichnung: bez,
            betriebsart: ba,
            hinweis: None,
            netz: None,
            sicherheit: None,
            sortier: 0,
        }
    }

    async fn setup_einsatz_abschnitt(pool: &SqlitePool) -> (i64, i64) {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1,'Orga')")
            .execute(pool)
            .await
            .unwrap();
        let e: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1,'Lage') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let a: i64 = sqlx::query_scalar(
            "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
        )
        .bind(e)
        .fetch_one(pool)
        .await
        .unwrap();
        (e, a)
    }
    #[tokio::test]
    async fn setze_und_lade_abschnitt_sprechgruppen() {
        let pool = crate::db::test_pool().await;
        let (e, a) = setup_einsatz_abschnitt(&pool).await;
        let kat = anlegen_katalog(
            &pool,
            1,
            KatalogDaten {
                bezeichnung: "412_F_DRK",
                betriebsart: "TMO",
                hinweis: None,
                netz: None,
                sicherheit: None,
                sortier: 0,
            },
        )
        .await
        .unwrap();
        let lokal = anlegen_einsatz_lokal(&pool, 1, e, "Sonder 1", "DMO", Zusatz::default())
            .await
            .unwrap()
            .0;
        setze_abschnitt_sprechgruppen(&pool, 1, e, a, &[kat.id, lokal.id])
            .await
            .unwrap();
        assert_eq!(
            lade_abschnitt_sprechgruppen(&pool, a).await.unwrap().len(),
            2
        );
        // Ersetzen: nur noch eine.
        setze_abschnitt_sprechgruppen(&pool, 1, e, a, &[kat.id])
            .await
            .unwrap();
        let nach = lade_abschnitt_sprechgruppen(&pool, a).await.unwrap();
        assert_eq!(nach.len(), 1);
        assert_eq!(nach[0].id, kat.id);
    }
    #[tokio::test]
    async fn fremde_oder_anderer_einsatz_sprechgruppe_ist_unprocessable() {
        let pool = crate::db::test_pool().await;
        let (e, a) = setup_einsatz_abschnitt(&pool).await;
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (2,'Fremd')")
            .execute(&pool)
            .await
            .unwrap();
        let fremd = anlegen_katalog(
            &pool,
            2,
            KatalogDaten {
                bezeichnung: "X",
                betriebsart: "TMO",
                hinweis: None,
                netz: None,
                sicherheit: None,
                sortier: 0,
            },
        )
        .await
        .unwrap();
        let anderer_einsatz: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1,'Andere') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let lokal_woanders = anlegen_einsatz_lokal(
            &pool,
            1,
            anderer_einsatz,
            "Sonder 9",
            "DMO",
            Zusatz::default(),
        )
        .await
        .unwrap();
        assert!(matches!(
            setze_abschnitt_sprechgruppen(&pool, 1, e, a, &[fremd.id])
                .await
                .unwrap_err(),
            AppError::UnprocessableEntity(_)
        ));
        assert!(matches!(
            setze_abschnitt_sprechgruppen(&pool, 1, e, a, &[lokal_woanders.0.id])
                .await
                .unwrap_err(),
            AppError::UnprocessableEntity(_)
        ));
    }
    #[tokio::test]
    async fn setze_abschnitt_sprechgruppen_duplikat_in_ids_ignoriert() {
        let pool = crate::db::test_pool().await;
        let (e, a) = setup_einsatz_abschnitt(&pool).await;
        let kat = anlegen_katalog(
            &pool,
            1,
            KatalogDaten {
                bezeichnung: "412_F_DRK",
                betriebsart: "TMO",
                hinweis: None,
                netz: None,
                sicherheit: None,
                sortier: 0,
            },
        )
        .await
        .unwrap();
        // Gleiche ID zweimal — darf keinen PK-Fehler auslösen.
        setze_abschnitt_sprechgruppen(&pool, 1, e, a, &[kat.id, kat.id])
            .await
            .unwrap();
        let nach = lade_abschnitt_sprechgruppen(&pool, a).await.unwrap();
        assert_eq!(nach.len(), 1, "Duplikat-ID darf nur einen Eintrag erzeugen");
    }
    #[tokio::test]
    async fn setze_und_lade_einheit_sprechgruppen() {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1,'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        let e: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1,'Lage') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let einheit_id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Zug') RETURNING id",
        )
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
        let kat = anlegen_katalog(
            &pool,
            1,
            KatalogDaten {
                bezeichnung: "412_F_DRK",
                betriebsart: "TMO",
                hinweis: None,
                netz: None,
                sicherheit: None,
                sortier: 0,
            },
        )
        .await
        .unwrap();
        setze_einheit_sprechgruppen(&pool, 1, e, einheit_id, &[kat.id])
            .await
            .unwrap();
        assert_eq!(
            lade_einheit_sprechgruppen(&pool, einheit_id)
                .await
                .unwrap()
                .len(),
            1
        );
        // Ersetzen: leer.
        setze_einheit_sprechgruppen(&pool, 1, e, einheit_id, &[])
            .await
            .unwrap();
        assert_eq!(
            lade_einheit_sprechgruppen(&pool, einheit_id)
                .await
                .unwrap()
                .len(),
            0
        );
    }
    /// Die Sammelabfragen liefern je Einheit/Abschnitt exakt das, was die Einzelabfragen liefern,
    /// inklusive Sortierung.
    #[tokio::test]
    async fn sammelabfragen_sind_deckungsgleich_mit_den_einzelabfragen() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let e: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1,'Lage') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();

        // Alle drei Sortierschlüssel diskriminierend belegt.
        let mut katalog = Vec::new();
        for (bez, art, sortier) in [
            ("410_F_DRK", "TMO", 5),
            ("112_D_LEIT", "DMO", 9),
            ("999_T_ZUG", "TMO", 1),
            ("111_D_ALPHA", "DMO", 9),
        ] {
            katalog.push(
                anlegen_katalog(
                    &pool,
                    1,
                    KatalogDaten {
                        bezeichnung: bez,
                        betriebsart: art,
                        hinweis: None,
                        netz: None,
                        sicherheit: None,
                        sortier,
                    },
                )
                .await
                .unwrap()
                .id,
            );
        }

        let mut einheiten = Vec::new();
        for name in ["Zug 1", "Zug 2", "Ohne"] {
            einheiten.push(
                sqlx::query_scalar::<_, i64>(
                    "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, ?) RETURNING id",
                )
                .bind(e)
                .bind(name)
                .fetch_one(&pool)
                .await
                .unwrap(),
            );
        }
        let mut abschnitte = Vec::new();
        for name in ["Nord", "Süd", "Ohne"] {
            abschnitte.push(
                sqlx::query_scalar::<_, i64>(
                    "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, ?) RETURNING id",
                )
                .bind(e)
                .bind(name)
                .fetch_one(&pool)
                .await
                .unwrap(),
            );
        }
        // Zuweisung bewusst in „falscher" Reihenfolge; je eine Einheit/ein Abschnitt leer.
        setze_einheit_sprechgruppen(&pool, 1, e, einheiten[0], &katalog)
            .await
            .unwrap();
        setze_einheit_sprechgruppen(&pool, 1, e, einheiten[1], &[katalog[0], katalog[3]])
            .await
            .unwrap();
        setze_abschnitt_sprechgruppen(&pool, 1, e, abschnitte[0], &katalog)
            .await
            .unwrap();
        setze_abschnitt_sprechgruppen(&pool, 1, e, abschnitte[1], &[katalog[2]])
            .await
            .unwrap();

        let einheit_map = lade_einheit_sprechgruppen_map(&pool, e).await.unwrap();
        for einheit in &einheiten {
            let einzeln: Vec<_> = lade_einheit_sprechgruppen(&pool, *einheit)
                .await
                .unwrap()
                .into_iter()
                .map(|s| s.anzeige())
                .collect();
            assert_eq!(
                einheit_map.get(einheit).cloned().unwrap_or_default(),
                einzeln,
                "Einheit-Sammelabfrage weicht bei {einheit} ab"
            );
        }
        let abschnitt_map = lade_abschnitt_sprechgruppen_map(&pool, e).await.unwrap();
        for abschnitt in &abschnitte {
            let einzeln: Vec<_> = lade_abschnitt_sprechgruppen(&pool, *abschnitt)
                .await
                .unwrap()
                .into_iter()
                .map(|s| s.anzeige())
                .collect();
            assert_eq!(
                abschnitt_map.get(abschnitt).cloned().unwrap_or_default(),
                einzeln,
                "Abschnitt-Sammelabfrage weicht bei {abschnitt} ab"
            );
        }

        // Der Vergleich braucht Inhalt, und die erwartete Sortierung steht explizit da.
        assert_eq!(
            einheit_map[&einheiten[0]]
                .iter()
                .map(|s| s.bezeichnung.as_str())
                .collect::<Vec<_>>(),
            vec!["111_D_ALPHA", "112_D_LEIT", "999_T_ZUG", "410_F_DRK"],
            "DMO vor TMO; dann sortier; bei Gleichstand die Bezeichnung"
        );
        assert!(!einheit_map.contains_key(&einheiten[2]));
        assert!(!abschnitt_map.contains_key(&abschnitte[2]));
    }

    #[tokio::test]
    async fn anlegen_listen_und_laden() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let sg = anlegen_katalog(&pool, 1, daten("412_F_DRK", "TMO"))
            .await
            .unwrap();
        assert_eq!(sg.einsatz_id, None);
        assert_eq!(liste_katalog(&pool, 1, true).await.unwrap().len(), 1);
        assert_eq!(
            laden(&pool, 1, sg.id).await.unwrap().bezeichnung,
            "412_F_DRK"
        );
    }
    #[tokio::test]
    async fn dublette_im_katalog_ist_conflict() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        anlegen_katalog(&pool, 1, daten("412_F_DRK", "TMO"))
            .await
            .unwrap();
        assert!(matches!(
            anlegen_katalog(&pool, 1, daten("412_F_DRK", "TMO"))
                .await
                .unwrap_err(),
            AppError::Conflict(_)
        ));
        // gleiche Bezeichnung, andere Betriebsart → erlaubt
        assert!(anlegen_katalog(&pool, 1, daten("412_F_DRK", "DMO"))
            .await
            .is_ok());
    }
    #[tokio::test]
    async fn katalog_je_org_isoliert() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        org(&pool, 2).await;
        let sg = anlegen_katalog(&pool, 1, daten("412_F_DRK", "TMO"))
            .await
            .unwrap();
        assert!(matches!(
            laden(&pool, 2, sg.id).await.unwrap_err(),
            AppError::NotFound
        ));
        assert!(liste_katalog(&pool, 2, true).await.unwrap().is_empty());
    }
    #[tokio::test]
    async fn deaktivieren_versteckt_aus_nur_aktive() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let sg = anlegen_katalog(&pool, 1, daten("412_F_DRK", "TMO"))
            .await
            .unwrap();
        deaktiviere(&pool, 1, sg.id).await.unwrap();
        assert!(liste_katalog(&pool, 1, true).await.unwrap().is_empty());
        assert_eq!(liste_katalog(&pool, 1, false).await.unwrap().len(), 1);
        // Nach Deaktivierung ist die gleiche Bezeichnung neu anlegbar (Partial-Index nur aktiv).
        assert!(anlegen_katalog(&pool, 1, daten("412_F_DRK", "TMO"))
            .await
            .is_ok());
    }
    /// Gesendete Felder landen in ihren Spalten, und `laden` sieht sie.
    #[tokio::test]
    async fn patche_katalog_ersetzt_gesendete_felder() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let sg = anlegen_katalog(&pool, 1, daten("412_F_DRK", "TMO"))
            .await
            .unwrap();
        let g = patche_katalog(
            &pool,
            1,
            sg.id,
            KatalogPatch {
                bezeichnung: Some("490_F_DRK"),
                betriebsart: Some("TMO"),
                hinweis: Some(Some("Marschkanal")),
                netz: None,
                sicherheit: None,
                sortier: Some(5),
            },
        )
        .await
        .unwrap();
        assert_eq!(g.bezeichnung, "490_F_DRK");
        assert_eq!(g.hinweis.as_deref(), Some("Marschkanal"));
        assert_eq!(g.sortier, 5);
        // laden reflektiert die neuen Werte.
        let geladen = laden(&pool, 1, sg.id).await.unwrap();
        assert_eq!(geladen.bezeichnung, "490_F_DRK");
        assert_eq!(geladen.hinweis.as_deref(), Some("Marschkanal"));
        assert_eq!(geladen.sortier, 5);
    }

    /// Bind-Reihenfolge: alle vier Spalten distinkt setzen und einzeln prüfen.
    #[tokio::test]
    async fn patche_katalog_setzt_jede_spalte_an_ihren_platz() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let sg = anlegen_katalog(&pool, 1, daten("412_F_DRK", "TMO"))
            .await
            .unwrap();
        let g = patche_katalog(
            &pool,
            1,
            sg.id,
            KatalogPatch {
                bezeichnung: Some("490_F_DRK"),
                betriebsart: Some("DMO"),
                hinweis: Some(Some("Marschkanal")),
                netz: None,
                sicherheit: None,
                sortier: Some(7),
            },
        )
        .await
        .unwrap();
        assert_eq!(g.bezeichnung, "490_F_DRK");
        assert_eq!(g.betriebsart.as_str(), "DMO");
        assert_eq!(g.hinweis.as_deref(), Some("Marschkanal"));
        assert_eq!(g.sortier, 7);
    }

    /// Ein Patch fasst NUR die gesendeten Spalten an.
    #[tokio::test]
    async fn patche_katalog_laesst_nicht_gesendete_spalten_stehen() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let sg = anlegen_katalog(
            &pool,
            1,
            KatalogDaten {
                bezeichnung: "412_F_DRK",
                betriebsart: "TMO",
                hinweis: Some("Marschkanal"),
                netz: None,
                sicherheit: None,
                sortier: 5,
            },
        )
        .await
        .unwrap();
        let g = patche_katalog(
            &pool,
            1,
            sg.id,
            KatalogPatch {
                bezeichnung: Some("490_F_DRK"),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(g.bezeichnung, "490_F_DRK");
        assert_eq!(g.betriebsart.as_str(), "TMO", "unberührt");
        assert_eq!(g.hinweis.as_deref(), Some("Marschkanal"), "unberührt");
        assert_eq!(g.sortier, 5, "unberührt");

        // Leerer Patch → alles bleibt, insbesondere kein NotFound.
        let unveraendert = patche_katalog(&pool, 1, sg.id, KatalogPatch::default())
            .await
            .unwrap();
        assert_eq!(unveraendert.bezeichnung, "490_F_DRK");
        assert_eq!(unveraendert.sortier, 5);
    }

    /// `Some(None)` ist der Leerwunsch und von „absent“ unterscheidbar.
    #[tokio::test]
    async fn patche_katalog_hinweis_none_loescht_die_spalte() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let sg = anlegen_katalog(
            &pool,
            1,
            KatalogDaten {
                bezeichnung: "412_F_DRK",
                betriebsart: "TMO",
                hinweis: Some("Marschkanal"),
                netz: None,
                sicherheit: None,
                sortier: 5,
            },
        )
        .await
        .unwrap();
        let g = patche_katalog(
            &pool,
            1,
            sg.id,
            KatalogPatch {
                hinweis: Some(None),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(g.hinweis, None);
        assert_eq!(g.bezeichnung, "412_F_DRK", "Nachbarfeld unberührt");
        assert_eq!(g.sortier, 5, "Nachbarfeld unberührt");
    }

    /// Netz und Sicherheit (LFH-1030): angelegt, einzeln gepatcht, absent bleibt, `Some(None)`
    /// leert; jede Angabe landet in ihrer eigenen Spalte.
    #[tokio::test]
    async fn patche_katalog_netz_und_sicherheit() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let sg = anlegen_katalog(
            &pool,
            1,
            KatalogDaten {
                bezeichnung: "314_F",
                betriebsart: "DMO",
                hinweis: Some("Gesundheit"),
                netz: Some("Gateway"),
                sicherheit: Some("E2E"),
                sortier: 0,
            },
        )
        .await
        .unwrap();
        assert_eq!(sg.netz.as_deref(), Some("Gateway"));
        assert_eq!(sg.sicherheit.as_deref(), Some("E2E"));

        let g = patche_katalog(
            &pool,
            1,
            sg.id,
            KatalogPatch {
                netz: Some(Some("Repeater")),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(g.netz.as_deref(), Some("Repeater"));
        assert_eq!(g.sicherheit.as_deref(), Some("E2E"), "absent bleibt");
        assert_eq!(g.hinweis.as_deref(), Some("Gesundheit"), "absent bleibt");

        let g = patche_katalog(
            &pool,
            1,
            sg.id,
            KatalogPatch {
                sicherheit: Some(None),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(g.sicherheit, None);
        assert_eq!(g.netz.as_deref(), Some("Repeater"), "Nachbarfeld unberührt");
    }

    /// Die Conflict-Zusage des Unique-Index gilt auch am Teil-Patch.
    #[tokio::test]
    async fn patche_katalog_auf_geschwister_ist_conflict() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        anlegen_katalog(&pool, 1, daten("412_F_DRK", "TMO"))
            .await
            .unwrap();
        let zweite = anlegen_katalog(&pool, 1, daten("490_F_DRK", "TMO"))
            .await
            .unwrap();
        // Umbenennen auf die Bezeichnung des Geschwisters (gleiche Betriebsart) → Conflict.
        assert!(matches!(
            patche_katalog(
                &pool,
                1,
                zweite.id,
                KatalogPatch {
                    bezeichnung: Some("412_F_DRK"),
                    ..Default::default()
                }
            )
            .await
            .unwrap_err(),
            AppError::Conflict(_)
        ));
    }

    /// Mandantengrenze.
    #[tokio::test]
    async fn patche_katalog_fremde_org_ist_notfound() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        org(&pool, 2).await;
        let sg = anlegen_katalog(&pool, 1, daten("412_F_DRK", "TMO"))
            .await
            .unwrap();
        assert!(matches!(
            patche_katalog(
                &pool,
                2,
                sg.id,
                KatalogPatch {
                    bezeichnung: Some("490_F_DRK"),
                    ..Default::default()
                }
            )
            .await
            .unwrap_err(),
            AppError::NotFound
        ));
    }

    /// Der `einsatz_id IS NULL`-Guard trennt Katalog von einsatz-lokalen Zeilen.
    #[tokio::test]
    async fn patche_katalog_trifft_einsatz_lokale_zeile_nicht() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let einsatz_id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let lokal_id: i64 = sqlx::query_scalar(
            "INSERT INTO sprechgruppe (org_id, einsatz_id, bezeichnung, betriebsart) \
             VALUES (1, ?, 'lokal', 'TMO') RETURNING id",
        )
        .bind(einsatz_id)
        .fetch_one(&pool)
        .await
        .unwrap();
        // Der einsatz_id IS NULL-Guard darf einsatz-lokale Zeilen nicht treffen → NotFound.
        assert!(matches!(
            patche_katalog(
                &pool,
                1,
                lokal_id,
                KatalogPatch {
                    bezeichnung: Some("umbenannt"),
                    ..Default::default()
                }
            )
            .await
            .unwrap_err(),
            AppError::NotFound
        ));
    }
    /// LLH-1645: Die Liste der nutzenden Einsätze ist dieselbe wie im Trigger
    /// `sprechgruppe_spiegelkatalog_u`; dessen Vollständigkeit prüft
    /// `instanz::spiegel::katalog::tests::der_log_trigger_kennt_jeden_verweis_auf_sprechgruppen`.
    #[tokio::test]
    async fn nutzende_einsaetze_wie_im_log_trigger() {
        let pool = crate::db::test_pool().await;
        let sql: String = sqlx::query_scalar(
            "SELECT sql FROM sqlite_master WHERE type = 'trigger' \
             AND name = 'sprechgruppe_spiegelkatalog_u'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let flach = |t: &str| t.split_whitespace().collect::<Vec<_>>().join(" ");
        assert!(
            flach(&sql).contains(&flach(&nutzende_einsaetze("NEW.id"))),
            "nutzende_einsaetze weicht vom Trigger ab"
        );
    }

    #[tokio::test]
    async fn einsatz_lokal_anlegen_ist_idempotent() {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1,'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        let e: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1,'Lage') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let a = anlegen_einsatz_lokal(&pool, 1, e, "Sonder 1", "DMO", Zusatz::default())
            .await
            .unwrap()
            .0;
        let b = anlegen_einsatz_lokal(&pool, 1, e, "Sonder 1", "DMO", Zusatz::default())
            .await
            .unwrap()
            .0;
        assert_eq!(a.id, b.id, "kein Duplikat, gleicher Eintrag");
        assert_eq!(a.einsatz_id, Some(e));
    }
    #[tokio::test]
    async fn liste_fuer_einsatz_vereint_katalog_und_lokal() {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1,'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        let e: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1,'Lage') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let kat = anlegen_katalog(
            &pool,
            1,
            KatalogDaten {
                bezeichnung: "412_F_DRK",
                betriebsart: "TMO",
                hinweis: None,
                netz: None,
                sicherheit: None,
                sortier: 0,
            },
        )
        .await
        .unwrap();
        deaktiviere(
            &pool,
            1,
            anlegen_katalog(
                &pool,
                1,
                KatalogDaten {
                    bezeichnung: "alt",
                    betriebsart: "TMO",
                    hinweis: None,
                    netz: None,
                    sicherheit: None,
                    sortier: 0,
                },
            )
            .await
            .unwrap()
            .id,
        )
        .await
        .unwrap();
        let lokal = anlegen_einsatz_lokal(&pool, 1, e, "Sonder 1", "DMO", Zusatz::default())
            .await
            .unwrap()
            .0;
        let ids: Vec<i64> = liste_fuer_einsatz(&pool, 1, e)
            .await
            .unwrap()
            .into_iter()
            .map(|s| s.id)
            .collect();
        assert!(ids.contains(&kat.id) && ids.contains(&lokal.id));
        assert_eq!(ids.len(), 2, "inaktiver Katalogeintrag nicht enthalten");
    }

    /// LFH-893 (Review S2): Der PATCH mit der ganzen Menge liest erst und schreibt dann. Unter
    /// einem aufgeschobenen `BEGIN` scheitert das neben gleichzeitigen Einzel-Zuordnungen am
    /// Sperr-Upgrade (SQLITE_BUSY, 503) — unter `write_retry!` (BEGIN IMMEDIATE) gelingt jeder
    /// Aufruf. Braucht das Datei/WAL-Harness.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn ganze_menge_neben_einzel_zuordnungen_scheitert_nicht_an_der_sperre() {
        let (_dir, pool) = crate::db::test_pool_datei().await;
        let (e, a) = setup_einsatz_abschnitt(&pool).await;
        let einheit: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Zug') RETURNING id",
        )
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
        let mut katalog = Vec::new();
        for i in 0..6 {
            let name = format!("TMO {i}");
            katalog.push(
                anlegen_katalog(&pool, 1, daten(&name, "TMO"))
                    .await
                    .unwrap()
                    .id,
            );
        }
        let mut handles = Vec::new();
        for runde in 0..24usize {
            let pool = pool.clone();
            let katalog = katalog.clone();
            handles.push(tokio::spawn(async move {
                let sg = katalog[runde % katalog.len()];
                match runde % 4 {
                    0 => setze_abschnitt_sprechgruppen(&pool, 1, e, a, &katalog[..3]).await,
                    1 => setze_einheit_sprechgruppen(&pool, 1, e, einheit, &katalog[2..]).await,
                    2 => einzeln_zuordnen(&pool, 1, e, Zuordnungsziel::Abschnitt(a), sg)
                        .await
                        .map(|_| ()),
                    _ => einzeln_zuordnen(&pool, 1, e, Zuordnungsziel::Einheit(einheit), sg)
                        .await
                        .map(|_| ()),
                }
            }));
        }
        for h in handles {
            h.await
                .unwrap()
                .expect("kein Aufruf scheitert an der Sperre");
        }
    }

    /// LLH-1650: Stellt das Rennen nach. Eine zweite Anfrage legt die Einsatz-Sprechgruppe
    /// „Sonder 1" (DMO) an und hält ihre Schreibtransaktion offen, während `zuordnen` eine
    /// deaktivierte, ungenutzte Katalog-Sprechgruppe gleichen Namens zuordnet (deren lokales
    /// Anlegen sperrt sie nicht). Vorab auf eigener Verbindung sähe die Zuordnung die neue Zeile
    /// noch nicht; erst in ihrer Transaktion, nach dem Commit der zweiten, sieht sie sie.
    async fn rennen_neben_lokalem_anlegen<F, Fut>(
        pool: &SqlitePool,
        e: i64,
        zuordnen: F,
    ) -> Result<(), AppError>
    where
        F: FnOnce(i64) -> Fut,
        Fut: std::future::Future<Output = Result<(), AppError>> + Send + 'static,
    {
        let kat = anlegen_katalog(pool, 1, daten("Sonder 1", "DMO"))
            .await
            .unwrap();
        sqlx::query("UPDATE sprechgruppe SET aktiv = 0 WHERE id = ?")
            .bind(kat.id)
            .execute(pool)
            .await
            .unwrap();
        let mut anlegen = pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
        sqlx::query(
            "INSERT INTO sprechgruppe (org_id, einsatz_id, bezeichnung, betriebsart) \
             VALUES (1, ?, 'Sonder 1', 'DMO')",
        )
        .bind(e)
        .execute(&mut *anlegen)
        .await
        .unwrap();
        let zuordnung = tokio::spawn(zuordnen(kat.id));
        // Die Zuordnung läuft bis an die Schreibsperre; ist sie langsamer, prüft sie nach dem
        // Commit und lehnt ebenso ab (der Test kann so nur zu Unrecht grün, nie zu Unrecht rot sein).
        tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        anlegen.commit().await.unwrap();
        zuordnung.await.unwrap()
    }

    fn ist_paar_konflikt(r: &Result<(), AppError>) -> bool {
        matches!(r, Err(AppError::Conflict(m)) if m.contains("schon als Einsatz-Sprechgruppe"))
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn einzelzuordnung_neben_gleichzeitigem_lokalen_anlegen_stiftet_kein_paar() {
        let (_dir, pool) = crate::db::test_pool_datei().await;
        let (e, a) = setup_einsatz_abschnitt(&pool).await;
        let p = pool.clone();
        let r = rennen_neben_lokalem_anlegen(&pool, e, move |sg| async move {
            einzeln_zuordnen(&p, 1, e, Zuordnungsziel::Abschnitt(a), sg)
                .await
                .map(|_| ())
        })
        .await;
        assert!(ist_paar_konflikt(&r), "{r:?}");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn mengenzuordnung_neben_gleichzeitigem_lokalen_anlegen_stiftet_kein_paar() {
        let (_dir, pool) = crate::db::test_pool_datei().await;
        let (e, _) = setup_einsatz_abschnitt(&pool).await;
        let einheit: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Zug') RETURNING id",
        )
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
        let p = pool.clone();
        let r = rennen_neben_lokalem_anlegen(&pool, e, move |sg| async move {
            setze_einheit_sprechgruppen(&p, 1, e, einheit, &[sg]).await
        })
        .await;
        assert!(ist_paar_konflikt(&r), "{r:?}");
    }

    async fn benutzer(pool: &SqlitePool) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Funk', 'funk', 'x') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn kanal_der_externen_stelle_neben_gleichzeitigem_lokalen_anlegen_stiftet_kein_paar() {
        let (_dir, pool) = crate::db::test_pool_datei().await;
        let (e, _) = setup_einsatz_abschnitt(&pool).await;
        let b = benutzer(&pool).await;
        let stelle: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_kommunikation_stelle \
                (einsatz_id, stellenart, bezeichnung, geaendert_von_id) \
             VALUES (?, 'leitstelle', 'ILS', ?) RETURNING id",
        )
        .bind(e)
        .bind(b)
        .fetch_one(&pool)
        .await
        .unwrap();
        let p = pool.clone();
        let r = rennen_neben_lokalem_anlegen(&pool, e, move |sg| async move {
            crate::fernmeldewesen::kommunikation::kanal_setzen(
                &p,
                1,
                e,
                stelle,
                sg,
                crate::fernmeldewesen::fernmeldeskizze::Verbindungsstatus::Geplant,
            )
            .await
            .map(|_| ())
        })
        .await;
        assert!(ist_paar_konflikt(&r), "{r:?}");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn kanal_der_skizzenkomponente_neben_gleichzeitigem_lokalen_anlegen_stiftet_kein_paar() {
        let (_dir, pool) = crate::db::test_pool_datei().await;
        let (e, _) = setup_einsatz_abschnitt(&pool).await;
        let b = benutzer(&pool).await;
        let komponente: i64 = sqlx::query_scalar(
            "INSERT INTO fernmeldeskizze_komponente (einsatz_id, art, geaendert_von_id) \
             VALUES (?, 'repeater', ?) RETURNING id",
        )
        .bind(e)
        .bind(b)
        .fetch_one(&pool)
        .await
        .unwrap();
        let p = pool.clone();
        let r = rennen_neben_lokalem_anlegen(&pool, e, move |sg| async move {
            crate::fernmeldewesen::fernmeldeskizze::komponente_kanal_setzen(
                &p, 1, e, komponente, sg,
            )
            .await
            .map(|_| ())
        })
        .await;
        assert!(ist_paar_konflikt(&r), "{r:?}");
    }
}
