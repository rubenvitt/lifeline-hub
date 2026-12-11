use super::{GefahrBewertungAnzeige, GefahrengebietAnzeige, Gefahrentyp, Schutzobjekt, Warnstufe};
use crate::error::AppError;
use sqlx::{SqliteConnection, SqlitePool};

/// Eingabedaten für eine Bewertung (durch den Handler validiert/normalisiert).
#[derive(Debug)]
pub struct BewertungDaten<'a> {
    pub gefahrentyp: &'a str,
    pub schutzobjekt: &'a str,
    pub warnstufe: &'a str,
    pub beschreibung: Option<&'a str>,
    pub gemeldet_von: Option<&'a str>,
    pub aktualisiert_von: i64,
}

/// Mit dem Namen der letzten Änderung zur Lesezeit (LLH-1110, wie `beurteilt_von_name`): ein
/// entferntes Konto liefert keinen Namen. Spalten der Bewertung tragen das Kürzel `gb`, weil
/// `benutzer` ebenfalls `id` hat.
const SELECT_ALLE: &str = "\
    SELECT gb.id, gb.gefahrengebiet_id, gb.gefahrentyp, gb.schutzobjekt, gb.warnstufe, \
           gb.beschreibung, gb.gemeldet_von, gb.aktualisiert_von, \
           b.anzeigename AS aktualisiert_von_name, gb.erstellt_at, gb.geaendert_at \
    FROM gefahr_bewertung gb LEFT JOIN benutzer b ON b.id = gb.aktualisiert_von";

#[derive(sqlx::FromRow)]
struct Row {
    id: i64,
    gefahrengebiet_id: i64,
    #[sqlx(try_from = "String")]
    gefahrentyp: Gefahrentyp,
    #[sqlx(try_from = "String")]
    schutzobjekt: Schutzobjekt,
    #[sqlx(try_from = "String")]
    warnstufe: Warnstufe,
    beschreibung: Option<String>,
    gemeldet_von: Option<String>,
    aktualisiert_von: i64,
    aktualisiert_von_name: Option<String>,
    erstellt_at: String,
    geaendert_at: String,
}

fn zu_anzeige(r: Row) -> GefahrBewertungAnzeige {
    GefahrBewertungAnzeige {
        id: r.id,
        gefahrengebiet_id: r.gefahrengebiet_id,
        gefahrentyp: r.gefahrentyp,
        schutzobjekt: r.schutzobjekt,
        warnstufe: r.warnstufe,
        beschreibung: r.beschreibung,
        gemeldet_von: r.gemeldet_von,
        aktualisiert_von: r.aktualisiert_von,
        aktualisiert_von_name: r.aktualisiert_von_name,
        erstellt_at: r.erstellt_at,
        geaendert_at: r.geaendert_at,
    }
}

/// Alle bewerteten Zellen eines Gefahrengebiets, auch `warnstufe='keine'`: „keine" ist eine
/// Meldung, keine Lücke (LFH-969). Ohne sie zeigte die Matrix eine bewusst vergebene Stufe
/// „Keine" als „nicht bewertet" (LFH-1153).
pub async fn liste(
    pool: &SqlitePool,
    gefahrengebiet_id: i64,
) -> Result<Vec<GefahrBewertungAnzeige>, AppError> {
    let rows = sqlx::query_as::<_, Row>(sqlx::AssertSqlSafe(format!(
        "{SELECT_ALLE} WHERE gb.gefahrengebiet_id = ? ORDER BY gb.gefahrentyp, gb.schutzobjekt"
    )))
    .bind(gefahrengebiet_id)
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(zu_anzeige).collect())
}

/// Aktuelle Warnstufe einer Zelle (für die ETB-Entscheidung *vor* dem Schreiben).
///
/// Executor-generisch (Pool oder offene Verbindung): der Demo-Import liest den Vorwert auf
/// der Verbindung seiner Transaktion (LFH-690).
pub async fn aktuelle_warnstufe(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    gefahrengebiet_id: i64,
    gefahrentyp: &str,
    schutzobjekt: &str,
) -> Result<Option<String>, AppError> {
    let w = sqlx::query_scalar::<_, String>(
        "SELECT warnstufe FROM gefahr_bewertung \
         WHERE gefahrengebiet_id = ? AND gefahrentyp = ? AND schutzobjekt = ?",
    )
    .bind(gefahrengebiet_id)
    .bind(gefahrentyp)
    .bind(schutzobjekt)
    .fetch_optional(executor)
    .await?;
    Ok(w)
}

/// Ob eine Zelle des Gebiets auf „akut“ steht, die Warnstufe des Gebiets also akut ist
/// (LLH-2330: der Hinweis „Gefahr verschärft“ kommt nur beim Übergang von unten).
pub async fn gebiet_ist_akut_tx(
    conn: &mut SqliteConnection,
    gefahrengebiet_id: i64,
) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS (SELECT 1 FROM gefahr_bewertung \
         WHERE gefahrengebiet_id = ? AND warnstufe = 'akut')",
    )
    .bind(gefahrengebiet_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// UPSERT einer Bewertung INNERHALB einer offenen Transaktion (F06/LFH-244, Tier-A:
/// atomar mit dem System-ETB-Eintrag). KEIN Delete-Zweig: `warnstufe='keine'` lässt die
/// Zeile bestehen, `liste()` liefert sie mit. Liefert die frische Anzeige (In-Tx-Reload)
/// für ETB-Text UND Response in EINER Tx.
pub async fn upsert_bewertung_tx(
    conn: &mut SqliteConnection,
    gefahrengebiet_id: i64,
    daten: BewertungDaten<'_>,
) -> Result<GefahrBewertungAnzeige, AppError> {
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO gefahr_bewertung \
            (gefahrengebiet_id, gefahrentyp, schutzobjekt, warnstufe, beschreibung, gemeldet_von, aktualisiert_von) \
         VALUES (?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT (gefahrengebiet_id, gefahrentyp, schutzobjekt) DO UPDATE SET \
            warnstufe = excluded.warnstufe, \
            beschreibung = excluded.beschreibung, \
            gemeldet_von = excluded.gemeldet_von, \
            aktualisiert_von = excluded.aktualisiert_von, \
            geaendert_at = datetime('now') \
         RETURNING id",
    )
    .bind(gefahrengebiet_id)
    .bind(daten.gefahrentyp)
    .bind(daten.schutzobjekt)
    .bind(daten.warnstufe)
    .bind(daten.beschreibung)
    .bind(daten.gemeldet_von)
    .bind(daten.aktualisiert_von)
    .fetch_one(&mut *conn)
    .await?;
    laden_tx(conn, id).await
}

/// Lädt eine Zelle per id auf einer offenen Connection/Transaktion (für die Anzeige
/// nach Upsert — In-Tx-Reload).
async fn laden_tx(
    conn: &mut SqliteConnection,
    id: i64,
) -> Result<GefahrBewertungAnzeige, AppError> {
    sqlx::query_as::<_, Row>(sqlx::AssertSqlSafe(format!(
        "{SELECT_ALLE} WHERE gb.id = ?"
    )))
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?
    .map(zu_anzeige)
    .ok_or(AppError::NotFound)
}

/// Legt ein leeres Gefahrengebiet an und liefert seine id. Executor-generisch, damit
/// es sowohl mit `&SqlitePool` als auch mit `&mut *tx` (atomar mit dem Zonen-Schreiben)
/// aufgerufen werden kann.
pub async fn gebiet_anlegen(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
    label: Option<&str>,
    benutzer_id: i64,
) -> Result<i64, AppError> {
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO gefahrengebiet (einsatz_id, label, erstellt_von) VALUES (?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(label)
    .bind(benutzer_id)
    .fetch_one(executor)
    .await?;
    Ok(id)
}

/// Alle Gefahrengebiete eines Einsatzes inkl. zugehöriger Zonen-IDs und höchster
/// Warnstufe (Severity-Maximum; leere Matrix → `keine`).
pub async fn gebiete_liste(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Vec<GefahrengebietAnzeige>, AppError> {
    #[allow(clippy::type_complexity)]
    let gruppen = sqlx::query_as::<
        _,
        (
            i64,
            i64,
            Option<String>,
            Option<String>,
            Option<i64>,
            Option<String>,
        ),
    >(
        "SELECT g.id, g.einsatz_id, g.label, g.beurteilt_at, g.beurteilt_von, b.anzeigename \
         FROM gefahrengebiet g LEFT JOIN benutzer b ON b.id = g.beurteilt_von \
         WHERE g.einsatz_id = ? ORDER BY g.id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;

    let zonen = sqlx::query_as::<_, (i64, i64)>(
        "SELECT gefahrengebiet_id, id FROM lage_zone \
         WHERE einsatz_id = ? AND gefahrengebiet_id IS NOT NULL ORDER BY id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;

    // Rang je Gebiet und Gefahrentyp; daraus die höchste Stufe und die Gefahren nach Schwere
    // (LLH-2306). Nur Ränge über 0: eine Gefahr auf „keine“ ist keine Aussage.
    let raenge = sqlx::query_as::<_, (i64, String, i64)>(
        "SELECT b.gefahrengebiet_id, b.gefahrentyp, \
                MAX(CASE b.warnstufe WHEN 'akut' THEN 4 WHEN 'hoch' THEN 3 \
                    WHEN 'mittel' THEN 2 WHEN 'niedrig' THEN 1 ELSE 0 END) AS rang \
         FROM gefahr_bewertung b JOIN gefahrengebiet g ON g.id = b.gefahrengebiet_id \
         WHERE g.einsatz_id = ? GROUP BY b.gefahrengebiet_id, b.gefahrentyp HAVING rang > 0",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;

    Ok(gruppen
        .into_iter()
        .map(
            |(id, einsatz_id, label, beurteilt_at, beurteilt_von, beurteilt_von_name)| {
                let zonen_ids = zonen
                    .iter()
                    .filter(|(gid, _)| *gid == id)
                    .map(|(_, zid)| *zid)
                    .collect();
                let mut gefahren: Vec<(i64, Gefahrentyp)> = raenge
                    .iter()
                    .filter(|(gid, _, _)| *gid == id)
                    .filter_map(|(_, typ, r)| Gefahrentyp::parse(typ).map(|t| (*r, t)))
                    .collect();
                // Schwerste zuerst, Gleichstand in der Folge des Katalogs (Matrixzeilen).
                gefahren.sort_by_key(|(r, t)| {
                    (
                        std::cmp::Reverse(*r),
                        Gefahrentyp::ALLE.iter().position(|a| a == t),
                    )
                });
                let rang = gefahren.first().map(|(r, _)| *r).unwrap_or(0);
                let gefahrentypen = gefahren.into_iter().map(|(_, t)| t).collect();
                GefahrengebietAnzeige {
                    id,
                    einsatz_id,
                    label,
                    zonen_ids,
                    hoechste_warnstufe: super::warnstufe_von_rang(rang),
                    gefahrentypen,
                    beurteilt_at,
                    beurteilt_von,
                    beurteilt_von_name,
                }
            },
        )
        .collect())
}

/// Lädt EIN Gefahrengebiet (Ownership-Gate: `NotFound`, falls nicht zum Einsatz).
pub async fn gebiet_laden(
    pool: &SqlitePool,
    einsatz_id: i64,
    gid: i64,
) -> Result<GefahrengebietAnzeige, AppError> {
    gebiete_liste(pool, einsatz_id)
        .await?
        .into_iter()
        .find(|g| g.id == gid)
        .ok_or(AppError::NotFound)
}

/// Bestätigt die Beurteilung der Matrix (LLH-1090) INNERHALB einer offenen Transaktion, atomar
/// mit dem System-ETB-Eintrag des Aufrufers. `NotFound`, falls das Gebiet nicht zum Einsatz
/// gehört.
pub async fn beurteilen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    gid: i64,
    benutzer_id: i64,
) -> Result<(), AppError> {
    let betroffen = sqlx::query(
        "UPDATE gefahrengebiet SET beurteilt_at = datetime('now'), beurteilt_von = ? \
         WHERE id = ? AND einsatz_id = ?",
    )
    .bind(benutzer_id)
    .bind(gid)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if betroffen == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Frischt eine BESTEHENDE Beurteilung auf (Zeit und Person der Zelländerung), in der
/// Transaktion des Bewertungs-PUT. Ein nie bestätigtes Gebiet bleibt „nicht beurteilt“: eine
/// einzelne Zelle sagt nichts über die übrigen (LLH-1090, design.md E4).
pub async fn beurteilung_auffrischen_tx(
    conn: &mut SqliteConnection,
    gid: i64,
    benutzer_id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE gefahrengebiet SET beurteilt_at = datetime('now'), beurteilt_von = ? \
         WHERE id = ? AND beurteilt_at IS NOT NULL",
    )
    .bind(benutzer_id)
    .bind(gid)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Benennt ein Gefahrengebiet um. `NotFound`, falls nicht zum Einsatz.
///
/// Feld-CAS (LLH-1945): `erwartet` hängt `AND label IS ?` an das UPDATE; trifft es dann keine
/// Zeile, obwohl das Gebiet besteht, ist die Bezeichnung zwischenzeitlich geändert
/// (`AppError::Veraltet`, 409). Vergleich und Schreiben sind eine Anweisung.
///
/// Teil-Patch (LFH-306, Tri-State): `gefahrengebiet.label` ist nullable, deshalb trägt der
/// Parameter zwei `Option`-Schichten — `None` = Feld nicht im Patch (Spalte unverändert),
/// `Some(None)` = Leerwunsch (Spalte auf NULL), `Some(Some(l))` = setzen. Vorher kollabierte
/// „nicht gesendet" und „auf NULL setzen" zu ein und derselben Anfrage.
pub async fn gebiet_umbenennen(
    pool: &SqlitePool,
    einsatz_id: i64,
    gid: i64,
    label: Option<Option<&str>>,
    erwartet: &crate::feld_cas::ExpectedValues<'_>,
) -> Result<GefahrengebietAnzeige, AppError> {
    let mut sql = String::from(
        "UPDATE gefahrengebiet SET \
            label = CASE WHEN ?1 IS NULL THEN label ELSE ?2 END, \
            geaendert_at = datetime('now') \
         WHERE id = ?3 AND einsatz_id = ?4",
    );
    sql.push_str(&erwartet.sql_suffix(5));
    let q = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(label.map(|_| 1_i64))
        .bind(label.and_then(|v| v))
        .bind(gid)
        .bind(einsatz_id);
    let betroffen = erwartet.bind_all(q).execute(pool).await?.rows_affected();
    if betroffen == 0 {
        let existiert: Option<i64> =
            sqlx::query_scalar("SELECT 1 FROM gefahrengebiet WHERE id = ? AND einsatz_id = ?")
                .bind(gid)
                .bind(einsatz_id)
                .fetch_optional(pool)
                .await?;
        if existiert.is_some() && !erwartet.is_empty() {
            return Err(AppError::Veraltet);
        }
        return Err(AppError::NotFound);
    }
    gebiet_laden(pool, einsatz_id, gid).await
}

/// Löscht ein Gefahrengebiet, falls keine Zone mehr darauf zeigt (idempotent).
/// Die Matrix wird per ON DELETE CASCADE mit entfernt.
pub async fn gebiet_aufraeumen_wenn_leer(pool: &SqlitePool, gid: i64) -> Result<(), AppError> {
    sqlx::query(
        "DELETE FROM gefahrengebiet WHERE id = ? \
         AND NOT EXISTS (SELECT 1 FROM lage_zone WHERE gefahrengebiet_id = ?)",
    )
    .bind(gid)
    .bind(gid)
    .execute(pool)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Org + Benutzer + Einsatz + EIN Gefahrengebiet; liefert (gefahrengebiet_id, benutzer_id).
    async fn setup(pool: &SqlitePool) -> (i64, i64) {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        let bid: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'A', 'a', 'x') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let eid: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let gid = gebiet_anlegen(pool, eid, Some("Nord"), bid).await.unwrap();
        (gid, bid)
    }

    fn daten<'a>(typ: &'a str, objekt: &'a str, warn: &'a str, bid: i64) -> BewertungDaten<'a> {
        BewertungDaten {
            gefahrentyp: typ,
            schutzobjekt: objekt,
            warnstufe: warn,
            beschreibung: None,
            gemeldet_von: None,
            aktualisiert_von: bid,
        }
    }

    #[tokio::test]
    async fn liste_leer_dann_upsert_dann_aktualisiert() {
        let pool = crate::db::test_pool().await;
        let (gid, bid) = setup(&pool).await;
        assert!(liste(&pool, gid).await.unwrap().is_empty());

        let z = upsert_bewertung_tx(
            &mut *pool.acquire().await.unwrap(),
            gid,
            daten("brand", "menschen", "hoch", bid),
        )
        .await
        .unwrap();
        assert_eq!(z.warnstufe, Warnstufe::Hoch);
        assert_eq!(z.gefahrengebiet_id, gid);
        assert_eq!(liste(&pool, gid).await.unwrap().len(), 1);

        let z2 = upsert_bewertung_tx(
            &mut *pool.acquire().await.unwrap(),
            gid,
            daten("brand", "menschen", "akut", bid),
        )
        .await
        .unwrap();
        assert_eq!(z2.id, z.id);
        assert_eq!(z2.warnstufe, Warnstufe::Akut);
        assert_eq!(liste(&pool, gid).await.unwrap().len(), 1);
    }

    /// LLH-1110: die Liste nennt, wer die Bewertung zuletzt geändert hat, mit Namen (Lesezeit,
    /// wie `beurteilt_von_name`); das Upsert-Ergebnis ebenso.
    #[tokio::test]
    async fn liste_nennt_den_namen_der_letzten_aenderung() {
        let pool = crate::db::test_pool().await;
        let (gid, bid) = setup(&pool).await;
        let z = upsert_bewertung_tx(
            &mut *pool.acquire().await.unwrap(),
            gid,
            BewertungDaten {
                beschreibung: Some("Keller unter Wasser"),
                ..daten("elektrizitaet", "menschen", "keine", bid)
            },
        )
        .await
        .unwrap();
        assert_eq!(z.aktualisiert_von_name.as_deref(), Some("A"));
        let zellen = liste(&pool, gid).await.unwrap();
        assert_eq!(zellen.len(), 1);
        assert_eq!(zellen[0].aktualisiert_von, bid);
        assert_eq!(zellen[0].aktualisiert_von_name.as_deref(), Some("A"));
        assert_eq!(
            zellen[0].beschreibung.as_deref(),
            Some("Keller unter Wasser"),
            "eine Erläuterung zu „keine“ bleibt gespeichert"
        );
    }

    #[tokio::test]
    async fn warnstufe_keine_bleibt_als_meldung_sichtbar() {
        let pool = crate::db::test_pool().await;
        let (gid, bid) = setup(&pool).await;
        upsert_bewertung_tx(
            &mut *pool.acquire().await.unwrap(),
            gid,
            daten("brand", "menschen", "hoch", bid),
        )
        .await
        .unwrap();
        upsert_bewertung_tx(
            &mut *pool.acquire().await.unwrap(),
            gid,
            daten("brand", "menschen", "keine", bid),
        )
        .await
        .unwrap();
        // „keine" ist eine Meldung, keine Lücke (LFH-969/LFH-1153): die Zelle bleibt in der Liste,
        // sonst zeigte die Matrix eine bewusst vergebene Stufe als „nicht bewertet".
        let zellen = liste(&pool, gid).await.unwrap();
        assert_eq!(zellen.len(), 1);
        assert_eq!(zellen[0].warnstufe, Warnstufe::Keine);
    }

    #[tokio::test]
    async fn gebiete_liste_liefert_hoechste_warnstufe() {
        let pool = crate::db::test_pool().await;
        let (gid, bid) = setup(&pool).await;
        // Einsatz-id über das Gebiet ermitteln.
        let eid: i64 = sqlx::query_scalar("SELECT einsatz_id FROM gefahrengebiet WHERE id = ?")
            .bind(gid)
            .fetch_one(&pool)
            .await
            .unwrap();

        let leer = gebiete_liste(&pool, eid).await.unwrap();
        assert_eq!(leer.len(), 1);
        assert_eq!(leer[0].hoechste_warnstufe, Warnstufe::Keine);

        upsert_bewertung_tx(
            &mut *pool.acquire().await.unwrap(),
            gid,
            daten("brand", "menschen", "mittel", bid),
        )
        .await
        .unwrap();
        upsert_bewertung_tx(
            &mut *pool.acquire().await.unwrap(),
            gid,
            daten("explosion", "sachwerte", "akut", bid),
        )
        .await
        .unwrap();
        let voll = gebiete_liste(&pool, eid).await.unwrap();
        assert_eq!(
            voll[0].hoechste_warnstufe,
            Warnstufe::Akut,
            "Severity-Maximum, nicht lexikalisch"
        );
    }

    /// LLH-2306: die Gefahren eines Gebiets nach Schwere, Gleichstand in der Folge des Katalogs;
    /// eine Gefahr nur auf „keine“ zählt nicht.
    #[tokio::test]
    async fn gebiete_liste_nennt_gefahrentypen_nach_schwere() {
        let pool = crate::db::test_pool().await;
        let (gid, bid) = setup(&pool).await;
        let eid: i64 = sqlx::query_scalar("SELECT einsatz_id FROM gefahrengebiet WHERE id = ?")
            .bind(gid)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert!(gebiete_liste(&pool, eid).await.unwrap()[0]
            .gefahrentypen
            .is_empty());

        for (typ, objekt, warn) in [
            ("brand", "menschen", "mittel"),
            ("explosion", "sachwerte", "akut"),
            ("einsturz", "menschen", "mittel"),
            ("absturz", "menschen", "keine"),
            ("brand", "tiere", "niedrig"),
        ] {
            upsert_bewertung_tx(
                &mut *pool.acquire().await.unwrap(),
                gid,
                daten(typ, objekt, warn, bid),
            )
            .await
            .unwrap();
        }
        assert_eq!(
            gebiete_liste(&pool, eid).await.unwrap()[0].gefahrentypen,
            vec![
                Gefahrentyp::Explosion,
                Gefahrentyp::Einsturz,
                Gefahrentyp::Brand
            ]
        );
    }

    /// LLH-1090: ein neues Gebiet ist nicht beurteilt; die Bestätigung setzt Zeit und Person, und
    /// die Liste nennt die Person mit Namen.
    #[tokio::test]
    async fn beurteilen_setzt_zeit_und_person_und_liste_nennt_den_namen() {
        let pool = crate::db::test_pool().await;
        let (gid, bid) = setup(&pool).await;
        let eid: i64 = sqlx::query_scalar("SELECT einsatz_id FROM gefahrengebiet WHERE id = ?")
            .bind(gid)
            .fetch_one(&pool)
            .await
            .unwrap();
        let neu = gebiet_laden(&pool, eid, gid).await.unwrap();
        assert_eq!(neu.beurteilt_at, None);
        assert_eq!(neu.beurteilt_von, None);
        assert_eq!(neu.beurteilt_von_name, None);

        beurteilen_tx(&mut *pool.acquire().await.unwrap(), eid, gid, bid)
            .await
            .unwrap();
        let g = gebiet_laden(&pool, eid, gid).await.unwrap();
        assert!(g.beurteilt_at.is_some(), "Zeitpunkt gesetzt");
        assert_eq!(g.beurteilt_von, Some(bid));
        assert_eq!(g.beurteilt_von_name.as_deref(), Some("A"));
    }

    #[tokio::test]
    async fn beurteilen_fremdes_gebiet_ist_notfound() {
        let pool = crate::db::test_pool().await;
        let (gid, bid) = setup(&pool).await;
        let fremd: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Andere') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert!(matches!(
            beurteilen_tx(&mut *pool.acquire().await.unwrap(), fremd, gid, bid)
                .await
                .unwrap_err(),
            AppError::NotFound
        ));
    }

    /// Eine Zelländerung frischt nur eine BESTEHENDE Beurteilung auf: eine einzelne Zelle sagt
    /// nichts über die übrigen (design.md E4).
    #[tokio::test]
    async fn auffrischen_nur_bei_bestehender_beurteilung() {
        let pool = crate::db::test_pool().await;
        let (gid, bid) = setup(&pool).await;
        let eid: i64 = sqlx::query_scalar("SELECT einsatz_id FROM gefahrengebiet WHERE id = ?")
            .bind(gid)
            .fetch_one(&pool)
            .await
            .unwrap();
        beurteilung_auffrischen_tx(&mut *pool.acquire().await.unwrap(), gid, bid)
            .await
            .unwrap();
        assert_eq!(
            gebiet_laden(&pool, eid, gid).await.unwrap().beurteilt_at,
            None,
            "nie bestätigt bleibt nicht beurteilt"
        );

        let zweiter: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'B', 'b', 'x') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query(
            "UPDATE gefahrengebiet SET beurteilt_at = '2026-10-01 08:00:00', beurteilt_von = ? \
             WHERE id = ?",
        )
        .bind(bid)
        .bind(gid)
        .execute(&pool)
        .await
        .unwrap();
        beurteilung_auffrischen_tx(&mut *pool.acquire().await.unwrap(), gid, zweiter)
            .await
            .unwrap();
        let g = gebiet_laden(&pool, eid, gid).await.unwrap();
        assert_ne!(g.beurteilt_at.as_deref(), Some("2026-10-01 08:00:00"));
        assert_eq!(g.beurteilt_von, Some(zweiter));
        assert_eq!(g.beurteilt_von_name.as_deref(), Some("B"));
    }

    #[tokio::test]
    async fn aufraeumen_loescht_leeres_gebiet_mit_matrix() {
        let pool = crate::db::test_pool().await;
        let (gid, bid) = setup(&pool).await;
        let eid: i64 = sqlx::query_scalar("SELECT einsatz_id FROM gefahrengebiet WHERE id = ?")
            .bind(gid)
            .fetch_one(&pool)
            .await
            .unwrap();
        upsert_bewertung_tx(
            &mut *pool.acquire().await.unwrap(),
            gid,
            daten("brand", "menschen", "hoch", bid),
        )
        .await
        .unwrap();
        // Keine Zone zeigt auf das Gebiet → aufräumen entfernt es (und die Matrix).
        gebiet_aufraeumen_wenn_leer(&pool, gid).await.unwrap();
        assert!(gebiete_liste(&pool, eid).await.unwrap().is_empty());
        assert!(liste(&pool, gid).await.unwrap().is_empty());
    }

    /// LFH-306: das Paar, das den Tri-State beweist. `None` (Feld nicht im Patch) lässt das
    /// Label stehen, `Some(None)` leert es, `Some(Some(l))` setzt es. Vor dem Umbau nahm die
    /// Funktion ein flaches `Option<&str>` — absent und „auf NULL" waren dieselbe Anfrage.
    #[tokio::test]
    async fn gebiet_umbenennen_unterscheidet_absent_von_null() {
        let pool = crate::db::test_pool().await;
        let (gid, _bid) = setup(&pool).await;
        let eid: i64 = sqlx::query_scalar("SELECT einsatz_id FROM gefahrengebiet WHERE id = ?")
            .bind(gid)
            .fetch_one(&pool)
            .await
            .unwrap();

        // Setzen.
        let g = gebiet_umbenennen(
            &pool,
            eid,
            gid,
            Some(Some("Süd")),
            &crate::feld_cas::ExpectedValues::new(),
        )
        .await
        .unwrap();
        assert_eq!(g.label.as_deref(), Some("Süd"));

        // Absent → Label bleibt stehen.
        let g = gebiet_umbenennen(
            &pool,
            eid,
            gid,
            None,
            &crate::feld_cas::ExpectedValues::new(),
        )
        .await
        .unwrap();
        assert_eq!(g.label.as_deref(), Some("Süd"), "absent fasst nichts an");

        // Leerwunsch → Label wird NULL.
        let g = gebiet_umbenennen(
            &pool,
            eid,
            gid,
            Some(None),
            &crate::feld_cas::ExpectedValues::new(),
        )
        .await
        .unwrap();
        assert_eq!(g.label, None, "Some(None) leert die Spalte");
    }

    #[tokio::test]
    async fn gebiet_umbenennen_fremder_einsatz_ist_notfound() {
        let pool = crate::db::test_pool().await;
        let (gid, _bid) = setup(&pool).await;
        let fremd: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Andere') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert!(matches!(
            gebiet_umbenennen(
                &pool,
                fremd,
                gid,
                Some(Some("X")),
                &crate::feld_cas::ExpectedValues::new()
            )
            .await
            .unwrap_err(),
            AppError::NotFound
        ));
    }
}
