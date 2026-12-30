//! Teil von `einheit::repo` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fuehrung` und gibt diesen Teil unter demselben Pfad weiter.

use super::mitglied_repo;
use crate::error::AppError;
use crate::staerke::Staerke;
use sqlx::{SqliteConnection, SqlitePool};
use std::collections::{HashMap, HashSet};

/// Jeder Schreibweg an einer Einheit fragt zuerst hier (LLH-1079, design.md D6): `NotFound`,
/// wenn sie nicht zum Einsatz gehört, `Conflict` (Lebenszyklus), wenn sie aufgelöst ist. Eine
/// aufgelöste Einheit wird nicht wieder aktiv (design.md D5).
pub async fn require_aktiv_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
) -> Result<(), AppError> {
    let aufgeloest: Option<Option<String>> = sqlx::query_scalar(
        "SELECT aufgeloest_at FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
    )
    .bind(id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    match aufgeloest.ok_or(AppError::NotFound)? {
        None => Ok(()),
        Some(_) => Err(aufgeloest_conflict()),
    }
}

/// Der 409 an einer aufgelösten Einheit (Lebenszyklus, `src/AGENTS.md`).
pub fn aufgeloest_conflict() -> AppError {
    AppError::Conflict("Die Einheit ist aufgelöst".into())
}

/// Editierbare Felder einer Einheit. Der Führer wird über `setze_fuehrer` gesetzt, weil er
/// Mitgliedschaft voraussetzt und eine eigene ETB-Aktion ist.
#[derive(Debug)]
pub struct EinheitDaten<'a> {
    pub name: &'a str,
    pub abschnitt_id: Option<i64>,
    pub ueber_einheit_id: Option<i64>,
    pub typ_id: Option<i64>,
    pub soll_fuehrer: Option<i64>,
    pub soll_unterfuehrer: Option<i64>,
    pub soll_mannschaft: Option<i64>,
    /// Eigenes Qualifikationssoll in gespeicherter Form (LLH-1553, `personal::quali_soll::form`);
    /// ohne erbt die Einheit das des Typs.
    pub quali_soll: Option<&'a str>,
    pub bemerkung: Option<&'a str>,
    /// Eigener Rufname der Einheit (Freitext, z. B. „Florian HM 12/44“).
    pub funkrufname: Option<&'a str>,
    pub sortier: i64,
    /// Taktisches Zeichen (Fachaufgabe, Organisation) schon beim Anlegen, etwa aus einer
    /// Einheiten-Vorlage (LLH-1049); später pflegt es `aktualisiere_position`.
    pub tz_fachaufgabe: Option<&'a str>,
    pub tz_organisation: Option<&'a str>,
}

/// Lädt [`StaerkenJeEinheit`] eines Einsatzes in zwei Abfragen, gleich wie viele Einheiten.
pub async fn load_staerken_je_einheit(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<StaerkenJeEinheit, AppError> {
    let kanten: Vec<(i64, Option<i64>)> = sqlx::query_as(
        "SELECT id, ueber_einheit_id FROM einsatz_einheit \
         WHERE einsatz_id = ? AND aufgeloest_at IS NULL",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut kinder: HashMap<i64, Vec<i64>> = HashMap::new();
    for (id, vater) in &kanten {
        if let Some(v) = vater {
            kinder.entry(*v).or_default().push(*id);
        }
    }
    Ok(StaerkenJeEinheit {
        eigene: mitglied_repo::ist_staerke_map(pool, einsatz_id).await?,
        kinder,
    })
}

/// Validiert typ (eigene Org), abschnitt und parent (selber Einsatz) beim Anlegen auf der
/// Verbindung des Aufrufers (so sieht die Prüfung auch Zeilen derselben offenen Transaktion).
/// Keine Zyklenprüfung: eine neue Einheit kann nicht eigener Vorfahr sein; beim Umhängen prüft
/// [`validiere_patch`].
pub async fn validiere(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    org_id: i64,
    daten: &EinheitDaten<'_>,
) -> Result<(), AppError> {
    if let Some(typ) = daten.typ_id {
        if !crate::einheit::typ_repo::ist_in_org(&mut *conn, org_id, typ).await? {
            return Err(AppError::Validation("Unbekannter Einheitstyp".into()));
        }
    }
    if let Some(abschnitt) = daten.abschnitt_id {
        check_abschnitt(&mut *conn, einsatz_id, abschnitt).await?;
    }
    if let Some(parent) = daten.ueber_einheit_id {
        check_gehoert_zum_einsatz(&mut *conn, einsatz_id, parent).await?;
    }
    crate::personal::quali_soll::pruefe_org(&mut *conn, org_id, daten.quali_soll).await?;
    Ok(())
}

/// Legt eine Einheit auf einer offenen Verbindung an, samt Prüfung von Typ, Abschnitt und
/// übergeordneter Einheit auf derselben Verbindung (Demo-Import in EINER Transaktion). Öffnet
/// und committet nichts. Liefert die `id`, weil die Anreicherung über den Pool liest.
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    org_id: i64,
    daten: &EinheitDaten<'_>,
    angelegt_von: i64,
) -> Result<i64, AppError> {
    validiere(&mut *conn, einsatz_id, org_id, daten).await?;
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO einsatz_einheit \
            (einsatz_id, abschnitt_id, ueber_einheit_id, typ_id, name, \
             soll_fuehrer, soll_unterfuehrer, soll_mannschaft, bemerkung, funkrufname, \
             sortier, angelegt_von, tz_fachaufgabe, tz_organisation, quali_soll) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(daten.abschnitt_id)
    .bind(daten.ueber_einheit_id)
    .bind(daten.typ_id)
    .bind(daten.name)
    .bind(daten.soll_fuehrer)
    .bind(daten.soll_unterfuehrer)
    .bind(daten.soll_mannschaft)
    .bind(daten.bemerkung)
    .bind(daten.funkrufname)
    .bind(daten.sortier)
    .bind(angelegt_von)
    .bind(daten.tz_fachaufgabe)
    .bind(daten.tz_organisation)
    .bind(daten.quali_soll)
    .fetch_one(&mut *conn)
    .await?;
    Ok(id)
}

/// Eigene Ist-Stärke je Einheit und die Unterstellungskanten EINES Einsatzes — die eine Quelle
/// der Stärken für `GET …/units` und die Empfängerliste der Verpflegung (LLH-1055,
/// design.md D3: eine Heimat je Zahl). Aufgelöste Einheiten tragen keine Kräfte und keine Kanten.
pub struct StaerkenJeEinheit {
    /// Eigene Ist-Stärke je Einheit; fehlender Eintrag = keine wertbaren Kräfte.
    eigene: HashMap<i64, Staerke>,
    /// Unmittelbar unterstellte Einheiten je Einheit (Kanten des ganzen Einsatzes).
    kinder: HashMap<i64, Vec<i64>>,
}

impl StaerkenJeEinheit {
    /// Kumulierte Ist-Stärke (eigene + alle unterstellten Einheiten), über [`kumuliere`].
    pub fn kumuliert(&self, wurzel_id: i64) -> Staerke {
        kumuliere(&self.eigene, &self.kinder, wurzel_id)
    }

    /// Eigene Ist-Stärke einer Einheit; ohne Kräfte `0/0/0`.
    pub fn eigene(&self, einheit_id: i64) -> Staerke {
        self.eigene
            .get(&einheit_id)
            .copied()
            .unwrap_or(Staerke::neu(0, 0, 0))
    }
}

/// `NotFound`, falls die Einheit nicht (mehr) zum Einsatz gehört, `Conflict`, falls sie
/// aufgelöst ist (wie [`require_aktiv_tx`], LLH-1079). Eine nackte Abfrage, weil `laden()` die
/// Anreicherung des ganzen Einsatzes zöge. Executor-generisch, damit [`anlegen_tx`] auf der
/// offenen Verbindung prüft.
pub async fn check_gehoert_zum_einsatz(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
    id: i64,
) -> Result<(), AppError> {
    let aufgeloest: Option<Option<String>> = sqlx::query_scalar(
        "SELECT aufgeloest_at FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
    )
    .bind(id)
    .bind(einsatz_id)
    .fetch_optional(executor)
    .await?;
    match aufgeloest.ok_or(AppError::NotFound)? {
        None => Ok(()),
        Some(_) => Err(aufgeloest_conflict()),
    }
}

/// `NotFound`, falls der Abschnitt nicht zum Einsatz gehört. Executor-generisch (s.
/// [`anlegen_tx`]).
pub async fn check_abschnitt(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
    abschnitt_id: i64,
) -> Result<(), AppError> {
    let t: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM einsatzabschnitt WHERE id = ? AND einsatz_id = ?")
            .bind(abschnitt_id)
            .bind(einsatz_id)
            .fetch_optional(executor)
            .await?;
    t.map(|_| ()).ok_or(AppError::NotFound)
}

/// Kumulierte Ist-Stärke einer Einheit: eigene plus alle unterstellten, rein im Speicher.
/// `eigene` sind die eigenen Ist-Stärken (fehlender Eintrag = keine wertbaren Kräfte), `kinder`
/// die unmittelbar unterstellten Einheiten je Einheit.
///
/// Iterativ mit Visited-Set statt `WITH RECURSIVE`, damit korrupte Zyklen terminieren. Die
/// Regel steht im gemeinsamen Fixture `tests/fixtures/verdichtung/regeln.json` (LFH-550): der
/// Client summiert Abschnitte und Bereitstellungsräume über genau diese Werte.
pub fn kumuliere(
    eigene: &HashMap<i64, Staerke>,
    kinder: &HashMap<i64, Vec<i64>>,
    wurzel_id: i64,
) -> Staerke {
    let mut summe = Staerke::neu(0, 0, 0);
    let mut stack = vec![wurzel_id];
    let mut besucht: HashSet<i64> = HashSet::new();
    while let Some(id) = stack.pop() {
        if !besucht.insert(id) {
            continue;
        }
        if let Some(s) = eigene.get(&id) {
            summe = Staerke::neu(
                summe.fuehrer.saturating_add(s.fuehrer),
                summe.unterfuehrer.saturating_add(s.unterfuehrer),
                summe.mannschaft.saturating_add(s.mannschaft),
            );
        }
        if let Some(cs) = kinder.get(&id) {
            stack.extend(cs.iter().copied());
        }
    }
    summe
}
