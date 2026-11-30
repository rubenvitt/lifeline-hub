use crate::app::AppState;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::Lagekarte;
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::karte_hintergrundbild::{
    self as bild, repo as bild_repo, repo::BildPatch, HintergrundbildAnzeige,
};
use crate::live::LiveEvent;
use crate::routes::support::{
    deserialize_optional_field, etag_von, if_none_match_matcht, optional_max, pflicht_max_tri,
    AnsichtFilter, BEREINIGT_CACHE_CONTROL,
};
use axum::extract::{Multipart, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;

/// SSE-Notify: ein Bild-Hintergrund hat sich geändert. Event-Tag `karte_bild`.
fn sse_bild(state: &AppState, einsatz_id: i64) {
    state
        .live
        .publiziere_einsatz(einsatz_id, LiveEvent::KarteBild);
}

/// GET Liste (Metadaten ohne BLOB). Nur Lesezugriff.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lagekarte>,
    Query(filter): Query<AnsichtFilter>,
) -> Result<Json<Vec<HintergrundbildAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    Ok(Json(
        bild_repo::liste(&state.pool, einsatz_id, filter.ansicht).await?,
    ))
}

/// POST Multipart-Upload. Felder: `datei` (Bytes), `ecken` (JSON-String der 4 Ecken),
/// optional `name`. Schreibrecht + aktiv.
pub async fn hochladen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lagekarte>,
    mut multipart: Multipart,
) -> Result<(StatusCode, Json<HintergrundbildAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let mut bytes: Option<axum::body::Bytes> = None;
    let mut ecken: Option<String> = None;
    // Getippter Name (Feld `name`) und Name aus dem Dateinamen getrennt: nur der getippte ist
    // bei Überlänge 400, der andere wird gekürzt (LLH-2188).
    let mut name: Option<String> = None;
    let mut dateiname: Option<String> = None;
    // Ansichts-Zugehörigkeit (LFH-320) als Multipart-Feld — es gibt keinen JSON-Body.
    let mut ansicht_id: Option<i64> = None;

    while let Some(feld) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::Validation(format!("Multipart-Fehler: {e}")))?
    {
        match feld.name() {
            Some("datei") => {
                dateiname = feld.file_name().map(str::to_string);
                let b = feld.bytes().await.map_err(|e| {
                    AppError::Validation(format!("Datei lesen fehlgeschlagen: {e}"))
                })?;
                // Ohne Kopie: die Bytes gehen als Slice bis zum Binden (LFH-938).
                bytes = Some(b);
            }
            Some("ecken") => {
                ecken = Some(feld.text().await.map_err(|e| {
                    AppError::Validation(format!("Ecken lesen fehlgeschlagen: {e}"))
                })?);
            }
            Some("name") => {
                name = Some(feld.text().await.map_err(|e| {
                    AppError::Validation(format!("Name lesen fehlgeschlagen: {e}"))
                })?);
            }
            Some("ansicht_id") => {
                let roh = feld.text().await.map_err(|e| {
                    AppError::Validation(format!("ansicht_id lesen fehlgeschlagen: {e}"))
                })?;
                let roh = roh.trim();
                // Leeres Feld = keine Ansicht (auf allen sichtbar); sonst muss es eine Zahl sein.
                if !roh.is_empty() {
                    ansicht_id = Some(roh.parse::<i64>().map_err(|_| {
                        AppError::Validation(format!("ansicht_id ist keine Zahl: {roh}"))
                    })?);
                }
            }
            _ => {}
        }
    }

    let bytes = bytes.ok_or_else(|| AppError::Validation("Kein Bild im Upload".into()))?;
    let ecken = ecken.ok_or_else(|| AppError::Validation("Ecken fehlen".into()))?;
    bild::pruefe_groesse(bytes.len())?;
    let mime = bild::erkenne_bild_mime(&bytes)?;
    bild::pruefe_bereinigbar(&bytes, mime)?;
    let ecken = bild::normalisiere_ecken(&ecken)?;
    let name = match optional_max(name, "Name", bild::NAME_MAX)? {
        Some(n) => n,
        None => dateiname
            .as_deref()
            .map(bild::name_aus_dateiname)
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| "Bild-Hintergrund".into()),
    };
    // Ansicht muss zu diesem Einsatz gehören (LFH-738), sonst 404 — vor dem teuren Scan.
    crate::karten_ansicht::repo::pruefe_zugehoerig(&state.pool, einsatz_id, ansicht_id).await?;
    // AV-Scan (LFH-238): scan-vor-persist über denselben Seam wie der generische
    // Anhang-Upload (LFH-114) — schließt den bislang umgangenen Scan-Pfad. Ohne
    // konfigurierten clamd ein No-op; fail-closed bei unerreichbarem Scanner.
    crate::anhang::scan(crate::anhang::scan_config(), &bytes).await?;

    let a = bild_repo::anlegen(
        &state.pool,
        einsatz_id,
        ctx.benutzer.id,
        &name,
        mime,
        &bytes,
        &ecken,
        ansicht_id,
    )
    .await?;
    sse_bild(&state, einsatz_id);
    Ok((StatusCode::CREATED, Json(a)))
}

/// GET Download der Bytes. Nur Lesezugriff; Ownership über `laden_bytes(einsatz_id, id)`.
///
/// Ausgeliefert wird die bereinigte Fassung (LLH-1635): ohne EXIF/GPS, XMP, IPTC und Kommentare,
/// über dieselbe Bereinigung wie Anhänge (`anhang::metadaten`, LFH-747). Gespeichert bleibt das
/// Original; einen Original-Abruf gibt es für Kartenbilder nicht.
pub async fn herunterladen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lagekarte>,
    PfadParam((_eid, bild_id)): PfadParam<(i64, i64)>,
    req_headers: HeaderMap,
) -> Result<Response, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Cache-Kurzschluss (LFH-258): sha256-Meta aus der Metadaten-Tabelle; passt der
    // If-None-Match-Header, antworten wir 304, ohne eine Seite der Bilddaten zu lesen (die Bytes
    // liegen seit LFH-936 in `karte_hintergrundbild_daten`).
    let (name, mime, sha256) =
        bild_repo::meta_fuer_download(&state.pool, einsatz_id, bild_id).await?;
    // ETag trägt die Version der Bereinigung wie bei Anhängen: ändert sich die Bereinigung, holt
    // jeder Browser die neue Fassung.
    let etag = etag_von(&format!(
        "{sha256}.b{}",
        crate::anhang::metadaten::BEREINIGUNG_VERSION
    ));

    let mut headers = HeaderMap::new();
    headers.insert(
        header::ETAG,
        HeaderValue::from_str(&etag)
            .map_err(|e| AppError::Internal(format!("Ungültiger ETag: {e}")))?,
    );
    // Nicht `ASSET_CACHE_CONTROL` (immutable): die Fassung hängt an der Version der Bereinigung.
    // Revalidieren kostet nur ein 304 ohne BLOB.
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(BEREINIGT_CACHE_CONTROL),
    );

    if if_none_match_matcht(&req_headers, &etag) {
        return Ok((StatusCode::NOT_MODIFIED, headers).into_response());
    }

    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(&mime)
            .unwrap_or(HeaderValue::from_static("application/octet-stream")),
    );
    // Content-Disposition wie beim generischen Anhang-Download (LFH-238): geteilte
    // Infrastruktur, konsistentes `attachment` + korrekt kodierter Dateiname.
    headers.insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_str(&crate::anhang::content_disposition(&name))
            .map_err(|e| AppError::Internal(format!("Ungültiger Header: {e}")))?,
    );
    let (_, mime, daten) = bild_repo::laden_bytes(&state.pool, einsatz_id, bild_id).await?;
    let daten = bild::bereinigt(daten, &mime)?;
    Ok((headers, daten).into_response())
}

#[derive(Debug, Deserialize)]
pub struct BildPatchBody {
    pub name: Option<String>,
    pub ecken_json: Option<String>,
    pub opazitaet: Option<i64>,
    pub sichtbar: Option<bool>,
    pub reihenfolge: Option<i64>,
    /// Verschieben/Freigeben (LFH-320): absent = unverändert, `null` = auf alle Ansichten.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub ansicht_id: Option<Option<i64>>,
}

/// PATCH Stil/Geometrie ohne Neuupload. Schreibrecht + aktiv.
pub async fn aktualisieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lagekarte>,
    PfadParam((_eid, bild_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<BildPatchBody>,
) -> Result<Json<HintergrundbildAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    if let Some(o) = body.opazitaet {
        bild::pruefe_opazitaet(o)?;
    }
    let ecken_json = body
        .ecken_json
        .as_deref()
        .map(bild::normalisiere_ecken)
        .transpose()?;
    let name = pflicht_max_tri(body.name.as_deref(), "Name", bild::NAME_MAX)?;
    // Ansicht (LFH-738): nur das Setzen wird geprüft, `null` gibt auf alle Ansichten frei.
    crate::karten_ansicht::repo::pruefe_zugehoerig(
        &state.pool,
        einsatz_id,
        body.ansicht_id.flatten(),
    )
    .await?;

    let a = bild_repo::aktualisiere(
        &state.pool,
        einsatz_id,
        bild_id,
        BildPatch {
            name,
            ecken_json,
            opazitaet: body.opazitaet,
            sichtbar: body.sichtbar,
            reihenfolge: body.reihenfolge,
            ansicht_id: body.ansicht_id,
        },
    )
    .await?;
    sse_bild(&state, einsatz_id);
    Ok(Json(a))
}

/// DELETE (Hard-Delete). Schreibrecht + aktiv.
pub async fn loeschen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lagekarte>,
    PfadParam((_eid, bild_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    bild_repo::loeschen(&state.pool, einsatz_id, bild_id).await?;
    sse_bild(&state, einsatz_id);
    Ok(StatusCode::NO_CONTENT)
}
