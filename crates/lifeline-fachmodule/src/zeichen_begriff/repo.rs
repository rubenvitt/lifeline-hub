use super::{ZeichenBegriff, BEGRIFFE_JE_ORG_MAX};
use crate::error::AppError;
use sqlx::SqlitePool;

/// Geprüfte Felder eines Begriffs; `suchwoerter` ist schon getrimmt, entdoppelt und gedeckelt.
#[derive(Debug)]
pub struct BegriffDaten<'a> {
    pub kuerzel: &'a str,
    pub name: &'a str,
    pub suchwoerter: &'a [String],
    pub beschreibung: Option<&'a str>,
    pub zeichen_spec: &'a str,
}

type Zeile = (i64, String, String, String, Option<String>, String);

const SPALTEN: &str = "id, kuerzel, name, suchwoerter, beschreibung, zeichen_spec";

fn aus_zeile(
    (id, kuerzel, name, suchwoerter, beschreibung, zeichen_spec): Zeile,
) -> ZeichenBegriff {
    ZeichenBegriff {
        id,
        kuerzel,
        name,
        // Die Spalte schreibt nur dieses Modul (und die Übernahme vom Hub, die denselben Text
        // liefert); ein unlesbarer Wert zeigt sich als Begriff ohne Suchwörter, nicht als Fehler.
        suchwoerter: serde_json::from_str(&suchwoerter).unwrap_or_default(),
        beschreibung,
        zeichen_spec,
    }
}

fn kuerzel_konflikt<T>(e: sqlx::Error) -> Result<T, AppError> {
    if let sqlx::Error::Database(db) = &e {
        if db.is_unique_violation() {
            return Err(AppError::Conflict(
                "Ein Begriff mit diesem Kürzel existiert bereits".into(),
            ));
        }
    }
    Err(e.into())
}

/// Ein Begriff der Org; `NotFound` bei fremder oder unbekannter id.
pub async fn laden(pool: &SqlitePool, org_id: i64, id: i64) -> Result<ZeichenBegriff, AppError> {
    sqlx::query_as::<_, Zeile>(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM zeichen_begriff WHERE id = ? AND org_id = ?"
    )))
    .bind(id)
    .bind(org_id)
    .fetch_optional(pool)
    .await?
    .map(aus_zeile)
    .ok_or(AppError::NotFound)
}

/// Alle Begriffe der Org, nach Kürzel.
pub async fn liste(pool: &SqlitePool, org_id: i64) -> Result<Vec<ZeichenBegriff>, AppError> {
    let zeilen = sqlx::query_as::<_, Zeile>(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM zeichen_begriff WHERE org_id = ? ORDER BY kuerzel, id"
    )))
    .bind(org_id)
    .fetch_all(pool)
    .await?;
    Ok(zeilen.into_iter().map(aus_zeile).collect())
}

fn suchwoerter_json(suchwoerter: &[String]) -> String {
    serde_json::to_string(suchwoerter).unwrap_or_else(|_| "[]".into())
}

/// Legt einen Begriff an: 409 bei gleichem Kürzel, 422 über [`BEGRIFFE_JE_ORG_MAX`].
pub async fn anlegen(
    pool: &SqlitePool,
    org_id: i64,
    daten: BegriffDaten<'_>,
) -> Result<ZeichenBegriff, AppError> {
    let id = anlegen_tx(pool, org_id, &daten).await?;
    laden(pool, org_id, id).await
}

/// Wie [`anlegen`], auf einer Verbindung oder Transaktion (Demo-Import); liefert die id. Zählen
/// und Schreiben in einer Anweisung, damit zwei gleichzeitige Anlagen die Grenze nicht überholen.
pub async fn anlegen_tx<'e, E>(
    executor: E,
    org_id: i64,
    daten: &BegriffDaten<'_>,
) -> Result<i64, AppError>
where
    E: sqlx::SqliteExecutor<'e>,
{
    let ergebnis = sqlx::query_scalar::<_, i64>(
        "INSERT INTO zeichen_begriff \
            (org_id, kuerzel, name, suchwoerter, beschreibung, zeichen_spec) \
         SELECT ?1, ?2, ?3, ?4, ?5, ?6 \
         WHERE (SELECT COUNT(*) FROM zeichen_begriff WHERE org_id = ?1) < ?7 \
         RETURNING id",
    )
    .bind(org_id)
    .bind(daten.kuerzel)
    .bind(daten.name)
    .bind(suchwoerter_json(daten.suchwoerter))
    .bind(daten.beschreibung)
    .bind(daten.zeichen_spec)
    .bind(BEGRIFFE_JE_ORG_MAX)
    .fetch_optional(executor)
    .await;
    match ergebnis {
        Ok(Some(id)) => Ok(id),
        Ok(None) => Err(AppError::UnprocessableEntity(format!(
            "Höchstens {BEGRIFFE_JE_ORG_MAX} Begriffe je Organisation"
        ))),
        Err(e) => kuerzel_konflikt(e),
    }
}

/// Ersetzt alle Felder eines Begriffs: 404 bei fremder oder unbekannter id, 409 bei gleichem
/// Kürzel, 409 „Wird am Hub gepflegt.“ an einem Begriff vom Hub (Schutz-Trigger).
pub async fn ersetzen(
    pool: &SqlitePool,
    org_id: i64,
    id: i64,
    daten: BegriffDaten<'_>,
) -> Result<ZeichenBegriff, AppError> {
    let ergebnis = sqlx::query(
        "UPDATE zeichen_begriff SET kuerzel = ?1, name = ?2, suchwoerter = ?3, \
            beschreibung = ?4, zeichen_spec = ?5, geaendert_at = datetime('now') \
         WHERE id = ?6 AND org_id = ?7",
    )
    .bind(daten.kuerzel)
    .bind(daten.name)
    .bind(suchwoerter_json(daten.suchwoerter))
    .bind(daten.beschreibung)
    .bind(daten.zeichen_spec)
    .bind(id)
    .bind(org_id)
    .execute(pool)
    .await;
    let resultat = match ergebnis {
        Ok(r) => r,
        Err(e) => return kuerzel_konflikt(e),
    };
    if resultat.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    laden(pool, org_id, id).await
}

/// Löscht einen Begriff; 404 bei fremder oder unbekannter id.
pub async fn loeschen(pool: &SqlitePool, org_id: i64, id: i64) -> Result<(), AppError> {
    let resultat = sqlx::query("DELETE FROM zeichen_begriff WHERE id = ? AND org_id = ?")
        .bind(id)
        .bind(org_id)
        .execute(pool)
        .await?;
    if resultat.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}
