//! Lesen und Schreiben der eigenen Einsatzrollen (LLH-2282). Jede Abfrage ist auf die
//! Organisation geschnitten; eine fremde oder unbekannte id ist `None` bzw. `NotFound`. Die
//! Schreibwege nehmen die Verbindung des Aufrufers, damit er sie mit dem Nachführen der
//! Mitgliedschaften und dem ETB-Eintrag in eine Transaktion legt.

use super::{rechte_als_spalte, rechte_aus_spalte, Einsatzrolle, EinsatzrolleEingabe};
use crate::einsatz::recht::KATALOG_STAND;
use crate::error::AppError;
use sqlx::{SqliteConnection, SqlitePool};

const NAME_DOPPELT: &str = "Eine Einsatzrolle mit diesem Namen gibt es schon";

/// Zweiter Name derselben Organisation → `Conflict` (wie Einsatz-Vorlagen und Stichworte).
fn map_name_conflict(e: sqlx::Error) -> AppError {
    if let sqlx::Error::Database(db) = &e {
        if db.is_unique_violation() && db.message().contains("einsatzrolle.name") {
            return AppError::Conflict(NAME_DOPPELT.into());
        }
    }
    AppError::Database(e)
}

type Zeile = (i64, i64, String, Option<String>, String, i64);

/// Spalten in der Reihenfolge von [`Zeile`].
const SPALTEN: &str = "id, org_id, name, beschreibung, rechte, katalog_stand";

fn build((id, org_id, name, beschreibung, rechte, katalog_stand): Zeile) -> Einsatzrolle {
    Einsatzrolle {
        id,
        org_id,
        name,
        beschreibung,
        rechte: rechte_aus_spalte(&rechte),
        katalog_stand,
    }
}

/// Alle eigenen Rollen der Organisation, nach Name.
pub async fn list(pool: &SqlitePool, org_id: i64) -> Result<Vec<Einsatzrolle>, AppError> {
    let zeilen: Vec<Zeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM einsatzrolle WHERE org_id = ? ORDER BY name COLLATE NOCASE, id"
    )))
    .bind(org_id)
    .fetch_all(pool)
    .await?;
    Ok(zeilen.into_iter().map(build).collect())
}

/// Eine Rolle der Organisation; `None` bei fremder oder unbekannter id. Nimmt den Pool oder eine
/// offene Verbindung (Ändern liest den alten Stand in seiner Schreibtransaktion).
pub async fn load(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    org_id: i64,
    id: i64,
) -> Result<Option<Einsatzrolle>, AppError> {
    let zeile: Option<Zeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM einsatzrolle WHERE id = ? AND org_id = ?"
    )))
    .bind(id)
    .bind(org_id)
    .fetch_optional(executor)
    .await?;
    Ok(zeile.map(build))
}

/// Legt eine Rolle an und liefert ihre id. Gespeichert wird die vervollständigte Menge (`write`
/// schließt `record` ein) auf dem heutigen Katalogstand; ein doppelter Name ist `Conflict`.
pub async fn create(
    conn: &mut SqliteConnection,
    org_id: i64,
    neu: &EinsatzrolleEingabe,
    von: i64,
) -> Result<i64, AppError> {
    sqlx::query_scalar(
        "INSERT INTO einsatzrolle (org_id, name, beschreibung, rechte, katalog_stand, \
                                   angelegt_von, geaendert_von) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6) RETURNING id",
    )
    .bind(org_id)
    .bind(&neu.name)
    .bind(&neu.beschreibung)
    .bind(rechte_als_spalte(&neu.rechte))
    .bind(KATALOG_STAND)
    .bind(von)
    .fetch_one(&mut *conn)
    .await
    .map_err(map_name_conflict)
}

/// Ersetzt Name, Beschreibung und Rechte einer Rolle der Organisation und hebt sie auf den
/// heutigen Katalogstand. `NotFound` bei fremder oder unbekannter id, `Conflict` bei doppeltem
/// Namen. Die Mitgliedschaften führt der Aufrufer nach.
pub async fn update(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
    eingabe: &EinsatzrolleEingabe,
    von: i64,
) -> Result<(), AppError> {
    let betroffen = sqlx::query(
        "UPDATE einsatzrolle SET name = ?3, beschreibung = ?4, rechte = ?5, \
                katalog_stand = ?6, geaendert_at = datetime('now'), geaendert_von = ?7 \
         WHERE id = ?1 AND org_id = ?2",
    )
    .bind(id)
    .bind(org_id)
    .bind(&eingabe.name)
    .bind(&eingabe.beschreibung)
    .bind(rechte_als_spalte(&eingabe.rechte))
    .bind(KATALOG_STAND)
    .bind(von)
    .execute(&mut *conn)
    .await
    .map_err(map_name_conflict)?
    .rows_affected();
    if betroffen == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Hebt eine Rolle der Organisation auf den heutigen Katalogstand, ohne Name, Beschreibung oder
/// Rechte zu ändern (LLH-2528, „Bestätigen“ der neuen Rechte). `NotFound` bei fremder oder
/// unbekannter id. Die Mitgliedschaften tragen dieselben Rechte weiter, nachzuführen ist nichts.
pub async fn acknowledge(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
) -> Result<(), AppError> {
    let betroffen =
        sqlx::query("UPDATE einsatzrolle SET katalog_stand = ?3 WHERE id = ?1 AND org_id = ?2")
            .bind(id)
            .bind(org_id)
            .bind(KATALOG_STAND)
            .execute(&mut *conn)
            .await?
            .rows_affected();
    if betroffen == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Löscht eine Rolle der Organisation; `NotFound` bei fremder oder unbekannter id, `RolleVergeben` mit
/// den Einsätzen, solange sie in einem laufenden Einsatz vergeben ist (Entwurf §3). Mitgliedschaften
/// abgeschlossener Einsätze behalten ihren Abzug (`rolle_id`, `rolle_name`, `rechte`). Der
/// Aufrufer legt Prüfen und Löschen in eine Schreibtransaktion.
pub async fn delete(conn: &mut SqliteConnection, org_id: i64, id: i64) -> Result<(), AppError> {
    let vergeben =
        crate::einsatz::repo::laufende_einsaetze_mit_rolle_tx(&mut *conn, org_id, id).await?;
    if !vergeben.is_empty() {
        return Err(AppError::RolleVergeben(vergeben));
    }
    let betroffen = sqlx::query("DELETE FROM einsatzrolle WHERE id = ? AND org_id = ?")
        .bind(id)
        .bind(org_id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
    if betroffen == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::einsatz::recht::{grundstufe, Rechte};
    use crate::einsatz::repo::{self as einsatz_repo, NeuerEinsatzDaten, RollenZuweisung};
    use crate::einsatz::EinsatzRolle;
    use crate::fuehrung::{Fuehrungsfunktion, Funktionsangabe};

    fn rechte(keys: &[&str]) -> Rechte {
        let keys: Vec<String> = keys.iter().map(|k| k.to_string()).collect();
        Rechte::aus_keys(&keys).unwrap()
    }

    fn eingabe(name: &str, keys: &[&str]) -> EinsatzrolleEingabe {
        EinsatzrolleEingabe {
            name: name.into(),
            beschreibung: Some(format!("{name} im Einsatz")),
            rechte: rechte(keys),
        }
    }

    /// Org `org` (angelegt, falls neu) und ein Konto darin.
    async fn konto(pool: &SqlitePool, org: i64, name: &str) -> i64 {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (?, ?)")
            .bind(org)
            .bind(format!("Orga {org}"))
            .execute(pool)
            .await
            .unwrap();
        sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (?1, ?2, ?2, 'h') RETURNING id",
        )
        .bind(org)
        .bind(name)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    async fn rolle_anlegen(pool: &SqlitePool, org: i64, neu: &EinsatzrolleEingabe) -> Einsatzrolle {
        let von = konto(pool, org, &format!("admin-{}", neu.name)).await;
        let mut conn = pool.acquire().await.unwrap();
        let id = create(&mut conn, org, neu, von).await.unwrap();
        drop(conn);
        load(pool, org, id).await.unwrap().expect("angelegt")
    }

    async fn einsatz(pool: &SqlitePool, leitung: i64) -> i64 {
        einsatz_repo::anlegen(
            pool,
            NeuerEinsatzDaten {
                bezeichnung: "Hochwasser",
                stichwort: None,
                einsatzart: None,
                begonnen_at: None,
                ort: Default::default(),
                vorlage_id: None,
            },
            leitung,
        )
        .await
        .unwrap()
        .id
    }

    type Abzug = (
        String,
        Option<i64>,
        Option<String>,
        Option<String>,
        Option<String>,
    );

    async fn abzug(pool: &SqlitePool, einsatz_id: i64, benutzer_id: i64) -> Abzug {
        sqlx::query_as(
            "SELECT einsatz_rolle, rolle_id, rolle_name, rechte, fuehrungsfunktion \
             FROM einsatz_mitgliedschaft WHERE einsatz_id = ? AND benutzer_id = ?",
        )
        .bind(einsatz_id)
        .bind(benutzer_id)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    /// Eine eigene Rolle schreibt Grundstufe, id, Name und Rechte an die Mitgliedschaft; zurück
    /// zur mitgelieferten Rolle leert den Abzug wieder.
    #[tokio::test]
    async fn eigene_rolle_zuweisen_schreibt_abzug_und_grundstufe() {
        let pool = crate::db::test_pool().await;
        let leitung = konto(&pool, 1, "leit").await;
        let erika = konto(&pool, 1, "erika").await;
        let e = einsatz(&pool, leitung).await;
        // Die Grundstufe Mitarbeit verlangt Lesen in allen Modulen (LLH-2526).
        let mut lagekarte = eingabe(
            "Lagekarte",
            &[
                "module:lagekarte:write",
                "module:meldungen:record",
                "module:chat:record",
                "module:etb:record",
                "module:dokumente:record",
            ],
        );
        lagekarte.rechte = lagekarte.rechte.mit_lesen_aller_module();
        let rolle = rolle_anlegen(&pool, 1, &lagekarte).await;
        assert_eq!(grundstufe(&rolle.rechte), EinsatzRolle::Mitarbeit);

        let neu = einsatz_repo::setze_mitgliedschaft(
            &pool,
            e,
            erika,
            RollenZuweisung::Eigene(rolle.clone()),
            None,
        )
        .await
        .unwrap();
        assert!(neu, "neu aufgenommen");
        let (stufe, id, name, spalte, _) = abzug(&pool, e, erika).await;
        assert_eq!(stufe, "mitarbeit", "Grundstufe");
        assert_eq!(id, Some(rolle.id));
        assert_eq!(name.as_deref(), Some("Lagekarte"));
        assert_eq!(
            spalte.as_deref().map(super::rechte_aus_spalte),
            Some(rolle.rechte.clone())
        );

        einsatz_repo::setze_mitgliedschaft(
            &pool,
            e,
            erika,
            RollenZuweisung::Mitgeliefert(EinsatzRolle::Fuehrungspersonal),
            None,
        )
        .await
        .unwrap();
        assert_eq!(
            abzug(&pool, e, erika).await,
            ("fuehrungspersonal".into(), None, None, None, None),
            "mitgeliefert: kein Abzug"
        );
    }

    /// Eine eigene Rolle mit `incident:leadership` trägt eine Funktion auch unter der Grundstufe
    /// Führungspersonal; ohne das Recht weicht die Funktion zur Bezeichnung (wie bei Mitarbeit).
    #[tokio::test]
    async fn funktion_folgt_dem_fuehrungsrecht_der_eigenen_rolle() {
        let pool = crate::db::test_pool().await;
        let leitung = konto(&pool, 1, "leit").await;
        let erika = konto(&pool, 1, "erika").await;
        let e = einsatz(&pool, leitung).await;
        let fuehrend =
            rolle_anlegen(&pool, 1, &eingabe("Abschnitt", &["incident:leadership"])).await;
        assert_eq!(grundstufe(&fuehrend.rechte), EinsatzRolle::Beobachter);
        let s2 = Funktionsangabe {
            funktion: Some(Fuehrungsfunktion::S2),
            text: None,
        };
        einsatz_repo::setze_mitgliedschaft(
            &pool,
            e,
            erika,
            RollenZuweisung::Eigene(fuehrend),
            Some(&s2),
        )
        .await
        .unwrap();
        assert_eq!(abzug(&pool, e, erika).await.4.as_deref(), Some("s2"));

        let ohne = rolle_anlegen(&pool, 1, &eingabe("Zuschauer", &[])).await;
        let fehler = einsatz_repo::setze_mitgliedschaft(
            &pool,
            e,
            erika,
            RollenZuweisung::Eigene(ohne.clone()),
            Some(&s2),
        )
        .await
        .expect_err("Funktion ohne Führungsrecht");
        assert!(
            matches!(fehler, AppError::UnprocessableEntity(_)),
            "{fehler:?}"
        );
        einsatz_repo::setze_mitgliedschaft(&pool, e, erika, RollenZuweisung::Eigene(ohne), None)
            .await
            .unwrap();
        let stelle: Option<String> = sqlx::query_scalar(
            "SELECT fuehrungsstelle FROM einsatz_mitgliedschaft \
             WHERE einsatz_id = ? AND benutzer_id = ?",
        )
        .bind(e)
        .bind(erika)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(abzug(&pool, e, erika).await.4, None, "Code gewichen");
        assert_eq!(stelle.as_deref(), Some("S2"), "als Bezeichnung");
    }

    /// Die Zuweisung liest die eigene Rolle in ihrer Schreibtransaktion neu: Eine inzwischen
    /// geänderte Rolle schreibt ihren neuen Abzug, eine gelöschte ist 404, und die Grenze des
    /// Vergebenden gilt gegen die neuen Rechte, nicht gegen die beim Aufruf gelesenen.
    #[tokio::test]
    async fn zuweisen_liest_die_rolle_in_der_transaktion_neu() {
        let pool = crate::db::test_pool().await;
        let leitung = konto(&pool, 1, "leit").await;
        let erika = konto(&pool, 1, "erika").await;
        let admin = konto(&pool, 1, "admin").await;
        let e = einsatz(&pool, leitung).await;
        let alt = rolle_anlegen(&pool, 1, &eingabe("Funk", &["module:etb:write"])).await;
        let mut conn = pool.acquire().await.unwrap();
        update(
            &mut conn,
            1,
            alt.id,
            &eingabe("Funk", &["module:chat:write"]),
            admin,
        )
        .await
        .unwrap();
        drop(conn);

        let nur_etb = rechte(&["module:etb:record", "module:etb:write"]);
        let fehler = einsatz_repo::setze_mitgliedschaft_begrenzt(
            &pool,
            e,
            erika,
            RollenZuweisung::Eigene(alt.clone()),
            None,
            Some(&nur_etb),
        )
        .await
        .expect_err("die Rolle schreibt inzwischen im Chat");
        assert!(matches!(fehler, AppError::ForbiddenMit(_)), "{fehler:?}");

        einsatz_repo::setze_mitgliedschaft(&pool, e, erika, RollenZuweisung::Eigene(alt), None)
            .await
            .unwrap();
        assert_eq!(
            abzug(&pool, e, erika).await.3.as_deref(),
            Some(r#"["module:chat:read","module:chat:record","module:chat:write"]"#),
            "der Abzug der geänderten Rolle"
        );

        let weg = rolle_anlegen(&pool, 1, &eingabe("Weg", &[])).await;
        let mut conn = pool.acquire().await.unwrap();
        delete(&mut conn, 1, weg.id).await.unwrap();
        drop(conn);
        let fehler =
            einsatz_repo::setze_mitgliedschaft(&pool, e, erika, RollenZuweisung::Eigene(weg), None)
                .await
                .expect_err("gelöscht");
        assert!(matches!(fehler, AppError::NotFound), "{fehler:?}");
    }

    /// Beim Anlegen mit Mitgliedern landet der Abzug einer eigenen Rolle in derselben
    /// Transaktion an der Zeile (LLH-1820).
    #[tokio::test]
    async fn anlegen_mit_mitgliedern_schreibt_den_abzug() {
        let pool = crate::db::test_pool().await;
        let leitung = konto(&pool, 1, "leit").await;
        let erika = konto(&pool, 1, "erika").await;
        let max = konto(&pool, 1, "max").await;
        let rolle = rolle_anlegen(&pool, 1, &eingabe("Funk", &["module:etb:write"])).await;
        let einsatz = einsatz_repo::anlegen_mit_mitgliedern(
            &pool,
            NeuerEinsatzDaten {
                bezeichnung: "Sturm",
                stichwort: None,
                einsatzart: None,
                begonnen_at: None,
                ort: Default::default(),
                vorlage_id: None,
            },
            leitung,
            &[
                (erika, RollenZuweisung::Eigene(rolle.clone())),
                (max, RollenZuweisung::Mitgeliefert(EinsatzRolle::Mitarbeit)),
            ],
        )
        .await
        .unwrap();
        let (stufe, id, name, spalte, _) = abzug(&pool, einsatz.id, erika).await;
        assert_eq!(stufe, "beobachter");
        assert_eq!(id, Some(rolle.id));
        assert_eq!(name.as_deref(), Some("Funk"));
        assert_eq!(
            spalte.as_deref(),
            Some(r#"["module:etb:read","module:etb:record","module:etb:write"]"#)
        );
        assert_eq!(
            abzug(&pool, einsatz.id, max).await,
            ("mitarbeit".into(), None, None, None, None)
        );
    }

    /// Anlegen, Lesen, Ändern, Löschen; alles auf die Organisation geschnitten.
    #[tokio::test]
    async fn rollen_anlegen_aendern_loeschen_je_organisation() {
        let pool = crate::db::test_pool().await;
        let admin = konto(&pool, 1, "admin").await;
        konto(&pool, 2, "fremd").await;
        let mut conn = pool.acquire().await.unwrap();
        let id = create(
            &mut conn,
            1,
            &eingabe("Lagedienst", &["module:etb:write"]),
            admin,
        )
        .await
        .unwrap();
        let doppelt = create(&mut conn, 1, &eingabe("Lagedienst", &[]), admin)
            .await
            .expect_err("Name doppelt");
        assert!(matches!(doppelt, AppError::Conflict(_)), "{doppelt:?}");
        create(&mut conn, 2, &eingabe("Lagedienst", &[]), admin)
            .await
            .expect("andere Org darf denselben Namen");
        drop(conn);

        let rolle = load(&pool, 1, id).await.unwrap().unwrap();
        assert_eq!(rolle.org_id, 1);
        assert_eq!(rolle.name, "Lagedienst");
        assert_eq!(rolle.beschreibung.as_deref(), Some("Lagedienst im Einsatz"));
        assert_eq!(
            rolle.rechte,
            rechte(&["module:etb:write", "module:etb:record", "module:etb:read"]),
            "write schließt record und read ein"
        );
        assert_eq!(rolle.katalog_stand, KATALOG_STAND);
        assert_eq!(load(&pool, 2, id).await.unwrap(), None, "fremde Org");
        assert_eq!(list(&pool, 1).await.unwrap(), vec![rolle]);

        let mut conn = pool.acquire().await.unwrap();
        update(
            &mut conn,
            1,
            id,
            &eingabe("Stabsdienst", &["incident:edit"]),
            admin,
        )
        .await
        .unwrap();
        assert!(matches!(
            update(&mut conn, 2, id, &eingabe("X", &[]), admin).await,
            Err(AppError::NotFound)
        ));
        drop(conn);
        let geaendert = load(&pool, 1, id).await.unwrap().unwrap();
        assert_eq!(geaendert.name, "Stabsdienst");
        assert_eq!(geaendert.rechte, rechte(&["incident:edit"]));

        let mut conn = pool.acquire().await.unwrap();
        assert!(matches!(
            delete(&mut conn, 2, id).await,
            Err(AppError::NotFound)
        ));
        delete(&mut conn, 1, id).await.unwrap();
        drop(conn);
        assert_eq!(load(&pool, 1, id).await.unwrap(), None);
    }
}
