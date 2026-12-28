//! Betreiberrolle (LLH-2222, ADR-0135): wer die instanzweiten Funktionen verwalten darf
//! (Sicherung, Datenträger, Anmeldewege, Karten-Registry).
//!
//! Die Rolle lebt nicht in der Datenbank, sondern in der Startoption `--betreiber`
//! (`LIFELINE_BETREIBER`): Betreiber ist, wen der Betreiber des Servers nennt, nicht wen die
//! Benutzerverwaltung einer Org dazu macht. Ohne Angabe ist an einer Instanz mit genau einer Org
//! jeder aktive System-Admin Betreiber (wie vor LLH-2222); trägt sie mehrere Orgs, ist es niemand.

use crate::auth::Benutzer;
use crate::error::AppError;
use sqlx::SqliteConnection;
use std::sync::Arc;

/// Die aus `--betreiber` genannten Benutzernamen, getrimmt und klein geschrieben (Vergleich wie
/// `idx_benutzer_benutzername_nocase`). Leer = keine Angabe.
#[derive(Debug, Clone, Default)]
pub struct Betreiber(Arc<[String]>);

impl Betreiber {
    /// Baut die Liste aus der Startoption. Ein leerer oder ungültiger Name bricht den Start ab:
    /// eine Liste, die still kürzer ist als gemeint, sperrte den Betreiber aus.
    pub fn aus_namen<S: AsRef<str>>(namen: &[S]) -> Result<Self, AppError> {
        let mut liste = Vec::with_capacity(namen.len());
        for roh in namen {
            let name = crate::auth::benutzername::normalisiere(roh.as_ref())?;
            if name.is_empty() {
                return Err(AppError::Validation(
                    "--betreiber enthält einen leeren Benutzernamen".into(),
                ));
            }
            liste.push(vergleichsform(name));
        }
        Ok(Self(liste.into()))
    }

    /// Ob `--betreiber` gesetzt ist.
    pub fn ist_festgelegt(&self) -> bool {
        !self.0.is_empty()
    }

    /// Die genannten Namen in Vergleichsform (für die Prüfung beim Start).
    pub fn namen(&self) -> &[String] {
        &self.0
    }

    /// Ob `benutzer` Betreiber ist. Eine Quelle für [`crate::auth::session::BetreiberUser`],
    /// `GET /api/auth/me` und die Maskierung der Karten-URLs.
    pub async fn ist_betreiber(
        &self,
        conn: &mut SqliteConnection,
        benutzer: &Benutzer,
    ) -> Result<bool, AppError> {
        if !(benutzer.aktiv && benutzer.ist_admin()) {
            return Ok(false);
        }
        if self.ist_festgelegt() {
            return Ok(self.nennt(&benutzer.benutzername));
        }
        Ok(!mehrere_orgs(conn).await?)
    }

    fn nennt(&self, benutzername: &str) -> bool {
        let gesucht = vergleichsform(benutzername.trim());
        self.0.contains(&gesucht)
    }
}

/// Ob die Instanz mehr als eine Org trägt (dieselbe Abfrage wie `routes::backup`, ADR-0116).
pub async fn mehrere_orgs(conn: &mut SqliteConnection) -> Result<bool, AppError> {
    Ok(
        sqlx::query_scalar::<_, bool>("SELECT COUNT(*) > 1 FROM organisation")
            .fetch_one(conn)
            .await?,
    )
}

/// SQLite `NOCASE` faltet nur ASCII; dieselbe Faltung hier, damit „Ärzte“ und „ärzte“ wie in der
/// Datenbank verschiedene Namen bleiben.
fn vergleichsform(name: &str) -> String {
    name.to_ascii_lowercase()
}

/// Meldet beim Start, was `--betreiber` bewirkt: unbekannte oder nicht berechtigte Namen als
/// Warnung, eine Mehr-Org-Instanz ohne Betreiber als Hinweis. Ändert nichts.
pub async fn melde_beim_start(pool: &sqlx::SqlitePool, betreiber: &Betreiber) {
    let Ok(mut conn) = pool.acquire().await else {
        return;
    };
    if !betreiber.ist_festgelegt() {
        if mehrere_orgs(&mut conn).await.unwrap_or(false) {
            tracing::info!(
                "Diese Instanz trägt mehrere Organisationen und kein --betreiber ist gesetzt: \
                 Sicherung, Datenträger, Anmeldewege und Karten-Registry sind gesperrt"
            );
        }
        return;
    }
    for name in betreiber.namen() {
        let konto: Option<(String, bool)> = sqlx::query_as(
            "SELECT system_rolle, aktiv FROM benutzer WHERE benutzername = ? COLLATE NOCASE",
        )
        .bind(name)
        .fetch_optional(&mut *conn)
        .await
        .unwrap_or(None);
        match konto {
            None => tracing::warn!(betreiber = %name, "--betreiber nennt ein unbekanntes Konto"),
            Some((rolle, aktiv)) if rolle != crate::auth::ROLLE_ADMIN || !aktiv => {
                tracing::warn!(
                    betreiber = %name,
                    "--betreiber nennt ein Konto ohne aktive System-Rolle Admin; es ist kein Betreiber"
                )
            }
            Some(_) => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::{OrgRolle, SystemRolle};

    fn konto(name: &str, rolle: SystemRolle, aktiv: bool) -> Benutzer {
        Benutzer {
            id: 1,
            org_id: 1,
            anzeigename: name.into(),
            benutzername: name.into(),
            passwort_hash: String::new(),
            system_rolle: rolle,
            org_rolle: OrgRolle::Keine,
            aktiv,
            erstellt_at: String::new(),
            neue_oberflaeche: false,
            konto_kennung: None,
        }
    }

    async fn pool_mit_orgs(anzahl: i64) -> sqlx::SqlitePool {
        let pool = crate::db::test_pool().await;
        for id in 1..=anzahl {
            sqlx::query("INSERT INTO organisation (id, name) VALUES (?, ?)")
                .bind(id)
                .bind(format!("Org {id}"))
                .execute(&pool)
                .await
                .unwrap();
        }
        pool
    }

    #[tokio::test]
    async fn ohne_angabe_ist_bei_einer_org_jeder_admin_betreiber() {
        let pool = pool_mit_orgs(1).await;
        let mut conn = pool.acquire().await.unwrap();
        let b = Betreiber::default();
        assert!(b
            .ist_betreiber(&mut conn, &konto("admin", SystemRolle::Admin, true))
            .await
            .unwrap());
        assert!(!b
            .ist_betreiber(&mut conn, &konto("fk", SystemRolle::Keiner, true))
            .await
            .unwrap());
        assert!(
            !b.ist_betreiber(&mut conn, &konto("alt", SystemRolle::Admin, false))
                .await
                .unwrap(),
            "ein deaktiviertes Konto ist nie Betreiber"
        );
    }

    #[tokio::test]
    async fn ohne_angabe_ist_bei_mehreren_orgs_niemand_betreiber() {
        let pool = pool_mit_orgs(2).await;
        let mut conn = pool.acquire().await.unwrap();
        assert!(!Betreiber::default()
            .ist_betreiber(&mut conn, &konto("admin", SystemRolle::Admin, true))
            .await
            .unwrap());
    }

    #[tokio::test]
    async fn mit_angabe_zaehlen_nur_genannte_admins() {
        for orgs in [1, 2] {
            let pool = pool_mit_orgs(orgs).await;
            let mut conn = pool.acquire().await.unwrap();
            let b = Betreiber::aus_namen(&[" Technik "]).unwrap();
            assert!(b
                .ist_betreiber(&mut conn, &konto("technik", SystemRolle::Admin, true))
                .await
                .unwrap());
            assert!(!b
                .ist_betreiber(&mut conn, &konto("admin", SystemRolle::Admin, true))
                .await
                .unwrap());
            assert!(
                !b.ist_betreiber(&mut conn, &konto("technik", SystemRolle::Keiner, true))
                    .await
                    .unwrap(),
                "genannt, aber kein System-Admin"
            );
        }
    }

    #[test]
    fn leerer_name_bricht_ab() {
        assert!(Betreiber::aus_namen(&["technik", "  "]).is_err());
        assert!(Betreiber::aus_namen::<&str>(&[])
            .unwrap()
            .namen()
            .is_empty());
    }
}
