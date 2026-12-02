//! Zustand des Server-Rechners für die Verwaltung. Nur für den Betreiber ([`BetreiberUser`],
//! LLH-2222, ADR-0135: anonym 401, jede andere Rolle 403): Org-Verwalter sehen den Rechner nicht.

use crate::app::AppState;
use crate::auth::session::BetreiberUser;
use crate::datentraeger::DatentraegerStatus;
use axum::{extract::State, Json};

/// GET /api/system/storage — letztes Ergebnis der Datenträgerprüfung (LFH-1100). 200.
pub async fn datentraeger(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
) -> Json<DatentraegerStatus> {
    let (ergebnis, extern_zugesichert) = state.datentraeger.lesen();
    Json(DatentraegerStatus::aus(
        ergebnis.as_ref(),
        extern_zugesichert,
    ))
}
