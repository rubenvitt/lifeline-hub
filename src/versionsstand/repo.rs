//! Persistenz des Versionsstands (Tabelle `instanz_versionsstand`, Migration 0175) und des
//! Lesestands je Person (Benutzer-Einstellungsfach, LLH-2286).
//!
//! Die Tabelle hält genau eine Zeile mit `id = 1`. Nur diese Datei schreibt sie. Ihre Spalte
//! `gelesen_bis` schreibt seit LLH-2286 nur noch der erste Start; gelesen wird sie nicht mehr. Sie
//! war die Quelle, aus der Migration 0433 den Lesestand jeder Person übernommen hat.

use super::{nach_start, Versionsstand};
use crate::benutzer_einstellungen::SCHLUESSEL_NEUIGKEITEN_GELESEN_BIS;
use crate::error::AppError;
use sqlx::SqlitePool;

/// Der gespeicherte Stand, `None` solange der Server noch nie gestartet wurde.
pub async fn laden(pool: &SqlitePool) -> Result<Option<Versionsstand>, AppError> {
    let zeile = sqlx::query_as::<_, (String, Option<String>, Option<String>)>(
        "SELECT laufend, zuletzt_gestartet, gelesen_bis \
         FROM instanz_versionsstand WHERE id = 1",
    )
    .fetch_optional(pool)
    .await?;

    Ok(
        zeile.map(|(laufend, zuletzt_gestartet, gelesen_bis)| Versionsstand {
            laufend,
            zuletzt_gestartet,
            gelesen_bis,
        }),
    )
}

/// Schreibt den Stand beim Start: Zeile anlegen oder ersetzen. Der Aufruf ist idempotent.
pub async fn beim_start(pool: &SqlitePool, laufend: &str) -> Result<Versionsstand, AppError> {
    let bisher = laden(pool).await?;
    let neu = nach_start(bisher.as_ref(), laufend);
    speichern(pool, &neu).await?;
    Ok(neu)
}

/// Der eigene Lesestand einer Person (LLH-2286), `None` solange sie noch nie gelesen hat und
/// keiner übernommen wurde. Steht im Benutzer-Einstellungsfach unter
/// [`SCHLUESSEL_NEUIGKEITEN_GELESEN_BIS`]; der Schlüssel fehlt dort bewusst auf der Whitelist der
/// PUT-Route, damit nur [`lesestand_setzen`] ihn schreibt.
pub async fn lesestand_laden(
    pool: &SqlitePool,
    benutzer_id: i64,
) -> Result<Option<String>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT wert FROM benutzer_einstellungen WHERE benutzer_id = ? AND schluessel = ?",
    )
    .bind(benutzer_id)
    .bind(SCHLUESSEL_NEUIGKEITEN_GELESEN_BIS)
    .fetch_optional(pool)
    .await?)
}

/// Setzt den eigenen Lesestand einer Person; der Stand der Instanz bleibt unberührt.
pub async fn lesestand_setzen(
    pool: &SqlitePool,
    benutzer_id: i64,
    version: &str,
) -> Result<(), AppError> {
    crate::benutzer_einstellungen::repo::setzen(
        pool,
        benutzer_id,
        SCHLUESSEL_NEUIGKEITEN_GELESEN_BIS,
        version,
    )
    .await
}

async fn speichern(pool: &SqlitePool, stand: &Versionsstand) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO instanz_versionsstand (id, laufend, zuletzt_gestartet, gelesen_bis) \
         VALUES (1, ?, ?, ?) \
         ON CONFLICT(id) DO UPDATE SET \
             laufend = excluded.laufend, \
             zuletzt_gestartet = excluded.zuletzt_gestartet, \
             gelesen_bis = excluded.gelesen_bis",
    )
    .bind(&stand.laufend)
    .bind(&stand.zuletzt_gestartet)
    .bind(&stand.gelesen_bis)
    .execute(pool)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn ohne_zeile_ist_der_stand_leer() {
        let pool = crate::db::test_pool().await;
        assert_eq!(laden(&pool).await.unwrap(), None);
    }

    #[tokio::test]
    async fn erster_start_legt_die_zeile_an_ohne_hinweis() {
        let pool = crate::db::test_pool().await;
        let stand = beim_start(&pool, "1.0.0-alpha.106").await.unwrap();
        assert_eq!(stand.zuletzt_gestartet, None);
        assert_eq!(stand.gelesen_bis.as_deref(), Some("1.0.0-alpha.106"));
    }

    #[tokio::test]
    async fn update_merkt_die_alte_version_und_behaelt_den_lesestand() {
        let pool = crate::db::test_pool().await;
        beim_start(&pool, "1.0.0-alpha.100").await.unwrap();
        let stand = beim_start(&pool, "1.0.0-alpha.106").await.unwrap();
        assert_eq!(stand.laufend, "1.0.0-alpha.106");
        assert_eq!(stand.zuletzt_gestartet.as_deref(), Some("1.0.0-alpha.100"));
        assert_eq!(stand.gelesen_bis.as_deref(), Some("1.0.0-alpha.100"));
    }

    #[tokio::test]
    async fn zweiter_start_mit_gleicher_version_bleibt_eine_zeile() {
        let pool = crate::db::test_pool().await;
        beim_start(&pool, "1.0.0-alpha.106").await.unwrap();
        beim_start(&pool, "1.0.0-alpha.106").await.unwrap();
        let anzahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM instanz_versionsstand")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(anzahl, 1);
    }

    /// Spielt die Migrationen vor 0433 ein, legt Bestand an und danach den Rest.
    async fn pool_mit_bestand(gelesen_bis: Option<&str>) -> SqlitePool {
        use sqlx::migrate::Migrator;
        use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
        use std::borrow::Cow;

        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(SqliteConnectOptions::new().filename(":memory:"))
            .await
            .unwrap();
        let alle = sqlx::migrate!("./migrations");
        let vorher = Migrator {
            migrations: Cow::Owned(alle.iter().filter(|m| m.version < 433).cloned().collect()),
            ..Migrator::DEFAULT
        };
        vorher.run(&pool).await.unwrap();
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Bestand')")
            .execute(&pool)
            .await
            .unwrap();
        for name in ["anna", "bert"] {
            sqlx::query(
                "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
                 VALUES (1, ?, ?, 'h')",
            )
            .bind(name)
            .bind(name)
            .execute(&pool)
            .await
            .unwrap();
        }
        sqlx::query(
            "INSERT INTO instanz_versionsstand (id, laufend, zuletzt_gestartet, gelesen_bis) \
             VALUES (1, '1.0.0-alpha.106', '1.0.0-alpha.100', ?)",
        )
        .bind(gelesen_bis)
        .execute(&pool)
        .await
        .unwrap();
        alle.run(&pool).await.unwrap();
        pool
    }

    #[tokio::test]
    async fn migration_uebernimmt_den_lesestand_der_instanz_fuer_jede_person() {
        let pool = pool_mit_bestand(Some("1.0.0-alpha.90")).await;
        let werte: Vec<String> = sqlx::query_scalar(
            "SELECT wert FROM benutzer_einstellungen \
             WHERE schluessel = 'neuigkeiten_gelesen_bis' ORDER BY benutzer_id",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(werte, vec!["1.0.0-alpha.90", "1.0.0-alpha.90"]);
    }

    #[tokio::test]
    async fn migration_ohne_lesestand_der_instanz_legt_nichts_an() {
        let pool = pool_mit_bestand(None).await;
        let anzahl: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM benutzer_einstellungen \
             WHERE schluessel = 'neuigkeiten_gelesen_bis'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(anzahl, 0);
    }

    #[tokio::test]
    async fn eigener_lesestand_ist_je_person_getrennt() {
        let pool = pool_mit_bestand(Some("1.0.0-alpha.90")).await;
        lesestand_setzen(&pool, 1, "1.0.0-alpha.106").await.unwrap();
        assert_eq!(
            lesestand_laden(&pool, 1).await.unwrap().as_deref(),
            Some("1.0.0-alpha.106")
        );
        assert_eq!(
            lesestand_laden(&pool, 2).await.unwrap().as_deref(),
            Some("1.0.0-alpha.90")
        );
    }
}
