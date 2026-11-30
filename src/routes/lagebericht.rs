//! Routen der Lageberichte. Die Logik teilen sie mit den Befehlen
//! ([`crate::routes::vorlagendokument`]).

use crate::app::AppState;
use crate::auth::session::CurrentUser;
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::lagebericht::repo::{LageberichtAnzeige, LageberichtKopf};
use crate::lagebericht::{Abschnitt, Lagebericht};
use crate::live::LiveEvent;
use crate::routes::support::FassungParam;
use crate::routes::vorlagendokument::{
    self as kern, AnlegenBody, DokumentRoute, FortschreibenBody, PatchBody,
};
use crate::vorlagendokument::anlage::DokumentAnlageAnzeige;
use axum::extract::{Multipart, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use axum::Json;

/// Modul-Key dieses Route-Moduls (LFH-132); auch der Sachbezug des Chats prüft ihn (LLH-2195).
pub const MODUL_KEY: &str = "lageberichte";

impl DokumentRoute for Lagebericht {
    const MODUL_KEY: &'static str = MODUL_KEY;
    /// Event-Tag `lagebericht`.
    const LIVE: LiveEvent = LiveEvent::Lagebericht;
    const LIVE_ID: &'static str = "lagebericht_id";
}

/// GET /api/incidents/{id}/situation-reports — Liste der Köpfe ohne Abschnitte (LFH-931). Nur
/// Lesezugriff (inkl. Beobachter).
pub async fn liste(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam(einsatz_id): PfadParam<i64>,
) -> Result<Json<Vec<LageberichtKopf>>, AppError> {
    kern::liste::<Lagebericht>(&state, &benutzer, einsatz_id).await
}

/// GET /api/incidents/{id}/situation-reports/{lid} — Detail. Nur Lesezugriff.
pub async fn detail(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam((einsatz_id, lid)): PfadParam<(i64, i64)>,
) -> Result<Json<LageberichtAnzeige>, AppError> {
    kern::detail::<Lagebericht>(&state, &benutzer, einsatz_id, lid).await
}

/// POST /api/incidents/{id}/situation-reports — Entwurf anlegen. Schreibrecht + aktiv.
pub async fn anlegen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam(einsatz_id): PfadParam<i64>,
    JsonBody(body): JsonBody<AnlegenBody<Abschnitt>>,
) -> Result<(StatusCode, Json<LageberichtAnzeige>), AppError> {
    kern::anlegen::<Lagebericht>(&state, &benutzer, einsatz_id, body).await
}

/// PATCH /api/incidents/{id}/situation-reports/{lid} — nur solange Entwurf (sonst 422).
pub async fn aktualisieren(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam((einsatz_id, lid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PatchBody<Abschnitt>>,
) -> Result<Json<LageberichtAnzeige>, AppError> {
    kern::aktualisieren::<Lagebericht>(&state, &benutzer, einsatz_id, lid, body).await
}

/// POST /api/incidents/{id}/situation-reports/{lid}/release — rendert + snapshottet ins ETB.
pub async fn freigeben(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam((einsatz_id, lid)): PfadParam<(i64, i64)>,
) -> Result<Json<LageberichtAnzeige>, AppError> {
    kern::freigeben::<Lagebericht>(&state, &benutzer, einsatz_id, lid).await
}

/// POST /api/incidents/{id}/situation-reports/{lid}/revise — neue Entwurfs-Version.
pub async fn fortschreiben(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam((einsatz_id, lid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<FortschreibenBody>,
) -> Result<(StatusCode, Json<LageberichtAnzeige>), AppError> {
    kern::fortschreiben::<Lagebericht>(&state, &benutzer, einsatz_id, lid, body).await
}

/// GET /api/incidents/{id}/situation-reports/{lid}/enclosures — Bild-Anlagen (LFH-1028). Lesezugriff.
pub async fn anlagen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam((einsatz_id, lid)): PfadParam<(i64, i64)>,
) -> Result<Json<Vec<DokumentAnlageAnzeige>>, AppError> {
    kern::anlagen::<Lagebericht>(&state, &benutzer, einsatz_id, lid).await
}

/// POST /api/incidents/{id}/situation-reports/{lid}/enclosures — Anlage anfügen (Multipart: `datei`,
/// `art`, `titel`, `stand_at`), nur im Entwurf.
pub async fn anlage_ablegen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam((einsatz_id, lid)): PfadParam<(i64, i64)>,
    multipart: Multipart,
) -> Result<(StatusCode, Json<DokumentAnlageAnzeige>), AppError> {
    kern::anlage_ablegen::<Lagebericht>(&state, &benutzer, einsatz_id, lid, multipart).await
}

/// GET /api/incidents/{id}/situation-reports/{lid}/enclosures/{aid}/file — Download (`?fassung=`).
pub async fn anlage_datei(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam((einsatz_id, lid, aid)): PfadParam<(i64, i64, i64)>,
    param: FassungParam,
    req_headers: HeaderMap,
) -> Result<Response, AppError> {
    let fassung = param.fassung()?;
    kern::anlage_datei::<Lagebericht>(
        &state,
        &benutzer,
        einsatz_id,
        lid,
        aid,
        fassung,
        &req_headers,
    )
    .await
}

/// DELETE /api/incidents/{id}/situation-reports/{lid}/enclosures/{aid} — nur im Entwurf.
pub async fn anlage_entfernen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam((einsatz_id, lid, aid)): PfadParam<(i64, i64, i64)>,
) -> Result<StatusCode, AppError> {
    kern::anlage_entfernen::<Lagebericht>(&state, &benutzer, einsatz_id, lid, aid).await
}

/// POST /api/incidents/{id}/situation-reports/{lid}/deliveries — die freigegebene Fassung per
/// E-Mail senden (LLH-2093). Schreibrecht + aktiv.
pub async fn create_deliveries(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam((einsatz_id, lid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<crate::routes::ausgang::CreateDeliveriesBody>,
) -> Result<(StatusCode, Json<Vec<crate::ausgang::Versand>>), AppError> {
    let einsatz = kern::fordere_schreiben::<Lagebericht>(&state, &benutzer, einsatz_id).await?;
    crate::routes::ausgang::anlegen_dokument(
        &state,
        benutzer.id,
        &einsatz,
        crate::ausgang::QuelleArt::Lagebericht,
        lid,
        body,
    )
    .await
}
