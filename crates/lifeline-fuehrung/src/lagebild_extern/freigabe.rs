//! Die Freigabestufe, mit der diese Instanz einen Einsatz hält (LLH-2698): für den Lagebild-Link
//! und die Lage der öffentlichen API.

use crate::error::AppError;
use crate::instanz::spiegel::Freigabestufe;

/// Die Freigabestufe, mit der diese Instanz den Einsatz hält. Sie gilt nur am Spiegel; geführt
/// liegt hier alles (design.md D5). `None`: eine Stufe, die diese Fassung nicht kennt.
pub async fn load_freigabestufe(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
) -> Result<Option<Freigabestufe>, AppError> {
    let stufe_spiegel: Option<String> =
        sqlx::query_scalar("SELECT freigabestufe FROM einsatz_spiegel WHERE einsatz_id = ?")
            .bind(einsatz_id)
            .fetch_optional(pool)
            .await?;
    Ok(match &stufe_spiegel {
        Some(s) => Freigabestufe::parse(s),
        None => Some(Freigabestufe::Alles),
    })
}
