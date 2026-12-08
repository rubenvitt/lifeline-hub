//! Routen für Externe ohne Konto (LLH-2292, ADR-0173): ein Code der QR-Anzeige als
//! `Authorization: Bearer llh_de_…` öffnet nur diese beiden Routen.
//!
//! **Der Code steht in keinem Protokoll.** Kein `tracing`-Aufruf hier nennt Code oder Hash; die
//! Antworten tragen keine Daten des Einsatzes, nur den Status (und `Cache-Control: no-store`).

use axum::extract::{Multipart, State};
use axum::http::{header, StatusCode};
use axum::response::IntoResponse;

use crate::anhang;
use crate::app::AppState;
use crate::dokument::eingang::repo::{self, NeuerEingang, UeberCode};
use crate::dokument::eingang::zugriff::EingangZugriff;
use crate::dokument::eingang::{InboxOrigin, ABSENDER_MAX, HINWEIS_MAX};
use crate::error::AppError;
use crate::routes::support::{optional_max, pflicht_max};

use super::dokument_eingang::{lies_upload, sse};

/// Antwort ohne Inhalt, die kein Zwischenspeicher behält.
fn ohne_inhalt() -> impl IntoResponse {
    (
        StatusCode::NO_CONTENT,
        [(header::CACHE_CONTROL, "no-store")],
    )
}

/// GET /api/external/v1/document-inbox — 204, solange der Code annimmt (sonst 401 ohne Grund).
/// Die Seite für Externe fragt das vor dem Formular.
pub async fn pruefen(_zugriff: EingangZugriff) -> impl IntoResponse {
    ohne_inhalt()
}

/// POST /api/external/v1/document-inbox — eine Datei (Multipart `file`) mit `sender_name`,
/// `sender_unit` (Pflicht) und optional `note`. 204 ohne Inhalt; die Datei liegt im Eingang des
/// Einsatzes, abgelegt im Namen der Person, die die Anzeige geöffnet hat.
pub async fn hochladen(
    State(state): State<AppState>,
    zugriff: EingangZugriff,
    mut multipart: Multipart,
) -> Result<impl IntoResponse, AppError> {
    let (datei, mut felder) =
        lies_upload(&mut multipart, &["sender_name", "sender_unit", "note"]).await?;
    let name = pflicht_max(
        felder.remove("sender_name").as_deref().unwrap_or_default(),
        "Name",
        ABSENDER_MAX,
    )?;
    let stelle = pflicht_max(
        felder.remove("sender_unit").as_deref().unwrap_or_default(),
        "Stelle",
        ABSENDER_MAX,
    )?;
    let hinweis = optional_max(felder.remove("note"), "Hinweis", HINWEIS_MAX)?;
    let (dateiname, daten) =
        datei.ok_or_else(|| AppError::Validation("Keine Datei im Upload".into()))?;
    let mime =
        anhang::pruefe_vor_persist(&dateiname, &daten, anhang::ERLAUBTE_MIME_DOKUMENT).await?;
    let (_, etb_id) = repo::ablegen(
        &state.pool,
        zugriff.einsatz_id,
        &NeuerEingang {
            herkunft: InboxOrigin::External,
            abgelegt_von: zugriff.geoeffnet_von,
            absender: Some((&name, &stelle)),
            ueber_code: Some(UeberCode {
                anzeige_id: zugriff.anzeige_id,
                code_id: zugriff.code_id,
            }),
            hinweis: hinweis.as_deref(),
            dateiname: &dateiname,
            mime: &mime,
            daten: &daten,
        },
    )
    .await?;
    sse(&state, zugriff.einsatz_id, etb_id);
    Ok(ohne_inhalt())
}
