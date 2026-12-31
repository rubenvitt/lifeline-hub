//! Helferstunden eines abgeschlossenen Einsatzes (LLH-2115, Teil 1): Vorschau und CSV-Export im
//! Einsatzabschluss. Unter dem Personal-Präfix, das Gate erbt dessen Lesesperre strukturell
//! (`EinsatzLesezugriff<Personal>`, wie die Perioden der Personal-Seite). Rechnung und Regeln:
//! `helferstunden` (Fach A). Am aktiven Einsatz 422.
//!
//! Nicht auditiert: dieselben Namen und Zeiten zeigt die Personal-Anlage des Einsatzberichts.

use axum::extract::{Query, State};
use axum::response::{IntoResponse, Response};
use axum::Json;

use crate::app::AppState;
use crate::einsatz::kontext::EinsatzLesezugriff;
use crate::einsatz::modul::Personal;
use crate::error::AppError;
use crate::helferstunden::{self, Helferstunden};
use crate::routes::support::SchreibweiseQuery;

/// GET /api/incidents/{id}/personnel/volunteer-hours — je Person die Perioden mit Dauer.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Personal>,
) -> Result<Json<Helferstunden>, AppError> {
    Ok(Json(
        helferstunden::repo::laden(&state.pool, &ctx.einsatz).await?,
    ))
}

/// GET /api/incidents/{id}/personnel/volunteer-hours/export?time_notation — dieselben Zeilen als
/// CSV, eine Zeile je Periode, Zeiten in der gewählten Schreibweise (LLH-2435).
pub async fn export(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Personal>,
    Query(q): Query<SchreibweiseQuery>,
) -> Result<Response, AppError> {
    let stil = crate::zeitdarstellung::zeitstil_laden(&state.pool, ctx.einsatz.id)
        .await?
        .mit_schreibweise(q.darstellung()?);
    let h = helferstunden::repo::laden(&state.pool, &ctx.einsatz).await?;
    tracing::info!(
        einsatz_id = ctx.einsatz.id,
        personen = h.persons.len(),
        "Helferstunden als CSV exportiert"
    );
    Ok((
        [(axum::http::header::CONTENT_TYPE, "text/csv; charset=utf-8")],
        helferstunden::repo::csv(&h, &stil),
    )
        .into_response())
}
