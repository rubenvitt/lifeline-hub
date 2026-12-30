//! Teil von `einheit::typ_repo` in Fach A (LLH-2700, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;

/// Ob ein Typ zur Org gehört. Ohne `aktiv`-Filter: ein deaktivierter Typ bleibt für bestehende
/// Einheiten gültig, damit deren PATCH nicht scheitert; neue Typen wählt das Frontend aus
/// `GET /api/unit-types` (nur aktive). Executor-generisch für `einheit::repo::anlegen_tx`.
pub async fn ist_in_org(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    org_id: i64,
    typ_id: i64,
) -> Result<bool, AppError> {
    let treffer: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM einheit_typ WHERE id = ? AND org_id = ?")
            .bind(typ_id)
            .bind(org_id)
            .fetch_optional(executor)
            .await?;
    Ok(treffer.is_some())
}
