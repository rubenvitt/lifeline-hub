//! Routen der Lageberichte. Die Logik teilen sie mit den Befehlen
//! ([`crate::routes::vorlagendokument`]).

use crate::app::AppState;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::Lageberichte;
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

impl DokumentRoute for Lagebericht {
    /// Event-Tag `lagebericht`.
    const LIVE: LiveEvent = LiveEvent::Lagebericht;
    const LIVE_ID: &'static str = "lagebericht_id";
}

/// GET /api/incidents/{id}/situation-reports — Liste der Köpfe ohne Abschnitte (LFH-931). Nur
/// Lesezugriff (inkl. Beobachter).
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lageberichte>,
) -> Result<Json<Vec<LageberichtKopf>>, AppError> {
    Ok(Json(
        kern::liste_geprueft::<Lagebericht>(&state, ctx.einsatz.id).await?,
    ))
}

/// GET /api/incidents/{id}/situation-reports/{lid} — Detail. Nur Lesezugriff.
pub async fn detail(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lageberichte>,
    PfadParam((_, lid)): PfadParam<(i64, i64)>,
) -> Result<Json<LageberichtAnzeige>, AppError> {
    Ok(Json(
        kern::detail_geprueft::<Lagebericht>(&state, ctx.einsatz.id, lid).await?,
    ))
}

/// POST /api/incidents/{id}/situation-reports — Entwurf anlegen. Schreibrecht + aktiv.
pub async fn anlegen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lageberichte>,
    JsonBody(body): JsonBody<AnlegenBody<Abschnitt>>,
) -> Result<(StatusCode, Json<LageberichtAnzeige>), AppError> {
    kern::anlegen::<Lagebericht>(&state, &ctx.benutzer, ctx.einsatz.id, body).await
}

/// PATCH /api/incidents/{id}/situation-reports/{lid} — nur solange Entwurf (sonst 422).
pub async fn aktualisieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lageberichte>,
    PfadParam((_, lid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PatchBody<Abschnitt>>,
) -> Result<Json<LageberichtAnzeige>, AppError> {
    kern::aktualisieren::<Lagebericht>(&state, ctx.einsatz.id, lid, body).await
}

/// POST /api/incidents/{id}/situation-reports/{lid}/release — rendert + snapshottet ins ETB.
pub async fn freigeben(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lageberichte>,
    PfadParam((_, lid)): PfadParam<(i64, i64)>,
) -> Result<Json<LageberichtAnzeige>, AppError> {
    kern::freigeben::<Lagebericht>(&state, &ctx.benutzer, ctx.einsatz.id, lid).await
}

/// POST /api/incidents/{id}/situation-reports/{lid}/revise — neue Entwurfs-Version.
pub async fn fortschreiben(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lageberichte>,
    PfadParam((_, lid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<FortschreibenBody>,
) -> Result<(StatusCode, Json<LageberichtAnzeige>), AppError> {
    kern::fortschreiben::<Lagebericht>(&state, &ctx.benutzer, ctx.einsatz.id, lid, body).await
}

/// GET /api/incidents/{id}/situation-reports/{lid}/enclosures — Bild-Anlagen (LFH-1028). Lesezugriff.
pub async fn anlagen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lageberichte>,
    PfadParam((_, lid)): PfadParam<(i64, i64)>,
) -> Result<Json<Vec<DokumentAnlageAnzeige>>, AppError> {
    kern::anlagen::<Lagebericht>(&state, ctx.einsatz.id, lid).await
}

/// POST /api/incidents/{id}/situation-reports/{lid}/enclosures — Anlage anfügen (Multipart: `datei`,
/// `art`, `titel`, `stand_at`), nur im Entwurf.
pub async fn anlage_ablegen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lageberichte>,
    PfadParam((_, lid)): PfadParam<(i64, i64)>,
    multipart: Multipart,
) -> Result<(StatusCode, Json<DokumentAnlageAnzeige>), AppError> {
    kern::anlage_ablegen::<Lagebericht>(&state, &ctx.benutzer, ctx.einsatz.id, lid, multipart).await
}

/// GET /api/incidents/{id}/situation-reports/{lid}/enclosures/{aid}/file — Download (`?fassung=`).
pub async fn anlage_datei(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lageberichte>,
    PfadParam((_, lid, aid)): PfadParam<(i64, i64, i64)>,
    param: FassungParam,
    req_headers: HeaderMap,
) -> Result<Response, AppError> {
    let fassung = param.fassung()?;
    kern::anlage_datei::<Lagebericht>(&state, ctx.einsatz.id, lid, aid, fassung, &req_headers).await
}

/// DELETE /api/incidents/{id}/situation-reports/{lid}/enclosures/{aid} — nur im Entwurf.
pub async fn anlage_entfernen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lageberichte>,
    PfadParam((_, lid, aid)): PfadParam<(i64, i64, i64)>,
) -> Result<StatusCode, AppError> {
    kern::anlage_entfernen::<Lagebericht>(&state, ctx.einsatz.id, lid, aid).await
}

/// POST /api/incidents/{id}/situation-reports/{lid}/deliveries — die freigegebene Fassung per
/// E-Mail senden (LLH-2093). Schreibrecht + aktiv.
pub async fn create_deliveries(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lageberichte>,
    PfadParam((_, lid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<crate::routes::ausgang::CreateDeliveriesBody>,
) -> Result<(StatusCode, Json<Vec<crate::ausgang::Versand>>), AppError> {
    crate::routes::ausgang::anlegen_dokument(
        &state,
        ctx.benutzer.id,
        &ctx.einsatz,
        crate::ausgang::QuelleArt::Lagebericht,
        lid,
        body,
    )
    .await
}

/// Ob die Org eine Anbindung „Sprachmodell“ hat (LLH-2308, ADR-0178). Wire englisch.
#[derive(serde::Serialize, utoipa::ToSchema)]
pub struct LanguageModelAvailability {
    pub available: bool,
}

/// GET /api/incidents/{id}/situation-reports/language-model — ob „Vorformulieren“ angeboten wird.
/// Lesezugriff; verrät nur ja/nein, nichts von der Anbindung.
pub async fn language_model(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lageberichte>,
) -> Result<Json<LanguageModelAvailability>, AppError> {
    let available =
        crate::lagebericht::vorformulieren::is_verfuegbar(&state.pool, ctx.einsatz.org_id).await?;
    Ok(Json(LanguageModelAvailability { available }))
}

/// POST /api/incidents/{id}/situation-reports/outbound-check — wohin die Zusammenfassung geht
/// und welche Wörter des Texts Namen aus dem Einsatz sind (LLH-2334). Schreibrecht wie die
/// Freigabe, für die er prüft: ein Beobachter erfährt keine Namen. Verglichen wird nur mit Namen,
/// die der Aufrufer selbst lesen darf (Personen bzw. Personal), sonst wäre die Prüfung ein Orakel,
/// ob jemand im Einsatz geführt wird. POST, weil der Text nicht in die Adresse gehört; schreibt
/// nichts.
pub async fn outbound_check(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lageberichte>,
    JsonBody(body): JsonBody<crate::lagebericht::aussen::OutboundCheckRequest>,
) -> Result<Json<crate::lagebericht::aussen::OutboundCheck>, AppError> {
    let quellen = crate::lagebericht::aussen::Namensquellen {
        // Leseweg: Namen der Personen nur zum Abgleich, die Antwort nennt nur Wörter des Texts.
        personen: ctx.darf_modul(&state.pool, "personen").await?,
        // Leseweg: Namen des Personals nur zum Abgleich, wie oben.
        personal: ctx.darf_modul(&state.pool, "personal").await?,
    };
    Ok(Json(
        crate::lagebericht::aussen::pruefe(&state.pool, ctx.einsatz.id, &body.text, quellen)
            .await?,
    ))
}

/// Faktenblatt eines Abschnitts (LLH-2308). Wire englisch.
#[derive(serde::Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DraftRequest {
    pub facts: String,
}

/// Vorformulierter Text eines Abschnitts (LLH-2308). Wire englisch.
#[derive(serde::Serialize, utoipa::ToSchema)]
pub struct DraftResponse {
    pub text: String,
}

/// POST /api/incidents/{id}/situation-reports/{lid}/sections/{key}/draft — lässt das
/// Sprachmodell der Org den Abschnitt aus dem Faktenblatt vorformulieren (ADR-0178). Schreibt
/// nichts; nur im Entwurf eines Lagevortrags zur Information und nur an Abschnitten mit Quelle.
pub async fn draft(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lageberichte>,
    PfadParam((_, lid, key)): PfadParam<(i64, i64, String)>,
    JsonBody(body): JsonBody<DraftRequest>,
) -> Result<Json<DraftResponse>, AppError> {
    use crate::lagebericht::vorformulieren as vf;
    let bericht = kern::detail_geprueft::<Lagebericht>(&state, ctx.einsatz.id, lid).await?;
    if bericht.status != "entwurf" || bericht.vorlage != vf::VORLAGE {
        return Err(AppError::UnprocessableEntity(
            "Vorformulieren geht nur im Entwurf eines Lagevortrags zur Information.".into(),
        ));
    }
    let label = crate::lagebericht::vorlage(vf::VORLAGE)
        .and_then(|v| v.abschnitte.iter().find(|a| a.schluessel == key))
        .map(|a| a.label)
        .ok_or_else(|| AppError::Validation(format!("key: unbekannter Abschnitt „{key}“")))?;
    let text = vf::formuliere(
        &state.pool,
        &state.adapter,
        ctx.einsatz.org_id,
        &key,
        label,
        &body.facts,
    )
    .await?;
    Ok(Json(DraftResponse { text }))
}
