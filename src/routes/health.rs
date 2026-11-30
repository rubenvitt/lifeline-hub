use crate::app::AppState;
use crate::log_drossel::Sammelzeile;
use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use serde_json::{json, Value};
use sqlx::SqlitePool;

/// Eine Zeile je Minute für gescheiterte DB-Prüfungen: `/api/health` braucht keine Anmeldung, bei
/// gestörter Datenbank schriebe sonst jeder Abruf eine Zeile (`log_drossel`, LLH-2192).
static DB_GESTOERT: Sammelzeile = Sammelzeile::neu();

/// Health-Check: prüft DB-Konnektivität und liefert Status + Version.
/// Liefert 200 bei gesunder DB, 503 wenn die DB nicht erreichbar ist.
pub async fn health(State(state): State<AppState>) -> impl IntoResponse {
    let db_ok = db_pruefen(&state.pool, &DB_GESTOERT).await;

    let status_code = if db_ok {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    let body: Json<Value> = Json(json!({
        "status": if db_ok { "ok" } else { "degraded" },
        "version": env!("CARGO_PKG_VERSION"),
        "db": db_ok,
    }));

    (status_code, body)
}

/// `true`, wenn die Datenbank antwortet; ein Fehler geht gedrosselt ins Log.
async fn db_pruefen(pool: &SqlitePool, drossel: &Sammelzeile) -> bool {
    match sqlx::query_scalar::<_, i64>("SELECT 1")
        .fetch_one(pool)
        .await
    {
        Ok(v) => v == 1,
        Err(err) => {
            if let Some(faellig) = drossel.zaehlen() {
                tracing::warn!(
                    fehler = ?err.to_string(),
                    anzahl = faellig.anzahl,
                    seit_s = faellig.seit_s,
                    "Health-Check: DB-Abfrage fehlgeschlagen (Sammelzeile, höchstens eine je Minute)"
                );
            }
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Bei gestörter Datenbank schreibt jeder Abruf von `/api/health` (ohne Anmeldung) eine Zeile;
    /// 50 Abrufe ergeben eine (LLH-2192). Mutationsprobe: ohne Drossel 50 Zeilen.
    #[tokio::test]
    async fn gestoerte_datenbank_ergibt_eine_sammelzeile() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let pool = crate::db::test_pool().await;
        pool.close().await;
        let drossel = Sammelzeile::neu();
        for _ in 0..50 {
            assert!(!db_pruefen(&pool, &drossel).await);
        }
        let log = puffer.text();
        let zeilen = log
            .lines()
            .filter(|z| z.contains("Health-Check: DB-Abfrage fehlgeschlagen"))
            .count();
        assert_eq!(zeilen, 1, "{log}");
    }

    #[tokio::test]
    async fn gesunde_datenbank_ist_ok() {
        let pool = crate::db::test_pool().await;
        assert!(db_pruefen(&pool, &Sammelzeile::neu()).await);
    }
}
