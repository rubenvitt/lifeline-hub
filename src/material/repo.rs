use super::{Material, MaterialArt, DIENSTSTATUS_AUSSER_DIENST, DIENSTSTATUS_IN_DIENST};
use crate::error::AppError;
use crate::write_retry;
use sqlx::{SqliteConnection, SqlitePool};

/// Spaltenliste für `SELECT … FROM material` in der Reihenfolge von `Material` (FromRow).
/// `ist_demo` liest die Demo-Marke live (LFH-733, design.md D1); `material.id` qualifiziert,
/// damit der Unterselect an die äußere Zeile bindet.
const SPALTEN: &str = "id, org_id, bezeichnung, kategorie, bestandsnummer, \
     traegerorganisation, standort, bemerkung, dienststatus, angelegt_at, art, \
     EXISTS(SELECT 1 FROM demo_herkunft dh \
            WHERE dh.tabelle = 'material' AND dh.datensatz_id = material.id) AS ist_demo";

/// Editierbare Stammfelder. Optional-Strings sind bereits getrimmt; leer → `None`.
#[derive(Debug)]
pub struct MaterialDaten<'a> {
    pub bezeichnung: &'a str,
    pub kategorie: Option<&'a str>,
    pub bestandsnummer: Option<&'a str>,
    pub traegerorganisation: Option<&'a str>,
    pub standort: Option<&'a str>,
    pub bemerkung: Option<&'a str>,
    /// Gerät oder Verbrauchsgut (LLH-1224); die Route setzt ohne Angabe die Vorgabe Gerät.
    pub art: MaterialArt,
}

/// Übersetzt einen Unique-Verstoß auf dem Bestandsnummer-Index in `Conflict`.
fn bestandsnummer_conflict<T>(e: sqlx::Error) -> Result<T, AppError> {
    if let sqlx::Error::Database(db) = &e {
        if db.is_unique_violation() {
            return Err(AppError::Conflict(
                "Bestandsnummer ist in dieser Organisation bereits vergeben".into(),
            ));
        }
    }
    Err(e.into())
}

/// Lädt ein Material der eigenen Org; `NotFound`, falls unbekannt oder fremd.
/// Executor-generisch, damit [`anlegen_tx`] den neuen Datensatz in derselben Transaktion
/// zurückliest.
pub async fn laden(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    org_id: i64,
    id: i64,
) -> Result<Material, AppError> {
    sqlx::query_as::<_, Material>(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM material WHERE id = ? AND org_id = ?"
    )))
    .bind(id)
    .bind(org_id)
    .fetch_optional(executor)
    .await?
    .ok_or(AppError::NotFound)
}

/// Alle Material-Stücke der Org, sortiert nach Bezeichnung.
/// `nur_im_dienst` filtert auf `dienststatus = 'in_dienst'` (Dispositions-Auswahl).
pub async fn liste(
    pool: &SqlitePool,
    org_id: i64,
    nur_im_dienst: bool,
) -> Result<Vec<Material>, AppError> {
    let sql = if nur_im_dienst {
        format!("SELECT {SPALTEN} FROM material WHERE org_id = ? AND dienststatus = 'in_dienst' ORDER BY bezeichnung")
    } else {
        format!("SELECT {SPALTEN} FROM material WHERE org_id = ? ORDER BY bezeichnung")
    };
    sqlx::query_as::<_, Material>(sqlx::AssertSqlSafe(&*sql))
        .bind(org_id)
        .fetch_all(pool)
        .await
        .map_err(Into::into)
}

/// Kategorie-Vorschläge (DISTINCT, org-weit, nicht leer, sortiert) für die AutoComplete; kein
/// eigener Katalog.
pub async fn kategorien(pool: &SqlitePool, org_id: i64) -> Result<Vec<String>, AppError> {
    sqlx::query_scalar::<_, String>(
        "SELECT DISTINCT kategorie FROM material \
         WHERE org_id = ? AND kategorie IS NOT NULL AND kategorie <> '' \
         ORDER BY kategorie",
    )
    .bind(org_id)
    .fetch_all(pool)
    .await
    .map_err(Into::into)
}

/// Legt ein Material an; Bestandsnummer-Dublette (unter aktiven) → `Conflict`. Pool-Hülle um
/// [`anlegen_tx`] ohne eigene Transaktion.
pub async fn anlegen(
    pool: &SqlitePool,
    org_id: i64,
    daten: MaterialDaten<'_>,
) -> Result<Material, AppError> {
    let mut conn = pool.acquire().await?;
    anlegen_tx(&mut conn, org_id, &daten).await
}

/// Legt ein Material auf einer offenen Verbindung an und liest es dort zurück (Demo-Import in
/// EINER Transaktion). Öffnet und committet nichts. Bestandsnummer-Dublette → `Conflict`.
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    daten: &MaterialDaten<'_>,
) -> Result<Material, AppError> {
    let ergebnis = sqlx::query_scalar::<_, i64>(
        "INSERT INTO material \
            (org_id, bezeichnung, kategorie, bestandsnummer, traegerorganisation, standort, \
             bemerkung, art) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(org_id)
    .bind(daten.bezeichnung)
    .bind(daten.kategorie)
    .bind(daten.bestandsnummer)
    .bind(daten.traegerorganisation)
    .bind(daten.standort)
    .bind(daten.bemerkung)
    .bind(daten.art.as_str())
    .fetch_one(&mut *conn)
    .await;

    let id = match ergebnis {
        Ok(id) => id,
        Err(e) => return bestandsnummer_conflict(e),
    };
    laden(&mut *conn, org_id, id).await
}

/// Teil-Patch (Tri-State): äußere `Option` = „im Patch?“; bei nullable Spalten setzt
/// `Some(None)` NULL.
#[derive(Debug, Default)]
pub struct MaterialPatch<'a> {
    pub bezeichnung: Option<&'a str>,
    pub kategorie: Option<Option<&'a str>>,
    pub bestandsnummer: Option<Option<&'a str>>,
    pub traegerorganisation: Option<Option<&'a str>>,
    pub standort: Option<Option<&'a str>>,
    pub bemerkung: Option<Option<&'a str>>,
    /// Art (LLH-1224): `None` = unverändert; wirkt nur auf neue Dispositionen.
    pub art: Option<MaterialArt>,
}

/// Teil-Patch der editierbaren Felder (org-scoped); `NotFound` bei fremder Org, `Conflict` bei
/// Bestandsnummer-Dublette oder wenn das Material dadurch ein doppeltes Stück würde
/// ([`check_wird_kein_doppel`]).
///
/// Flag/Wert-Paare statt COALESCE: so lässt sich eine nullable Spalte wieder auf NULL setzen,
/// und ein nicht gesendetes Feld bleibt stehen. Nummerierte Parameter, damit eine verschobene
/// Bind-Kette `standort`↔`bemerkung` nicht still vertauscht
/// (`patche_setzt_jede_spalte_an_ihren_platz`).
pub async fn patche(
    pool: &SqlitePool,
    org_id: i64,
    id: i64,
    patch: MaterialPatch<'_>,
) -> Result<Material, AppError> {
    write_retry!(pool, |conn| {
        check_wird_kein_doppel(conn, org_id, id, &patch).await?;
        let ergebnis = sqlx::query(
            "UPDATE material SET \
                bezeichnung = CASE WHEN ?1 IS NULL THEN bezeichnung ELSE ?2 END, \
                kategorie = CASE WHEN ?3 IS NULL THEN kategorie ELSE ?4 END, \
                bestandsnummer = CASE WHEN ?5 IS NULL THEN bestandsnummer ELSE ?6 END, \
                traegerorganisation = CASE WHEN ?7 IS NULL THEN traegerorganisation ELSE ?8 END, \
                standort = CASE WHEN ?9 IS NULL THEN standort ELSE ?10 END, \
                bemerkung = CASE WHEN ?11 IS NULL THEN bemerkung ELSE ?12 END, \
                art = COALESCE(?15, art) \
             WHERE id = ?13 AND org_id = ?14",
        )
        .bind(patch.bezeichnung.map(|_| 1_i64))
        .bind(patch.bezeichnung)
        .bind(patch.kategorie.map(|_| 1_i64))
        .bind(patch.kategorie.and_then(|v| v))
        .bind(patch.bestandsnummer.map(|_| 1_i64))
        .bind(patch.bestandsnummer.and_then(|v| v))
        .bind(patch.traegerorganisation.map(|_| 1_i64))
        .bind(patch.traegerorganisation.and_then(|v| v))
        .bind(patch.standort.map(|_| 1_i64))
        .bind(patch.standort.and_then(|v| v))
        .bind(patch.bemerkung.map(|_| 1_i64))
        .bind(patch.bemerkung.and_then(|v| v))
        .bind(id)
        .bind(org_id)
        .bind(patch.art.map(|a| a.as_str()))
        .execute(&mut *conn)
        .await;

        let resultat = match ergebnis {
            Ok(r) => r,
            Err(e) => return bestandsnummer_conflict(e),
        };
        if resultat.rows_affected() == 0 {
            return Err(AppError::NotFound);
        }
        laden(&mut *conn, org_id, id).await
    })
}

/// Ein Gerät mit Bestandsnummer ist ein bestimmtes Stück (LLH-1256, LLH-1261). Wird ein Material
/// erst durch den Patch dazu, darf es in keinem laufenden Einsatz mehrfach oder mit Menge über 1
/// aktiv stehen und in keinem Baum aktiver Vorlagen zweimal oder mit Menge über 1 (LLH-2371);
/// sonst 409 mit Grund, wie beim zweiten Disponieren (`check_stueck_frei_tx`). Ist es schon vorher ein Stück, bleibt der Stamm frei editierbar, auch bei
/// Altbestand mit der Marke „doppelt“. Fremde oder unbekannte id → `NotFound`.
async fn check_wird_kein_doppel(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
    patch: &MaterialPatch<'_>,
) -> Result<(), AppError> {
    let (bezeichnung, ist_geraet, hat_nummer): (String, bool, bool) = sqlx::query_as(
        "SELECT bezeichnung, art = 'geraet', bestandsnummer IS NOT NULL \
         FROM material WHERE id = ? AND org_id = ?",
    )
    .bind(id)
    .bind(org_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)?;
    let wird_geraet = patch.art.map_or(ist_geraet, |a| a == MaterialArt::Geraet);
    let bekommt_nummer = patch.bestandsnummer.map_or(hat_nummer, |n| n.is_some());
    if (ist_geraet && hat_nummer) || !(wird_geraet && bekommt_nummer) {
        return Ok(());
    }
    let bezeichnung = patch.bezeichnung.unwrap_or(&bezeichnung);
    let einsatz: Option<(String, i64, i64)> = sqlx::query_as(
        "SELECT e.bezeichnung, COUNT(*), MAX(em.menge) \
         FROM einsatz_material em JOIN einsatz e ON e.id = em.einsatz_id \
         WHERE em.material_id = ? AND em.beendet_at IS NULL AND e.status = 'aktiv' \
         GROUP BY e.id HAVING COUNT(*) > 1 OR MAX(em.menge) > 1 \
         ORDER BY e.bezeichnung LIMIT 1",
    )
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some((einsatz, zeilen, menge)) = einsatz {
        return Err(AppError::Conflict(if zeilen > 1 {
            format!(
                "Das Gerät «{bezeichnung}» steht im Einsatz «{einsatz}» {}; erst eine Zeile aus \
                 dem Einsatz nehmen",
                mal(zeilen)
            )
        } else {
            format!(
                "Das Gerät «{bezeichnung}» steht im Einsatz «{einsatz}» mit Menge {menge}; erst \
                 eine Zeile aus dem Einsatz nehmen oder die Menge auf 1 setzen"
            )
        }));
    }
    if let Some((baum, zeilen, menge)) =
        crate::einheit_vorlage::repo::first_doppel_baum_tx(conn, org_id, id).await?
    {
        let wie = if zeilen > 1 {
            mal(zeilen)
        } else {
            format!("mit Menge {menge}")
        };
        return Err(AppError::Conflict(format!(
            "Das Gerät «{bezeichnung}» steht in der Einheiten-Vorlage «{baum}» {wie}; erst die \
             Vorlage anpassen"
        )));
    }
    Ok(())
}

fn mal(n: i64) -> String {
    match n {
        2 => "zweimal".into(),
        3 => "dreimal".into(),
        n => format!("{n}-mal"),
    }
}

/// Vollersatz der editierbaren Felder (org-scoped).
///
/// Nicht im Produktivpfad (die PATCH-Route nutzt [`patche`]); die Tests von
/// `material/disposition_repo.rs` ändern damit den Stamm (Snapshot vs. Live).
pub async fn aktualisiere(
    pool: &SqlitePool,
    org_id: i64,
    id: i64,
    daten: MaterialDaten<'_>,
) -> Result<Material, AppError> {
    let ergebnis = sqlx::query(
        "UPDATE material SET \
            bezeichnung = ?, kategorie = ?, bestandsnummer = ?, \
            traegerorganisation = ?, standort = ?, bemerkung = ?, art = ? \
         WHERE id = ? AND org_id = ?",
    )
    .bind(daten.bezeichnung)
    .bind(daten.kategorie)
    .bind(daten.bestandsnummer)
    .bind(daten.traegerorganisation)
    .bind(daten.standort)
    .bind(daten.bemerkung)
    .bind(daten.art.as_str())
    .bind(id)
    .bind(org_id)
    .execute(pool)
    .await;

    let resultat = match ergebnis {
        Ok(r) => r,
        Err(e) => return bestandsnummer_conflict(e),
    };
    if resultat.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    laden(pool, org_id, id).await
}

/// Setzt den Dienststatus (Soft-Delete bzw. Reaktivierung). `NotFound` bei fremder
/// Org; `Conflict`, wenn beim Reaktivieren die Bestandsnummer inzwischen aktiv vergeben ist.
pub async fn setze_dienststatus(
    pool: &SqlitePool,
    org_id: i64,
    id: i64,
    in_dienst: bool,
) -> Result<Material, AppError> {
    let neuer = if in_dienst {
        DIENSTSTATUS_IN_DIENST
    } else {
        DIENSTSTATUS_AUSSER_DIENST
    };
    let ergebnis = sqlx::query("UPDATE material SET dienststatus = ? WHERE id = ? AND org_id = ?")
        .bind(neuer)
        .bind(id)
        .bind(org_id)
        .execute(pool)
        .await;

    let resultat = match ergebnis {
        Ok(r) => r,
        Err(e) => return bestandsnummer_conflict(e),
    };
    if resultat.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    laden(pool, org_id, id).await
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn org(pool: &SqlitePool, id: i64) {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (?, 'Orga')")
            .bind(id)
            .execute(pool)
            .await
            .unwrap();
    }

    fn daten(bezeichnung: &str) -> MaterialDaten<'_> {
        MaterialDaten {
            bezeichnung,
            kategorie: Some("Betreuung"),
            bestandsnummer: None,
            traegerorganisation: None,
            standort: None,
            bemerkung: None,
            art: MaterialArt::Geraet,
        }
    }

    #[tokio::test]
    async fn anlegen_und_laden() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let m = anlegen(&pool, 1, daten("Wolldecke")).await.unwrap();
        assert_eq!(m.bezeichnung, "Wolldecke");
        assert_eq!(m.dienststatus, "in_dienst");
        assert_eq!(laden(&pool, 1, m.id).await.unwrap().id, m.id);
    }

    #[tokio::test]
    async fn bezeichnung_nicht_eindeutig() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        anlegen(&pool, 1, daten("Wolldecke")).await.unwrap();
        assert!(
            anlegen(&pool, 1, daten("Wolldecke")).await.is_ok(),
            "zwei 'Wolldecke' erlaubt"
        );
    }

    #[tokio::test]
    async fn bestandsnummer_dublette_ist_conflict() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let mut d = daten("Stromerzeuger");
        d.bestandsnummer = Some("INV-1");
        anlegen(&pool, 1, d).await.unwrap();
        let mut d2 = daten("Stromerzeuger 2");
        d2.bestandsnummer = Some("INV-1");
        assert!(matches!(
            anlegen(&pool, 1, d2).await.unwrap_err(),
            AppError::Conflict(_)
        ));
    }

    #[tokio::test]
    async fn bestandsnummer_null_beliebig_oft() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        anlegen(&pool, 1, daten("A")).await.unwrap();
        anlegen(&pool, 1, daten("B")).await.unwrap();
        assert_eq!(liste(&pool, 1, false).await.unwrap().len(), 2);
    }

    #[tokio::test]
    async fn bestandsnummer_je_org_unabhaengig() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        org(&pool, 2).await;
        let mut a = daten("Gerät");
        a.bestandsnummer = Some("INV-1");
        anlegen(&pool, 1, a).await.unwrap();
        let mut b = daten("Gerät");
        b.bestandsnummer = Some("INV-1");
        assert!(anlegen(&pool, 2, b).await.is_ok());
    }

    #[tokio::test]
    async fn soft_delete_versteckt_aus_nur_im_dienst_gibt_bestandsnummer_frei() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let mut d = daten("Stromerzeuger");
        d.bestandsnummer = Some("INV-1");
        let m = anlegen(&pool, 1, d).await.unwrap();

        setze_dienststatus(&pool, 1, m.id, false).await.unwrap();
        assert!(
            liste(&pool, 1, true).await.unwrap().is_empty(),
            "nicht in nur_im_dienst"
        );
        assert_eq!(
            liste(&pool, 1, false).await.unwrap().len(),
            1,
            "aber referenzierbar"
        );
        let mut neu = daten("Stromerzeuger neu");
        neu.bestandsnummer = Some("INV-1");
        assert!(anlegen(&pool, 1, neu).await.is_ok());
    }

    #[tokio::test]
    async fn kategorien_distinct_sortiert() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        for (b, k) in [
            ("Decke", "Betreuung"),
            ("Sandsack", "Hochwasser"),
            ("Wolldecke", "Betreuung"),
        ] {
            let mut d = daten(b);
            d.kategorie = Some(k);
            anlegen(&pool, 1, d).await.unwrap();
        }
        assert_eq!(
            kategorien(&pool, 1).await.unwrap(),
            vec!["Betreuung".to_string(), "Hochwasser".to_string()]
        );
    }

    #[tokio::test]
    async fn laden_fremde_org_ist_notfound() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        org(&pool, 2).await;
        let m = anlegen(&pool, 1, daten("Wolldecke")).await.unwrap();
        assert!(matches!(
            laden(&pool, 2, m.id).await.unwrap_err(),
            AppError::NotFound
        ));
    }

    /// Gesendete Felder kommen an.
    #[tokio::test]
    async fn patche_ersetzt_gesendete_felder() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let m = anlegen(&pool, 1, daten("Wolldecke")).await.unwrap();
        let g = patche(
            &pool,
            1,
            m.id,
            MaterialPatch {
                bezeichnung: Some("Wolldecke gross"),
                kategorie: Some(Some("Sanitaet")),
                standort: Some(Some("Lagerhalle 2")),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(g.bezeichnung, "Wolldecke gross");
        assert_eq!(g.kategorie.as_deref(), Some("Sanitaet"));
        assert_eq!(g.standort.as_deref(), Some("Lagerhalle 2"));
    }

    /// Mandantengrenze: ein Patch mit fremder `org_id` trifft die Zeile nicht und ist `NotFound`,
    /// kein stiller No-op.
    #[tokio::test]
    async fn patche_fremde_org_ist_notfound() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        org(&pool, 2).await;
        let m = anlegen(&pool, 1, daten("Wolldecke")).await.unwrap();
        assert!(matches!(
            patche(
                &pool,
                2,
                m.id,
                MaterialPatch {
                    bezeichnung: Some("X"),
                    ..Default::default()
                }
            )
            .await
            .unwrap_err(),
            AppError::NotFound
        ));
        assert_eq!(
            laden(&pool, 1, m.id).await.unwrap().bezeichnung,
            "Wolldecke",
            "fremde Org darf nichts geschrieben haben"
        );
    }

    /// Bind-Reihenfolge: alle sechs Spalten in EINEM Patch auf distinkte Werte setzen und einzeln
    /// prüfen.
    #[tokio::test]
    async fn patche_setzt_jede_spalte_an_ihren_platz() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let m = anlegen(&pool, 1, daten("Wolldecke")).await.unwrap();
        let g = patche(
            &pool,
            1,
            m.id,
            MaterialPatch {
                bezeichnung: Some("B-Wert"),
                kategorie: Some(Some("K-Wert")),
                bestandsnummer: Some(Some("N-Wert")),
                traegerorganisation: Some(Some("T-Wert")),
                standort: Some(Some("S-Wert")),
                bemerkung: Some(Some("M-Wert")),
                art: Some(MaterialArt::Verbrauchsgut),
            },
        )
        .await
        .unwrap();
        assert_eq!(g.bezeichnung, "B-Wert");
        assert_eq!(g.kategorie.as_deref(), Some("K-Wert"));
        assert_eq!(g.bestandsnummer.as_deref(), Some("N-Wert"));
        assert_eq!(g.traegerorganisation.as_deref(), Some("T-Wert"));
        assert_eq!(g.standort.as_deref(), Some("S-Wert"));
        assert_eq!(g.bemerkung.as_deref(), Some("M-Wert"));
        assert_eq!(g.art, MaterialArt::Verbrauchsgut);
    }

    /// Ein Patch fasst NUR die gesendeten Spalten an; der `Default`-Patch lässt die Zeile
    /// unverändert.
    #[tokio::test]
    async fn patche_laesst_nicht_gesendete_spalten_stehen() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let m = anlegen(
            &pool,
            1,
            MaterialDaten {
                bezeichnung: "Wolldecke",
                kategorie: Some("Betreuung"),
                bestandsnummer: Some("INV-1"),
                traegerorganisation: Some("DRK"),
                standort: Some("Halle 1"),
                bemerkung: Some("geprüft"),
                art: MaterialArt::Verbrauchsgut,
            },
        )
        .await
        .unwrap();

        // Nur `bezeichnung` im Patch.
        let g = patche(
            &pool,
            1,
            m.id,
            MaterialPatch {
                bezeichnung: Some("Wolldecke gross"),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(g.bezeichnung, "Wolldecke gross");
        assert_eq!(g.kategorie.as_deref(), Some("Betreuung"), "unberührt");
        assert_eq!(g.bestandsnummer.as_deref(), Some("INV-1"), "unberührt");
        assert_eq!(g.traegerorganisation.as_deref(), Some("DRK"), "unberührt");
        assert_eq!(g.standort.as_deref(), Some("Halle 1"), "unberührt");
        assert_eq!(g.bemerkung.as_deref(), Some("geprüft"), "unberührt");
        assert_eq!(g.art, MaterialArt::Verbrauchsgut, "unberührt");

        // Leerer Patch → alles bleibt, insbesondere kein NotFound.
        let u = patche(&pool, 1, m.id, MaterialPatch::default())
            .await
            .unwrap();
        assert_eq!(u.bezeichnung, "Wolldecke gross");
        assert_eq!(u.standort.as_deref(), Some("Halle 1"));
    }

    /// `Some(None)` ist der Leerwunsch und von „absent“ unterscheidbar.
    #[tokio::test]
    async fn patche_none_loescht_die_spalte() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let mut d = daten("Wolldecke");
        d.standort = Some("Halle 1");
        let m = anlegen(&pool, 1, d).await.unwrap();
        let g = patche(
            &pool,
            1,
            m.id,
            MaterialPatch {
                standort: Some(None),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(g.standort, None);
        assert_eq!(
            g.kategorie.as_deref(),
            Some("Betreuung"),
            "Nachbar unberührt"
        );
        assert_eq!(g.bezeichnung, "Wolldecke", "Nachbar unberührt");
    }

    /// Die Bestandsnummer-Dublette bleibt auch im Teil-Patch ein `Conflict`.
    #[tokio::test]
    async fn patche_auf_vergebene_bestandsnummer_ist_conflict() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let mut belegt = daten("Stromerzeuger");
        belegt.bestandsnummer = Some("INV-1");
        anlegen(&pool, 1, belegt).await.unwrap();
        let m = anlegen(&pool, 1, daten("Wolldecke")).await.unwrap();
        assert!(matches!(
            patche(
                &pool,
                1,
                m.id,
                MaterialPatch {
                    bestandsnummer: Some(Some("INV-1")),
                    ..Default::default()
                }
            )
            .await
            .unwrap_err(),
            AppError::Conflict(_)
        ));
    }

    #[tokio::test]
    async fn reaktivieren_auf_vergebene_bestandsnummer_ist_conflict() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let mut d = daten("Stromerzeuger");
        d.bestandsnummer = Some("INV-1");
        let alt = anlegen(&pool, 1, d).await.unwrap();
        setze_dienststatus(&pool, 1, alt.id, false).await.unwrap();
        // Nummer inzwischen neu vergeben.
        let mut neu = daten("Stromerzeuger neu");
        neu.bestandsnummer = Some("INV-1");
        anlegen(&pool, 1, neu).await.unwrap();
        // Reaktivieren des alten kollidiert -> Conflict.
        assert!(matches!(
            setze_dienststatus(&pool, 1, alt.id, true)
                .await
                .unwrap_err(),
            AppError::Conflict(_)
        ));
    }

    /// LFH-733: `ist_demo` kommt live aus `demo_herkunft`, in `liste` (beide Filter) und in
    /// `laden`.
    #[tokio::test]
    async fn ist_demo_folgt_der_marke() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let demo = anlegen(&pool, 1, daten("Demo-Decke")).await.unwrap();
        let echt = anlegen(&pool, 1, daten("Echte Decke")).await.unwrap();
        crate::demo::test_hilfen::demo_markieren(&pool, 1, "material", demo.id).await;
        // Dieselbe ID unter den anderen Tabellen markiert: ohne den Filter `dh.tabelle`
        // meldete auch echt Demo.
        crate::demo::test_hilfen::demo_markieren(&pool, 1, "fahrzeug", echt.id).await;
        crate::demo::test_hilfen::demo_markieren(&pool, 1, "personal", echt.id).await;

        for nur_im_dienst in [false, true] {
            let alle = liste(&pool, 1, nur_im_dienst).await.unwrap();
            let marke = |id| alle.iter().find(|m| m.id == id).unwrap().anzeige().ist_demo;
            assert!(marke(demo.id), "nur_im_dienst={nur_im_dienst}");
            assert!(!marke(echt.id), "nur_im_dienst={nur_im_dienst}");
        }
        assert!(laden(&pool, 1, demo.id).await.unwrap().ist_demo);
        assert!(!laden(&pool, 1, echt.id).await.unwrap().ist_demo);
    }

    // ── LLH-2371: der Stamm macht kein disponiertes Material zum doppelten Stück ──────────────

    async fn einsatz(pool: &SqlitePool) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap()
    }

    /// Eine aktive Dispositionszeile mit der Art des Stamms von damals.
    async fn zeile(
        pool: &SqlitePool,
        einsatz_id: i64,
        material_id: i64,
        art: MaterialArt,
        menge: i64,
    ) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO einsatz_material (einsatz_id, material_id, menge, art, snap_bezeichnung) \
             VALUES (?, ?, ?, ?, 'X') RETURNING id",
        )
        .bind(einsatz_id)
        .bind(material_id)
        .bind(menge)
        .bind(art.as_str())
        .fetch_one(pool)
        .await
        .unwrap()
    }

    fn nummer(n: &str) -> MaterialPatch<'_> {
        MaterialPatch {
            bestandsnummer: Some(Some(n)),
            ..Default::default()
        }
    }

    /// Ein zweimal disponiertes Gerät ohne Nummer bekommt keine; der Stamm bleibt, wie er war.
    #[tokio::test]
    async fn nummer_an_zweimal_disponiertes_geraet_ist_409() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let m = anlegen(&pool, 1, daten("Trage")).await.unwrap();
        let e = einsatz(&pool).await;
        zeile(&pool, e, m.id, MaterialArt::Geraet, 1).await;
        zeile(&pool, e, m.id, MaterialArt::Geraet, 1).await;
        match patche(&pool, 1, m.id, nummer("INV-9")).await.unwrap_err() {
            AppError::Conflict(grund) => {
                assert!(grund.contains("Trage") && grund.contains("Lage"), "{grund}")
            }
            anders => panic!("409 erwartet, war {anders:?}"),
        }
        assert_eq!(laden(&pool, 1, m.id).await.unwrap().bestandsnummer, None);
    }

    /// Ein Verbrauchsgut mit Nummer und Menge 5 im Einsatz wird kein Gerät.
    #[tokio::test]
    async fn verbrauchsgut_mit_menge_wird_kein_geraet_mit_nummer() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let mut d = daten("Decke");
        d.art = MaterialArt::Verbrauchsgut;
        d.bestandsnummer = Some("INV-5");
        let m = anlegen(&pool, 1, d).await.unwrap();
        let e = einsatz(&pool).await;
        zeile(&pool, e, m.id, MaterialArt::Verbrauchsgut, 5).await;
        let patch = MaterialPatch {
            art: Some(MaterialArt::Geraet),
            ..Default::default()
        };
        assert!(matches!(
            patche(&pool, 1, m.id, patch).await.unwrap_err(),
            AppError::Conflict(_)
        ));
        assert_eq!(
            laden(&pool, 1, m.id).await.unwrap().art,
            MaterialArt::Verbrauchsgut
        );
    }

    /// Erlaubt bleibt: einmal mit Menge 1, beendete Zeilen, abgeschlossener Einsatz.
    #[tokio::test]
    async fn zum_stueck_ohne_doppel_im_laufenden_einsatz_ist_ok() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let m = anlegen(&pool, 1, daten("Trage")).await.unwrap();
        let laufend = einsatz(&pool).await;
        zeile(&pool, laufend, m.id, MaterialArt::Geraet, 1).await;
        let alt = zeile(&pool, laufend, m.id, MaterialArt::Geraet, 1).await;
        sqlx::query(
            "UPDATE einsatz_material SET beendet_at = datetime('now'), beendet_als = 'entlassen' \
             WHERE id = ?",
        )
        .bind(alt)
        .execute(&pool)
        .await
        .unwrap();
        let fertig = einsatz(&pool).await;
        zeile(&pool, fertig, m.id, MaterialArt::Geraet, 1).await;
        zeile(&pool, fertig, m.id, MaterialArt::Geraet, 1).await;
        sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
            .bind(fertig)
            .execute(&pool)
            .await
            .unwrap();
        let g = patche(&pool, 1, m.id, nummer("INV-9")).await.unwrap();
        assert_eq!(g.bestandsnummer.as_deref(), Some("INV-9"));
    }

    /// Ist das Material schon ein Stück (Altbestand mit Marke „doppelt“), bleibt der Stamm
    /// editierbar, auch die Nummer selbst.
    #[tokio::test]
    async fn schon_ein_stueck_bleibt_editierbar() {
        let pool = crate::db::test_pool().await;
        org(&pool, 1).await;
        let mut d = daten("Trage");
        d.bestandsnummer = Some("INV-1");
        let m = anlegen(&pool, 1, d).await.unwrap();
        let e = einsatz(&pool).await;
        zeile(&pool, e, m.id, MaterialArt::Geraet, 1).await;
        zeile(&pool, e, m.id, MaterialArt::Geraet, 1).await;
        patche(&pool, 1, m.id, nummer("INV-2")).await.unwrap();
        let patch = MaterialPatch {
            bemerkung: Some(Some("geprüft")),
            ..Default::default()
        };
        patche(&pool, 1, m.id, patch).await.unwrap();
    }
}
