//! Routen des Informationstelefons (LFH-554) unter `/api/incidents/{id}/staff/info-line`.
//!
//! Gates über `EinsatzLesezugriff<Infotelefon>` bzw. `EinsatzSchreibzugriff<Infotelefon>`: seit
//! i6k6mzed (design.md D3) ein eigenes Modul, der Pfad liegt unter `…/staff` (ADR-0085). Das
//! Erfassen nimmt `EinsatzSchreibfreigabe` und prüft den aktiven Einsatz erst nach dem Replay
//! einer `client_id` (LLH-2494, Muster Eintreffen): ein ohne Netz vorgemerkter Anruf kommt auch
//! nach dem Einsatzabschluss zurück, wenn der Server ihn schon hat.
//! Live: `LiveEvent::Infotelefon` nur mit Kennungen, nie mit Namen, Nummern oder Notizen.

use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::Deserialize;

use crate::app::AppState;
use crate::einsatz::kontext::{
    EinsatzKontext, EinsatzLesezugriff, EinsatzSchreibfreigabe, EinsatzSchreibzugriff,
};
use crate::einsatz::modul::Infotelefon;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::infotelefon::repo::{self, AnrufAenderung, AnrufEingabe, AnrufFilter, Bearbeitet};
use crate::infotelefon::{
    InfotelefonAnliegen, InfotelefonAnrufAnzeige, InfotelefonFassungAnzeige, InfotelefonStatus,
    InfotelefonZaehler,
};
use crate::live::LiveEvent;

fn sse(state: &AppState, einsatz_id: i64, id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Infotelefon, "anruf_id", id);
}

#[derive(Debug, Deserialize)]
pub struct ListParams {
    status: Option<String>,
    vor_zeit: Option<String>,
    vor_id: Option<i64>,
    nach_zeit: Option<String>,
    nach_id: Option<i64>,
    limit: Option<i64>,
}

/// Liest den Filter. Unbekannter Status → 400 (das Feld für sich), bei Liste und Zählung gleich.
fn parse_filter(status: Option<&str>) -> Result<AnrufFilter, AppError> {
    let status = crate::routes::support::parse_enum_opt(
        InfotelefonStatus::parse,
        status.map(str::trim).filter(|s| !s.is_empty()),
        "Ungültiger Status (erlaubt: offen, erledigt)",
    )?;
    Ok(AnrufFilter { status })
}

/// GET /api/incidents/{id}/staff/info-line — immer eine Seite, jüngster Eingang zuerst
/// (`status`, Cursor `vor_zeit` + `vor_id` für die Seite darunter oder `nach_zeit` + `nach_id`
/// für die Seite direkt darüber, `limit`; LLH-732, design.md D2, LLH-1886; Regeln über
/// [`crate::kommunikation::parse_fenster`]).
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Infotelefon>,
    Query(p): Query<ListParams>,
) -> Result<Json<Vec<InfotelefonAnrufAnzeige>>, AppError> {
    let filter = parse_filter(p.status.as_deref())?;
    let seite = crate::kommunikation::parse_fenster(
        p.vor_zeit.as_deref(),
        p.vor_id,
        p.nach_zeit.as_deref(),
        p.nach_id,
        p.limit,
    )?;
    Ok(Json(
        repo::list_page(&state.pool, ctx.einsatz.id, &filter, &seite).await?,
    ))
}

#[derive(Debug, Deserialize)]
pub struct CountParams {
    status: Option<String>,
}

/// GET /api/incidents/{id}/staff/info-line/counts — dieselbe Menge wie die Liste über alle
/// Seiten (LLH-732). Seitenparameter gehören nicht zum Filter und werden nicht gelesen.
pub async fn zaehler(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Infotelefon>,
    Query(p): Query<CountParams>,
) -> Result<Json<InfotelefonZaehler>, AppError> {
    let filter = parse_filter(p.status.as_deref())?;
    Ok(Json(
        repo::count(&state.pool, ctx.einsatz.id, &filter).await?,
    ))
}

/// GET /api/incidents/{id}/staff/info-line/{aid} — ein Anruf, 404 bei fremdem Einsatz. Für den
/// Deeplink auf einen Anruf außerhalb der geladenen Seiten.
pub async fn detail(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Infotelefon>,
    PfadParam((_eid, aid)): PfadParam<(i64, i64)>,
) -> Result<Json<InfotelefonAnrufAnzeige>, AppError> {
    Ok(Json(repo::laden(&state.pool, ctx.einsatz.id, aid).await?))
}

#[derive(Debug, Deserialize)]
pub struct AnrufAnlegen {
    /// Als `String`, damit ein unbekannter Wert eine benannte 400 liefert.
    anliegen: String,
    #[serde(default)]
    notiz: Option<String>,
    #[serde(default)]
    anrufer_name: Option<String>,
    #[serde(default)]
    rueckruf: Option<String>,
    #[serde(default)]
    rueckruf_noetig: bool,
    /// Fehlt = jetzt (Nachtragen einer früheren Uhrzeit ist möglich). Ein vorgemerkter Anruf
    /// trägt die Erfassungszeit (LLH-2494).
    #[serde(default)]
    eingang_at: Option<String>,
    /// Kennung des Geräts für das Nachsenden eines vorgemerkten Anrufs (LLH-2494).
    #[serde(default)]
    client_id: Option<String>,
}

/// POST /api/incidents/{id}/staff/info-line
///
/// Idempotent über `client_id` je Einsatz: eine Wiederholung liefert den gespeicherten Anruf,
/// auch am inzwischen abgeschlossenen Einsatz; ein NEUER Anruf dort bleibt 409. Am Gerät gehört
/// eine `client_id` der Person, die sie vergeben hat (409 sonst, LFH-892).
pub async fn anlegen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibfreigabe<Infotelefon>,
    headers: HeaderMap,
    JsonBody(req): JsonBody<AnrufAnlegen>,
) -> Result<(StatusCode, Json<InfotelefonAnrufAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let client_id = crate::routes::support::parse_client_id(req.client_id.as_deref())?;
    let anliegen = InfotelefonAnliegen::parse(&req.anliegen)
        .ok_or_else(|| AppError::Validation(format!("Unbekanntes Anliegen '{}'", req.anliegen)))?;
    let eingang_at = match req
        .eingang_at
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
    {
        Some(z) => crate::etb::normalisiere_zeit(z)?,
        None => crate::zeit::jetzt(),
    };
    let eingabe = AnrufEingabe {
        anliegen,
        notiz: req.notiz,
        anrufer_name: req.anrufer_name,
        rueckruf: req.rueckruf,
        rueckruf_noetig: req.rueckruf_noetig,
        eingang_at,
        client_id,
    };
    // Felder vor dem Replay und vor dem Zustand des Einsatzes (400/422 vor 409).
    repo::pruefe_eingabe(&eingabe)?;
    crate::routes::support::fordere_offline_queue_benutzer(&headers, &ctx.benutzer)?;
    // Replay vor dem Aktiv-Gate.
    if let Some(cid) = eingabe.client_id.as_deref() {
        if let Some(anruf) = repo::nach_client_id(&state.pool, einsatz_id, cid).await? {
            return anruf_replay(&state, &ctx, anruf);
        }
    }
    ctx.fordere_aktiv()?;
    let benutzer_id = ctx.benutzer.id;
    let id = match crate::write_retry!(&state.pool, |conn| {
        repo::anlegen_tx(conn, einsatz_id, benutzer_id, &eingabe).await
    }) {
        Ok(id) => id,
        Err(fehler) => {
            // Rennen zweier Tabs: der Unique-Index lehnt den zweiten ab; danach den Gewinner lesen.
            if let Some(cid) = eingabe.client_id.as_deref() {
                if let Some(anruf) = repo::nach_client_id(&state.pool, einsatz_id, cid).await? {
                    return anruf_replay(&state, &ctx, anruf);
                }
            }
            return Err(fehler);
        }
    };
    sse(&state, einsatz_id, id);
    Ok((
        StatusCode::CREATED,
        Json(repo::laden(&state.pool, einsatz_id, id).await?),
    ))
}

/// Wiederholung eines schon erfassten Anrufs: der gespeicherte Anruf, am Gerät nur für die
/// Person, die ihn erfasst hat.
fn anruf_replay(
    state: &AppState,
    ctx: &EinsatzKontext,
    anruf: InfotelefonAnrufAnzeige,
) -> Result<(StatusCode, Json<InfotelefonAnrufAnzeige>), AppError> {
    if ctx.geraet.is_some() && anruf.angelegt_von_id != ctx.benutzer.id {
        return Err(AppError::Conflict("client_id bereits vergeben".into()));
    }
    sse(state, anruf.einsatz_id, anruf.id);
    Ok((StatusCode::CREATED, Json(anruf)))
}

#[derive(Debug, Deserialize)]
pub struct AnrufStatusSetzen {
    status: String,
}

/// POST /api/incidents/{id}/staff/info-line/{aid}/status — Rückruf erledigen oder öffnen.
pub async fn status_setzen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Infotelefon>,
    PfadParam((_eid, aid)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<AnrufStatusSetzen>,
) -> Result<Json<InfotelefonAnrufAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let ziel = InfotelefonStatus::parse(&req.status).ok_or_else(|| {
        AppError::Validation(format!(
            "Unbekannter Status '{}' (erlaubt: offen, erledigt)",
            req.status
        ))
    })?;
    let benutzer_id = ctx.benutzer.id;
    crate::write_retry!(&state.pool, |conn| {
        repo::status_tx(conn, einsatz_id, aid, benutzer_id, ziel).await
    })?;
    sse(&state, einsatz_id, aid);
    Ok(Json(repo::laden(&state.pool, einsatz_id, aid).await?))
}

#[derive(Debug, Deserialize)]
pub struct AnrufBearbeiten {
    /// Als `String`, damit ein unbekannter Wert eine benannte 400 liefert.
    anliegen: String,
    #[serde(default)]
    notiz: Option<String>,
    #[serde(default)]
    anrufer_name: Option<String>,
    #[serde(default)]
    rueckruf: Option<String>,
    eingang_at: String,
    /// Die Fassung, auf der die Person gearbeitet hat (409, wenn inzwischen eine neuere gilt).
    fassung: i64,
}

/// PATCH /api/incidents/{id}/staff/info-line/{aid} — einen Anruf bearbeiten (LLH-2311): die ganze
/// bearbeitbare Fassung (Anliegen, Notiz, Name, Rückrufnummer, Eingang) samt `fassung`. Leere
/// Freitexte löschen die Angabe. Die bisherige Fassung bleibt abrufbar (`…/versions`). Ändert
/// Bestehendes und bleibt online (ADR-0008): keine `client_id`, kein Antrag am Spiegel.
pub async fn bearbeiten(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Infotelefon>,
    PfadParam((_eid, aid)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<AnrufBearbeiten>,
) -> Result<Json<InfotelefonAnrufAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let anliegen = InfotelefonAnliegen::parse(&req.anliegen)
        .ok_or_else(|| AppError::Validation(format!("Unbekanntes Anliegen '{}'", req.anliegen)))?;
    let eingang_at = crate::etb::normalisiere_zeit(req.eingang_at.trim())?;
    let aenderung = AnrufAenderung {
        anliegen,
        notiz: req.notiz,
        anrufer_name: req.anrufer_name,
        rueckruf: req.rueckruf,
        eingang_at,
        fassung: req.fassung,
    };
    repo::pruefe_aenderung(&aenderung)?;
    let benutzer_id = ctx.benutzer.id;
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        repo::bearbeiten_tx(conn, einsatz_id, aid, benutzer_id, &aenderung).await
    })?;
    if ergebnis == Bearbeitet::Geaendert {
        sse(&state, einsatz_id, aid);
    }
    Ok(Json(repo::laden(&state.pool, einsatz_id, aid).await?))
}

/// GET /api/incidents/{id}/staff/info-line/{aid}/versions — die abgelösten Fassungen eines Anrufs,
/// älteste zuerst (LLH-2311). Personenbezogen wie der Anruf; 404 bei fremdem Einsatz.
pub async fn fassungen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Infotelefon>,
    PfadParam((_eid, aid)): PfadParam<(i64, i64)>,
) -> Result<Json<Vec<InfotelefonFassungAnzeige>>, AppError> {
    Ok(Json(
        repo::fassungen(&state.pool, ctx.einsatz.id, aid).await?,
    ))
}
