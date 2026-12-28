//! Bestätigungsfenster einer Sitzung (LLH-2174): Ein Passkey darf nur registriert werden, kurz
//! nachdem die Person sich in dieser Sitzung erneut ausgewiesen hat. Der Zeitpunkt steht in
//! `session.bestaetigt_at` (UTC in [`crate::zeit::FORMAT`], NULL = nie bestätigt) und gilt für
//! genau diese Sitzung, nie für die anderen derselben Person.

use crate::error::AppError;
use crate::zeit;
use chrono::{Duration, Utc};
use sqlx::SqlitePool;

/// So lange gilt eine Bestätigung.
pub const FENSTER: Duration = Duration::minutes(10);

/// Ende des Fensters (`bestaetigt_at + FENSTER`, UTC), `None` wenn die Sitzung nie bestätigt
/// wurde, das Fenster abgelaufen ist oder es die Sitzung nicht gibt.
pub async fn bestaetigt_bis(pool: &SqlitePool, kennung: &str) -> Result<Option<String>, AppError> {
    let at: Option<Option<String>> =
        sqlx::query_scalar("SELECT bestaetigt_at FROM session WHERE kennung = ?")
            .bind(kennung)
            .fetch_optional(pool)
            .await?;
    let Some(bis) = at
        .flatten()
        .and_then(|s| zeit::parse_utc(&s))
        .map(|t| t + FENSTER)
    else {
        return Ok(None);
    };
    Ok((bis > Utc::now()).then(|| zeit::formatiere_utc(bis)))
}

/// Ob die Sitzung gerade bestätigt ist.
pub async fn ist_bestaetigt(pool: &SqlitePool, kennung: &str) -> Result<bool, AppError> {
    Ok(bestaetigt_bis(pool, kennung).await?.is_some())
}

/// Bestätigt die eine Sitzung ab jetzt; andere Sitzungen bleiben unberührt.
pub async fn bestaetigen(pool: &SqlitePool, kennung: &str) -> Result<(), AppError> {
    sqlx::query("UPDATE session SET bestaetigt_at = ? WHERE kennung = ?")
        .bind(zeit::jetzt())
        .bind(kennung)
        .execute(pool)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::provider::Anmeldeweg;
    use crate::auth::session;

    async fn benutzer(pool: &SqlitePool) -> i64 {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, aktiv) \
             VALUES (1, 'Max', 'max', 'hash', 1)",
        )
        .execute(pool)
        .await
        .unwrap();
        sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'max'")
            .fetch_one(pool)
            .await
            .unwrap()
    }

    async fn kennung_zu(pool: &SqlitePool, token: &str) -> String {
        sqlx::query_scalar("SELECT kennung FROM session WHERE token_hash = ?")
            .bind(session::hash_token(token))
            .fetch_one(pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn passwort_sitzung_ist_bestaetigt() {
        let pool = crate::db::test_pool().await;
        let b = benutzer(&pool).await;
        let token = session::anlegen(&pool, b, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        let kennung = kennung_zu(&pool, &token).await;
        assert!(ist_bestaetigt(&pool, &kennung).await.unwrap());
        assert!(bestaetigt_bis(&pool, &kennung).await.unwrap().is_some());

        let oidc = session::anlegen(&pool, b, None, Anmeldeweg::Oidc)
            .await
            .unwrap();
        let kennung = kennung_zu(&pool, &oidc).await;
        assert!(!ist_bestaetigt(&pool, &kennung).await.unwrap());
    }

    #[tokio::test]
    async fn abgelaufenes_fenster_ist_nicht_bestaetigt() {
        let pool = crate::db::test_pool().await;
        let b = benutzer(&pool).await;
        let token = session::anlegen(&pool, b, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        let kennung = kennung_zu(&pool, &token).await;
        sqlx::query("UPDATE session SET bestaetigt_at = datetime('now', '-11 minutes')")
            .execute(&pool)
            .await
            .unwrap();
        assert!(!ist_bestaetigt(&pool, &kennung).await.unwrap());
        assert_eq!(bestaetigt_bis(&pool, &kennung).await.unwrap(), None);
        assert!(!ist_bestaetigt(&pool, "unbekannt").await.unwrap());
    }

    #[tokio::test]
    async fn bestaetigen_setzt_nur_die_eine_sitzung() {
        let pool = crate::db::test_pool().await;
        let b = benutzer(&pool).await;
        let a = session::anlegen(&pool, b, None, Anmeldeweg::Oidc)
            .await
            .unwrap();
        let c = session::anlegen(&pool, b, None, Anmeldeweg::Oidc)
            .await
            .unwrap();
        let (ka, kc) = (kennung_zu(&pool, &a).await, kennung_zu(&pool, &c).await);
        bestaetigen(&pool, &ka).await.unwrap();
        assert!(ist_bestaetigt(&pool, &ka).await.unwrap());
        assert!(!ist_bestaetigt(&pool, &kc).await.unwrap());
    }
}
