use super::{ErinnerungAnzeige, STATUS_ERLEDIGT, STATUS_OFFEN, STATUS_QUITTIERT};
use crate::error::AppError;
use crate::kommunikation::{repo as krepo, OBJEKT_ERINNERUNG, VOLLZUG_OFFEN, VOLLZUG_VOLLZOGEN};
use sqlx::{SqliteConnection, SqlitePool};

/// Eingabedaten für eine neue (manuelle) Erinnerung — bereits vom Handler validiert.
#[derive(Debug)]
pub struct ErinnerungDaten<'a> {
    pub titel: &'a str,
    pub beschreibung: Option<&'a str>,
    /// 'YYYY-MM-DD HH:MM:SS' (UTC).
    pub faellig_at: &'a str,
    pub intervall_minuten: Option<i64>,
    pub empfaenger_funktion: Option<&'a str>,
    /// Katalogcode (LFH-549); der Handler hat Code und Text per `fuehrung::pruefe_funktion`
    /// geprüft.
    pub empfaenger_funktion_code: Option<&'a str>,
    /// Generischer Sachbezug (z. B. 'etb' + ETB-Eintrag-ID); beide oder keiner, vom Handler
    /// validiert. Kein FK, nur per Code geführt.
    pub bezug_typ: Option<&'a str>,
    pub bezug_id: Option<i64>,
}

/// Fällig: der Fälligkeitszeitpunkt ist erreicht. Trägt EIN `?` für `jetzt`. EINMAL definiert
/// für [`ANZEIGE_SELECT`] und den Modulzähler [`faellige_offene`] (LFH-935).
macro_rules! ist_faellig_sql {
    () => {
        "(e.faellig_at <= ?)"
    };
}

/// SELECT-Projektion inkl. abgeleitetem `ist_faellig` und der laufenden Nummer des Bezugs
/// (LFH-1146; Bezugstypen mit Nummer wie in der Allowlist von `routes::erinnerung`). `jetzt`
/// wird als erster positionaler `?` gebunden (steht vor der WHERE-Klausel), danach die
/// WHERE-Parameter.
const ANZEIGE_SELECT: &str = concat!(
    "SELECT e.id, e.einsatz_id, e.titel, e.beschreibung, e.faellig_at, e.intervall_minuten, \
            e.empfaenger_funktion, e.empfaenger_funktion_code, e.bezug_typ, e.bezug_id, e.quelle, e.status, e.erledigt_at, \
            e.erstellt_von_id, e.erstellt_at, ",
    ist_faellig_sql!(),
    " AS ist_faellig, \
            CASE e.bezug_typ \
              WHEN 'meldung' THEN (SELECT lfd_nr FROM meldung WHERE id = e.bezug_id) \
              WHEN 'auftrag' THEN (SELECT lfd_nr FROM auftrag WHERE id = e.bezug_id) \
              WHEN 'auftrag_erledigung' THEN (SELECT lfd_nr FROM auftrag WHERE id = e.bezug_id) \
              WHEN 'etb' THEN (SELECT lfd_nr FROM etb_eintrag WHERE id = e.bezug_id) \
            END AS bezug_lfd_nr, \
            ks.quittiert_at AS quittiert_at, ks.quittiert_von_id AS quittiert_von_id, \
            COALESCE(ks.vollzug_status, 'offen') AS vollzug_status, \
            ks.vollzogen_at AS vollzogen_at, ks.vollzogen_von_id AS vollzogen_von_id \
     FROM erinnerung e \
     LEFT JOIN kommunikation_status ks \
            ON ks.objekt_typ = 'erinnerung' AND ks.objekt_id = e.id"
);

/// Modulzähler der Erinnerungen (LFH-935): offen und fällig, per `COUNT(*)` über
/// `idx_erinnerung_einsatz_status`. Dasselbe Fälligkeits-Fragment wie [`ANZEIGE_SELECT`].
/// Automatische Fristen mit einem Bezugstyp aus `am_bezug` zählen nicht, solange ihr Bezug offen
/// ist: Sie stehen am Bezug (LLH-1908, `src/AGENTS.md`, „Automatische Fristen stehen am Bezug“;
/// die Menge bildet [`super::am_bezug_getragen`]). Bind-Reihenfolge: `einsatz_id`, Status,
/// `jetzt`, Quelle, dann die Typen aus `am_bezug`.
pub async fn faellige_offene(
    pool: &SqlitePool,
    einsatz_id: i64,
    jetzt: &str,
    am_bezug: &[&super::AmBezug],
) -> Result<i64, AppError> {
    let mut sql = String::from(concat!(
        "SELECT COUNT(*) FROM erinnerung e WHERE e.einsatz_id = ? AND e.status = ? AND ",
        ist_faellig_sql!()
    ));
    if !am_bezug.is_empty() {
        let je_typ: Vec<String> = am_bezug
            .iter()
            .map(|b| format!("(e.bezug_typ = ? AND {})", b.offen_sql))
            .collect();
        sql.push_str(&format!(
            " AND NOT (e.quelle = ? AND ({}))",
            je_typ.join(" OR ")
        ));
    }
    // Eingesetzt werden nur Platzhalter „?“ und die festen Bedingungen aus
    // `AM_BEZUG_GETRAGEN`; alle Werte gehen als Bind.
    let mut q = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(einsatz_id)
        .bind(STATUS_OFFEN)
        .bind(jetzt);
    if !am_bezug.is_empty() {
        q = q.bind(super::QUELLE_AUTO_FRIST);
        for b in am_bezug {
            q = q.bind(b.typ);
        }
    }
    q.fetch_one(pool).await.map_err(Into::into)
}

/// Lädt eine Erinnerung als Anzeige; `NotFound`, wenn sie nicht existiert. Bind-Reihenfolge:
/// `jetzt`, dann `id`. Executor-generisch, damit [`anlegen_tx`] auf seiner Verbindung lädt.
pub async fn laden(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    id: i64,
    jetzt: &str,
) -> Result<ErinnerungAnzeige, AppError> {
    sqlx::query_as::<_, ErinnerungAnzeige>(sqlx::AssertSqlSafe(format!(
        "{ANZEIGE_SELECT} WHERE e.id = ?"
    )))
    .bind(jetzt)
    .bind(id)
    .fetch_optional(executor)
    .await?
    .ok_or(AppError::NotFound)
}

/// Erinnerungen eines Einsatzes, nach Fälligkeit aufsteigend; `nur_offen` filtert auf
/// `status='offen'`. Bind-Reihenfolge: `jetzt`, dann `einsatz_id`.
pub async fn liste(
    pool: &SqlitePool,
    einsatz_id: i64,
    nur_offen: bool,
    jetzt: &str,
) -> Result<Vec<ErinnerungAnzeige>, AppError> {
    let sql = if nur_offen {
        format!("{ANZEIGE_SELECT} WHERE e.einsatz_id = ? AND e.status = '{STATUS_OFFEN}' ORDER BY e.faellig_at, e.id")
    } else {
        format!("{ANZEIGE_SELECT} WHERE e.einsatz_id = ? ORDER BY e.faellig_at, e.id")
    };
    sqlx::query_as::<_, ErinnerungAnzeige>(sqlx::AssertSqlSafe(&*sql))
        .bind(jetzt)
        .bind(einsatz_id)
        .fetch_all(pool)
        .await
        .map_err(Into::into)
}

/// Ordnungszeitpunkt der Abgeschlossen-Ansicht (LFH-940, D7): erledigt, sonst quittiert, sonst
/// angelegt — dieselbe Folge wie bisher im Client. Liste und Cursor lesen denselben Ausdruck.
macro_rules! abschluss_zeit_sql {
    () => {
        "COALESCE(e.erledigt_at, ks.quittiert_at, e.erstellt_at)"
    };
}

/// Eine Seite abgeschlossener Erinnerungen (erledigt oder quittiert), zuletzt abgeschlossen
/// oben, bei Gleichstand die höhere id (LFH-940). Bind-Reihenfolge: `jetzt`, `einsatz_id`,
/// [Cursor zweimal Zeit, id], `limit`.
pub async fn liste_abgeschlossen(
    pool: &SqlitePool,
    einsatz_id: i64,
    seite: &crate::kommunikation::Seite,
    jetzt: &str,
) -> Result<Vec<ErinnerungAnzeige>, AppError> {
    let mut sql =
        format!("{ANZEIGE_SELECT} WHERE e.einsatz_id = ? AND e.status != '{STATUS_OFFEN}'");
    if seite.vor.is_some() {
        sql.push_str(concat!(
            " AND (",
            abschluss_zeit_sql!(),
            " < ? OR (",
            abschluss_zeit_sql!(),
            " = ? AND e.id < ?))"
        ));
    }
    sql.push_str(concat!(
        " ORDER BY ",
        abschluss_zeit_sql!(),
        " DESC, e.id DESC LIMIT ?"
    ));
    let mut q = sqlx::query_as::<_, ErinnerungAnzeige>(sqlx::AssertSqlSafe(&*sql))
        .bind(jetzt)
        .bind(einsatz_id);
    if let Some(vor) = &seite.vor {
        q = q.bind(vor.zeit.clone()).bind(vor.zeit.clone()).bind(vor.id);
    }
    q.bind(seite.limit)
        .fetch_all(pool)
        .await
        .map_err(Into::into)
}

/// Zahl der offenen und der abgeschlossenen Erinnerungen (LFH-940, `…/reminders/metrics`),
/// in einer Abfrage über `idx_erinnerung_einsatz_status`.
pub async fn kennzahlen(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<super::ErinnerungKennzahlen, AppError> {
    let (offen, abgeschlossen): (i64, i64) = sqlx::query_as(
        "SELECT COALESCE(SUM(status = ?), 0), COALESCE(SUM(status != ?), 0) \
         FROM erinnerung WHERE einsatz_id = ?",
    )
    .bind(STATUS_OFFEN)
    .bind(STATUS_OFFEN)
    .bind(einsatz_id)
    .fetch_one(pool)
    .await?;
    Ok(super::ErinnerungKennzahlen {
        offen,
        abgeschlossen,
    })
}

/// Legt eine manuelle Erinnerung an und liefert sie als Anzeige. Pool-Hülle um [`anlegen_tx`]
/// ohne eigene Transaktion.
pub async fn anlegen(
    pool: &SqlitePool,
    einsatz_id: i64,
    ersteller_id: i64,
    daten: ErinnerungDaten<'_>,
    jetzt: &str,
) -> Result<ErinnerungAnzeige, AppError> {
    let mut conn = pool.acquire().await?;
    anlegen_tx(&mut conn, einsatz_id, ersteller_id, &daten, jetzt).await
}

/// Legt eine manuelle Erinnerung (Status `offen`) auf einer offenen Verbindung an und lädt sie
/// dort zurück (Demo-Import in EINER Transaktion). Öffnet und committet nichts. Die
/// Bezugsprüfung liegt im Handler (`routes/erinnerung.rs`).
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ersteller_id: i64,
    daten: &ErinnerungDaten<'_>,
    jetzt: &str,
) -> Result<ErinnerungAnzeige, AppError> {
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO erinnerung \
           (einsatz_id, titel, beschreibung, faellig_at, intervall_minuten, \
            empfaenger_funktion, empfaenger_funktion_code, bezug_typ, bezug_id, \
            erstellt_von_id) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(daten.titel)
    .bind(daten.beschreibung)
    .bind(daten.faellig_at)
    .bind(daten.intervall_minuten)
    .bind(daten.empfaenger_funktion)
    .bind(daten.empfaenger_funktion_code)
    .bind(daten.bezug_typ)
    .bind(daten.bezug_id)
    .bind(ersteller_id)
    .fetch_one(&mut *conn)
    .await?;
    laden(&mut *conn, id, jetzt).await
}

/// Prüft, ob eine Erinnerung zum Einsatz gehört (Cross-Einsatz-Schutz).
pub async fn gehoert_zu_einsatz(
    pool: &SqlitePool,
    id: i64,
    einsatz_id: i64,
) -> Result<bool, AppError> {
    let treffer: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM erinnerung WHERE id = ? AND einsatz_id = ?")
            .bind(id)
            .bind(einsatz_id)
            .fetch_optional(pool)
            .await?;
    Ok(treffer.is_some())
}

/// Setzt den Status (erledigt/quittiert) und `erledigt_at = jetzt`; andere Zielstatus →
/// `Validation`. Pool-Hülle um [`status_setzen_tx`] ohne eigene Transaktion.
pub async fn status_setzen(
    pool: &SqlitePool,
    id: i64,
    neuer_status: &str,
    jetzt: &str,
) -> Result<ErinnerungAnzeige, AppError> {
    let mut conn = pool.acquire().await?;
    status_setzen_tx(&mut conn, id, neuer_status, jetzt).await
}

/// Wie [`status_setzen`] auf einer offenen Verbindung (der Demo-Import legt vergangene
/// Erinnerungen als erledigt an). Öffnet und committet nichts.
pub async fn status_setzen_tx(
    conn: &mut SqliteConnection,
    id: i64,
    neuer_status: &str,
    jetzt: &str,
) -> Result<ErinnerungAnzeige, AppError> {
    if neuer_status != STATUS_ERLEDIGT && neuer_status != STATUS_QUITTIERT {
        return Err(AppError::Validation("Ungültiger Zielstatus".into()));
    }
    sqlx::query("UPDATE erinnerung SET status = ?, erledigt_at = ? WHERE id = ?")
        .bind(neuer_status)
        .bind(jetzt)
        .bind(id)
        .execute(&mut *conn)
        .await?;
    laden(&mut *conn, id, jetzt).await
}

/// Schließt eine offene Erinnerung ab (LLH-1874): `erledigt` setzt die Vollzug-Achse auf
/// `vollzogen`, `quittiert` die Quittungsachse. Andere Zielstatus → `Validation`.
///
/// Nur aus `offen`, und die Bedingung steht im schreibenden UPDATE (Muster
/// `auftrag::repo::set_in_arbeit`): eine zweite Stelle, die zugleich erledigt oder quittiert,
/// trifft nach der ersten auf eine abgeschlossene Erinnerung und bekommt 422, statt Zeitpunkt,
/// Person oder Status zu überschreiben. Status und Achse gehen über dieselbe Verbindung; der
/// Aufrufer legt beide in EINE Transaktion (`write_retry!`), damit ein Fehler der Achse den Status
/// zurückrollt. Öffnet und committet nichts.
#[allow(clippy::too_many_arguments)]
pub async fn abschliessen_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    einsatz_id: i64,
    id: i64,
    neuer_status: &str,
    von_id: i64,
    jetzt: &str,
    erfasst_at: Option<&str>,
) -> Result<AbschlussErgebnis, AppError> {
    if neuer_status != STATUS_ERLEDIGT && neuer_status != STATUS_QUITTIERT {
        return Err(AppError::Validation("Ungültiger Zielstatus".into()));
    }
    // Ein vorgemerkter Abschluss (LLH-2495, ADR-0166) schreibt seine Erfassungszeit; ohne sie gilt
    // die Serverzeit wie bisher.
    let zeitpunkt = erfasst_at.unwrap_or(jetzt);
    let getroffen = sqlx::query(
        "UPDATE erinnerung SET status = ?, erledigt_at = ? WHERE id = ? AND status = ? \
           AND (wieder_geoeffnet_at IS NULL OR ? IS NULL OR wieder_geoeffnet_at <= ?)",
    )
    .bind(neuer_status)
    .bind(zeitpunkt)
    .bind(id)
    .bind(STATUS_OFFEN)
    .bind(erfasst_at)
    .bind(erfasst_at)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if getroffen == 0 {
        let Some(erfasst) = erfasst_at else {
            // Zustandsverletzung, kein Feldfehler → 422 (`src/AGENTS.md`, Statuscode-Konvention).
            return Err(AppError::UnprocessableEntity(
                "Die Erinnerung ist nicht mehr offen".into(),
            ));
        };
        return vorgemerkt_nicht_geschlossen(conn, id, neuer_status, erfasst).await;
    }
    if neuer_status == STATUS_ERLEDIGT {
        krepo::setze_vollzug_tx(
            conn,
            org_id,
            einsatz_id,
            OBJEKT_ERINNERUNG,
            id,
            VOLLZUG_VOLLZOGEN,
            von_id,
            zeitpunkt,
        )
        .await?;
    } else {
        krepo::quittiere_tx(
            conn,
            org_id,
            einsatz_id,
            OBJEKT_ERINNERUNG,
            id,
            von_id,
            zeitpunkt,
        )
        .await?;
    }
    Ok(AbschlussErgebnis::Geschlossen)
}

/// Ergebnis von [`abschliessen_tx`]: `SchonImZiel` nur für einen vorgemerkten Abschluss, der beim
/// Nachreichen schon erledigt ist (ADR-0166) — dann ändert sich nichts und es gibt kein Ereignis.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AbschlussErgebnis {
    Geschlossen,
    SchonImZiel,
}

/// Warum ein vorgemerkter Abschluss nichts geschlossen hat (ADR-0166): schon im Ziel ist Erfolg,
/// ein anderer Abschluss und eine Wiederöffnung nach der Erfassung sind 422 mit Grund.
async fn vorgemerkt_nicht_geschlossen(
    conn: &mut SqliteConnection,
    id: i64,
    neuer_status: &str,
    erfasst_at: &str,
) -> Result<AbschlussErgebnis, AppError> {
    let stand: Option<(String, Option<String>)> =
        sqlx::query_as("SELECT status, wieder_geoeffnet_at FROM erinnerung WHERE id = ?")
            .bind(id)
            .fetch_optional(&mut *conn)
            .await?;
    let Some((status, wieder)) = stand else {
        return Err(AppError::NotFound);
    };
    if status == neuer_status {
        return Ok(AbschlussErgebnis::SchonImZiel);
    }
    if status == STATUS_ERLEDIGT {
        return Err(AppError::UnprocessableEntity(
            "Die Erinnerung wurde inzwischen erledigt".into(),
        ));
    }
    if status == STATUS_QUITTIERT {
        return Err(AppError::UnprocessableEntity(
            "Die Erinnerung wurde inzwischen erübrigt".into(),
        ));
    }
    if wieder.is_some_and(|w| w.as_str() > erfasst_at) {
        return Err(AppError::UnprocessableEntity(
            "Die Erinnerung wurde nach der Erfassung wieder geöffnet".into(),
        ));
    }
    Err(AppError::UnprocessableEntity(
        "Die Erinnerung ist nicht mehr offen".into(),
    ))
}

/// Setzt eine erledigte/quittierte Erinnerung auf `offen` zurück (LFH-343 · C8) und räumt alle
/// drei Achsen: Triage-Status samt `erledigt_at`, Vollzug und Quittung. Bliebe eine stehen,
/// zeigte die Karte „offen“ und trüge zugleich den Vollzugs- oder Quittungsvermerk.
///
/// Nicht als dritter Wert in [`abschliessen_tx`]: das sichert die Vorwärtsrichtung, und die
/// Rücknahme räumt `erledigt_at`, das es gerade setzt.
///
/// Nur aus `erledigt` oder `quittiert`, geprüft im schreibenden UPDATE statt vorab über den Pool
/// (LLH-1874): eine gleichzeitige Rücknahme fiele sonst zwischen Prüfen und Schreiben, und die
/// zweite meldete eine Rücknahme, die keine war. Aus `offen` → 422. Der Aufrufer legt die drei
/// Anweisungen in EINE Transaktion (`write_retry!`); öffnet und committet nichts.
pub async fn wieder_oeffnen_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    einsatz_id: i64,
    id: i64,
    von_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    let getroffen = sqlx::query(
        "UPDATE erinnerung SET status = ?, erledigt_at = NULL, wieder_geoeffnet_at = ? \
         WHERE id = ? AND status IN (?, ?)",
    )
    .bind(STATUS_OFFEN)
    .bind(jetzt)
    .bind(id)
    .bind(STATUS_ERLEDIGT)
    .bind(STATUS_QUITTIERT)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if getroffen == 0 {
        // Ein stiller Erfolg wäre schlimmer: der Toast behauptete eine Rücknahme, die keine war.
        return Err(AppError::UnprocessableEntity(
            "Die Erinnerung ist bereits offen".into(),
        ));
    }
    krepo::setze_vollzug_tx(
        conn,
        org_id,
        einsatz_id,
        OBJEKT_ERINNERUNG,
        id,
        VOLLZUG_OFFEN,
        von_id,
        jetzt,
    )
    .await?;
    krepo::loesche_quittung_tx(conn, einsatz_id, OBJEKT_ERINNERUNG, id).await
}

/// Eine fällige, offene Erinnerung für den Scheduler; `intervall_minuten` entscheidet einmalig
/// oder wiederkehrend.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct FaelligeErinnerung {
    pub id: i64,
    pub einsatz_id: i64,
    pub faellig_at: String,
    pub intervall_minuten: Option<i64>,
    /// Generischer Bezug (z. B. 'meldung' + ID); daran hängt der Scheduler die Eskalation, ohne
    /// Fremdtabellen zu pollen.
    pub bezug_typ: Option<String>,
    pub bezug_id: Option<i64>,
    /// Titel der Erinnerung; das Live-Ereignis `abloesung` trägt ihn (Spec `kraefte-abloesung`).
    pub titel: String,
    /// `manuell` oder `auto_frist`: nur die Auto-Frist eines Auftrags ist ein überfälliger
    /// Auftrag (LLH-1209).
    pub quelle: String,
    /// Empfängerfunktion (Katalogcode); ohne sie erreicht die Benachrichtigung den Ersteller.
    pub empfaenger_funktion_code: Option<String>,
    pub erstellt_von_id: i64,
}

/// Offene, fällige Erinnerungen (`faellig_at <= jetzt`), die für ihren aktuellen Slot noch nicht
/// benachrichtigt wurden (`zuletzt_ausgeloest_at IS NULL OR zuletzt_ausgeloest_at < faellig_at`).
/// Einsatzübergreifend, der Scheduler läuft global.
///
/// Nur aus **aktiven** Einsätzen (LFH-699): ein abgeschlossener Einsatz ist eingefroren
/// (`fordere_aktiv`), auch in der Nachlauffrist könnte niemand die Erinnerung quittieren.
/// Soft-gelöschte und geschwärzte Einsätze sind immer abgeschlossen; die beiden Tombstones
/// stehen trotzdem im WHERE, damit der Riegel nicht an dieser Invariante hängt. Die Erinnerung
/// bleibt dabei stehen: kein `zuletzt_ausgeloest_at`, kein Weiterrücken.
pub async fn faellige_zum_ausloesen(
    pool: &SqlitePool,
    jetzt: &str,
) -> Result<Vec<FaelligeErinnerung>, AppError> {
    // Spiegel lösen nicht aus (LLH-1492, design.md D10): ihre Erinnerungen löst der Führer aus.
    sqlx::query_as::<_, FaelligeErinnerung>(sqlx::AssertSqlSafe(format!(
        "SELECT e.id, e.einsatz_id, e.faellig_at, e.intervall_minuten, e.bezug_typ, \
                e.bezug_id, e.titel, e.quelle, e.empfaenger_funktion_code, e.erstellt_von_id \
         FROM erinnerung e \
         JOIN einsatz ei ON ei.id = e.einsatz_id \
         WHERE e.status = 'offen' AND e.faellig_at <= ? \
           AND (e.zuletzt_ausgeloest_at IS NULL OR e.zuletzt_ausgeloest_at < e.faellig_at) \
           AND ei.status = 'aktiv' AND ei.geloescht_at IS NULL AND ei.geschwaerzt_at IS NULL \
           AND {} \
         ORDER BY e.faellig_at, e.id",
        crate::einsatz::spiegel_filter::nicht_gespiegelt("e.einsatz_id")
    )))
    .bind(jetzt)
    .fetch_all(pool)
    .await
    .map_err(Into::into)
}

/// Markiert eine Erinnerung als ausgelöst. Bei wiederkehrenden wird zugleich
/// `faellig_at` auf `neues_faellig_at` (skip-forward) gesetzt; bei einmaligen
/// bleibt `faellig_at` und nur `zuletzt_ausgeloest_at` wird gesetzt.
pub async fn markiere_ausgeloest(
    pool: &SqlitePool,
    id: i64,
    neues_faellig_at: Option<&str>,
    jetzt: &str,
) -> Result<(), AppError> {
    match neues_faellig_at {
        Some(neu) => {
            sqlx::query(
                "UPDATE erinnerung SET faellig_at = ?, zuletzt_ausgeloest_at = ? WHERE id = ?",
            )
            .bind(neu)
            .bind(jetzt)
            .bind(id)
            .execute(pool)
            .await?;
        }
        None => {
            sqlx::query("UPDATE erinnerung SET zuletzt_ausgeloest_at = ? WHERE id = ?")
                .bind(jetzt)
                .bind(id)
                .execute(pool)
                .await?;
        }
    }
    Ok(())
}

/// Erzeugt eine Erinnerung aus einer überschrittenen Frist eines beliebigen Bezugs (z. B.
/// Auftrag, Meldung). **Idempotent** je offenem Bezug: der partielle UNIQUE-Index verhindert
/// Dubletten, eine vorhandene offene Auto-Erinnerung wird zurückgeliefert.
#[allow(clippy::too_many_arguments)]
pub async fn anlegen_aus_frist(
    pool: &SqlitePool,
    einsatz_id: i64,
    ersteller_id: i64,
    bezug_typ: &str,
    bezug_id: i64,
    titel: &str,
    faellig_at: &str,
    jetzt: &str,
) -> Result<ErinnerungAnzeige, AppError> {
    let id = {
        let mut conn = pool.acquire().await?;
        anlegen_aus_frist_tx(
            &mut conn,
            einsatz_id,
            ersteller_id,
            bezug_typ,
            bezug_id,
            titel,
            faellig_at,
        )
        .await?
    };
    laden(pool, id, jetzt).await
}

/// Transaktionsfähige Variante von [`anlegen_aus_frist`]: liefert die `id` der offenen
/// Auto-Frist des Bezugs, neu oder bestehend.
///
/// Atomarer Ensure: bei konkurrierenden Replays gewinnt dank partiellem Unique-Index genau ein
/// Insert, der Verlierer liest denselben Datensatz. Eine bestehende Frist wird nicht verschoben
/// — dafür ist [`setze_auto_frist_tx`] da.
pub async fn anlegen_aus_frist_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ersteller_id: i64,
    bezug_typ: &str,
    bezug_id: i64,
    titel: &str,
    faellig_at: &str,
) -> Result<i64, AppError> {
    let eingefuegt: Option<i64> = sqlx::query_scalar(
        "INSERT INTO erinnerung \
           (einsatz_id, titel, faellig_at, bezug_typ, bezug_id, quelle, erstellt_von_id) \
         VALUES (?, ?, ?, ?, ?, 'auto_frist', ?) \
         ON CONFLICT DO NOTHING RETURNING id",
    )
    .bind(einsatz_id)
    .bind(titel)
    .bind(faellig_at)
    .bind(bezug_typ)
    .bind(bezug_id)
    .bind(ersteller_id)
    .fetch_optional(&mut *conn)
    .await?;
    match eingefuegt {
        Some(id) => Ok(id),
        None => Ok(sqlx::query_scalar(
            "SELECT id FROM erinnerung \
             WHERE quelle = 'auto_frist' AND status = 'offen' \
               AND bezug_typ = ? AND bezug_id = ?",
        )
        .bind(bezug_typ)
        .bind(bezug_id)
        .fetch_one(&mut *conn)
        .await?),
    }
}

/// Setzt die offene Auto-Frist eines Bezugs auf `faellig_at` (Upsert): eine bestehende bekommt
/// Zeitpunkt und Titel neu und `zuletzt_ausgeloest_at` geleert, löst also zum neuen Zeitpunkt
/// erneut aus. Sonst wird sie angelegt.
#[allow(clippy::too_many_arguments)]
pub async fn setze_auto_frist_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ersteller_id: i64,
    bezug_typ: &str,
    bezug_id: i64,
    titel: &str,
    faellig_at: &str,
) -> Result<i64, AppError> {
    let bestehend: Option<i64> = sqlx::query_scalar(
        "UPDATE erinnerung SET faellig_at = ?, titel = ?, zuletzt_ausgeloest_at = NULL \
         WHERE quelle = 'auto_frist' AND status = 'offen' AND bezug_typ = ? AND bezug_id = ? \
         RETURNING id",
    )
    .bind(faellig_at)
    .bind(titel)
    .bind(bezug_typ)
    .bind(bezug_id)
    .fetch_optional(&mut *conn)
    .await?;
    match bestehend {
        Some(id) => Ok(id),
        None => {
            anlegen_aus_frist_tx(
                conn,
                einsatz_id,
                ersteller_id,
                bezug_typ,
                bezug_id,
                titel,
                faellig_at,
            )
            .await
        }
    }
}

/// Öffnet die zuletzt geschlossene Auto-Frist eines Bezugs wieder (Rücknahme).
///
/// `zuletzt_ausgeloest_at` bleibt stehen: eine Rücknahme ist eine Korrektur, kein neuer
/// Anlass zum Auslösen. Existiert schon eine offene Auto-Frist, passiert nichts. Liefert, ob
/// eine Frist geöffnet wurde.
///
/// Räumt wie [`wieder_oeffnen_tx`] alle drei Achsen (LLH-2024): wurde die Frist von Hand erledigt,
/// stünden Vollzug und Quittung sonst neben dem Status „offen“. Alles auf der Verbindung des
/// Aufrufers, in seiner Transaktion.
pub async fn oeffne_letzte_auto_tx(
    conn: &mut SqliteConnection,
    bezug_typ: &str,
    bezug_id: i64,
    jetzt: &str,
) -> Result<bool, AppError> {
    let geoeffnet: Option<(i64, i64)> = sqlx::query_as(
        "UPDATE erinnerung SET status = ?, erledigt_at = NULL, wieder_geoeffnet_at = ? \
         WHERE id = ( \
             SELECT id FROM erinnerung \
             WHERE quelle = 'auto_frist' AND status = ? AND bezug_typ = ? AND bezug_id = ? \
             ORDER BY erledigt_at DESC, id DESC LIMIT 1) \
           AND NOT EXISTS ( \
             SELECT 1 FROM erinnerung \
             WHERE quelle = 'auto_frist' AND status = ? AND bezug_typ = ? AND bezug_id = ?) \
         RETURNING id, einsatz_id",
    )
    .bind(STATUS_OFFEN)
    .bind(jetzt)
    .bind(STATUS_ERLEDIGT)
    .bind(bezug_typ)
    .bind(bezug_id)
    .bind(STATUS_OFFEN)
    .bind(bezug_typ)
    .bind(bezug_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((id, einsatz_id)) = geoeffnet else {
        return Ok(false);
    };
    krepo::reset_vollzug_tx(conn, einsatz_id, OBJEKT_ERINNERUNG, id).await?;
    krepo::loesche_quittung_tx(conn, einsatz_id, OBJEKT_ERINNERUNG, id).await?;
    Ok(true)
}

/// Entfernt **alle** Auto-Fristen eines Bezugs, der selbst verschwindet (zurückgenommene
/// Folgeschicht, aufgelöste Einheit); sonst blieben sie als Geister in der Liste.
pub async fn loesche_auto_tx(
    conn: &mut SqliteConnection,
    bezug_typ: &str,
    bezug_id: i64,
) -> Result<(), AppError> {
    // Die Kommunikations-Achsen hängen polymorph (ohne FK) an der Erinnerung und blieben sonst
    // verwaist zurück.
    sqlx::query(
        "DELETE FROM kommunikation_status WHERE objekt_typ = 'erinnerung' AND objekt_id IN ( \
             SELECT id FROM erinnerung \
             WHERE quelle = 'auto_frist' AND bezug_typ = ? AND bezug_id = ?)",
    )
    .bind(bezug_typ)
    .bind(bezug_id)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "DELETE FROM erinnerung WHERE quelle = 'auto_frist' AND bezug_typ = ? AND bezug_id = ?",
    )
    .bind(bezug_typ)
    .bind(bezug_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Stellt die offene Auto-Frist-Erinnerung einer Meldung mit EINEM atomaren `INSERT ... SELECT`
/// sicher.
///
/// Der Bestätigungszustand ist Guard desselben Statements, nicht vorab gelesen. Da SQLite
/// Schreibvorgänge serialisiert, sind beide Reihenfolgen sicher: gewinnt die Bestätigung, fügt
/// der Guard nichts ein; gewinnt der Ensure, schließt die Bestätigung den Reminder. Der
/// partielle Unique-Index hält Replays idempotent.
pub async fn stelle_meldung_auto_frist_sicher(
    pool: &SqlitePool,
    meldung_id: i64,
    titel: &str,
) -> Result<bool, AppError> {
    let eingefuegt = sqlx::query(
        "INSERT INTO erinnerung \
           (einsatz_id, titel, faellig_at, bezug_typ, bezug_id, quelle, erstellt_von_id) \
         SELECT m.einsatz_id, ?, m.bestaetigung_frist_at, 'meldung', m.id, \
                'auto_frist', m.erfasst_von_id \
         FROM meldung m \
         WHERE m.id = ? AND m.bestaetigung_pflicht = 1 \
           AND m.bestaetigung_frist_at IS NOT NULL \
           AND NOT EXISTS ( \
             SELECT 1 FROM kommunikation_status ks \
             WHERE ks.objekt_typ = 'meldung' AND ks.objekt_id = m.id \
               AND ks.quittiert_at IS NOT NULL) \
         ON CONFLICT DO NOTHING",
    )
    .bind(titel)
    .bind(meldung_id)
    .execute(pool)
    .await?;
    Ok(eingefuegt.rows_affected() > 0)
}

/// Schließt eine offene Auto-Frist-Erinnerung eines Bezugs (z. B. Meldung bestätigt):
/// `status='erledigt'`, `erledigt_at=jetzt`. Idempotent. Beendet damit Nachfass und Eskalation.
pub async fn schliesse_offene_auto(
    pool: &SqlitePool,
    bezug_typ: &str,
    bezug_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    let mut conn = pool.acquire().await?;
    schliesse_offene_auto_tx(&mut conn, bezug_typ, bezug_id, jetzt).await
}

/// Transaktionsfähige Variante von [`schliesse_offene_auto`].
pub async fn schliesse_offene_auto_tx(
    conn: &mut sqlx::SqliteConnection,
    bezug_typ: &str,
    bezug_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE erinnerung SET status = ?, erledigt_at = ? \
         WHERE quelle = 'auto_frist' AND status = 'offen' AND bezug_typ = ? AND bezug_id = ?",
    )
    .bind(STATUS_ERLEDIGT)
    .bind(jetzt)
    .bind(bezug_typ)
    .bind(bezug_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::erinnerung::{QUELLE_MANUELL, STATUS_OFFEN};

    /// Legt Org (id=1), einen Benutzer und einen Einsatz an; liefert (benutzer_id, einsatz_id).
    async fn setup(pool: &SqlitePool) -> (i64, i64) {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        let benutzer_id: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leitung', 'leit', 'h') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let einsatz_id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        (benutzer_id, einsatz_id)
    }

    fn daten<'a>(titel: &'a str, faellig: &'a str, intervall: Option<i64>) -> ErinnerungDaten<'a> {
        ErinnerungDaten {
            titel,
            beschreibung: None,
            faellig_at: faellig,
            intervall_minuten: intervall,
            empfaenger_funktion: None,
            empfaenger_funktion_code: None,
            bezug_typ: None,
            bezug_id: None,
        }
    }

    #[tokio::test]
    async fn anlegen_setzt_defaults_und_erscheint_in_liste() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;

        let r = anlegen(
            &pool,
            e,
            b,
            daten("Lagemeldung", "2026-06-11 10:00:00", Some(30)),
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();
        assert_eq!(r.titel, "Lagemeldung");
        assert_eq!(r.status, STATUS_OFFEN);
        assert_eq!(r.quelle, QUELLE_MANUELL);
        assert!(!r.ist_faellig, "9:00 < 10:00 → noch nicht fällig");

        let liste = liste(&pool, e, true, "2026-06-11 09:00:00").await.unwrap();
        assert_eq!(liste.len(), 1);
    }

    #[tokio::test]
    async fn anlegen_persistiert_etb_bezug() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;

        let r = anlegen(
            &pool,
            e,
            b,
            ErinnerungDaten {
                titel: "Wiedervorlage zu ETB #3",
                beschreibung: None,
                faellig_at: "2026-06-11 10:00:00",
                intervall_minuten: None,
                empfaenger_funktion: None,
                empfaenger_funktion_code: None,
                bezug_typ: Some("etb"),
                bezug_id: Some(3),
            },
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();
        assert_eq!(r.bezug_typ.as_deref(), Some("etb"));
        assert_eq!(r.bezug_id, Some(3));
        assert_eq!(
            r.quelle, QUELLE_MANUELL,
            "manuelle Anlage bleibt Quelle 'manuell'"
        );
    }

    #[tokio::test]
    async fn ist_faellig_wird_aus_jetzt_abgeleitet() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let r = anlegen(
            &pool,
            e,
            b,
            daten("X", "2026-06-11 10:00:00", None),
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();

        let spaeter = laden(&pool, r.id, "2026-06-11 10:30:00").await.unwrap();
        assert!(spaeter.ist_faellig, "10:30 >= 10:00 → fällig");
    }

    #[tokio::test]
    async fn status_setzen_entfernt_aus_offener_liste() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let r = anlegen(
            &pool,
            e,
            b,
            daten("X", "2026-06-11 10:00:00", None),
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();

        let erledigt = status_setzen(&pool, r.id, STATUS_ERLEDIGT, "2026-06-11 11:00:00")
            .await
            .unwrap();
        assert_eq!(erledigt.status, STATUS_ERLEDIGT);
        assert!(erledigt.erledigt_at.is_some());

        let offen = liste(&pool, e, true, "2026-06-11 11:00:00").await.unwrap();
        assert!(
            offen.is_empty(),
            "erledigte verschwinden aus der offenen Liste"
        );
        let alle = liste(&pool, e, false, "2026-06-11 11:00:00").await.unwrap();
        assert_eq!(alle.len(), 1, "bleibt in der Gesamtliste");
    }

    #[tokio::test]
    async fn status_setzen_lehnt_ungueltigen_status_ab() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let r = anlegen(
            &pool,
            e,
            b,
            daten("X", "2026-06-11 10:00:00", None),
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();
        assert!(matches!(
            status_setzen(&pool, r.id, "offen", "2026-06-11 11:00:00")
                .await
                .unwrap_err(),
            AppError::Validation(_)
        ));
    }

    #[tokio::test]
    async fn gehoert_zu_einsatz_prueft_zugehoerigkeit() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let r = anlegen(
            &pool,
            e,
            b,
            daten("X", "2026-06-11 10:00:00", None),
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();
        assert!(gehoert_zu_einsatz(&pool, r.id, e).await.unwrap());
        assert!(!gehoert_zu_einsatz(&pool, r.id, 999).await.unwrap());
    }

    #[tokio::test]
    async fn anzeige_enthaelt_kommunikation_achsen() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let r = anlegen(
            &pool,
            e,
            b,
            daten("X", "2026-06-11 10:00:00", None),
            "2026-06-11 09:00:00",
        )
        .await
        .unwrap();

        // Default ohne kommunikation_status-Zeile: Vollzug 'offen', Quittung NULL.
        let vorher = laden(&pool, r.id, "2026-06-11 09:00:00").await.unwrap();
        assert_eq!(vorher.vollzug_status, "offen");
        assert!(vorher.quittiert_at.is_none());

        // Quittung über das geteilte Repo setzen → Anzeige spiegelt sie.
        crate::kommunikation::repo::quittiere(
            &pool,
            1,
            e,
            crate::kommunikation::OBJEKT_ERINNERUNG,
            r.id,
            b,
            "2026-06-11 10:30:00",
        )
        .await
        .unwrap();
        let nachher = laden(&pool, r.id, "2026-06-11 10:31:00").await.unwrap();
        assert_eq!(nachher.quittiert_at.as_deref(), Some("2026-06-11 10:30:00"));
        assert_eq!(nachher.vollzug_status, "offen");
    }

    #[tokio::test]
    async fn auto_frist_ist_idempotent_pro_bezug() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;

        // Test-Double: „Auftrag 42 hat Quittungsfrist überschritten".
        let erst = anlegen_aus_frist(
            &pool,
            e,
            b,
            "auftrag",
            42,
            "Nachfass: Auftrag 42 unquittiert",
            "2026-06-11 10:00:00",
            "2026-06-11 10:00:00",
        )
        .await
        .unwrap();
        assert_eq!(erst.quelle, crate::erinnerung::QUELLE_AUTO_FRIST);
        assert_eq!(erst.bezug_typ.as_deref(), Some("auftrag"));
        assert_eq!(erst.bezug_id, Some(42));

        // Zweiter Aufruf für denselben offenen Bezug → keine Dublette, gleiche ID.
        let zweit = anlegen_aus_frist(
            &pool,
            e,
            b,
            "auftrag",
            42,
            "Nachfass: Auftrag 42 unquittiert",
            "2026-06-11 10:05:00",
            "2026-06-11 10:05:00",
        )
        .await
        .unwrap();
        assert_eq!(zweit.id, erst.id);

        let alle = liste(&pool, e, false, "2026-06-11 10:05:00").await.unwrap();
        assert_eq!(alle.len(), 1, "nur eine Auto-Erinnerung je Bezug");
    }

    /// Eine automatische Frist mit Bezug auf Meldung, Auftrag oder Ablösung zählt am Bezug, nicht
    /// als fällige Erinnerung (LLH-1908, `src/AGENTS.md`, „Automatische Fristen stehen am
    /// Bezug“); aber nur, wenn das Modul des Bezugs frei und der Bezug offen ist. Planungshinweis
    /// und selbst angelegte Erinnerungen mit Bezug zählen weiter.
    #[tokio::test]
    async fn faellige_offene_laesst_am_bezug_getragene_aus() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let faellig = "2026-06-11 10:00:00";
        let mut conn = pool.acquire().await.unwrap();
        for (typ, id) in [
            ("meldung", 3),
            ("auftrag", 4),
            ("abloesung", 7),
            ("abloesung_vorwarnung", 7),
            ("abloesung_planung", 7),
        ] {
            setze_auto_frist_tx(&mut conn, e, b, typ, id, "Frist", faellig)
                .await
                .unwrap();
        }
        drop(conn);
        let mut selbst = daten("Rückfrage", faellig, None);
        selbst.bezug_typ = Some("meldung");
        selbst.bezug_id = Some(3);
        anlegen(&pool, e, b, selbst, "2026-06-11 09:00:00")
            .await
            .unwrap();

        let jetzt = "2026-06-11 10:05:00";
        assert_eq!(faellige_offene(&pool, e, jetzt, &[]).await.unwrap(), 6);
        let alle_frei = crate::erinnerung::am_bezug_getragen(|_| true);
        // Meldung 3 und Auftrag 4 gibt es nicht, ihr Bezug ist also nicht offen: Ihre Fristen
        // zählen weiter. Offene Bezüge prüft `tests/modul_zaehler.rs` mit echten Zeilen.
        assert_eq!(
            faellige_offene(&pool, e, jetzt, &alle_frei).await.unwrap(),
            4,
            "Planungshinweis, selbst angelegte und Fristen ohne offenen Bezug bleiben"
        );
        let ohne_abloesung = crate::erinnerung::am_bezug_getragen(|m| m != "abloesung");
        assert_eq!(
            faellige_offene(&pool, e, jetzt, &ohne_abloesung)
                .await
                .unwrap(),
            6,
            "ohne Modul Ablösung zählen ihre Fristen als Erinnerung"
        );
    }

    /// Eine verschobene Auto-Frist löst zum neuen Zeitpunkt erneut aus; sonst bliebe eine schon
    /// ausgelöste Ablösung nach einer Rhythmusänderung stumm.
    #[tokio::test]
    async fn setze_auto_frist_verschiebt_und_loest_erneut_aus() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        let id = setze_auto_frist_tx(&mut conn, e, b, "abloesung", 7, "A", "2026-06-11 10:00:00")
            .await
            .unwrap();
        drop(conn);
        let faellig = faellige_zum_ausloesen(&pool, "2026-06-11 10:00:00")
            .await
            .unwrap();
        assert_eq!(faellig.len(), 1);
        markiere_ausgeloest(&pool, id, None, "2026-06-11 10:00:00")
            .await
            .unwrap();
        assert!(faellige_zum_ausloesen(&pool, "2026-06-11 11:00:00")
            .await
            .unwrap()
            .is_empty());

        let mut conn = pool.acquire().await.unwrap();
        let id2 = setze_auto_frist_tx(&mut conn, e, b, "abloesung", 7, "B", "2026-06-11 12:00:00")
            .await
            .unwrap();
        drop(conn);
        assert_eq!(
            id2, id,
            "dieselbe Zeile wird verschoben, keine zweite angelegt"
        );
        assert!(faellige_zum_ausloesen(&pool, "2026-06-11 11:59:59")
            .await
            .unwrap()
            .is_empty());
        let wieder = faellige_zum_ausloesen(&pool, "2026-06-11 12:00:00")
            .await
            .unwrap();
        assert_eq!(wieder.len(), 1, "verschobene Frist löst erneut aus");
        let a = laden(&pool, id, "2026-06-11 12:00:00").await.unwrap();
        assert_eq!(a.titel, "B");
    }

    /// Die Rücknahme einer Auto-Frist zählt als Wiederöffnung (LLH-2495, ADR-0166): ein
    /// vorgemerkter Abschluss, der vorher erfasst wurde, darf die Frist nicht still schließen.
    #[tokio::test]
    async fn auto_frist_ruecknahme_setzt_wieder_geoeffnet_at() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        let id = setze_auto_frist_tx(&mut conn, e, b, "abloesung", 7, "A", "2026-06-11 10:00:00")
            .await
            .unwrap();
        drop(conn);
        schliesse_offene_auto(&pool, "abloesung", 7, "2026-06-11 10:10:00")
            .await
            .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        assert!(
            oeffne_letzte_auto_tx(&mut conn, "abloesung", 7, "2026-06-11 10:20:00")
                .await
                .unwrap()
        );
        drop(conn);
        let wieder: Option<String> =
            sqlx::query_scalar("SELECT wieder_geoeffnet_at FROM erinnerung WHERE id = ?")
                .bind(id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(wieder.as_deref(), Some("2026-06-11 10:20:00"));
    }

    /// Wiederöffnen stellt die Frist her, ohne eine erfolgte Auslösung zu wiederholen; mit bereits
    /// offener Frist desselben Bezugs passiert nichts.
    #[tokio::test]
    async fn oeffne_letzte_auto_loest_nicht_erneut_aus() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        let id = setze_auto_frist_tx(&mut conn, e, b, "abloesung", 7, "A", "2026-06-11 10:00:00")
            .await
            .unwrap();
        drop(conn);
        markiere_ausgeloest(&pool, id, None, "2026-06-11 10:00:00")
            .await
            .unwrap();
        schliesse_offene_auto(&pool, "abloesung", 7, "2026-06-11 10:10:00")
            .await
            .unwrap();

        let mut conn = pool.acquire().await.unwrap();
        assert!(
            oeffne_letzte_auto_tx(&mut conn, "abloesung", 7, "2026-06-11 10:20:00")
                .await
                .unwrap()
        );
        assert!(
            !oeffne_letzte_auto_tx(&mut conn, "abloesung", 7, "2026-06-11 10:20:00")
                .await
                .unwrap(),
            "bereits offen → kein zweites Öffnen"
        );
        drop(conn);
        let a = laden(&pool, id, "2026-06-11 10:20:00").await.unwrap();
        assert_eq!(a.status, STATUS_OFFEN);
        assert!(a.erledigt_at.is_none());
        assert!(
            faellige_zum_ausloesen(&pool, "2026-06-11 10:20:00")
                .await
                .unwrap()
                .is_empty(),
            "die schon erfolgte Auslösung wiederholt sich nicht"
        );
    }

    /// `loesche_auto_tx` entfernt alle Auto-Fristen des Bezugs, fremde bleiben.
    #[tokio::test]
    async fn loesche_auto_entfernt_nur_den_bezug() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        setze_auto_frist_tx(&mut conn, e, b, "abloesung", 7, "A", "2026-06-11 10:00:00")
            .await
            .unwrap();
        setze_auto_frist_tx(&mut conn, e, b, "abloesung", 8, "B", "2026-06-11 10:00:00")
            .await
            .unwrap();
        loesche_auto_tx(&mut conn, "abloesung", 7).await.unwrap();
        drop(conn);
        let alle = liste(&pool, e, false, "2026-06-11 10:00:00").await.unwrap();
        assert_eq!(alle.len(), 1);
        assert_eq!(alle[0].bezug_id, Some(8));
    }

    #[tokio::test]
    async fn schliesse_offene_auto_setzt_erledigt_und_ist_idempotent() {
        let pool = crate::db::test_pool().await;
        let (b, e) = setup(&pool).await;
        anlegen_aus_frist(
            &pool,
            e,
            b,
            "meldung",
            7,
            "Nachfass",
            "2026-06-11 10:00:00",
            "2026-06-11 10:00:00",
        )
        .await
        .unwrap();

        // Schließt die offene Auto-Erinnerung des Bezugs.
        schliesse_offene_auto(&pool, "meldung", 7, "2026-06-11 10:05:00")
            .await
            .unwrap();
        let offen: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM erinnerung WHERE quelle='auto_frist' AND status='offen' AND bezug_typ='meldung' AND bezug_id=7",
        ).fetch_optional(&pool).await.unwrap();
        assert!(offen.is_none(), "keine offene Auto-Erinnerung mehr");
        // Idempotent: zweiter Aufruf ohne Treffer ist ein No-op.
        schliesse_offene_auto(&pool, "meldung", 7, "2026-06-11 10:06:00")
            .await
            .unwrap();
    }
}
