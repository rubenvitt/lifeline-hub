//! Testhilfen von Fach B (LLH-2700, ADR-0204), die sonst aus den Fachmodulen darüber kämen.

use sqlx::SqlitePool;

/// Markiert eine Stammdatenzeile als Demo, wie der Import der Übungslagen es täte (LFH-733):
/// legt bei Bedarf einen aktiven Kopf für `org_id` an und trägt die Marke ein. Der Import selbst
/// liegt in den Fachmodulen darüber; `tabelle` ist ein Wert aus dem CHECK von `demo_herkunft`.
pub(crate) async fn demo_markieren(pool: &SqlitePool, org_id: i64, tabelle: &str, id: i64) {
    let kopf: Option<i64> =
        sqlx::query_scalar("SELECT id FROM demo_import WHERE org_id = ? AND entfernt_at IS NULL")
            .bind(org_id)
            .fetch_optional(pool)
            .await
            .unwrap();
    let kopf = match kopf {
        Some(k) => k,
        None => sqlx::query_scalar(
            "INSERT INTO demo_import (org_id, einsatz_id, bericht) VALUES (?, 0, '{}') \
             RETURNING id",
        )
        .bind(org_id)
        .fetch_one(pool)
        .await
        .unwrap(),
    };
    sqlx::query("INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) VALUES (?, ?, ?)")
        .bind(kopf)
        .bind(tabelle)
        .bind(id)
        .execute(pool)
        .await
        .unwrap();
}
