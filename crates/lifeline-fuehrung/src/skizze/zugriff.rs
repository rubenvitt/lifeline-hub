//! Zugriff auf Skizzen (LLH-2583, ADR-0182): jedes angemeldete Konto, keine Gerätesitzung (403).
//! Lesen: eigene Skizzen und geteilte der eigenen Organisation; jede andere ist 404, damit
//! niemand erfährt, welche Kennungen es gibt. Ändern nur der Ersteller (403 an einer fremden,
//! geteilten Skizze).

use axum::extract::{FromRef, FromRequestParts, Path};
use axum::http::request::Parts;
use sqlx::SqlitePool;
use std::collections::HashMap;

use crate::auth::session::CurrentUser;
use crate::auth::Benutzer;
use crate::error::AppError;
use crate::geraet::GeraetKontext;

/// Was jeder Zugriff über eine Skizze wissen muss.
#[derive(Debug, Clone, PartialEq, Eq, sqlx::FromRow)]
pub struct SkizzeKopf {
    pub id: i64,
    pub org_id: i64,
    pub name: String,
    pub geteilt: bool,
    pub erstellt_von: i64,
}

impl SkizzeKopf {
    /// Ob `benutzer` sie angelegt hat.
    pub fn ist_eigen(&self, benutzer: &Benutzer) -> bool {
        self.erstellt_von == benutzer.id
    }

    /// Ändern (Name, Teilen, Zonen, Zeichen) nur der Ersteller; sonst 403.
    pub fn fordere_eigen(&self, benutzer: &Benutzer) -> Result<(), AppError> {
        if self.ist_eigen(benutzer) {
            Ok(())
        } else {
            Err(AppError::Forbidden)
        }
    }

    /// Löschen: der Ersteller, an einer geteilten Skizze auch der Admin.
    pub fn darf_loeschen(&self, benutzer: &Benutzer) -> bool {
        self.ist_eigen(benutzer) || (self.geteilt && benutzer.ist_admin())
    }
}

/// Die Skizze, wenn `benutzer` sie lesen darf: eigene oder geteilte der eigenen Organisation;
/// sonst 404.
pub async fn lesbar(
    pool: &SqlitePool,
    benutzer: &Benutzer,
    skizze_id: i64,
) -> Result<SkizzeKopf, AppError> {
    sqlx::query_as::<_, SkizzeKopf>(
        "SELECT id, org_id, name, geteilt, erstellt_von FROM skizze \
         WHERE id = ? AND org_id = ? AND (erstellt_von = ? OR geteilt = 1)",
    )
    .bind(skizze_id)
    .bind(benutzer.org_id)
    .bind(benutzer.id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)
}

/// Ein angemeldetes Konto ohne Gerätesitzung (Liste, Anlegen).
pub struct SkizzenKonto(pub Benutzer);

impl<S> FromRequestParts<S> for SkizzenKonto
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        let CurrentUser(benutzer) = CurrentUser::from_request_parts(parts, state).await?;
        if parts.extensions.get::<GeraetKontext>().is_some() {
            return Err(AppError::Forbidden);
        }
        Ok(SkizzenKonto(benutzer))
    }
}

/// Extractor für jede Route unter `/api/sketches/{id}`: das Konto und eine Skizze, die es lesen
/// darf (404 sonst). Schreibwege rufen dazu [`SkizzeKopf::fordere_eigen`].
pub struct SkizzenZugriff {
    pub benutzer: Benutzer,
    pub skizze: SkizzeKopf,
}

impl<S> FromRequestParts<S> for SkizzenZugriff
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, AppError> {
        let SkizzenKonto(benutzer) = SkizzenKonto::from_request_parts(parts, state).await?;
        let Path(params) = Path::<HashMap<String, String>>::from_request_parts(parts, state)
            .await
            .map_err(|_| AppError::NotFound)?;
        let skizze_id: i64 = params
            .get("id")
            .and_then(|s| s.parse().ok())
            .ok_or(AppError::NotFound)?;
        let skizze = lesbar(&SqlitePool::from_ref(state), &benutzer, skizze_id).await?;
        Ok(SkizzenZugriff { benutzer, skizze })
    }
}
