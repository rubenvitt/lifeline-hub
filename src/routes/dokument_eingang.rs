//! Routen des Dokumenten-Eingangs für Personen im Einsatz (LLH-2292, ADR-0173).
//!
//! - Liste, Ablegen und Datei: `EinsatzErfassung*<Dokumente>` (auch Mitarbeit; Beobachter 403).
//!   Die Mitarbeit sieht nur ihre eigenen Eingänge (ADR-0173 präzisiert ADR-0072).
//! - Übernehmen, Verwerfen und die QR-Anzeige: `EinsatzSchreibzugriff<Dokumente>`
//!   (Einsatzleitung und Führungspersonal, aktiver Einsatz).

use axum::body::Bytes;
use axum::extract::{Multipart, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use axum::Json;
use serde::Deserialize;
use std::collections::HashMap;
use utoipa::ToSchema;

use crate::anhang;
use crate::app::AppState;
use crate::dokument::eingang::anzeige::{self, QrBereit};
use crate::dokument::eingang::repo::{self, NeuerEingang};
use crate::dokument::eingang::{
    DocumentInbox, InboxDisplayCode, InboxOrigin, HINWEIS_MAX, OHNE_HTTPS,
};
use crate::dokument::repo::AblageAufAnhang;
use crate::dokument::DokumentAnzeige;
use crate::einsatz::kontext::{
    EinsatzErfassungsfreigabe, EinsatzErfassungszugriff, EinsatzKontext, EinsatzSchreibzugriff,
};
use crate::einsatz::modul::{Dokumente, ModulMarker};
use crate::error::AppError;
use crate::extract::{pruefe_herkunft, JsonBody, PfadParam};
use crate::live::LiveEvent;
use crate::routes::support::optional_max;

use super::dokument::{nur_gemeinsam, pruefe_bezug, pruefe_kategorie, pruefe_titel};
use super::support::{anhang_antwort, original_freigeben, Fassung, FassungParam};

/// Live nach einer Änderung am Eingang: das ETB und der Eingang selbst.
pub(super) fn sse(state: &AppState, einsatz_id: i64, etb_id: i64) {
    state.live.publiziere(einsatz_id, etb_id);
    state
        .live
        .publiziere_einsatz(einsatz_id, LiveEvent::DokumentEingang);
}

/// Die Mitarbeit sieht und lädt nur ihre eigenen Eingänge; Einsatzleitung und Führungspersonal
/// den ganzen Eingang.
fn nur_eigene(ctx: &EinsatzKontext) -> Option<i64> {
    ctx.fordere_modul_schreiben(Dokumente::KEY)
        .is_err()
        .then_some(ctx.benutzer.id)
}

/// Eine Datei und Textfelder aus einem Multipart; ein zweites Dateifeld ersetzt das erste nicht,
/// sondern ist 400.
pub(super) async fn lies_upload(
    multipart: &mut Multipart,
    textfelder: &[&str],
) -> Result<(Option<(String, Bytes)>, HashMap<String, String>), AppError> {
    let mut datei = None;
    let mut felder = HashMap::new();
    while let Some(feld) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::Validation(format!("Multipart-Fehler: {e}")))?
    {
        let name = feld.name().map(str::to_string);
        match name.as_deref() {
            Some("file") => {
                if datei.is_some() {
                    return Err(AppError::Validation("Nur eine Datei je Upload".into()));
                }
                let dateiname = feld
                    .file_name()
                    .map(str::to_string)
                    .ok_or_else(|| AppError::Validation("Datei ohne Dateinamen".into()))?;
                let b = feld.bytes().await.map_err(|e| {
                    AppError::Validation(format!("Datei lesen fehlgeschlagen: {e}"))
                })?;
                datei = Some((dateiname, b));
            }
            Some(n) if textfelder.contains(&n) => {
                let n = n.to_string();
                let text = feld
                    .text()
                    .await
                    .map_err(|e| AppError::Validation(format!("Feld lesen fehlgeschlagen: {e}")))?;
                felder.insert(n, text);
            }
            _ => {}
        }
    }
    Ok((datei, felder))
}

/// GET /api/incidents/{id}/document-inbox — offene Eingänge, dann die der letzten 24 Stunden.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzErfassungsfreigabe<Dokumente>,
    QrBereit(qr_ready): QrBereit,
) -> Result<Json<DocumentInbox>, AppError> {
    let items = repo::liste(&state.pool, ctx.einsatz.id, nur_eigene(&ctx)).await?;
    Ok(Json(DocumentInbox { items, qr_ready }))
}

/// POST /api/incidents/{id}/document-inbox — die Mitarbeit legt eine Datei in den Eingang
/// (Multipart `file`, optional `note`). Einsatzleitung und Führungspersonal dürfen es auch.
pub async fn ablegen(
    State(state): State<AppState>,
    ctx: EinsatzErfassungszugriff<Dokumente>,
    mut multipart: Multipart,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let (datei, mut felder) = lies_upload(&mut multipart, &["note"]).await?;
    let (dateiname, daten) =
        datei.ok_or_else(|| AppError::Validation("Keine Datei im Upload".into()))?;
    let hinweis = optional_max(felder.remove("note"), "Hinweis", HINWEIS_MAX)?;
    // Dieselbe Prüfkette wie die Dokumentenablage (LFH-114, LFH-21): Typ, Größe, Virenscan.
    let mime =
        anhang::pruefe_vor_persist(&dateiname, &daten, anhang::ERLAUBTE_MIME_DOKUMENT).await?;
    let (_, etb_id) = repo::ablegen(
        &state.pool,
        einsatz_id,
        &NeuerEingang {
            herkunft: InboxOrigin::Staff,
            abgelegt_von: ctx.benutzer.id,
            absender: None,
            ueber_code: None,
            hinweis: hinweis.as_deref(),
            dateiname: &dateiname,
            mime: &mime,
            daten: &daten,
        },
    )
    .await?;
    sse(&state, einsatz_id, etb_id);
    Ok(StatusCode::CREATED)
}

/// GET /api/incidents/{id}/document-inbox/{eid}/file — die Datei eines Eingangs, solange er sie
/// trägt (nach der Übernahme liegt sie beim Dokument). Die Mitarbeit nur ihre eigenen (sonst 404).
pub async fn datei(
    State(state): State<AppState>,
    ctx: EinsatzErfassungsfreigabe<Dokumente>,
    PfadParam((_einsatz_id, eingang_id)): PfadParam<(i64, i64)>,
    param: FassungParam,
    req_headers: HeaderMap,
) -> Result<Response, AppError> {
    let fassung = param.fassung()?;
    let anhang_id =
        repo::anhang_id(&state.pool, ctx.einsatz.id, eingang_id, nur_eigene(&ctx)).await?;
    if fassung == Fassung::Original {
        pruefe_herkunft(&req_headers, true)?;
        original_freigeben(&state, &ctx, anhang_id, "Dokumenten-Eingang").await?;
    }
    anhang_antwort(&state.pool, anhang_id, &req_headers, fassung).await
}

/// Body der Übernahme: wie das Ablegen eines Dokuments, ohne Datei.
#[derive(Debug, Deserialize, ToSchema)]
pub struct AcceptBody {
    pub title: Option<String>,
    pub category: Option<String>,
    pub reference_type: Option<String>,
    pub reference_id: Option<i64>,
}

/// POST /api/incidents/{id}/document-inbox/{eid}/accept — übernimmt einen offenen Eingang in die
/// Dokumente. 201 mit dem neuen Dokument; 409, wenn der Eingang nicht mehr offen ist.
pub async fn accept(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Dokumente>,
    PfadParam((_einsatz_id, eingang_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<AcceptBody>,
) -> Result<(StatusCode, Json<DokumentAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let titel = pruefe_titel(body.title.as_deref().unwrap_or_default())?;
    let kategorie = pruefe_kategorie(body.category.as_deref().unwrap_or_default())?;
    let typ = body
        .reference_type
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty());
    let bezug = match (typ, body.reference_id) {
        (None, None) => None,
        (Some(typ), Some(id)) => Some(pruefe_bezug(&typ, id)?),
        _ => return Err(nur_gemeinsam()),
    };
    let (dokument_id, etb_id) = repo::uebernehmen(
        &state.pool,
        einsatz_id,
        eingang_id,
        ctx.benutzer.id,
        &AblageAufAnhang {
            kategorie,
            titel: &titel,
            bezug,
        },
    )
    .await?;
    sse(&state, einsatz_id, etb_id);
    super::dokument::sse(&state, einsatz_id);
    Ok((
        StatusCode::CREATED,
        Json(crate::dokument::repo::laden(&state.pool, einsatz_id, dokument_id).await?),
    ))
}

/// POST /api/incidents/{id}/document-inbox/{eid}/discard — verwirft einen offenen Eingang; die
/// Datei bleibt bis zur Schwärzung. 409, wenn er nicht mehr offen ist.
pub async fn discard(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Dokumente>,
    PfadParam((_einsatz_id, eingang_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let etb_id = repo::verwerfen(&state.pool, einsatz_id, eingang_id, ctx.benutzer.id).await?;
    sse(&state, einsatz_id, etb_id);
    Ok(StatusCode::NO_CONTENT)
}

/// POST /api/incidents/{id}/document-inbox/displays — öffnet eine QR-Anzeige für Externe und
/// liefert den ersten Code. 422, solange die Instanz Externe nicht über HTTPS erreicht.
pub async fn anzeige_oeffnen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Dokumente>,
    QrBereit(bereit): QrBereit,
) -> Result<(StatusCode, Json<InboxDisplayCode>), AppError> {
    if !bereit {
        return Err(AppError::UnprocessableEntity(OHNE_HTTPS.into()));
    }
    let einsatz_id = ctx.einsatz.id;
    let (code, etb_id) = anzeige::oeffnen(&state.pool, einsatz_id, ctx.benutzer.id).await?;
    state.live.publiziere(einsatz_id, etb_id);
    Ok((StatusCode::CREATED, Json(code)))
}

/// POST /api/incidents/{id}/document-inbox/displays/{aid}/codes — der nächste Code einer offenen
/// Anzeige; nur für die Person, die sie geöffnet hat.
pub async fn code_erneuern(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Dokumente>,
    PfadParam((_einsatz_id, anzeige_id)): PfadParam<(i64, i64)>,
) -> Result<(StatusCode, Json<InboxDisplayCode>), AppError> {
    let code =
        anzeige::code_erneuern(&state.pool, ctx.einsatz.id, anzeige_id, ctx.benutzer.id).await?;
    Ok((StatusCode::CREATED, Json(code)))
}

/// POST /api/incidents/{id}/document-inbox/displays/{aid}/close — beendet die Anzeige; der letzte
/// Code gilt bis zu seinem Ablauf.
pub async fn anzeige_schliessen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Dokumente>,
    PfadParam((_einsatz_id, anzeige_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    if let Some(etb_id) =
        anzeige::schliessen(&state.pool, einsatz_id, anzeige_id, ctx.benutzer.id).await?
    {
        state.live.publiziere(einsatz_id, etb_id);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// POST /api/incidents/{id}/document-inbox/displays/{aid}/lock — beendet die Anzeige und sperrt
/// ihre Codes sofort.
pub async fn anzeige_sperren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Dokumente>,
    PfadParam((_einsatz_id, anzeige_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    if let Some(etb_id) =
        anzeige::sperren(&state.pool, einsatz_id, anzeige_id, ctx.benutzer.id).await?
    {
        state.live.publiziere(einsatz_id, etb_id);
    }
    Ok(StatusCode::NO_CONTENT)
}
