use super::{Kreis, LageZoneAnzeige, LageZoneTyp};
use crate::error::AppError;
use sqlx::{SqliteConnection, SqlitePool};

/// Felder zum Anlegen einer Zone (durch den Handler validiert/normalisiert).
#[derive(Debug)]
pub struct ZoneNeu<'a> {
    pub typ: &'a str,
    pub geometrie_typ: &'a str,
    pub geometrie: &'a str,
    pub label: Option<&'a str>,
    pub farbe: Option<&'a str>,
    pub notiz: Option<&'a str>,
    /// Ansichts-Zugehörigkeit: `None` = auf allen Ansichten sichtbar.
    pub ansicht_id: Option<i64>,
    /// Zugeordneter Evakuierungsbezirk. Typ, Einsatz, Lebenszyklus und Modulrecht hat der Handler
    /// geprüft; hier wird nur geschrieben.
    pub evakuierungsbezirk_id: Option<i64>,
    /// Kreisangaben (LLH-1043); dann ist `geometrie` die Kreisnäherung des Servers.
    pub kreis: Option<Kreis>,
    pub erstellt_von: i64,
}

/// Neue Geometrie einer Zone (LLH-1043). Geprüft hat der Handler.
#[derive(Debug, Clone, Copy)]
pub enum GeometriePatch<'a> {
    /// Punktweise Bearbeitung: die Geometrie ersetzt die alte, die Kreisangaben fallen weg.
    Frei(&'a str),
    /// Kreis neu gerechnet (Radius geändert): Geometrie und Kreisangaben zusammen.
    Kreis { geometrie: &'a str, kreis: Kreis },
}

/// `None` = unverändert; `Some(None)` = auf NULL/abspalten; `Some(Some(x))` = setzen.
#[derive(Debug, Default)]
pub struct ZonePatch<'a> {
    pub typ: Option<&'a str>,
    pub label: Option<Option<&'a str>>,
    pub farbe: Option<Option<&'a str>>,
    pub notiz: Option<Option<&'a str>>,
    pub gefahrengebiet_id: Option<Option<i64>>,
    /// Verschieben/Freigeben: `None` = unverändert, `Some(None)` = auf alle Ansichten (NULL),
    /// `Some(Some(x))` = auf Ansicht x.
    pub ansicht_id: Option<Option<i64>>,
    /// Bezirks-Zuordnung: `None` = unverändert, `Some(None)` = lösen, `Some(Some(x))` = zuordnen.
    /// Wechselt die Zone weg vom Typ `evakuierungsbezirk`, fällt die Zuordnung ohnehin (wie beim
    /// Gefahrengebiet).
    pub evakuierungsbezirk_id: Option<Option<i64>>,
    /// Geometrie ersetzen (LLH-1043): `None` = unverändert.
    pub geometrie: Option<GeometriePatch<'a>>,
}

const SELECT_ALLE: &str = "\
    SELECT id, einsatz_id, typ, geometrie_typ, geometrie, label, farbe, notiz, \
           gefahrengebiet_id, ansicht_id, evakuierungsbezirk_id, kreis_mitte_lat, kreis_mitte_lon, \
           kreis_radius_m, erstellt_von, erstellt_at, geaendert_at \
    FROM lage_zone";

#[derive(sqlx::FromRow)]
struct Row {
    id: i64,
    einsatz_id: i64,
    #[sqlx(try_from = "String")]
    typ: LageZoneTyp,
    geometrie_typ: String,
    geometrie: String,
    label: Option<String>,
    farbe: Option<String>,
    notiz: Option<String>,
    gefahrengebiet_id: Option<i64>,
    ansicht_id: Option<i64>,
    evakuierungsbezirk_id: Option<i64>,
    kreis_mitte_lat: Option<f64>,
    kreis_mitte_lon: Option<f64>,
    kreis_radius_m: Option<f64>,
    erstellt_von: i64,
    erstellt_at: String,
    geaendert_at: String,
}

fn zu_anzeige(r: Row) -> LageZoneAnzeige {
    LageZoneAnzeige {
        id: r.id,
        einsatz_id: r.einsatz_id,
        typ: r.typ,
        geometrie_typ: r.geometrie_typ,
        geometrie: r.geometrie,
        label: r.label,
        farbe: r.farbe,
        notiz: r.notiz,
        gefahrengebiet_id: r.gefahrengebiet_id,
        ansicht_id: r.ansicht_id,
        evakuierungsbezirk_id: r.evakuierungsbezirk_id,
        kreis_mitte_lat: r.kreis_mitte_lat,
        kreis_mitte_lon: r.kreis_mitte_lon,
        kreis_radius_m: r.kreis_radius_m,
        erstellt_von: r.erstellt_von,
        erstellt_at: r.erstellt_at,
        geaendert_at: r.geaendert_at,
    }
}

/// Alle Zonen eines Einsatzes, älteste zuerst. `ansicht = Some(x)` liefert die Zonen der Ansicht
/// x PLUS die ansichtslosen; `None` liefert alles.
pub async fn liste(
    pool: &SqlitePool,
    einsatz_id: i64,
    ansicht: Option<i64>,
) -> Result<Vec<LageZoneAnzeige>, AppError> {
    let sql = match ansicht {
        Some(_) => format!(
            "{SELECT_ALLE} WHERE einsatz_id = ? AND (ansicht_id IS NULL OR ansicht_id = ?) ORDER BY id"
        ),
        None => format!("{SELECT_ALLE} WHERE einsatz_id = ? ORDER BY id"),
    };
    let mut q = sqlx::query_as::<_, Row>(sqlx::AssertSqlSafe(sql)).bind(einsatz_id);
    if let Some(a) = ansicht {
        q = q.bind(a);
    }
    let rows = q.fetch_all(pool).await?;
    Ok(rows.into_iter().map(zu_anzeige).collect())
}

/// Lädt eine Zone; `NotFound`, falls nicht zum Einsatz.
pub async fn laden(
    pool: &SqlitePool,
    einsatz_id: i64,
    id: i64,
) -> Result<LageZoneAnzeige, AppError> {
    sqlx::query_as::<_, Row>(sqlx::AssertSqlSafe(format!(
        "{SELECT_ALLE} WHERE id = ? AND einsatz_id = ?"
    )))
    .bind(id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?
    .map(zu_anzeige)
    .ok_or(AppError::NotFound)
}

/// Wie [`laden`], auf einer offenen Verbindung: die frische Anzeige für ETB-Text und Response in
/// derselben `write_retry!`-Transaktion. `NotFound`, falls fremd.
pub async fn laden_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
) -> Result<LageZoneAnzeige, AppError> {
    sqlx::query_as::<_, Row>(sqlx::AssertSqlSafe(format!(
        "{SELECT_ALLE} WHERE id = ? AND einsatz_id = ?"
    )))
    .bind(id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .map(zu_anzeige)
    .ok_or(AppError::NotFound)
}

/// Legt eine Zone (bereits validiert) in einer offenen Transaktion an und liefert die `id`.
/// Gefahrengebiet-Zonen tragen immer eine Gruppe; Gruppen- und Zonen-INSERT laufen auf derselben
/// Verbindung, damit keine Geister-Gruppe zurückbleibt. Beides sind reine INSERTs und damit
/// retry-sicher.
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    daten: ZoneNeu<'_>,
) -> Result<i64, AppError> {
    let bezirk_id = if daten.typ == "evakuierungsbezirk" {
        daten.evakuierungsbezirk_id
    } else {
        None
    };
    if let Some(b) = bezirk_id {
        bezirk_lebt_tx(&mut *conn, einsatz_id, b).await?;
    }
    let gebiet_id = if daten.typ == "gefahrengebiet" {
        Some(
            crate::gefahr::repo::gebiet_anlegen(
                &mut *conn,
                einsatz_id,
                daten.label,
                daten.erstellt_von,
            )
            .await?,
        )
    } else {
        None
    };
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO lage_zone \
            (einsatz_id, typ, geometrie_typ, geometrie, label, farbe, notiz, gefahrengebiet_id, ansicht_id, \
             evakuierungsbezirk_id, kreis_mitte_lat, kreis_mitte_lon, kreis_radius_m, erstellt_von) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id).bind(daten.typ).bind(daten.geometrie_typ).bind(daten.geometrie)
    .bind(daten.label).bind(daten.farbe).bind(daten.notiz).bind(gebiet_id)
    // `ansicht_id` nur an der Zone; die Gefahrengebiet-Gruppe ist ansichtslos.
    .bind(daten.ansicht_id)
    // Nur an Bezirksflächen; an jedem anderen Typ bleibt die Spalte leer.
    .bind(bezirk_id)
    .bind(daten.kreis.map(|k| k.mitte_lat))
    .bind(daten.kreis.map(|k| k.mitte_lon))
    .bind(daten.kreis.map(|k| k.radius_m))
    .bind(daten.erstellt_von)
    .fetch_one(&mut *conn).await?;
    Ok(id)
}

/// Wache der Bezirks-Zuordnung in der Transaktion: der Bezirk gehört zum Einsatz und ist nicht
/// storniert, geprüft auf DERSELBEN Verbindung wie das Schreiben. Die Route prüft vorab (für
/// 403/404/409); diese Wache schließt das Fenster, in dem ein paralleler Storno die Fläche
/// sonst an eine Fehlanlage hängen ließe. Verfehlt → 409.
async fn bezirk_lebt_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    bezirk_id: i64,
) -> Result<(), AppError> {
    let lebt: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM evakuierungsbezirk \
         WHERE id = ? AND einsatz_id = ? AND storniert_at IS NULL)",
    )
    .bind(bezirk_id)
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    if lebt {
        Ok(())
    } else {
        Err(AppError::Conflict(
            "Evakuierungsbezirk ist nicht mehr zuordenbar (storniert)".into(),
        ))
    }
}

/// Pool-Wrapper: legt in eigener Transaktion an und lädt die Anzeige.
pub async fn anlegen(
    pool: &SqlitePool,
    einsatz_id: i64,
    daten: ZoneNeu<'_>,
) -> Result<LageZoneAnzeige, AppError> {
    let mut conn = pool.acquire().await?;
    let id = anlegen_tx(&mut conn, einsatz_id, daten).await?;
    drop(conn);
    laden(pool, einsatz_id, id).await
}

/// Partial-Update gegen den Effektivzustand (nur gesendete Felder), `geaendert_at` stets neu.
/// Die Geometrie ändert sich nur über [`GeometriePatch`]: frei gesetzt fallen die Kreisangaben weg,
/// ein neu gerechneter Kreis schreibt sie mit (LLH-1043). `NotFound`, falls fremd.
///
/// Feld-CAS (LLH-2745, `crate::feld_cas`): trägt eine Spalte aus `erwartet` unter der
/// Schreibsperre einen anderen Wert, ist der Altwert überholt (409 `veraltet`) und nichts wird
/// geschrieben, auch keine neue Gruppe. Ohne Altwert kein Vergleich.
pub async fn aktualisiere(
    pool: &SqlitePool,
    einsatz_id: i64,
    id: i64,
    benutzer_id: i64,
    daten: ZonePatch<'_>,
    erwartet: &crate::feld_cas::ExpectedValues<'_>,
) -> Result<LageZoneAnzeige, AppError> {
    // Gruppen-INSERT (Split/Neuanlage) und UPDATE laufen atomar, damit nie eine Gruppe ohne Zone
    // zurückbleibt.
    // BEGIN IMMEDIATE über `write_retry!` (LLH-1693): der Zweig „Bezirk setzen“ liest erst
    // (`bezirk_lebt_tx`) und schreibt dann; unter deferred `BEGIN` scheiterte das Hochstufen bei
    // einem fremden Schreiber sofort mit BUSY (503).
    let (alt_gebiet, ziel_gebiet) = crate::write_retry!(pool, |conn| {
        // Bestand aus der Zeile unter der Schreibsperre, nicht aus einem Stand vor der Transaktion
        // (LLH-1882): ein paralleler Schreiber kann Typ oder Gruppe inzwischen geändert und die
        // alte Gruppe schon aufgeräumt haben.
        let vorher = laden_tx(&mut *conn, einsatz_id, id).await?;
        crate::feld_cas::check_zeile_tx(&mut *conn, "lage_zone", einsatz_id, id, erwartet).await?;
        let neuer_typ = daten.typ.unwrap_or(vorher.typ.as_str());
        let alt_gebiet = vorher.gefahrengebiet_id;

        // Gefahrengebiet-Zonen tragen IMMER eine Gruppe: `Some(None)` heißt nicht „NULL“, sondern „in
        // eine neue eigene Gruppe abspalten“.
        let ziel_gebiet: Option<i64> = if neuer_typ != "gefahrengebiet" {
            None
        } else {
            match daten.gefahrengebiet_id {
                Some(Some(zielid)) => Some(zielid),
                Some(None) => Some(
                    crate::gefahr::repo::gebiet_anlegen(
                        &mut *conn,
                        einsatz_id,
                        vorher.label.as_deref(),
                        benutzer_id,
                    )
                    .await?,
                ),
                None => match alt_gebiet {
                    Some(g) => Some(g),
                    None => Some(
                        crate::gefahr::repo::gebiet_anlegen(
                            &mut *conn,
                            einsatz_id,
                            vorher.label.as_deref(),
                            benutzer_id,
                        )
                        .await?,
                    ),
                },
            }
        };

        // Bezirks-Zuordnung: ein anderer Typ trägt nie einen Bezirk; sonst gewinnt der Patch; sonst
        // bleibt der Bestand der ZEILE (CASE im UPDATE), den ein paralleler Storno schon gelöst haben
        // kann. Beim Setzen zusätzlich die Wache in derselben Transaktion.
        let bezirk_weg = neuer_typ != "evakuierungsbezirk";
        if !bezirk_weg {
            if let Some(Some(b)) = daten.evakuierungsbezirk_id {
                bezirk_lebt_tx(&mut *conn, einsatz_id, b).await?;
            }
        }

        // Geometrie und Kreisangaben gehen zusammen: eine frei gesetzte Geometrie nullt den Kreis.
        let (geometrie_neu, kreis_neu): (Option<&str>, Option<Kreis>) = match daten.geometrie {
            None => (None, None),
            Some(GeometriePatch::Frei(g)) => (Some(g), None),
            Some(GeometriePatch::Kreis { geometrie, kreis }) => (Some(geometrie), Some(kreis)),
        };

        let betroffen = sqlx::query(
            "UPDATE lage_zone SET \
                typ   = CASE WHEN ? THEN ? ELSE typ END, \
                label = CASE WHEN ? THEN ? ELSE label END, \
                farbe = CASE WHEN ? THEN ? ELSE farbe END, \
                notiz = CASE WHEN ? THEN ? ELSE notiz END, \
                gefahrengebiet_id = ?, \
                ansicht_id = CASE WHEN ? THEN ? ELSE ansicht_id END, \
                evakuierungsbezirk_id = CASE WHEN ? THEN NULL WHEN ? THEN ? \
                                             ELSE evakuierungsbezirk_id END, \
                geometrie = CASE WHEN ? THEN ? ELSE geometrie END, \
                kreis_mitte_lat = CASE WHEN ? THEN ? ELSE kreis_mitte_lat END, \
                kreis_mitte_lon = CASE WHEN ? THEN ? ELSE kreis_mitte_lon END, \
                kreis_radius_m = CASE WHEN ? THEN ? ELSE kreis_radius_m END, \
                geaendert_at = datetime('now') \
             WHERE id = ? AND einsatz_id = ?",
        )
        .bind(daten.typ.is_some())
        .bind(daten.typ)
        .bind(daten.label.is_some())
        .bind(daten.label.flatten())
        .bind(daten.farbe.is_some())
        .bind(daten.farbe.flatten())
        .bind(daten.notiz.is_some())
        .bind(daten.notiz.flatten())
        // `ziel_gebiet` enthält schon den Effektivwert, kein CASE nötig.
        .bind(ziel_gebiet)
        .bind(daten.ansicht_id.is_some())
        .bind(daten.ansicht_id.flatten())
        .bind(bezirk_weg)
        .bind(daten.evakuierungsbezirk_id.is_some())
        .bind(daten.evakuierungsbezirk_id.flatten())
        .bind(geometrie_neu.is_some())
        .bind(geometrie_neu)
        .bind(daten.geometrie.is_some())
        .bind(kreis_neu.map(|k| k.mitte_lat))
        .bind(daten.geometrie.is_some())
        .bind(kreis_neu.map(|k| k.mitte_lon))
        .bind(daten.geometrie.is_some())
        .bind(kreis_neu.map(|k| k.radius_m))
        .bind(id)
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
        if betroffen == 0 {
            return Err(AppError::NotFound);
        }
        Ok((alt_gebiet, ziel_gebiet))
    })?;

    // Verlassene Gruppe aufräumen, falls sie jetzt leer ist (die Matrix kaskadiert mit).
    if alt_gebiet != ziel_gebiet {
        if let Some(g) = alt_gebiet {
            crate::gefahr::repo::gebiet_aufraeumen_wenn_leer(pool, g).await?;
        }
    }
    laden(pool, einsatz_id, id).await
}

/// Hard-Delete in einer offenen Transaktion. Liefert [`Aufgeloest`], u. a. die
/// `gefahrengebiet_id` für das Aufräumen einer verwaisten Gruppe NACH dem Commit — das läuft auf
/// dem Pool und in derselben Transaktion gäbe es einen Deadlock gegen den eigenen Write-Lock.
/// `NotFound`, falls nichts gelöscht wurde.
pub async fn loese_auf_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
) -> Result<Aufgeloest, AppError> {
    let (gefahrengebiet_id, evakuierungsbezirk_id) =
        sqlx::query_as::<_, (Option<i64>, Option<i64>)>(
            "DELETE FROM lage_zone WHERE id = ? AND einsatz_id = ? \
             RETURNING gefahrengebiet_id, evakuierungsbezirk_id",
        )
        .bind(id)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Aufgeloest {
        gefahrengebiet_id,
        evakuierungsbezirk_id,
    })
}

/// Was an einer gelöschten Zone hing — für die Nacharbeit NACH dem Commit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Aufgeloest {
    /// Gefahrengebiet-Gruppe (Aufräumen einer ggf. verwaisten Gruppe).
    pub gefahrengebiet_id: Option<i64>,
    /// Evakuierungsbezirk, dessen Flächenzahl sich geändert hat → Live-Ereignis.
    pub evakuierungsbezirk_id: Option<i64>,
}

/// Pool-Wrapper: Hard-Delete in eigener Transaktion und Aufräumen der verwaisten Gruppe.
pub async fn loese_auf(pool: &SqlitePool, einsatz_id: i64, id: i64) -> Result<(), AppError> {
    let mut conn = pool.acquire().await?;
    let gebiet_id = loese_auf_tx(&mut conn, einsatz_id, id)
        .await?
        .gefahrengebiet_id;
    drop(conn);
    if let Some(g) = gebiet_id {
        crate::gefahr::repo::gebiet_aufraeumen_wenn_leer(pool, g).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Org + Benutzer + Einsatz; liefert (einsatz_id, benutzer_id).
    async fn setup(pool: &SqlitePool) -> (i64, i64) {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        let benutzer: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, benutzername, passwort_hash, anzeigename) \
             VALUES (1, 'tester', 'x', 'Tester') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let einsatz: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        (einsatz, benutzer)
    }

    const POLY: &str =
        r#"{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}"#;
    const LINE: &str = r#"{"type":"LineString","coordinates":[[8.6,50.1],[8.7,50.2]]}"#;

    #[tokio::test]
    async fn anlegen_gefahrengebiet_legt_gruppe_an() {
        let pool = crate::db::test_pool().await;
        let (einsatz, von) = setup(&pool).await;
        let z = anlegen(
            &pool,
            einsatz,
            ZoneNeu {
                typ: "gefahrengebiet",
                geometrie_typ: "Polygon",
                geometrie: POLY,
                label: Some("Chemie Halle 3"),
                farbe: None,
                notiz: None,
                ansicht_id: None,
                evakuierungsbezirk_id: None,
                kreis: None,
                erstellt_von: von,
            },
        )
        .await
        .unwrap();
        assert!(
            z.gefahrengebiet_id.is_some(),
            "gefahrengebiet-Zone muss eine Gruppe tragen"
        );
        let geladen = laden(&pool, einsatz, z.id).await.unwrap();
        assert_eq!(geladen, z);
    }

    #[tokio::test]
    async fn anlegen_nicht_gefahrengebiet_ohne_gruppe() {
        let pool = crate::db::test_pool().await;
        let (einsatz, von) = setup(&pool).await;
        let z = anlegen(
            &pool,
            einsatz,
            ZoneNeu {
                typ: "freie_skizze",
                geometrie_typ: "LineString",
                geometrie: LINE,
                label: None,
                farbe: Some("#00ff00"),
                notiz: None,
                ansicht_id: None,
                evakuierungsbezirk_id: None,
                kreis: None,
                erstellt_von: von,
            },
        )
        .await
        .unwrap();
        assert!(z.gefahrengebiet_id.is_none());
    }

    #[tokio::test]
    async fn patch_label_merged_und_haelt_notiz() {
        let pool = crate::db::test_pool().await;
        let (einsatz, von) = setup(&pool).await;
        let z = anlegen(
            &pool,
            einsatz,
            ZoneNeu {
                typ: "gefahrengebiet",
                geometrie_typ: "Polygon",
                geometrie: POLY,
                label: Some("A"),
                farbe: None,
                notiz: Some("Notiz bleibt"),
                ansicht_id: None,
                evakuierungsbezirk_id: None,
                kreis: None,
                erstellt_von: von,
            },
        )
        .await
        .unwrap();
        let n = aktualisiere(
            &pool,
            einsatz,
            z.id,
            von,
            ZonePatch {
                label: Some(Some("B")),
                ..Default::default()
            },
            &crate::feld_cas::ExpectedValues::new(),
        )
        .await
        .unwrap();
        assert_eq!(n.label.as_deref(), Some("B"));
        assert_eq!(n.notiz.as_deref(), Some("Notiz bleibt"));
        assert_eq!(
            n.gefahrengebiet_id, z.gefahrengebiet_id,
            "Gruppe bleibt bei reinem Label-PATCH"
        );
    }

    #[tokio::test]
    async fn merge_haengt_um_und_raeumt_leere_quellgruppe_auf() {
        let pool = crate::db::test_pool().await;
        let (einsatz, von) = setup(&pool).await;
        let a = anlegen(
            &pool,
            einsatz,
            ZoneNeu {
                typ: "gefahrengebiet",
                geometrie_typ: "Polygon",
                geometrie: POLY,
                label: None,
                farbe: None,
                notiz: None,
                ansicht_id: None,
                evakuierungsbezirk_id: None,
                kreis: None,
                erstellt_von: von,
            },
        )
        .await
        .unwrap();
        let b = anlegen(
            &pool,
            einsatz,
            ZoneNeu {
                typ: "gefahrengebiet",
                geometrie_typ: "Polygon",
                geometrie: POLY,
                label: None,
                farbe: None,
                notiz: None,
                ansicht_id: None,
                evakuierungsbezirk_id: None,
                kreis: None,
                erstellt_von: von,
            },
        )
        .await
        .unwrap();
        let ziel = b.gefahrengebiet_id.unwrap();
        let quelle = a.gefahrengebiet_id.unwrap();

        let a2 = aktualisiere(
            &pool,
            einsatz,
            a.id,
            von,
            ZonePatch {
                gefahrengebiet_id: Some(Some(ziel)),
                ..Default::default()
            },
            &crate::feld_cas::ExpectedValues::new(),
        )
        .await
        .unwrap();
        assert_eq!(a2.gefahrengebiet_id, Some(ziel));
        // Quellgruppe ist leer → aufgeräumt.
        assert!(crate::gefahr::repo::gebiet_laden(&pool, einsatz, quelle)
            .await
            .is_err());
    }

    #[tokio::test]
    async fn loeschen_letzter_zone_entfernt_gruppe() {
        let pool = crate::db::test_pool().await;
        let (einsatz, von) = setup(&pool).await;
        let z = anlegen(
            &pool,
            einsatz,
            ZoneNeu {
                typ: "gefahrengebiet",
                geometrie_typ: "Polygon",
                geometrie: POLY,
                label: None,
                farbe: None,
                notiz: None,
                ansicht_id: None,
                evakuierungsbezirk_id: None,
                kreis: None,
                erstellt_von: von,
            },
        )
        .await
        .unwrap();
        let gid = z.gefahrengebiet_id.unwrap();
        loese_auf(&pool, einsatz, z.id).await.unwrap();
        assert!(crate::gefahr::repo::gebiet_laden(&pool, einsatz, gid)
            .await
            .is_err());
    }

    #[tokio::test]
    async fn typ_wechsel_weg_von_gefahrengebiet_loest_gruppe() {
        let pool = crate::db::test_pool().await;
        let (einsatz, von) = setup(&pool).await;
        let z = anlegen(
            &pool,
            einsatz,
            ZoneNeu {
                typ: "gefahrengebiet",
                geometrie_typ: "Polygon",
                geometrie: POLY,
                label: None,
                farbe: None,
                notiz: None,
                ansicht_id: None,
                evakuierungsbezirk_id: None,
                kreis: None,
                erstellt_von: von,
            },
        )
        .await
        .unwrap();
        let gid = z.gefahrengebiet_id.unwrap();
        let n = aktualisiere(
            &pool,
            einsatz,
            z.id,
            von,
            ZonePatch {
                typ: Some("absperrbereich"),
                ..Default::default()
            },
            &crate::feld_cas::ExpectedValues::new(),
        )
        .await
        .unwrap();
        assert!(n.gefahrengebiet_id.is_none());
        assert!(crate::gefahr::repo::gebiet_laden(&pool, einsatz, gid)
            .await
            .is_err());
    }

    #[tokio::test]
    async fn loeschen_und_fremder_einsatz_ist_notfound() {
        let pool = crate::db::test_pool().await;
        let (einsatz, von) = setup(&pool).await;
        let z = anlegen(
            &pool,
            einsatz,
            ZoneNeu {
                typ: "absperrgrenze",
                geometrie_typ: "LineString",
                geometrie: LINE,
                label: None,
                farbe: None,
                notiz: None,
                ansicht_id: None,
                evakuierungsbezirk_id: None,
                kreis: None,
                erstellt_von: von,
            },
        )
        .await
        .unwrap();
        assert!(matches!(
            laden(&pool, 999, z.id).await.unwrap_err(),
            AppError::NotFound
        ));
        loese_auf(&pool, einsatz, z.id).await.unwrap();
        assert!(matches!(
            laden(&pool, einsatz, z.id).await.unwrap_err(),
            AppError::NotFound
        ));
    }

    // ── Bezirks-Zuordnung: Wache in der Transaktion, Bestand aus der Zeile ──

    async fn bezirk(pool: &SqlitePool, einsatz: i64, von: i64, storniert: bool) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO evakuierungsbezirk \
                (einsatz_id, bezeichnung, plan_personen, plan_erhebung, angelegt_von_id, \
                 storniert_at) \
             VALUES (?, ?, 640, 'geschaetzt', ?, CASE WHEN ? THEN datetime('now') END) \
             RETURNING id",
        )
        .bind(einsatz)
        .bind(if storniert {
            "Fehlanlage"
        } else {
            "Uferstraße"
        })
        .bind(von)
        .bind(storniert)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    fn bezirksflaeche(von: i64, bezirk: Option<i64>) -> ZoneNeu<'static> {
        ZoneNeu {
            typ: "evakuierungsbezirk",
            geometrie_typ: "Polygon",
            geometrie: POLY,
            label: None,
            farbe: None,
            notiz: None,
            ansicht_id: None,
            evakuierungsbezirk_id: bezirk,
            kreis: None,
            erstellt_von: von,
        }
    }

    /// Am Vorabcheck der Route vorbei lehnt die Wache einen stornierten Bezirk selbst ab (409).
    #[tokio::test]
    async fn stornierter_bezirk_scheitert_an_der_wache_in_der_transaktion() {
        let pool = crate::db::test_pool().await;
        let (einsatz, von) = setup(&pool).await;
        let tot = bezirk(&pool, einsatz, von, true).await;
        let err = anlegen(&pool, einsatz, bezirksflaeche(von, Some(tot)))
            .await
            .unwrap_err();
        assert!(matches!(err, AppError::Conflict(_)), "{err:?}");
        let z = anlegen(&pool, einsatz, bezirksflaeche(von, None))
            .await
            .unwrap();
        let err = aktualisiere(
            &pool,
            einsatz,
            z.id,
            von,
            ZonePatch {
                evakuierungsbezirk_id: Some(Some(tot)),
                ..Default::default()
            },
            &crate::feld_cas::ExpectedValues::new(),
        )
        .await
        .unwrap_err();
        assert!(matches!(err, AppError::Conflict(_)), "{err:?}");
        assert_eq!(
            laden(&pool, einsatz, z.id)
                .await
                .unwrap()
                .evakuierungsbezirk_id,
            None
        );
    }

    /// Ein Patch ohne Zuordnung lässt die Spalte so, wie sie in der ZEILE steht, nicht wie ein
    /// vorab gelesener Stand sie zeigte.
    #[tokio::test]
    async fn label_patch_laesst_die_zuordnung_der_zeile_stehen() {
        let pool = crate::db::test_pool().await;
        let (einsatz, von) = setup(&pool).await;
        let b = bezirk(&pool, einsatz, von, false).await;
        let z = anlegen(&pool, einsatz, bezirksflaeche(von, Some(b)))
            .await
            .unwrap();
        let n = aktualisiere(
            &pool,
            einsatz,
            z.id,
            von,
            ZonePatch {
                label: Some(Some("Nordufer")),
                ..Default::default()
            },
            &crate::feld_cas::ExpectedValues::new(),
        )
        .await
        .unwrap();
        assert_eq!(n.evakuierungsbezirk_id, Some(b));
        assert_eq!(n.label.as_deref(), Some("Nordufer"));
    }

    /// LLH-1693: Den Bezirk setzen liest erst (Wache) und schreibt dann. Hält ein anderer Schreiber
    /// gerade die Sperre, wartet das Setzen, statt mit BUSY (503) zu scheitern.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn bezirk_setzen_wartet_auf_einen_fremden_schreiber() {
        let (_dir, pool) = crate::db::test_pool_datei().await;
        let (einsatz, von) = setup(&pool).await;
        let b = bezirk(&pool, einsatz, von, false).await;
        let z = anlegen(&pool, einsatz, bezirksflaeche(von, None))
            .await
            .unwrap();

        let halter = crate::tx::hold_write_lock(&pool, std::time::Duration::from_millis(300)).await;
        let n = aktualisiere(
            &pool,
            einsatz,
            z.id,
            von,
            ZonePatch {
                evakuierungsbezirk_id: Some(Some(b)),
                ..Default::default()
            },
            &crate::feld_cas::ExpectedValues::new(),
        )
        .await
        .unwrap();
        halter.await.unwrap();
        assert_eq!(n.evakuierungsbezirk_id, Some(b));
    }

    // ── Gefahrengebiet-Gruppe: Bestand aus der Zeile in der Transaktion (LLH-1882) ──

    fn gefahrenflaeche(von: i64) -> ZoneNeu<'static> {
        ZoneNeu {
            typ: "gefahrengebiet",
            geometrie_typ: "Polygon",
            geometrie: POLY,
            label: None,
            farbe: None,
            notiz: None,
            ansicht_id: None,
            evakuierungsbezirk_id: None,
            kreis: None,
            erstellt_von: von,
        }
    }

    /// Nacheinander: B verschiebt Z nach G2 (G1 wird aufgeräumt), danach ändert A nur das Label.
    /// Z bleibt in G2.
    #[tokio::test]
    async fn label_patch_nach_verschieben_laesst_die_neue_gruppe_stehen() {
        let pool = crate::db::test_pool().await;
        let (einsatz, von) = setup(&pool).await;
        let z = anlegen(&pool, einsatz, gefahrenflaeche(von)).await.unwrap();
        let andere = anlegen(&pool, einsatz, gefahrenflaeche(von)).await.unwrap();
        let g1 = z.gefahrengebiet_id.unwrap();
        let g2 = andere.gefahrengebiet_id.unwrap();

        aktualisiere(
            &pool,
            einsatz,
            z.id,
            von,
            ZonePatch {
                gefahrengebiet_id: Some(Some(g2)),
                ..Default::default()
            },
            &crate::feld_cas::ExpectedValues::new(),
        )
        .await
        .unwrap();
        let n = aktualisiere(
            &pool,
            einsatz,
            z.id,
            von,
            ZonePatch {
                label: Some(Some("Nordufer")),
                ..Default::default()
            },
            &crate::feld_cas::ExpectedValues::new(),
        )
        .await
        .unwrap();
        assert_eq!(n.gefahrengebiet_id, Some(g2));
        assert_eq!(n.label.as_deref(), Some("Nordufer"));
        assert!(crate::gefahr::repo::gebiet_laden(&pool, einsatz, g1)
            .await
            .is_err());
    }

    /// Gleichzeitig: Während A nur das Label ändert, hält B die Schreibsperre, verschiebt Z nach
    /// G2 und räumt G1 ab. A darf danach weder G1 zurückschreiben (verlorenes Update) noch am
    /// Fremdschlüssel der gelöschten G1 scheitern.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn label_patch_schreibt_keine_veraltete_gruppe_zurueck() {
        let (_dir, pool) = crate::db::test_pool_datei().await;
        let (einsatz, von) = setup(&pool).await;
        let z = anlegen(&pool, einsatz, gefahrenflaeche(von)).await.unwrap();
        let andere = anlegen(&pool, einsatz, gefahrenflaeche(von)).await.unwrap();
        let g1 = z.gefahrengebiet_id.unwrap();
        let g2 = andere.gefahrengebiet_id.unwrap();

        // B: Schreibsperre halten, verschieben, alte Gruppe aufräumen — noch nicht committen.
        let mut b = pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
        sqlx::query("UPDATE lage_zone SET gefahrengebiet_id = ? WHERE id = ?")
            .bind(g2)
            .bind(z.id)
            .execute(&mut *b)
            .await
            .unwrap();
        sqlx::query("DELETE FROM gefahrengebiet WHERE id = ?")
            .bind(g1)
            .execute(&mut *b)
            .await
            .unwrap();

        // A: startet, während B die Sperre hält, und wartet auf sie.
        let a = tokio::spawn({
            let pool = pool.clone();
            async move {
                aktualisiere(
                    &pool,
                    einsatz,
                    z.id,
                    von,
                    ZonePatch {
                        label: Some(Some("Nordufer")),
                        ..Default::default()
                    },
                    &crate::feld_cas::ExpectedValues::new(),
                )
                .await
            }
        });
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        b.commit().await.unwrap();

        let n = a.await.unwrap().unwrap();
        assert_eq!(n.gefahrengebiet_id, Some(g2));
        assert_eq!(n.label.as_deref(), Some("Nordufer"));
    }

    #[tokio::test]
    async fn verweis_zeigt_auf_evakuierungsbezirk_mit_set_null() {
        let pool = crate::db::test_pool().await;
        let fk: Vec<(String, String, String)> = sqlx::query_as(
            "SELECT \"table\", \"to\", on_delete FROM pragma_foreign_key_list('lage_zone') \
             WHERE \"from\" = 'evakuierungsbezirk_id'",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(
            fk,
            vec![("evakuierungsbezirk".into(), "id".into(), "SET NULL".into())]
        );
    }
}
