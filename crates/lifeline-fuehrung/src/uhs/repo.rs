use super::UhsAnzeige;
use crate::error::AppError;
use sqlx::{SqliteConnection, SqlitePool};

/// Die Stärke zählt die zugeordneten Einsatzkräfte je aufgelöster Position (Dispo-Override vor
/// Stamm-Default) wie `einheit::mitglied_repo::ist_staerke` (LFH-1045, design.md D1); eine Kraft
/// ohne Position zählt als Mannschaft wie in `Staerke::from_positions` (LLH-1234).
const SELECT_ALLE: &str = concat!(
    "\
    SELECT id, einsatz_id, abschnitt_id, typ, bezeichnung, standort, notiz, status, \
           lat, lon, soll_anzahl, ",
    crate::personal::quali_soll::quali_soll_sql!("uhs.quali_soll"),
    " AS quali_soll, \
           erfasst_at, erfasst_von, geaendert_at, geaendert_von, storniert_at, \
           (SELECT COUNT(*) FROM einsatz_personal ep LEFT JOIN personal p ON p.id = ep.personal_id \
             WHERE ep.uhs_id = uhs.id AND ep.beendet_at IS NULL \
               AND COALESCE(ep.staerke_position, p.staerke_position) = 'fuehrer') AS fuehrer, \
           (SELECT COUNT(*) FROM einsatz_personal ep LEFT JOIN personal p ON p.id = ep.personal_id \
             WHERE ep.uhs_id = uhs.id AND ep.beendet_at IS NULL \
               AND COALESCE(ep.staerke_position, p.staerke_position) = 'unterfuehrer') \
             AS unterfuehrer, \
           (SELECT COUNT(*) FROM einsatz_personal ep LEFT JOIN personal p ON p.id = ep.personal_id \
             WHERE ep.uhs_id = uhs.id AND ep.beendet_at IS NULL \
               AND COALESCE(ep.staerke_position, p.staerke_position, 'mannschaft') = 'mannschaft') \
             AS mannschaft \
    FROM uhs"
);

/// Eingabedaten beim Anlegen (Handler hat Typ/`bezeichnung` validiert/getrimmt).
#[derive(Debug)]
pub struct NeueDaten<'a> {
    pub typ: &'a str,
    pub bezeichnung: &'a str,
    pub abschnitt_id: Option<i64>,
    pub standort: Option<&'a str>,
    pub notiz: Option<&'a str>,
    /// Koordinate (LLH-1114), Paar vom Handler geprüft (`routen_support::pruefe_koordinate`).
    pub lat: Option<f64>,
    pub lon: Option<f64>,
}

/// Patch-Daten (COALESCE-Semantik: `None` = unverändert). `typ` und `status`
/// werden NICHT über diese Funktion geändert — Status hat eine eigene Route.
#[derive(Debug, Default)]
pub struct PatchDaten<'a> {
    pub bezeichnung: Option<&'a str>,
    pub abschnitt_id: Option<Option<i64>>, // Some(None) = explizit auf NULL setzen
    pub standort: Option<Option<&'a str>>,
    pub notiz: Option<Option<&'a str>>,
    pub lat: Option<Option<f64>>,
    pub lon: Option<Option<f64>>,
    /// Soll-Anzahl (LLH-1553), vom Handler auf 1 bis 200 geprüft; `Some(None)` = kein Soll.
    pub soll_anzahl: Option<Option<i64>>,
    /// Qualifikationssoll in gespeicherter Form (`personal::quali_soll::form`), Org-Prüfung
    /// beim Handler; `Some(None)` = keins.
    pub quali_soll: Option<Option<&'a str>>,
}

/// UHS eines Einsatzes (ohne stornierte), optional gefiltert nach Status und/oder Abschnitt.
pub async fn liste(
    pool: &SqlitePool,
    einsatz_id: i64,
    status: Option<&str>,
    abschnitt_id: Option<i64>,
) -> Result<Vec<UhsAnzeige>, AppError> {
    let sql = format!(
        "{SELECT_ALLE} WHERE einsatz_id = ?1 AND storniert_at IS NULL \
         AND (?2 IS NULL OR status = ?2) \
         AND (?3 IS NULL OR abschnitt_id = ?3) \
         ORDER BY bezeichnung"
    );
    Ok(sqlx::query_as::<_, UhsAnzeige>(sqlx::AssertSqlSafe(&*sql))
        .bind(einsatz_id)
        .bind(status)
        .bind(abschnitt_id)
        .fetch_all(pool)
        .await?)
}

/// Lädt eine UHS (auch stornierte) eines Einsatzes; `NotFound`, falls sie nicht
/// zum Einsatz gehört (Org-Isolation via `einsatz_id`-Prädikat).
pub async fn laden(pool: &SqlitePool, einsatz_id: i64, id: i64) -> Result<UhsAnzeige, AppError> {
    laden_tx(&mut *pool.acquire().await?, einsatz_id, id).await
}

/// Wie `laden`, innerhalb einer offenen Transaktion, etwa für die Aufnahme-Auditspur.
pub async fn laden_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
) -> Result<UhsAnzeige, AppError> {
    sqlx::query_as::<_, UhsAnzeige>(sqlx::AssertSqlSafe(format!(
        "{SELECT_ALLE} WHERE id = ? AND einsatz_id = ?"
    )))
    .bind(id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Legt eine UHS im Status `geplant` an. UNIQUE(einsatz_id, bezeichnung) →
/// `Conflict` (409) bei Duplikat.
///
/// Pool-Hülle um [`anlegen_tx`]: wie bisher ohne eigene Transaktion, Insert und Rücklesen
/// laufen im Autocommit einer geliehenen Verbindung.
pub async fn anlegen(
    pool: &SqlitePool,
    einsatz_id: i64,
    erfasser_id: i64,
    daten: NeueDaten<'_>,
) -> Result<UhsAnzeige, AppError> {
    let mut conn = pool.acquire().await?;
    anlegen_tx(&mut conn, einsatz_id, erfasser_id, &daten).await
}

/// Legt eine UHS auf einer offenen Verbindung/Transaktion an und lädt sie dort zurück
/// (LFH-690, Demo-Import in EINER Transaktion). Öffnet und committet selbst nichts.
/// UNIQUE(einsatz_id, bezeichnung) → `Conflict` (409) wie in der Pool-Hülle.
/// Ein Abschnitt eines anderen Einsatzes → `NotFound` (404, LFH-735).
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    erfasser_id: i64,
    daten: &NeueDaten<'_>,
) -> Result<UhsAnzeige, AppError> {
    if let Some(abschnitt) = daten.abschnitt_id {
        crate::einsatzabschnitt::repo::check_im_einsatz(&mut *conn, einsatz_id, abschnitt).await?;
    }
    let ergebnis = sqlx::query_scalar::<_, i64>(
        "INSERT INTO uhs \
            (einsatz_id, abschnitt_id, typ, bezeichnung, standort, notiz, lat, lon, \
             erfasst_von, geaendert_von) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(daten.abschnitt_id)
    .bind(daten.typ)
    .bind(daten.bezeichnung)
    .bind(daten.standort)
    .bind(daten.notiz)
    .bind(daten.lat)
    .bind(daten.lon)
    .bind(erfasser_id)
    .bind(erfasser_id)
    .fetch_one(&mut *conn)
    .await;
    let id = match ergebnis {
        Ok(id) => id,
        Err(sqlx::Error::Database(db)) if db.is_unique_violation() => {
            return Err(AppError::Conflict(
                "Eine UHS mit dieser Bezeichnung existiert bereits in diesem Einsatz".into(),
            ));
        }
        Err(e) => return Err(e.into()),
    };
    laden_tx(conn, einsatz_id, id).await
}

/// Aktualisiert UHS-Stammfelder (NICHT Status). `Some(None)` setzt ein Feld
/// explizit auf NULL (z. B. Standort löschen); `None` lässt unverändert.
/// Ein Abschnitt eines anderen Einsatzes → `NotFound` (404, LFH-735).
///
/// Optimistisches Lock (LFH-241/F10): `erwartet_geaendert_at` trägt den beim Laden gelesenen
/// Stand; das UPDATE schreibt nur, solange `geaendert_at` unverändert ist — sonst `Veraltet`
/// (409 mit `grund`, LLH-1920) statt stillem Overwrite. `None` = bewusstes Overwrite („Meine
/// Änderung übernehmen“). Der Ort vergleicht zusätzlich je Spalte (`ort`, Feld-CAS LLH-2745):
/// ein Kartenweg ohne Formularstand stößt so nicht an einer anderen Änderung an.
///
/// Lebenszyklus (LLH-1948): eine aufgelöste oder stornierte UHS ändert sich nicht mehr (409 ohne
/// `grund`, `src/AGENTS.md`, Statuscode-Konvention). Der Handler prüft vorab, das WHERE schließt
/// das Rennen mit einem gleichzeitigen Auflösen; auch das Überschreiben ohne Basisstand.
pub async fn aktualisiere(
    pool: &SqlitePool,
    einsatz_id: i64,
    id: i64,
    geaendert_von: i64,
    erwartet_geaendert_at: Option<&str>,
    ort: &crate::feld_cas::ExpectedValues<'_>,
    daten: PatchDaten<'_>,
) -> Result<UhsAnzeige, AppError> {
    if let Some(Some(abschnitt)) = daten.abschnitt_id {
        crate::einsatzabschnitt::repo::check_im_einsatz(pool, einsatz_id, abschnitt).await?;
    }
    let mut sql = String::from(
        "UPDATE uhs \
         SET bezeichnung = COALESCE(?1, bezeichnung), \
             abschnitt_id = CASE WHEN ?2 IS NULL THEN abschnitt_id ELSE ?3 END, \
             standort = CASE WHEN ?4 IS NULL THEN standort ELSE ?5 END, \
             notiz = CASE WHEN ?6 IS NULL THEN notiz ELSE ?7 END, \
             lat = CASE WHEN ?8 IS NULL THEN lat ELSE ?9 END, \
             lon = CASE WHEN ?10 IS NULL THEN lon ELSE ?11 END, \
             soll_anzahl = CASE WHEN ?16 IS NULL THEN soll_anzahl ELSE ?17 END, \
             quali_soll = CASE WHEN ?18 IS NULL THEN quali_soll ELSE ?19 END, \
             geaendert_at = strftime('%Y-%m-%d %H:%M:%S','now'), \
             geaendert_von = ?12 \
         WHERE id = ?13 AND einsatz_id = ?14 \
           AND status <> 'aufgeloest' AND storniert_at IS NULL",
    );
    if erwartet_geaendert_at.is_some() {
        sql.push_str(" AND geaendert_at = ?15");
    }
    // Feld-CAS des Orts (LLH-2745) ab ?20, neben dem Zeilenvergleich des Formulars.
    sql.push_str(&ort.sql_suffix(20));
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(daten.bezeichnung)
        .bind(daten.abschnitt_id.map(|_| 1_i64))
        .bind(daten.abschnitt_id.and_then(|v| v))
        .bind(daten.standort.map(|_| 1_i64))
        .bind(daten.standort.and_then(|v| v))
        .bind(daten.notiz.map(|_| 1_i64))
        .bind(daten.notiz.and_then(|v| v))
        .bind(daten.lat.map(|_| 1_i64))
        .bind(daten.lat.and_then(|v| v))
        .bind(daten.lon.map(|_| 1_i64))
        .bind(daten.lon.and_then(|v| v))
        .bind(geaendert_von)
        .bind(id)
        .bind(einsatz_id);
    // ?15 ist der optionale Stand; ohne Guard bindet er trotzdem, damit ?16… ihren Platz behalten.
    q = q
        .bind(erwartet_geaendert_at)
        .bind(daten.soll_anzahl.map(|_| 1_i64))
        .bind(daten.soll_anzahl.flatten())
        .bind(daten.quali_soll.map(|_| 1_i64))
        .bind(daten.quali_soll.flatten());
    let q = ort.bind_all(q);
    match q.execute(pool).await {
        Ok(r) if r.rows_affected() == 0 => {
            // Keine Zeile: fehlt sie (404), ist sie am Ende ihres Lebenszyklus (409 ohne Grund,
            // LLH-1948) oder, mit Guard, ist der Stand veraltet (409 `veraltet`).
            let zustand: Option<(String, Option<String>)> = sqlx::query_as(
                "SELECT status, storniert_at FROM uhs WHERE id = ? AND einsatz_id = ?",
            )
            .bind(id)
            .bind(einsatz_id)
            .fetch_optional(pool)
            .await?;
            match zustand {
                None => Err(AppError::NotFound),
                Some((_, Some(_))) => Err(AppError::Conflict(
                    "Stornierte UHS kann nicht geändert werden".into(),
                )),
                Some((status, None)) if status == "aufgeloest" => Err(AppError::Conflict(
                    "Aufgelöste UHS kann nicht geändert werden".into(),
                )),
                // Eigener Grund (LLH-1920): der Client fragt nur hier „Zwischenzeitlich
                // geändert“, nicht bei einer doppelten Bezeichnung.
                Some(_) if erwartet_geaendert_at.is_some() || !ort.is_empty() => {
                    Err(AppError::Veraltet)
                }
                Some(_) => Err(AppError::NotFound),
            }
        }
        Ok(_) => laden(pool, einsatz_id, id).await,
        Err(sqlx::Error::Database(db)) if db.is_unique_violation() => Err(AppError::Conflict(
            "Eine UHS mit dieser Bezeichnung existiert bereits in diesem Einsatz".into(),
        )),
        Err(e) => Err(e.into()),
    }
}

/// Setzt einen neuen Status INNERHALB einer offenen Transaktion (F06/LFH-244 Tier-A:
/// atomar mit dem System-ETB-Eintrag). Vorbedingungen prüft der Handler
/// (`darf_uebergehen`); dieses Repo prüft NUR die Belegungs-Vorbedingung für
/// `aufgeloest` (Annahme 6): blockt mit `Conflict`, wenn aktiv belegt. Der Check
/// läuft unter `BEGIN IMMEDIATE` im selben Write-Lock wie das UPDATE (kein TOCTOU).
/// Kein In-Tx-Reload — die Anzeige lädt der Aufrufer NACH dem Commit.
pub async fn setze_status_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
    neuer_status: &str,
    geaendert_von: i64,
) -> Result<(), AppError> {
    if neuer_status == "aufgeloest" {
        let belegt = aktive_belegungen_tx(&mut *conn, id).await?;
        if belegt > 0 {
            return Err(AppError::Conflict(format!(
                "Auflösung nicht möglich — noch {belegt} Person(en) belegt"
            )));
        }
    }
    let ergebnis = sqlx::query(
        "UPDATE uhs SET status = ?, \
            geaendert_at = strftime('%Y-%m-%d %H:%M:%S','now'), geaendert_von = ? \
         WHERE id = ? AND einsatz_id = ?",
    )
    .bind(neuer_status)
    .bind(geaendert_von)
    .bind(id)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    if ergebnis.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Pool-Wrapper: setzt den Status in eigener Tx und liefert die aktualisierte Anzeige.
pub async fn setze_status(
    pool: &SqlitePool,
    einsatz_id: i64,
    id: i64,
    neuer_status: &str,
    geaendert_von: i64,
) -> Result<UhsAnzeige, AppError> {
    let mut conn = pool.acquire().await?;
    setze_status_tx(&mut conn, einsatz_id, id, neuer_status, geaendert_von).await?;
    drop(conn);
    laden(pool, einsatz_id, id).await
}

/// Soft-Delete der UHS. Identische Belegungs-Vorbedingung wie `aufgeloest`
/// (Annahme 6): aktiv belegt → `Conflict`; Material an der UHS → `UnprocessableEntity`
/// (LLH-1249). Doppel-Storno → `Conflict`.
pub async fn storniere(
    pool: &SqlitePool,
    einsatz_id: i64,
    id: i64,
    geaendert_von: i64,
) -> Result<(), AppError> {
    crate::write_retry!(pool, |conn| {
        storniere_tx(conn, einsatz_id, id, geaendert_von).await
    })
}

/// Wie [`storniere`] auf einer offenen Transaktion (LFH-1045: der Handler löst die Kräfte der
/// UHS im selben Schreibvorgang). Erst gehört die UHS zum Einsatz und steht noch (fremd 404,
/// storniert 409), dann zählen die Sperren.
pub async fn storniere_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
    geaendert_von: i64,
) -> Result<(), AppError> {
    if laden_tx(&mut *conn, einsatz_id, id)
        .await?
        .storniert_at
        .is_some()
    {
        return Err(AppError::Conflict("UHS ist bereits storniert".into()));
    }
    let belegt = aktive_belegungen_tx(&mut *conn, id).await?;
    if belegt > 0 {
        return Err(AppError::Conflict(format!(
            "Storno nicht möglich — noch {belegt} Person(en) belegt"
        )));
    }
    let material = crate::material::ort::count_posten_tx(
        &mut *conn,
        einsatz_id,
        crate::material::ort::MaterialOrt::Uhs(id),
    )
    .await?;
    if material > 0 {
        return Err(AppError::UnprocessableEntity(format!(
            "Storno nicht möglich — noch {material} Material-Posten an der UHS; erst lösen"
        )));
    }
    crate::storno::storniere(
        &mut *conn,
        "uhs",
        "einsatz_id",
        einsatz_id,
        id,
        crate::storno::Vermerk::Geaendert(geaendert_von),
        Some("UHS ist bereits storniert"),
    )
    .await
}

/// Darf Material an dieser UHS verortet werden (LLH-1093, design.md D4)? Unbekannt, aus einem
/// anderen Einsatz oder storniert → `NotFound` (die UHS gibt es für Zuordnungen nicht);
/// aufgelöst → `UnprocessableEntity` (ein Zustand des Ziels, kein Lebenszyklus der geschriebenen
/// Zeile); `geplant` und `aktiv` gehen. Anders als die Belegung (`pruefe_uhs_aktiv`) reicht eine
/// geplante UHS: Material wird dort vorbereitet.
pub async fn require_verortbar_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    uhs_id: i64,
) -> Result<(), AppError> {
    let status: Option<String> = sqlx::query_scalar(
        "SELECT status FROM uhs WHERE id = ? AND einsatz_id = ? AND storniert_at IS NULL",
    )
    .bind(uhs_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    match status.as_deref() {
        None => Err(AppError::NotFound),
        Some("aufgeloest") => Err(AppError::UnprocessableEntity("UHS ist aufgelöst".into())),
        Some(_) => Ok(()),
    }
}

/// Anzahl aktuell belegter Personen (Inbox + echte Plätze) auf einer offenen
/// Connection/Transaktion. Über den Cache `einsatz_person.aktuelle_uhs_id`, daher ein
/// einzelner indizierter Scan.
pub async fn aktive_belegungen_tx(
    conn: &mut SqliteConnection,
    uhs_id: i64,
) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_person \
         WHERE aktuelle_uhs_id = ? AND storniert_at IS NULL",
    )
    .bind(uhs_id)
    .fetch_one(&mut *conn)
    .await?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_pool;
    use crate::uhs::{UhsStatus, UhsTyp};
    use sqlx::SqlitePool;

    /// Org(1) + Benutzer + aktiver Einsatz. Liefert (benutzer_id, einsatz_id).
    async fn setup(pool: &SqlitePool) -> (i64, i64) {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Test-Orga')")
            .execute(pool)
            .await
            .unwrap();
        let b: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, \
                system_rolle, org_rolle, aktiv) \
             VALUES (1, 'A', 'a', 'h', 'keiner', 'keine', 1) RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let e: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung, status, begonnen_at, einsatzart, angelegt_at) \
             VALUES (1, 'Lage', 'aktiv', '2026-05-28', 'realeinsatz', '2026-05-28') RETURNING id")
            .fetch_one(pool).await.unwrap();
        (b, e)
    }

    fn daten<'a>(typ: &'a str, bez: &'a str) -> NeueDaten<'a> {
        NeueDaten {
            lat: None,
            lon: None,
            typ,
            bezeichnung: bez,
            abschnitt_id: None,
            standort: None,
            notiz: None,
        }
    }

    /// LLH-1093, design.md D4: geplant und aktiv sind Ziele für Material, aufgelöst ist 422,
    /// storniert, fremd und unbekannt sind 404.
    #[tokio::test]
    async fn verortbar_nur_geplant_und_aktiv() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let check = |uhs: i64| {
            let pool = pool.clone();
            async move {
                let mut conn = pool.acquire().await.unwrap();
                require_verortbar_tx(&mut conn, e, uhs).await
            }
        };
        let u = anlegen(&pool, e, b, daten("behandlungsplatz", "BHP"))
            .await
            .unwrap();
        check(u.id).await.unwrap();
        setze_status(&pool, e, u.id, "aktiv", b).await.unwrap();
        check(u.id).await.unwrap();
        setze_status(&pool, e, u.id, "aufgeloest", b).await.unwrap();
        assert!(matches!(
            check(u.id).await.unwrap_err(),
            AppError::UnprocessableEntity(m) if m == "UHS ist aufgelöst"
        ));
        let s = anlegen(&pool, e, b, daten("behandlungsplatz", "Storno"))
            .await
            .unwrap();
        storniere(&pool, e, s.id, b).await.unwrap();
        assert!(matches!(check(s.id).await.unwrap_err(), AppError::NotFound));
        assert!(matches!(
            check(999_999).await.unwrap_err(),
            AppError::NotFound
        ));
        let mut conn = pool.acquire().await.unwrap();
        assert!(matches!(
            require_verortbar_tx(&mut conn, e + 1, u.id)
                .await
                .unwrap_err(),
            AppError::NotFound
        ));
    }

    #[tokio::test]
    async fn anlegen_liefert_status_geplant_und_zeitstempel() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let u = anlegen(&pool, e, b, daten("behandlungsplatz", "BHP 50"))
            .await
            .unwrap();
        assert_eq!(u.status, UhsStatus::Geplant);
        assert_eq!(u.typ, UhsTyp::Behandlungsplatz);
        assert_eq!(u.bezeichnung, "BHP 50");
        assert_eq!(u.erfasst_von, b);
        assert_eq!(u.geaendert_von, b);
        assert!(u.storniert_at.is_none());
    }

    /// LLH-1948: das Repo selbst lehnt Aufgelöstes und Storniertes ab (Rennen mit dem Auflösen
    /// nach der Vorprüfung des Handlers), mit und ohne Basisstand, und schreibt nichts.
    #[tokio::test]
    async fn aktualisiere_lehnt_aufgeloeste_und_stornierte_ab() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let notiz = || PatchDaten {
            notiz: Some(Some("spät")),
            ..PatchDaten::default()
        };
        let u = anlegen(&pool, e, b, daten("behandlungsplatz", "BHP A"))
            .await
            .unwrap();
        setze_status(&pool, e, u.id, "aufgeloest", b).await.unwrap();
        let stand = laden(&pool, e, u.id).await.unwrap().geaendert_at;
        for basis in [None, Some(stand.as_str())] {
            assert!(matches!(
                aktualisiere(&pool, e, u.id, b, basis, &crate::feld_cas::ExpectedValues::new(), notiz()).await.unwrap_err(),
                AppError::Conflict(m) if m == "Aufgelöste UHS kann nicht geändert werden"
            ));
        }
        assert!(laden(&pool, e, u.id).await.unwrap().notiz.is_none());

        let s = anlegen(&pool, e, b, daten("behandlungsplatz", "BHP S"))
            .await
            .unwrap();
        storniere(&pool, e, s.id, b).await.unwrap();
        assert!(matches!(
            aktualisiere(&pool, e, s.id, b, None, &crate::feld_cas::ExpectedValues::new(), notiz()).await.unwrap_err(),
            AppError::Conflict(m) if m == "Stornierte UHS kann nicht geändert werden"
        ));
        assert!(matches!(
            aktualisiere(
                &pool,
                e,
                999_999,
                b,
                None,
                &crate::feld_cas::ExpectedValues::new(),
                notiz()
            )
            .await
            .unwrap_err(),
            AppError::NotFound
        ));
    }

    /// LFH-241/F10: optimistisches Lock über `geaendert_at` für die UHS-Stammfelder.
    /// Deterministische Zeitstempel vermeiden das 1s-Aliasing im Test.
    #[tokio::test]
    async fn aktualisiere_optimistisches_lock_ueber_geaendert_at() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let u = anlegen(&pool, e, b, daten("behandlungsplatz", "BHP 1"))
            .await
            .unwrap();
        sqlx::query("UPDATE uhs SET geaendert_at = '2000-01-01 00:00:00' WHERE id = ?")
            .bind(u.id)
            .execute(&pool)
            .await
            .unwrap();
        let stand = "2000-01-01 00:00:00";

        aktualisiere(
            &pool,
            e,
            u.id,
            b,
            Some(stand),
            &crate::feld_cas::ExpectedValues::new(),
            PatchDaten {
                notiz: Some(Some("A")),
                ..PatchDaten::default()
            },
        )
        .await
        .expect("korrekter Stand muss durchgehen");

        let err = aktualisiere(
            &pool,
            e,
            u.id,
            b,
            Some(stand),
            &crate::feld_cas::ExpectedValues::new(),
            PatchDaten {
                notiz: Some(Some("B")),
                ..PatchDaten::default()
            },
        )
        .await
        .unwrap_err();
        assert!(
            matches!(err, AppError::Veraltet),
            "veralteter Stand muss 409 (Veraltet) sein, war: {err:?}"
        );

        aktualisiere(
            &pool,
            e,
            u.id,
            b,
            None,
            &crate::feld_cas::ExpectedValues::new(),
            PatchDaten {
                notiz: Some(Some("C")),
                ..PatchDaten::default()
            },
        )
        .await
        .expect("None-Stand = Overwrite muss durchgehen");

        let err = aktualisiere(
            &pool,
            e,
            999_999,
            b,
            Some(stand),
            &crate::feld_cas::ExpectedValues::new(),
            PatchDaten::default(),
        )
        .await
        .unwrap_err();
        assert!(
            matches!(err, AppError::NotFound),
            "unbekannte id muss 404 bleiben, war: {err:?}"
        );
    }

    #[tokio::test]
    async fn anlegen_doppelte_bezeichnung_ist_konflikt() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        anlegen(&pool, e, b, daten("behandlungsplatz", "BHP 50"))
            .await
            .unwrap();
        let err = anlegen(&pool, e, b, daten("patientenablage", "BHP 50"))
            .await
            .unwrap_err();
        assert!(
            matches!(err, AppError::Conflict(_)),
            "UNIQUE(einsatz_id, bezeichnung)"
        );
    }

    #[tokio::test]
    async fn liste_filtert_storno_und_status() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let u1 = anlegen(&pool, e, b, daten("behandlungsplatz", "BHP 50"))
            .await
            .unwrap();
        anlegen(&pool, e, b, daten("patientenablage", "PA 1"))
            .await
            .unwrap();
        // Storno: u1 verschwindet aus der Liste:
        storniere(&pool, e, u1.id, b).await.unwrap();
        let alle = liste(&pool, e, None, None).await.unwrap();
        assert_eq!(alle.len(), 1, "stornierte UHS fallen aus der Liste");
        // Status-Filter:
        let geplante = liste(&pool, e, Some("geplant"), None).await.unwrap();
        assert_eq!(geplante.len(), 1);
        let aktive = liste(&pool, e, Some("aktiv"), None).await.unwrap();
        assert!(aktive.is_empty());
    }

    #[tokio::test]
    async fn status_geplant_zu_aktiv_setzt_geaendert_von() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let u = anlegen(&pool, e, b, daten("behandlungsplatz", "BHP 50"))
            .await
            .unwrap();
        let nach = setze_status(&pool, e, u.id, "aktiv", b).await.unwrap();
        assert_eq!(nach.status, UhsStatus::Aktiv);
        assert_eq!(nach.geaendert_von, b);
    }

    #[tokio::test]
    async fn aufloesen_blockiert_bei_aktiver_belegung() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let u = anlegen(&pool, e, b, daten("behandlungsplatz", "BHP 50"))
            .await
            .unwrap();
        setze_status(&pool, e, u.id, "aktiv", b).await.unwrap();
        // Person + Belegung simulieren — direkter SQL-Insert, weil belegung_repo erst in Task 8 kommt:
        let p: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_person (einsatz_id, registrier_nr, status, erfasst_von, geaendert_von, aktuelle_uhs_id) \
             VALUES (?, 1, 'betroffen', ?, ?, ?) RETURNING id")
            .bind(e).bind(b).bind(b).bind(u.id)
            .fetch_one(&pool).await.unwrap();
        let err = setze_status(&pool, e, u.id, "aufgeloest", b)
            .await
            .unwrap_err();
        assert!(
            matches!(err, AppError::Conflict(_)),
            "Auflösung blockt bei Belegung (409)"
        );
        // Storno blockt identisch:
        let err = storniere(&pool, e, u.id, b).await.unwrap_err();
        assert!(matches!(err, AppError::Conflict(_)));
        let _ = p; // unbenutzt — nur als Belegungs-Quelle
    }

    /// LLH-1249: Material an der UHS sperrt den Storno (422 mit Grund), sonst zeigte der Posten
    /// auf einen stornierten Ort. Nichts wird geschrieben; beendetes Material zählt nicht, und
    /// nach dem Lösen geht der Storno.
    #[tokio::test]
    async fn storniere_mit_material_an_der_uhs_ist_422() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let u = anlegen(&pool, e, b, daten("behandlungsplatz", "BHP Material"))
            .await
            .unwrap();
        let posten = |beendet: bool| {
            let pool = pool.clone();
            async move {
                sqlx::query_scalar::<_, i64>(
                    "INSERT INTO einsatz_material (einsatz_id, uhs_id, snap_bezeichnung, menge, \
                        art, beendet_at, beendet_als) \
                     VALUES (?, ?, 'Wolldecke', 20, 'verbrauchsgut', ?, ?) RETURNING id",
                )
                .bind(e)
                .bind(u.id)
                .bind(beendet.then_some("2026-05-28 10:00:00"))
                .bind(beendet.then_some("entlassen"))
                .fetch_one(&pool)
                .await
                .unwrap()
            }
        };
        posten(true).await;
        let an_uhs = posten(false).await;

        let err = storniere(&pool, e, u.id, b).await.unwrap_err();
        assert!(
            matches!(&err, AppError::UnprocessableEntity(m)
                if m == "Storno nicht möglich — noch 1 Material-Posten an der UHS; erst lösen"),
            "{err:?}"
        );
        assert!(laden(&pool, e, u.id).await.unwrap().storniert_at.is_none());
        let ort: Option<i64> =
            sqlx::query_scalar("SELECT uhs_id FROM einsatz_material WHERE id = ?")
                .bind(an_uhs)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(ort, Some(u.id), "der Posten bleibt an der UHS");

        sqlx::query("UPDATE einsatz_material SET uhs_id = NULL WHERE id = ?")
            .bind(an_uhs)
            .execute(&pool)
            .await
            .unwrap();
        storniere(&pool, e, u.id, b).await.unwrap();
        assert!(laden(&pool, e, u.id).await.unwrap().storniert_at.is_some());
    }

    #[tokio::test]
    async fn aktive_belegungen_zaehlt_korrekt() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let u = anlegen(&pool, e, b, daten("behandlungsplatz", "BHP 50"))
            .await
            .unwrap();
        // Zwei Personen, eine belegt:
        sqlx::query("INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von, aktuelle_uhs_id) \
                     VALUES (?, 1, ?, ?, ?)")
            .bind(e).bind(b).bind(b).bind(u.id).execute(&pool).await.unwrap();
        sqlx::query(
            "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
                     VALUES (?, 2, ?, ?)",
        )
        .bind(e)
        .bind(b)
        .bind(b)
        .execute(&pool)
        .await
        .unwrap();
        assert_eq!(
            aktive_belegungen_tx(&mut *pool.acquire().await.unwrap(), u.id)
                .await
                .unwrap(),
            1
        );
    }
}
