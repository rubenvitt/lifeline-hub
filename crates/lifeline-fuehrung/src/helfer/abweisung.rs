//! Abweisungen der Helfer-Wege mit Grund (`{error, reason}`, LLH-2698), für Routen und
//! Fachmodule.

use crate::error::AppError;
use axum::http::StatusCode;

/// Wert von `reason` im 422 von Einlösen und Beitreten, wenn `track_person` ohne `track` gewählt
/// ist (LLH-2391): die Person orten setzt „Mich orten lassen“ voraus.
pub const GRUND_PERSONENORTUNG_OHNE_ORTUNG: &str = "person_tracking_needs_tracking";

/// 422 [`GRUND_PERSONENORTUNG_OHNE_ORTUNG`] für Einlösen und Beitreten
/// ([`anmeldung::check_ortungshaekchen`]); als [`AppError::HelferAbgewiesen`], damit er durch `?`
/// geht (LLH-2398).
pub fn personenortung_ohne_ortung() -> AppError {
    abgewiesen(
        StatusCode::UNPROCESSABLE_ENTITY,
        "Als Person orten geht nur mit „Mich orten lassen“",
        GRUND_PERSONENORTUNG_OHNE_ORTUNG,
    )
}

/// Abweisung mit Grund (`{error, reason}`), wie `tracker_taken` beim Bestätigen: als
/// [`AppError::HelferAbgewiesen`], damit sie durch `?` und aus einer Transaktion geht (LLH-2589).
pub fn abgewiesen(
    status: StatusCode,
    meldung: impl Into<String>,
    reason: &'static str,
) -> AppError {
    AppError::HelferAbgewiesen {
        status,
        meldung: meldung.into(),
        reason,
        retry_after_s: None,
    }
}
