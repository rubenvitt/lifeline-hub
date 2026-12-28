//! Drehbücher des Trainingsmodus (LLH-2716), Stammdaten-Routen `/api/exercise-scripts`. Lesen und
//! Schreiben: System-Admin und Führungskraft der Org (`darf_admin_bereich`), nicht jedes Mitglied,
//! damit Übende das Drehbuch nicht vorher lesen. Body von Anlegen und Ersetzen ist das Drehbuch im
//! Dateiformat (`uebung::drehbuch::format`); Einlesen einer Datei ist dasselbe Anlegen. Live über
//! `stammdaten` (Präfix in `STAMMDATEN_PFADE`).

use axum::extract::State;
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::IntoResponse;
use axum::Json;
use serde_json::Value;

use crate::app::AppState;
use crate::auth::session::CurrentUser;
use crate::auth::Benutzer;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::uebung::drehbuch::{format, repo, DrehbuchKopf, GespeichertesDrehbuch};

fn darf(benutzer: &Benutzer) -> Result<(), AppError> {
    if benutzer.darf_admin_bereich() {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

/// GET /api/exercise-scripts — Übersicht der Drehbücher der eigenen Org, nach Titel.
pub async fn liste(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<Vec<DrehbuchKopf>>, AppError> {
    darf(&benutzer)?;
    Ok(Json(repo::liste(&state.pool, benutzer.org_id).await?))
}

/// GET /api/exercise-scripts/{id} — ein Drehbuch ganz, für den Editor.
pub async fn laden(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<Json<GespeichertesDrehbuch>, AppError> {
    darf(&benutzer)?;
    Ok(Json(repo::laden(&state.pool, benutzer.org_id, id).await?))
}

/// Dateiname zum Auslesen: der Titel in ASCII-Kleinbuchstaben, Umlaute aufgelöst.
fn dateiname(titel: &str) -> String {
    let mut s = String::new();
    for c in titel.chars().flat_map(char::to_lowercase) {
        match c {
            'ä' => s.push_str("ae"),
            'ö' => s.push_str("oe"),
            'ü' => s.push_str("ue"),
            'ß' => s.push_str("ss"),
            c if c.is_ascii_alphanumeric() => s.push(c),
            _ if !s.ends_with('-') && !s.is_empty() => s.push('-'),
            _ => {}
        }
    }
    let s = s.trim_end_matches('-');
    let s: String = s.chars().take(60).collect();
    if s.is_empty() {
        "drehbuch.json".into()
    } else {
        format!("drehbuch-{s}.json")
    }
}

/// GET /api/exercise-scripts/{id}/file — das Drehbuch als Datei zum Auslesen (kanonisch).
pub async fn datei(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<impl IntoResponse, AppError> {
    darf(&benutzer)?;
    let d = repo::laden(&state.pool, benutzer.org_id, id).await?;
    let disposition = HeaderValue::from_str(&format!(
        "attachment; filename=\"{}\"",
        dateiname(&d.script.title)
    ))
    .map_err(|e| AppError::Internal(format!("Drehbuch: Dateiname: {e}")))?;
    Ok((
        [
            (
                header::CONTENT_TYPE,
                HeaderValue::from_static("application/json; charset=utf-8"),
            ),
            (header::CONTENT_DISPOSITION, disposition),
            (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
        ],
        d.script.datei(),
    ))
}

/// POST /api/exercise-scripts — legt ein Drehbuch an; Einlesen einer Datei schickt deren Inhalt.
/// 409 bei gleichem Titel, 422 bei einer fremden, neueren oder fehlerhaften Datei.
pub async fn anlegen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    JsonBody(body): JsonBody<Value>,
) -> Result<(StatusCode, Json<GespeichertesDrehbuch>), AppError> {
    darf(&benutzer)?;
    let d = format::aus_wert(body)?;
    let gespeichert = repo::anlegen(&state.pool, benutzer.org_id, d).await?;
    Ok((StatusCode::CREATED, Json(gespeichert)))
}

/// PUT /api/exercise-scripts/{id} — ersetzt ein Drehbuch als Ganzes.
pub async fn ersetzen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam(id): PfadParam<i64>,
    JsonBody(body): JsonBody<Value>,
) -> Result<Json<GespeichertesDrehbuch>, AppError> {
    darf(&benutzer)?;
    let d = format::aus_wert(body)?;
    Ok(Json(
        repo::ersetzen(&state.pool, benutzer.org_id, id, d).await?,
    ))
}

/// DELETE /api/exercise-scripts/{id} — löscht ein Drehbuch; Übungen behalten ihre Abschrift.
pub async fn loeschen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    darf(&benutzer)?;
    repo::loeschen(&state.pool, benutzer.org_id, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::dateiname;

    #[test]
    fn dateiname_ist_ascii() {
        assert_eq!(
            dateiname("Starkregen Musterstadt – Abend der Pegelspitze"),
            "drehbuch-starkregen-musterstadt-abend-der-pegelspitze.json"
        );
        assert_eq!(
            dateiname("Übung Großlage"),
            "drehbuch-uebung-grosslage.json"
        );
        assert_eq!(dateiname("–"), "drehbuch.json");
    }
}
