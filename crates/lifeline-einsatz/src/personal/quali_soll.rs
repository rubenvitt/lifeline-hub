//! Teil von `personal::quali_soll` in Fach A (LLH-2700, ADR-0204): nur, was Module hier brauchen.
//! Das Modul selbst liegt in `lifeline-fuehrung` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;

/// Jede Qualifikation der gespeicherten Form gehört zur Organisation (422 sonst). Eine
/// deaktivierte zählt mit: sie bleibt in bestehenden Zuordnungen wirksam (0011).
pub async fn pruefe_org(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    org_id: i64,
    gespeichert: Option<&str>,
) -> Result<(), AppError> {
    let Some(json) = gespeichert else {
        return Ok(());
    };
    let fremd: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM json_each(?1) j \
         LEFT JOIN qualifikation q ON q.id = j.value ->> 'q' AND q.org_id = ?2 \
         WHERE q.id IS NULL",
    )
    .bind(json)
    .bind(org_id)
    .fetch_one(executor)
    .await?;
    if fremd > 0 {
        return Err(AppError::UnprocessableEntity(
            "Qualifikation im Soll gehört nicht zur Organisation".into(),
        ));
    }
    Ok(())
}
