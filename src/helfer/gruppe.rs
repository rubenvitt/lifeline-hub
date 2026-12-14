//! Gruppen von Helfergeräten (LLH-2566): die Leitung ordnet Geräte Gruppen zu und alarmiert
//! später eine Gruppe. Eine Gruppe gehört einer Organisation; ein Gerät kann in mehreren sein.

use crate::error::AppError;
use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

/// Höchstlänge des Gruppennamens in Zeichen.
pub const NAME_MAX: usize = 100;
/// Höchstzahl der Gruppen, die ein Gerät trägt (gezählt vor dem Entdoppeln).
pub const GRUPPEN_JE_GERAET_MAX: usize = 100;

/// Eine Gruppe mit der Zahl ihrer Geräte.
#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct HelferGruppe {
    pub id: i64,
    pub name: String,
    pub device_count: i64,
}

/// Alle Gruppen der Organisation nach Name.
pub async fn liste(pool: &SqlitePool, org_id: i64) -> Result<Vec<HelferGruppe>, AppError> {
    Ok(sqlx::query_as(
        "SELECT g.id, g.name, COUNT(gg.geraet_id) AS device_count FROM helfer_gruppe g \
         LEFT JOIN helfer_geraet_gruppe gg ON gg.gruppe_id = g.id \
         WHERE g.org_id = ? GROUP BY g.id ORDER BY g.name COLLATE NOCASE, g.id",
    )
    .bind(org_id)
    .fetch_all(pool)
    .await?)
}

fn name_doppelt<T>(e: sqlx::Error) -> Result<T, AppError> {
    if let sqlx::Error::Database(db) = &e {
        if db.is_unique_violation() {
            return Err(AppError::Conflict(
                "Eine Gruppe mit diesem Namen gibt es schon".into(),
            ));
        }
    }
    Err(e.into())
}

/// Legt eine Gruppe an (der Name ist schon geprüft); 409 bei doppeltem Namen.
pub async fn anlegen(
    conn: &mut SqliteConnection,
    org_id: i64,
    name: &str,
) -> Result<i64, AppError> {
    match sqlx::query_scalar("INSERT INTO helfer_gruppe (org_id, name) VALUES (?, ?) RETURNING id")
        .bind(org_id)
        .bind(name)
        .fetch_one(&mut *conn)
        .await
    {
        Ok(id) => Ok(id),
        Err(e) => name_doppelt(e),
    }
}

/// Benennt eine Gruppe der Organisation um und liefert den Namen davor (Admin-Spur, LLH-2573);
/// 404 fremd oder unbekannt, 409 bei doppeltem Namen.
pub async fn umbenennen(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
    name: &str,
) -> Result<String, AppError> {
    let vorher: String =
        sqlx::query_scalar("SELECT name FROM helfer_gruppe WHERE id = ? AND org_id = ?")
            .bind(id)
            .bind(org_id)
            .fetch_optional(&mut *conn)
            .await?
            .ok_or(AppError::NotFound)?;
    if let Err(e) = sqlx::query("UPDATE helfer_gruppe SET name = ? WHERE id = ? AND org_id = ?")
        .bind(name)
        .bind(id)
        .bind(org_id)
        .execute(&mut *conn)
        .await
    {
        return name_doppelt(e);
    }
    Ok(vorher)
}

/// Löscht eine Gruppe der Organisation samt Zuordnungen und liefert ihren Namen (Admin-Spur);
/// 404 fremd oder unbekannt.
pub async fn loeschen(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
) -> Result<String, AppError> {
    sqlx::query_scalar("DELETE FROM helfer_gruppe WHERE id = ? AND org_id = ? RETURNING name")
        .bind(id)
        .bind(org_id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(AppError::NotFound)
}

/// Ersetzt die Gruppen eines Geräts. 404 für ein fremdes Gerät oder eine Gruppe, die nicht zur
/// Organisation gehört (dann ändert sich nichts); 400 über [`GRUPPEN_JE_GERAET_MAX`].
pub async fn set_geraet_gruppen(
    conn: &mut SqliteConnection,
    org_id: i64,
    geraet_id: i64,
    gruppen: &[i64],
) -> Result<(), AppError> {
    if gruppen.len() > GRUPPEN_JE_GERAET_MAX {
        return Err(AppError::Validation(format!(
            "Ein Gerät kann höchstens in {GRUPPEN_JE_GERAET_MAX} Gruppen sein"
        )));
    }
    let mut ids = gruppen.to_vec();
    ids.sort_unstable();
    ids.dedup();
    let json = serde_json::to_string(&ids).expect("ID-Liste ist serialisierbar");

    let geraet: Option<i64> =
        sqlx::query_scalar("SELECT id FROM helfer_geraet WHERE id = ? AND org_id = ?")
            .bind(geraet_id)
            .bind(org_id)
            .fetch_optional(&mut *conn)
            .await?;
    let eigene: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM helfer_gruppe WHERE org_id = ? AND id IN (SELECT value FROM json_each(?))",
    )
    .bind(org_id)
    .bind(&json)
    .fetch_one(&mut *conn)
    .await?;
    if geraet.is_none() || eigene != ids.len() as i64 {
        return Err(AppError::NotFound);
    }
    sqlx::query(
        "DELETE FROM helfer_geraet_gruppe WHERE geraet_id = ?1 \
         AND gruppe_id NOT IN (SELECT value FROM json_each(?2))",
    )
    .bind(geraet_id)
    .bind(&json)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "INSERT OR IGNORE INTO helfer_geraet_gruppe (geraet_id, gruppe_id) \
         SELECT ?1, value FROM json_each(?2)",
    )
    .bind(geraet_id)
    .bind(&json)
    .execute(&mut *conn)
    .await?;
    Ok(())
}
