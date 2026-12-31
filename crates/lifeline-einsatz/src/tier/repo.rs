use super::{TierAnzeige, TierKarte, TierMarker};
use crate::error::AppError;
use sqlx::{SqliteConnection, SqlitePool};

/// Basis-SELECT inkl. LEFT JOIN auf `einsatz_person` für die read-only
/// Halter-Auflösung (`halter_registrier_nr`, `halter_storniert_at`).
const SELECT_ALLE: &str = "\
    SELECT t.id, t.einsatz_id, t.registrier_nr, t.status, t.spezies, \
           t.rasse_beschreibung, t.rufname, t.geschlecht, t.alter_geschaetzt, \
           t.farbe_beschreibung, t.kennzeichnung, t.groesse_gewicht, \
           t.halter_person_id, t.halter_kontakt, t.antreff_ort, \
           t.antreff_lat, t.antreff_lon, t.notiz, \
           t.abschluss_grund, t.abschluss_ziel, t.erfasst_at, t.erfasst_von, \
           t.geaendert_at, t.geaendert_von, t.storniert_at, t.storniert_von, \
           (SELECT b.anzeigename FROM benutzer b WHERE b.id = t.storniert_von) \
             AS storniert_von_name, \
           hp.registrier_nr AS halter_registrier_nr, \
           hp.storniert_at  AS halter_storniert_at \
    FROM einsatz_tier t \
    LEFT JOIN einsatz_person hp ON hp.id = t.halter_person_id \
                               AND hp.einsatz_id = t.einsatz_id";

/// Eingabedaten beim Anlegen. Strings bereits getrimmt (Handler-Aufgabe); leere
/// Werte als `None`. `spezies` ist Pflicht. `status` wird separat übergeben.
#[derive(Debug)]
pub struct NeueDaten<'a> {
    pub spezies: &'a str,
    pub rasse_beschreibung: Option<&'a str>,
    pub rufname: Option<&'a str>,
    pub geschlecht: Option<&'a str>,
    pub alter_geschaetzt: Option<i64>,
    pub farbe_beschreibung: Option<&'a str>,
    pub kennzeichnung: Option<&'a str>,
    pub groesse_gewicht: Option<&'a str>,
    pub halter_person_id: Option<i64>,
    pub halter_kontakt: Option<&'a str>,
    pub antreff_ort: Option<&'a str>,
    /// Koordinate des Fundorts (LLH-1123); das Paar prüft die Route.
    pub antreff_lat: Option<f64>,
    pub antreff_lon: Option<f64>,
    pub notiz: Option<&'a str>,
}

/// Patch-Daten mit einheitlicher Tri-State-Semantik (LFH-266/F12):
/// `None` = Feld nicht im Patch → unverändert · `Some(None)` = auf NULL setzen ·
/// `Some(Some(w))` = auf `w` setzen.
///
/// Die Halter-Felder trugen diese Semantik schon vorher (FK↔Freitext-Toggle); die neun
/// Identitäts-/Kontextfelder folgten bis LFH-266 der COALESCE-Semantik und ließen sich
/// deshalb über die API nie wieder leeren. Alle betroffenen Spalten sind nullable.
#[derive(Debug, Default)]
pub struct PatchDaten<'a> {
    pub rasse_beschreibung: Option<Option<&'a str>>,
    pub rufname: Option<Option<&'a str>>,
    pub geschlecht: Option<Option<&'a str>>,
    pub alter_geschaetzt: Option<Option<i64>>,
    pub farbe_beschreibung: Option<Option<&'a str>>,
    pub kennzeichnung: Option<Option<&'a str>>,
    pub groesse_gewicht: Option<Option<&'a str>>,
    pub antreff_ort: Option<Option<&'a str>>,
    /// Koordinate des Fundorts (LLH-1123), tri-state wie die übrigen Felder; das Paar prüft die
    /// Route gegen den wirksamen Zustand.
    pub antreff_lat: Option<Option<f64>>,
    pub antreff_lon: Option<Option<f64>>,
    pub notiz: Option<Option<&'a str>>,
    /// `Some(Some(id))` = setzen, `Some(None)` = auf NULL, `None` = unverändert.
    pub halter_person_id: Option<Option<i64>>,
    pub halter_kontakt: Option<Option<&'a str>>,
}

/// Tiere eines Einsatzes (ohne stornierte), optional gefiltert. Sortierung:
/// registrier_nr absteigend (neueste oben — Spec).
pub async fn liste(
    pool: &SqlitePool,
    einsatz_id: i64,
    status: Option<&str>,
    spezies: Option<&str>,
    halter_person_id: Option<i64>,
) -> Result<Vec<TierAnzeige>, AppError> {
    let sql = format!(
        "{SELECT_ALLE} WHERE t.einsatz_id = ?1 AND t.storniert_at IS NULL \
         AND (?2 IS NULL OR t.status = ?2) \
         AND (?3 IS NULL OR t.spezies = ?3) \
         AND (?4 IS NULL OR t.halter_person_id = ?4) \
         ORDER BY t.registrier_nr DESC"
    );
    Ok(sqlx::query_as::<_, TierAnzeige>(sqlx::AssertSqlSafe(&*sql))
        .bind(einsatz_id)
        .bind(status)
        .bind(spezies)
        .bind(halter_person_id)
        .fetch_all(pool)
        .await?)
}

/// Die Tiere der Lagekarte für den Lage-Snapshot (LLH-1123, design.md D3): offen oder vermisst,
/// nicht storniert, mit und ohne Koordinate; abgeschlossene zeigt die Karte nicht. Sortierung wie
/// [`liste`].
pub async fn karte_liste(pool: &SqlitePool, einsatz_id: i64) -> Result<Vec<TierKarte>, AppError> {
    Ok(sqlx::query_as::<_, TierKarte>(
        "SELECT id, registrier_nr, status, spezies, rufname, antreff_ort, antreff_lat, antreff_lon \
         FROM einsatz_tier \
         WHERE einsatz_id = ? AND storniert_at IS NULL AND status IN ('aktiv', 'vermisst') \
         ORDER BY registrier_nr DESC",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?)
}

/// Die Tiere der Lagekarte als schmale Marker (LLH-2492): dieselbe Auswahl und Sortierung wie
/// [`karte_liste`], aber ohne Fundort-Text.
pub async fn marker(pool: &SqlitePool, einsatz_id: i64) -> Result<Vec<TierMarker>, AppError> {
    Ok(sqlx::query_as::<_, TierMarker>(
        "SELECT id, registrier_nr, status, spezies, rufname, antreff_lat, antreff_lon \
         FROM einsatz_tier \
         WHERE einsatz_id = ? AND storniert_at IS NULL AND status IN ('aktiv', 'vermisst') \
         ORDER BY registrier_nr DESC",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?)
}

/// Lädt ein Tier (auch storniertes) eines Einsatzes; `NotFound`, falls es nicht
/// zu diesem Einsatz gehört (Org-Isolation).
pub async fn laden(
    pool: &SqlitePool,
    einsatz_id: i64,
    tier_id: i64,
) -> Result<TierAnzeige, AppError> {
    sqlx::query_as::<_, TierAnzeige>(sqlx::AssertSqlSafe(format!(
        "{SELECT_ALLE} WHERE t.id = ? AND t.einsatz_id = ?"
    )))
    .bind(tier_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)
}

/// Wie [`laden`], aber auf einer offenen Connection/Transaktion (für den In-Tx-Reload
/// beim atomaren Anlegen — liefert die frische Anzeige samt geparster Felder für ETB-Text
/// und Response in EINER Tx).
pub async fn laden_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    tier_id: i64,
) -> Result<TierAnzeige, AppError> {
    sqlx::query_as::<_, TierAnzeige>(sqlx::AssertSqlSafe(format!(
        "{SELECT_ALLE} WHERE t.id = ? AND t.einsatz_id = ?"
    )))
    .bind(tier_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Legt ein Tier an, vergibt `registrier_nr` atomar als
/// `COALESCE(MAX(registrier_nr),0)+1` je Einsatz (zählt stornierte mit — keine
/// Nummern-Wiederverwendung). `status` ∈ {`aktiv`, `vermisst`} (Route-validiert).
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    erfasser_id: i64,
    status: &str,
    daten: NeueDaten<'_>,
) -> Result<(i64, i64), AppError> {
    // Liefert (id, registrier_nr) — die registrier_nr wird für die ETB-Spur gebraucht
    // und ist erst nach dem INSERT (COALESCE(MAX)+1) bekannt.
    let row: (i64, i64) = sqlx::query_as(
        "INSERT INTO einsatz_tier \
            (einsatz_id, registrier_nr, status, spezies, rasse_beschreibung, rufname, \
             geschlecht, alter_geschaetzt, farbe_beschreibung, kennzeichnung, \
             groesse_gewicht, halter_person_id, halter_kontakt, antreff_ort, notiz, \
             erfasst_von, geaendert_von, antreff_lat, antreff_lon) \
         SELECT ?1, COALESCE(MAX(registrier_nr), 0) + 1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, \
                ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?15, ?16, ?17 \
         FROM einsatz_tier WHERE einsatz_id = ?1 \
         RETURNING id, registrier_nr",
    )
    .bind(einsatz_id)
    .bind(status)
    .bind(daten.spezies)
    .bind(daten.rasse_beschreibung)
    .bind(daten.rufname)
    .bind(daten.geschlecht)
    .bind(daten.alter_geschaetzt)
    .bind(daten.farbe_beschreibung)
    .bind(daten.kennzeichnung)
    .bind(daten.groesse_gewicht)
    .bind(daten.halter_person_id)
    .bind(daten.halter_kontakt)
    .bind(daten.antreff_ort)
    .bind(daten.notiz)
    .bind(erfasser_id)
    .bind(daten.antreff_lat)
    .bind(daten.antreff_lon)
    .fetch_one(&mut *conn)
    .await?;
    Ok(row)
}

/// Pool-Wrapper: legt an (eigene Tx) und lädt die Anzeige.
pub async fn anlegen(
    pool: &SqlitePool,
    einsatz_id: i64,
    erfasser_id: i64,
    status: &str,
    daten: NeueDaten<'_>,
) -> Result<TierAnzeige, AppError> {
    let mut conn = pool.acquire().await?;
    let (id, _) = anlegen_tx(&mut conn, einsatz_id, erfasser_id, status, daten).await?;
    drop(conn);
    laden(pool, einsatz_id, id).await
}

/// Aktualisiert Stammfelder. Identitäts- UND Halter-Felder tragen seit LFH-266/F12
/// einheitlich Tri-State-Semantik (siehe [`PatchDaten`]): `None` = unverändert,
/// `Some(None)` = auf NULL, `Some(Some(w))` = setzen.
/// Setzt `geaendert_at`/`geaendert_von`. `NotFound`, falls nicht zum Einsatz.
///
/// Optimistisches Lock (LFH-299/F10, Muster aus `person::repo::aktualisiere`): trägt der
/// Aufrufer `erwartet_geaendert_at` (den beim Laden gelesenen Stand), schreibt das UPDATE nur,
/// solange `geaendert_at` unverändert ist — sonst `Conflict` (409) statt eines stillen
/// Last-write-wins-Overwrites. `None` = bewusstes Overwrite (Escape-Hatch des Konfliktdialogs
/// und der Halter-Zuordnung aus der Personen-Detailseite). Bei 0 betroffenen Zeilen wird 404
/// (Zeile fehlt) von 409 (Zeile existiert, Stand veraltet) unterschieden.
pub async fn aktualisiere(
    pool: &SqlitePool,
    einsatz_id: i64,
    tier_id: i64,
    geaendert_von: i64,
    erwartet_geaendert_at: Option<&str>,
    ort: &crate::feld_cas::ExpectedValues<'_>,
    daten: PatchDaten<'_>,
) -> Result<TierAnzeige, AppError> {
    // ALLE Spalten nutzen ein Flag/Wert-Paar (`CASE WHEN ?n IS NULL THEN spalte ELSE ?n+1
    // END`), seit LFH-266/F12 auch die neun Identitätsfelder — nur so lässt sich eine Spalte
    // über die API wieder auf NULL setzen. Das SQL bleibt statisch, dynamisch ist nur das
    // CAS-Suffix (sqlx 0.9 nimmt für `query` ohnehin nur `&'static str`).
    //
    // Die nummerierten Platzhalter sind hier kein Stil, sondern Absicherung: die neun neuen
    // Identitäts-Paare liegen direkt VOR den bestehenden Halter-Paaren, eine um eine Position
    // verschobene Bind-Kette würde ein Identitäts-Flag auf einen Halter-Wert treffen lassen
    // und den Halter still mitleeren. Abgesichert von `patch_identitaet_laesst_halter_unberuehrt`.
    let mut sql = String::from(
        "UPDATE einsatz_tier SET \
            rasse_beschreibung = CASE WHEN ?1 IS NULL THEN rasse_beschreibung ELSE ?2 END, \
            rufname = CASE WHEN ?3 IS NULL THEN rufname ELSE ?4 END, \
            geschlecht = CASE WHEN ?5 IS NULL THEN geschlecht ELSE ?6 END, \
            alter_geschaetzt = CASE WHEN ?7 IS NULL THEN alter_geschaetzt ELSE ?8 END, \
            farbe_beschreibung = CASE WHEN ?9 IS NULL THEN farbe_beschreibung ELSE ?10 END, \
            kennzeichnung = CASE WHEN ?11 IS NULL THEN kennzeichnung ELSE ?12 END, \
            groesse_gewicht = CASE WHEN ?13 IS NULL THEN groesse_gewicht ELSE ?14 END, \
            antreff_ort = CASE WHEN ?15 IS NULL THEN antreff_ort ELSE ?16 END, \
            notiz = CASE WHEN ?17 IS NULL THEN notiz ELSE ?18 END, \
            halter_person_id = CASE WHEN ?19 THEN ?20 ELSE halter_person_id END, \
            halter_kontakt   = CASE WHEN ?21 THEN ?22 ELSE halter_kontakt END, \
            antreff_lat = CASE WHEN ?26 IS NULL THEN antreff_lat ELSE ?27 END, \
            antreff_lon = CASE WHEN ?28 IS NULL THEN antreff_lon ELSE ?29 END, \
            geaendert_at = strftime('%Y-%m-%d %H:%M:%S','now'), \
            geaendert_von = ?23 \
         WHERE id = ?24 AND einsatz_id = ?25",
    );
    // Die Koordinate (LLH-1123) hängt mit ?26…?29 hinten an, damit die bestehende Nummernkette
    // unverändert bleibt; das CAS-Suffix rückt dafür auf ?30.
    if erwartet_geaendert_at.is_some() {
        sql.push_str(" AND geaendert_at = ?30");
    }
    // Feld-CAS des Fundorts (LLH-2745) ab ?31, neben dem Zeilenvergleich des Formulars.
    sql.push_str(&ort.sql_suffix(31));
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(daten.rasse_beschreibung.map(|_| 1_i64))
        .bind(daten.rasse_beschreibung.and_then(|v| v))
        .bind(daten.rufname.map(|_| 1_i64))
        .bind(daten.rufname.and_then(|v| v))
        .bind(daten.geschlecht.map(|_| 1_i64))
        .bind(daten.geschlecht.and_then(|v| v))
        .bind(daten.alter_geschaetzt.map(|_| 1_i64))
        .bind(daten.alter_geschaetzt.and_then(|v| v))
        .bind(daten.farbe_beschreibung.map(|_| 1_i64))
        .bind(daten.farbe_beschreibung.and_then(|v| v))
        .bind(daten.kennzeichnung.map(|_| 1_i64))
        .bind(daten.kennzeichnung.and_then(|v| v))
        .bind(daten.groesse_gewicht.map(|_| 1_i64))
        .bind(daten.groesse_gewicht.and_then(|v| v))
        .bind(daten.antreff_ort.map(|_| 1_i64))
        .bind(daten.antreff_ort.and_then(|v| v))
        .bind(daten.notiz.map(|_| 1_i64))
        .bind(daten.notiz.and_then(|v| v))
        .bind(daten.halter_person_id.is_some()) // Flag: Halter-FK im Patch enthalten?
        .bind(daten.halter_person_id.flatten()) // Wert (oder NULL bei Some(None))
        .bind(daten.halter_kontakt.is_some()) // Flag: Halter-Kontakt im Patch enthalten?
        .bind(daten.halter_kontakt.flatten()) // Wert (oder NULL bei Some(None))
        .bind(geaendert_von)
        .bind(tier_id)
        .bind(einsatz_id)
        .bind(daten.antreff_lat.map(|_| 1_i64))
        .bind(daten.antreff_lat.and_then(|v| v))
        .bind(daten.antreff_lon.map(|_| 1_i64))
        .bind(daten.antreff_lon.and_then(|v| v));
    // ?30 ist der optionale Stand; mit Ortsvergleich bindet er auch ohne Guard, damit ?31… ihren
    // Platz behalten (ohne beides gibt es keinen ?30).
    if erwartet_geaendert_at.is_some() || !ort.is_empty() {
        q = q.bind(erwartet_geaendert_at);
    }
    let betroffen = ort.bind_all(q).execute(pool).await?.rows_affected();
    if betroffen == 0 {
        // Ein überholter Fundort (LLH-2745) ist `Veraltet`, gleich ob auch ein Stand mitkam.
        if !ort.is_empty() {
            return Err(crate::feld_cas::ohne_treffer(
                pool,
                "einsatz_tier",
                einsatz_id,
                tier_id,
                ort,
            )
            .await);
        }
        // Mit Guard: existiert die Zeile → veralteter Stand (409), sonst fehlt sie (404).
        if erwartet_geaendert_at.is_some() {
            let existiert: Option<i64> =
                sqlx::query_scalar("SELECT 1 FROM einsatz_tier WHERE id = ? AND einsatz_id = ?")
                    .bind(tier_id)
                    .bind(einsatz_id)
                    .fetch_optional(pool)
                    .await?;
            if existiert.is_some() {
                return Err(AppError::Conflict(
                    "Der Datensatz wurde zwischenzeitlich geändert. Bitte neu laden.".into(),
                ));
            }
        }
        return Err(AppError::NotFound);
    }
    laden(pool, einsatz_id, tier_id).await
}

/// Setzt den Status (Übergangsvalidierung ist Handler-Aufgabe via
/// `darf_uebergehen`). **Beim Übergang `→ abgeschlossen` werden `abschluss_grund`
/// (Pflicht, Route-validiert) und `abschluss_ziel` (optional) im selben UPDATE
/// geschrieben — sonst verletzt der DB-CHECK.** Bei jedem anderen Zielzustand
/// bleiben die Abschluss-Felder unverändert (Audit-Spur des letzten Abschlusses).
/// `NotFound`, falls nicht zum Einsatz.
pub async fn setze_status_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    tier_id: i64,
    neuer_status: &str,
    abschluss_grund: Option<&str>,
    abschluss_ziel: Option<&str>,
    geaendert_von: i64,
) -> Result<(), AppError> {
    let betroffen = if neuer_status == "abgeschlossen" {
        sqlx::query(
            "UPDATE einsatz_tier SET status = ?, abschluss_grund = ?, abschluss_ziel = ?, \
                geaendert_at = strftime('%Y-%m-%d %H:%M:%S','now'), geaendert_von = ? \
             WHERE id = ? AND einsatz_id = ?",
        )
        .bind(neuer_status)
        .bind(abschluss_grund)
        .bind(abschluss_ziel)
        .bind(geaendert_von)
        .bind(tier_id)
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?
        .rows_affected()
    } else {
        sqlx::query(
            "UPDATE einsatz_tier SET status = ?, \
                geaendert_at = strftime('%Y-%m-%d %H:%M:%S','now'), geaendert_von = ? \
             WHERE id = ? AND einsatz_id = ?",
        )
        .bind(neuer_status)
        .bind(geaendert_von)
        .bind(tier_id)
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?
        .rows_affected()
    };
    if betroffen == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Pool-Wrapper (eigene Tx).
pub async fn setze_status(
    pool: &SqlitePool,
    einsatz_id: i64,
    tier_id: i64,
    neuer_status: &str,
    abschluss_grund: Option<&str>,
    abschluss_ziel: Option<&str>,
    geaendert_von: i64,
) -> Result<(), AppError> {
    let mut conn = pool.acquire().await?;
    setze_status_tx(
        &mut conn,
        einsatz_id,
        tier_id,
        neuer_status,
        abschluss_grund,
        abschluss_ziel,
        geaendert_von,
    )
    .await
}

/// Soft-Delete (Fehleingabe): setzt `storniert_at`. Bleibt referenzierbar.
/// Fremd → `NotFound`, schon storniert → `Conflict`.
pub async fn storniere_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    tier_id: i64,
    geaendert_von: i64,
) -> Result<(), AppError> {
    crate::storno::storniere(
        conn,
        "einsatz_tier",
        "einsatz_id",
        einsatz_id,
        tier_id,
        crate::storno::Vermerk::GeaendertUndStorniert(geaendert_von),
        Some("Tier ist bereits storniert"),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_pool;
    use crate::tier::{AbschlussGrund, Spezies, TierStatus};
    use sqlx::SqlitePool;

    /// Minimal-Setup: eine Org, ein Benutzer, ein aktiver Einsatz. Liefert (benutzer_id, einsatz_id).
    async fn setup(pool: &SqlitePool) -> (i64, i64) {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Test-Orga')")
            .execute(pool)
            .await
            .unwrap();
        let benutzer_id: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, aktiv) \
             VALUES (1, 'A', 'a', 'h', 'keiner', 'keine', 1) RETURNING id")
            .fetch_one(pool).await.unwrap();
        let einsatz_id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung, status, begonnen_at) \
             VALUES (1, 'Lage', 'aktiv', '2026-05-29') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        (benutzer_id, einsatz_id)
    }

    fn hund<'a>() -> NeueDaten<'a> {
        NeueDaten {
            spezies: "hund",
            rasse_beschreibung: None,
            rufname: None,
            geschlecht: None,
            alter_geschaetzt: None,
            farbe_beschreibung: None,
            kennzeichnung: None,
            groesse_gewicht: None,
            halter_person_id: None,
            halter_kontakt: None,
            antreff_ort: None,
            antreff_lat: None,
            antreff_lon: None,
            notiz: None,
        }
    }

    /// Legt eine Person an (Halter-FK-Ziel) und liefert ihre id.
    async fn person_anlegen(pool: &SqlitePool, einsatz_id: i64) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
             VALUES (?, (SELECT COALESCE(MAX(registrier_nr),0)+1 FROM einsatz_person WHERE einsatz_id = ?), 1, 1) \
             RETURNING id")
            .bind(einsatz_id).bind(einsatz_id).fetch_one(pool).await.unwrap()
    }

    #[tokio::test]
    async fn registrier_nr_ist_fortlaufend_und_zaehlt_stornierte_mit() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let t1 = anlegen(&pool, e, b, "aktiv", hund()).await.unwrap();
        assert_eq!(t1.registrier_nr, 1);
        assert_eq!(t1.status, TierStatus::Aktiv);
        storniere_tx(&mut *pool.acquire().await.unwrap(), e, t1.id, b)
            .await
            .unwrap();
        let t2 = anlegen(&pool, e, b, "vermisst", hund()).await.unwrap();
        assert_eq!(t2.registrier_nr, 2, "Soft-Delete recycelt keine Nummern");
        assert_eq!(t2.status, TierStatus::Vermisst);
    }

    /// Der zweite Storno in einer Transaktion scheitert mit 409 und rollt damit auch den
    /// ETB-Nachweis zurück, den der Handler in derselben Transaktion schreibt.
    #[tokio::test]
    async fn doppel_storno_in_tx_ist_konflikt() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let t = anlegen(&pool, e, b, "aktiv", hund()).await.unwrap();
        let mut conn = pool.acquire().await.unwrap();
        storniere_tx(&mut conn, e, t.id, b).await.unwrap();
        let err = storniere_tx(&mut conn, e, t.id, b).await.unwrap_err();
        assert!(
            matches!(&err, AppError::Conflict(m) if m == "Tier ist bereits storniert"),
            "{err:?}"
        );
    }

    #[tokio::test]
    async fn storno_haelt_fest_wer_storniert_hat() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let t = anlegen(&pool, e, b, "aktiv", hund()).await.unwrap();
        assert_eq!(
            laden(&pool, e, t.id).await.unwrap().storniert_von_name,
            None
        );
        storniere_tx(&mut *pool.acquire().await.unwrap(), e, t.id, b)
            .await
            .unwrap();
        let detail = laden(&pool, e, t.id).await.unwrap();
        assert_eq!(detail.storniert_von, Some(b));
        assert_eq!(detail.storniert_von_name.as_deref(), Some("A"));
    }

    #[tokio::test]
    async fn liste_blendet_stornierte_aus_detail_zeigt_sie() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let t1 = anlegen(&pool, e, b, "aktiv", hund()).await.unwrap();
        storniere_tx(&mut *pool.acquire().await.unwrap(), e, t1.id, b)
            .await
            .unwrap();
        let liste = liste(&pool, e, None, None, None).await.unwrap();
        assert!(liste.is_empty(), "storniertes Tier nicht in der Liste");
        let detail = laden(&pool, e, t1.id).await.unwrap();
        assert!(
            detail.storniert_at.is_some(),
            "Detail liefert storniertes Tier"
        );
    }

    #[tokio::test]
    async fn liste_filtert_nach_status_und_spezies() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        anlegen(&pool, e, b, "aktiv", hund()).await.unwrap();
        anlegen(
            &pool,
            e,
            b,
            "aktiv",
            NeueDaten {
                spezies: "katze",
                ..hund()
            },
        )
        .await
        .unwrap();
        let t3 = anlegen(&pool, e, b, "aktiv", hund()).await.unwrap();
        setze_status(&pool, e, t3.id, "vermisst", None, None, b)
            .await
            .unwrap();

        let vermisste = liste(&pool, e, Some("vermisst"), None, None).await.unwrap();
        assert_eq!(vermisste.len(), 1);
        let katzen = liste(&pool, e, None, Some("katze"), None).await.unwrap();
        assert_eq!(katzen.len(), 1);
        assert_eq!(katzen[0].spezies, Spezies::Katze);
    }

    #[tokio::test]
    async fn liste_sortiert_neueste_oben() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        anlegen(&pool, e, b, "aktiv", hund()).await.unwrap(); // nr 1
        anlegen(&pool, e, b, "aktiv", hund()).await.unwrap(); // nr 2
        let liste = liste(&pool, e, None, None, None).await.unwrap();
        assert_eq!(liste[0].registrier_nr, 2, "neueste oben (DESC)");
        assert_eq!(liste[1].registrier_nr, 1);
    }

    #[tokio::test]
    async fn halter_fk_wird_aufgeloest_und_join_felder_gesetzt() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let halter = person_anlegen(&pool, e).await;
        let t = anlegen(
            &pool,
            e,
            b,
            "aktiv",
            NeueDaten {
                halter_person_id: Some(halter),
                ..hund()
            },
        )
        .await
        .unwrap();
        assert_eq!(t.halter_person_id, Some(halter));
        assert_eq!(
            t.halter_registrier_nr,
            Some(1),
            "Join löst R-Nr des Halters auf"
        );
        assert!(t.halter_storniert_at.is_none());

        // Halter-Person soft-löschen → FK bleibt zulässig, Join löst weiterhin auf.
        sqlx::query("UPDATE einsatz_person SET storniert_at = '2026-05-29 10:00:00' WHERE id = ?")
            .bind(halter)
            .execute(&pool)
            .await
            .unwrap();
        let nachher = laden(&pool, e, t.id).await.unwrap();
        assert_eq!(
            nachher.halter_person_id,
            Some(halter),
            "Tier-Datensatz unverändert"
        );
        assert!(
            nachher.halter_storniert_at.is_some(),
            "Join zeigt storniert"
        );
    }

    #[tokio::test]
    async fn patch_toggle_fk_zu_freitext() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let halter = person_anlegen(&pool, e).await;
        let t = anlegen(
            &pool,
            e,
            b,
            "aktiv",
            NeueDaten {
                halter_person_id: Some(halter),
                ..hund()
            },
        )
        .await
        .unwrap();
        // FK → Freitext: FK auf NULL, Kontakt setzen.
        let nachher = aktualisiere(
            &pool,
            e,
            t.id,
            b,
            None,
            &crate::feld_cas::ExpectedValues::new(),
            PatchDaten {
                halter_person_id: Some(None),
                halter_kontakt: Some(Some("Frau Müller, 0170-123")),
                ..PatchDaten::default()
            },
        )
        .await
        .unwrap();
        assert!(nachher.halter_person_id.is_none());
        assert_eq!(
            nachher.halter_kontakt.as_deref(),
            Some("Frau Müller, 0170-123")
        );
        assert!(
            nachher.halter_registrier_nr.is_none(),
            "kein FK → kein Join-Ergebnis"
        );
    }

    #[tokio::test]
    async fn abschluss_schreibt_grund_im_selben_update() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let t = anlegen(&pool, e, b, "aktiv", hund()).await.unwrap();
        // Ohne abschluss_grund würde der DB-CHECK verletzt → wir übergeben ihn.
        setze_status(
            &pool,
            e,
            t.id,
            "abgeschlossen",
            Some("uebergabe_tierarzt"),
            Some("Tierarzt Müller"),
            b,
        )
        .await
        .unwrap();
        let nachher = laden(&pool, e, t.id).await.unwrap();
        assert_eq!(nachher.status, TierStatus::Abgeschlossen);
        assert_eq!(
            nachher.abschluss_grund,
            Some(AbschlussGrund::UebergabeTierarzt)
        );
        assert_eq!(nachher.abschluss_ziel.as_deref(), Some("Tierarzt Müller"));

        // Korrektur zurück → Status ändert sich, Abschluss-Felder bleiben.
        setze_status(&pool, e, t.id, "aktiv", None, None, b)
            .await
            .unwrap();
        let korrigiert = laden(&pool, e, t.id).await.unwrap();
        assert_eq!(korrigiert.status, TierStatus::Aktiv);
        assert_eq!(
            korrigiert.abschluss_grund,
            Some(AbschlussGrund::UebergabeTierarzt),
            "Abschluss-Grund bleibt als Audit-Spur erhalten"
        );
    }

    /// LLH-1123: Koordinate des Fundorts beim Anlegen, Setzen und Entfernen über den Patch; ein
    /// Patch ohne Koordinate lässt sie stehen.
    #[tokio::test]
    async fn antreff_koordinate_anlegen_setzen_und_entfernen() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let t = anlegen(
            &pool,
            e,
            b,
            "aktiv",
            NeueDaten {
                antreff_lat: Some(52.25),
                antreff_lon: Some(9.125),
                ..hund()
            },
        )
        .await
        .unwrap();
        assert_eq!((t.antreff_lat, t.antreff_lon), (Some(52.25), Some(9.125)));

        let ohne = aktualisiere(
            &pool,
            e,
            t.id,
            b,
            None,
            &crate::feld_cas::ExpectedValues::new(),
            PatchDaten {
                notiz: Some(Some("Weide")),
                ..PatchDaten::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(
            (ohne.antreff_lat, ohne.antreff_lon),
            (Some(52.25), Some(9.125)),
            "ein Patch ohne Koordinate lässt sie stehen"
        );

        let versetzt = aktualisiere(
            &pool,
            e,
            t.id,
            b,
            None,
            &crate::feld_cas::ExpectedValues::new(),
            PatchDaten {
                antreff_lat: Some(Some(51.5)),
                antreff_lon: Some(Some(8.75)),
                ..PatchDaten::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(
            (versetzt.antreff_lat, versetzt.antreff_lon),
            (Some(51.5), Some(8.75))
        );
        assert_eq!(
            versetzt.notiz.as_deref(),
            Some("Weide"),
            "nur das Paar geändert"
        );

        let entfernt = aktualisiere(
            &pool,
            e,
            t.id,
            b,
            None,
            &crate::feld_cas::ExpectedValues::new(),
            PatchDaten {
                antreff_lat: Some(None),
                antreff_lon: Some(None),
                ..PatchDaten::default()
            },
        )
        .await
        .unwrap();
        assert_eq!((entfernt.antreff_lat, entfernt.antreff_lon), (None, None));
    }

    /// LLH-1123: die Kartenform friert nur offene und vermisste, nicht stornierte Tiere ein, mit
    /// und ohne Koordinate, neueste oben.
    #[tokio::test]
    async fn karte_liste_nur_offene_und_vermisste() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let offen = anlegen(
            &pool,
            e,
            b,
            "aktiv",
            NeueDaten {
                antreff_lat: Some(52.0),
                antreff_lon: Some(9.0),
                ..hund()
            },
        )
        .await
        .unwrap();
        let vermisst = anlegen(&pool, e, b, "vermisst", hund()).await.unwrap();
        let abgeschlossen = anlegen(&pool, e, b, "aktiv", hund()).await.unwrap();
        setze_status(
            &pool,
            e,
            abgeschlossen.id,
            "abgeschlossen",
            Some("verstorben"),
            None,
            b,
        )
        .await
        .unwrap();
        let storniert = anlegen(&pool, e, b, "aktiv", hund()).await.unwrap();
        storniere_tx(&mut *pool.acquire().await.unwrap(), e, storniert.id, b)
            .await
            .unwrap();

        let karte = karte_liste(&pool, e).await.unwrap();
        let ids: Vec<i64> = karte.iter().map(|t| t.id).collect();
        assert_eq!(ids, vec![vermisst.id, offen.id]);
        assert_eq!(karte[1].antreff_lat, Some(52.0));
        assert_eq!(karte[0].status, TierStatus::Vermisst);
    }

    #[tokio::test]
    async fn laden_fremder_einsatz_ist_notfound() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let t = anlegen(&pool, e, b, "aktiv", hund()).await.unwrap();
        let err = laden(&pool, 999, t.id).await.unwrap_err();
        assert!(matches!(err, AppError::NotFound));
    }

    /// LFH-299/F10: optimistisches Lock über `geaendert_at`. Deterministische Zeitstempel
    /// (nicht `now`) vermeiden das 1s-Aliasing im Test.
    #[tokio::test]
    async fn aktualisiere_optimistisches_lock_ueber_geaendert_at() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let t = anlegen(&pool, e, b, "aktiv", hund()).await.unwrap();
        // Bekannten, klar von „jetzt" verschiedenen Stand setzen.
        sqlx::query("UPDATE einsatz_tier SET geaendert_at = '2000-01-01 00:00:00' WHERE id = ?")
            .bind(t.id)
            .execute(&pool)
            .await
            .unwrap();
        let stand = "2000-01-01 00:00:00";

        // Korrekter Stand → Erfolg (und bumpt geaendert_at auf „jetzt").
        aktualisiere(
            &pool,
            e,
            t.id,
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

        // Derselbe (jetzt veraltete) Stand → Conflict, kein Overwrite.
        let err = aktualisiere(
            &pool,
            e,
            t.id,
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
            matches!(err, AppError::Conflict(_)),
            "veralteter Stand muss 409 (Conflict) sein, war: {err:?}"
        );
        let jetzt = laden(&pool, e, t.id).await.unwrap();
        assert_eq!(
            jetzt.notiz.as_deref(),
            Some("A"),
            "Konflikt darf den Overwrite nicht durchlassen"
        );

        // Ohne Stand (None) = bewusstes Overwrite (Escape-Hatch) → Erfolg.
        aktualisiere(
            &pool,
            e,
            t.id,
            b,
            None,
            &crate::feld_cas::ExpectedValues::new(),
            PatchDaten {
                notiz: Some(Some("C")),
                ..PatchDaten::default()
            },
        )
        .await
        .expect("None = bewusstes Overwrite");
        assert_eq!(
            laden(&pool, e, t.id).await.unwrap().notiz.as_deref(),
            Some("C")
        );

        // Guard gesetzt, Zeile existiert nicht → 404 (nicht 409).
        let err = aktualisiere(
            &pool,
            e,
            999_999,
            b,
            Some(stand),
            &crate::feld_cas::ExpectedValues::new(),
            PatchDaten {
                notiz: Some(Some("D")),
                ..PatchDaten::default()
            },
        )
        .await
        .unwrap_err();
        assert!(
            matches!(err, AppError::NotFound),
            "fehlende Zeile bleibt 404, war: {err:?}"
        );
    }
}
