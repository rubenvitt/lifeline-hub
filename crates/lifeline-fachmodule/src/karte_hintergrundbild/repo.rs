//! `karte_hintergrundbild::repo` über Fach A (LLH-2699, ADR-0204): ergänzt den Abruf am Spiegel.

pub use lifeline_einsatz::karte_hintergrundbild::repo::*;

use crate::error::AppError;
use sqlx::SqlitePool;

/// Bytes eines Hintergrundbilds für den Download: `(name, mime, daten)`; `name` speist
/// `Content-Disposition`. `NotFound`, wenn das Bild nicht (zu diesem Einsatz) existiert oder zur
/// Entfernung vorgesehen ist.
pub async fn laden_bytes(
    pool: &SqlitePool,
    einsatz_id: i64,
    id: i64,
) -> Result<(String, String, Vec<u8>), AppError> {
    // Am Spiegel kommt der Inhalt auf Abruf (LLH-1492, D8).
    crate::instanz::spiegel::anhang::pruefe_vorhanden(
        pool,
        "karte_hintergrundbild_daten",
        &id.to_string(),
    )
    .await?;
    laden_bytes_ohne_abruf(pool, einsatz_id, id).await
}
