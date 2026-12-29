//! Übung und Übungsuhr steuern (LLH-2715, ADR-0205). Jede Route trägt das Recht „Übung leiten“
//! (`EinsatzLeitungszugriff<UebungLeiten>`, Geräte nie). Alle Wechsel außer Beenden laufen durch
//! den Prüfpunkt `uebung::check_uebungseinsatz` in der Schreibtransaktion. Gelesen wird die Uhr
//! über den Einsatzkopf (`EinsatzAnzeige.exercise`); jeder Wechsel meldet ihn neu.

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::app::AppState;
use crate::einsatz::kontext::{EinsatzLeitungszugriff, EinsatzLesezugriff};
use crate::einsatz::recht::{EinsatzRecht, UebungLeiten};
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::routes::einsatz::kopf_geaendert;
use crate::uebung::auswertung::{
    self, ErfasstZuordnung, ReaktionSetzen, UebungAuswertung, UebungEintrag,
};
use crate::uebung::besetzung::{self, RollenZuordnung, UebungBesetzung};
use crate::uebung::drehbuch::format::Reaktion;
use crate::uebung::drehbuch::{repo as drehbuch_repo, DrehbuchKopf};
use crate::uebung::einlage::{self, EinlageAusgabe, UebungEinlagen};
use crate::uebung::{self, repo, UebungAnzeige, UebungEnde};

/// Höchste Übungszeit, auf die gesprungen werden darf: 30 Tage.
pub const UEBUNGSZEIT_MAX_MS: i64 = 30 * 24 * 60 * 60 * 1000;

crate::wire_enum::wire_enum! {
    /// Sprungziel von `POST …/exercise/jump` statt einer Übungszeit (LLH-2717).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
    pub enum SprungZiel {
        /// Die nächste offene Einlage nach der Übungszeit jetzt.
        NaechsteEinlage => "next_inject",
    }
}

/// Body von `POST …/exercise/jump`: die neue Übungszeit (nur vorwärts) oder ein Ziel, genau eins.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExerciseJump {
    #[serde(default)]
    pub exercise_time_ms: Option<i64>,
    #[serde(default)]
    pub to: Option<SprungZiel>,
}

/// Body von `PUT …/exercise/injects/{nr}/output`: der Ausgabeweg, `null` = Vorgabe.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct InjectOutput {
    pub output: Option<EinlageAusgabe>,
}

/// Body von `PUT …/exercise/self-run`.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExerciseSelfRun {
    pub self_run: bool,
}

/// Body von `POST …/exercise` (LLH-2716, optional): ein Drehbuch der Org und die Zuordnung seiner
/// Rollen zu den Stellen des Einsatzes. Ohne Body eine Übung ohne Drehbuch.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExercisePrepare {
    pub script_id: i64,
    #[serde(default)]
    pub cast: Vec<RollenZuordnung>,
}

/// Body von `PUT …/exercise/cast/{nr}/played` (LLH-2718): `true` = die App spielt die Stelle,
/// `false` = Menschen besetzen sie.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExercisePlayed {
    pub played: bool,
}

/// Body von `PUT …/exercise/language-model` (LLH-2723): `true` = das Sprachmodell der Org
/// formuliert den Wortlaut der gespielten Stellen, `false` = Textbausteine.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExerciseLanguageModel {
    pub enabled: bool,
}

/// Body von `PUT …/exercise/cast`: die neue Zuordnung, solange die Übung vorbereitet ist.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ExerciseCast {
    pub cast: Vec<RollenZuordnung>,
}

/// POST /api/incidents/{id}/exercise — Übung vorbereiten (Uhr bei T+0, steht), optional mit
/// Drehbuch und Zuordnung (LLH-2716).
pub async fn vorbereiten(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    body: Option<JsonBody<ExercisePrepare>>,
) -> Result<(StatusCode, Json<UebungAnzeige>), AppError> {
    let id = ctx.einsatz.id;
    let benutzer_id = ctx.benutzer.id;
    // Das Drehbuch gehört der Org des Einsatzes; ein fremdes ist unbekannt (422, nicht 404, weil
    // der Einsatz selbst gefunden ist).
    let drehbuch = match &body {
        Some(JsonBody(b)) => {
            match drehbuch_repo::laden(&state.pool, ctx.einsatz.org_id, b.script_id).await {
                Ok(d) => Some((d.script, b.cast.clone())),
                Err(AppError::NotFound) => {
                    return Err(AppError::UnprocessableEntity("Unbekanntes Drehbuch".into()))
                }
                Err(e) => return Err(e),
            }
        }
        None => None,
    };
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        let mit = drehbuch.as_ref().map(|(d, z)| (d, z.as_slice()));
        repo::vorbereiten(conn, &merkmal, Some(benutzer_id), mit).await
    })?;
    kopf_geaendert(&state, id).await;
    Ok((StatusCode::CREATED, Json(anzeige)))
}

/// POST /api/incidents/{id}/exercise/start — die vorbereitete Übung starten.
pub async fn starten(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<Json<UebungAnzeige>, AppError> {
    let id = ctx.einsatz.id;
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        repo::starten(conn, &merkmal, Utc::now()).await
    })?;
    kopf_geaendert(&state, id).await;
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/exercise/pause — die Uhr anhalten.
pub async fn anhalten(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<Json<UebungAnzeige>, AppError> {
    let id = ctx.einsatz.id;
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        repo::anhalten(conn, &merkmal, Utc::now()).await
    })?;
    kopf_geaendert(&state, id).await;
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/exercise/resume — die angehaltene Uhr fortsetzen.
pub async fn fortsetzen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<Json<UebungAnzeige>, AppError> {
    let id = ctx.einsatz.id;
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        repo::fortsetzen(conn, &merkmal, Utc::now()).await
    })?;
    kopf_geaendert(&state, id).await;
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/exercise/jump — auf eine Übungszeit springen (nur vorwärts).
pub async fn springen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    JsonBody(body): JsonBody<ExerciseJump>,
) -> Result<Json<UebungAnzeige>, AppError> {
    match (body.exercise_time_ms, body.to) {
        (Some(ms), None) if !(0..=UEBUNGSZEIT_MAX_MS).contains(&ms) => {
            return Err(AppError::Validation(format!(
                "Die Übungszeit liegt zwischen 0 und {} Stunden",
                UEBUNGSZEIT_MAX_MS / 3_600_000
            )));
        }
        (Some(_), None) | (None, Some(_)) => {}
        _ => {
            return Err(AppError::Validation(
                "Entweder exercise_time_ms oder to".into(),
            ))
        }
    }
    let id = ctx.einsatz.id;
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        let jetzt = Utc::now();
        let ziel = match (body.exercise_time_ms, body.to) {
            (Some(ms), _) => ms,
            (None, _) => einlage::naechste_einlage_ms(conn, &merkmal, jetzt)
                .await?
                .ok_or_else(|| {
                    AppError::UnprocessableEntity("Es kommt keine Einlage mehr".into())
                })?,
        };
        repo::springen(conn, &merkmal, ziel, jetzt).await
    })?;
    kopf_geaendert(&state, id).await;
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/exercise/end — die offene Übung beenden. Geht ohne Prüfpunkt, auch
/// bei ausgeschaltetem Trainingsmodus oder geänderter Einsatzart; am Spiegel 409 wie jeder
/// Schreibweg dort. Ohne offene Übung 422.
pub async fn beenden(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<StatusCode, AppError> {
    let id = ctx.einsatz.id;
    if ctx.einsatz.spiegel.spiegel_ist {
        return Err(AppError::Conflict(
            "Den Einsatz führt eine andere Instanz".into(),
        ));
    }
    let beendet = crate::write_retry!(&state.pool, |conn| {
        repo::beenden(conn, id, UebungEnde::Manuell, Utc::now()).await
    })?;
    if !beendet {
        return Err(AppError::UnprocessableEntity(
            "Keine offene Übung; Beenden geht nicht".into(),
        ));
    }
    kopf_geaendert(&state, id).await;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /api/incidents/{id}/exercise/scripts — Auswahl der Drehbücher der Org beim Vorbereiten
/// (LLH-2716): nur Kopf, Rollen und Zähler, keine Einlagen.
pub async fn drehbuecher(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<Json<Vec<DrehbuchKopf>>, AppError> {
    Ok(Json(
        drehbuch_repo::liste(&state.pool, ctx.einsatz.org_id).await?,
    ))
}

/// GET /api/incidents/{id}/exercise/cast — Drehbuch und Besetzung der offenen Übung (LLH-2716);
/// 404 ohne offene Übung.
pub async fn besetzung_lesen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<Json<UebungBesetzung>, AppError> {
    let b = {
        let mut conn = state.pool.acquire().await?;
        besetzung::laden(&mut conn, ctx.einsatz.id)
            .await?
            .ok_or(AppError::NotFound)?
    };
    mit_sprachmodell(&state, ctx.einsatz.org_id, b).await
}

/// Die Besetzung mit der Angabe, ob die Org ein Sprachmodell hat (LLH-2723): nur ja/nein, nichts
/// von der Anbindung.
async fn mit_sprachmodell(
    state: &AppState,
    org_id: i64,
    mut b: UebungBesetzung,
) -> Result<Json<UebungBesetzung>, AppError> {
    b.language_model_available =
        crate::lagebericht::vorformulieren::is_verfuegbar(&state.pool, org_id).await?;
    Ok(Json(b))
}

/// PUT /api/incidents/{id}/exercise/language-model — „Sprachmodell formuliert“ an oder aus
/// (LLH-2723), auch während die Übung läuft; keine offene Übung 422.
pub async fn sprachmodell_setzen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    JsonBody(body): JsonBody<ExerciseLanguageModel>,
) -> Result<Json<UebungBesetzung>, AppError> {
    let id = ctx.einsatz.id;
    let b = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        besetzung::sprachmodell_setzen(conn, &merkmal, body.enabled).await
    })?;
    kopf_geaendert(&state, id).await;
    mit_sprachmodell(&state, ctx.einsatz.org_id, b).await
}

/// PUT /api/incidents/{id}/exercise/cast — Zuordnung der Rollen ändern, solange die Übung
/// vorbereitet ist (LLH-2716).
pub async fn besetzung_aendern(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    JsonBody(body): JsonBody<ExerciseCast>,
) -> Result<Json<UebungBesetzung>, AppError> {
    let id = ctx.einsatz.id;
    let b = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        besetzung::zuordnung_aendern(conn, &merkmal, &body.cast).await
    })?;
    // Wer die Übung sonst noch leitet, sieht die neue Zuordnung über den Kopf (`einsatz`).
    kopf_geaendert(&state, id).await;
    mit_sprachmodell(&state, ctx.einsatz.org_id, b).await
}

/// PUT /api/incidents/{id}/exercise/cast/{nr}/played — eine Stelle gespielt oder besetzt
/// (LLH-2718), auch während die Übung läuft. Ein ETB-Eintrag hält den Wechsel fest; keine offene
/// Übung 422, unbekannte Rolle 404.
pub async fn gespielt_setzen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    PfadParam((_, nr)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<ExercisePlayed>,
) -> Result<Json<UebungBesetzung>, AppError> {
    let id = ctx.einsatz.id;
    let von = ctx.benutzer.id;
    let (etb_id, b) = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        let etb_id =
            uebung::spieler::gespielt_setzen(conn, &merkmal, nr, body.played, Utc::now(), von)
                .await?;
        let b = besetzung::laden(conn, id)
            .await?
            .ok_or_else(|| AppError::Internal("Übung nach dem Umschalten verschwunden".into()))?;
        Ok::<_, AppError>((etb_id, b))
    })?;
    if let Some(etb_id) = etb_id {
        state.live.publiziere(id, etb_id);
    }
    kopf_geaendert(&state, id).await;
    mit_sprachmodell(&state, ctx.einsatz.org_id, b).await
}

// ── Regie: Einlagen (LLH-2717) ───────────────────────────────────────────────────────────────

/// Einlagen der offenen Übung nach einer Änderung, für die Antwort.
async fn einlagen_lesen(state: &AppState, id: i64) -> Result<Json<UebungEinlagen>, AppError> {
    let mut conn = state.pool.acquire().await?;
    einlage::laden(&mut conn, id)
        .await?
        .map(Json)
        .ok_or(AppError::NotFound)
}

/// GET /api/incidents/{id}/exercise/injects — Einlagen der offenen Übung mit Zustand, Ausgabeweg,
/// Wortlaut, Regie-Notiz und erwarteter Reaktion, nur für die Regie; 404 ohne offene Übung.
pub async fn einlagen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
) -> Result<Json<UebungEinlagen>, AppError> {
    einlagen_lesen(&state, ctx.einsatz.id).await
}

/// POST /api/incidents/{id}/exercise/injects/{nr}/play — „Jetzt einspielen“ (digital: die App legt
/// eine Meldung an) bzw. „Vorgelesen“ (Sprechzettel). Schon erledigt 422.
pub async fn einspielen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    PfadParam((_, nr)): PfadParam<(i64, i64)>,
) -> Result<Json<UebungEinlagen>, AppError> {
    let id = ctx.einsatz.id;
    let von = ctx.benutzer.id;
    let eingespielt = crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        einlage::einspielen(conn, &merkmal, nr, Some(von), Utc::now()).await
    })?;
    uebung::takt::zustellen(&state, id, &[eingespielt]).await;
    einlagen_lesen(&state, id).await
}

/// POST /api/incidents/{id}/exercise/injects/{nr}/skip — „Überspringen“.
pub async fn ueberspringen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    PfadParam((_, nr)): PfadParam<(i64, i64)>,
) -> Result<Json<UebungEinlagen>, AppError> {
    let id = ctx.einsatz.id;
    let von = ctx.benutzer.id;
    crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        einlage::ueberspringen(conn, &merkmal, nr, Some(von), Utc::now()).await
    })?;
    uebung::takt::zustellen(&state, id, &[]).await;
    einlagen_lesen(&state, id).await
}

/// POST /api/incidents/{id}/exercise/injects/{nr}/reopen — eine übersprungene Einlage wieder
/// aufnehmen; eine eingespielte 422.
pub async fn wieder_aufnehmen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    PfadParam((_, nr)): PfadParam<(i64, i64)>,
) -> Result<Json<UebungEinlagen>, AppError> {
    let id = ctx.einsatz.id;
    crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        einlage::wieder_aufnehmen(conn, &merkmal, nr).await
    })?;
    uebung::takt::zustellen(&state, id, &[]).await;
    einlagen_lesen(&state, id).await
}

/// PUT /api/incidents/{id}/exercise/injects/{nr}/output — Ausgabeweg einer offenen Einlage.
pub async fn ausgabe_setzen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    PfadParam((_, nr)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<InjectOutput>,
) -> Result<Json<UebungEinlagen>, AppError> {
    let id = ctx.einsatz.id;
    crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        einlage::ausgabe_setzen(conn, &merkmal, nr, body.output).await
    })?;
    uebung::takt::zustellen(&state, id, &[]).await;
    einlagen_lesen(&state, id).await
}

/// PUT /api/incidents/{id}/exercise/self-run — Selbstlauf: ohne Übungsleitung gehen alle Einlagen
/// digital zur Zeit ein.
pub async fn selbstlauf(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    JsonBody(body): JsonBody<ExerciseSelfRun>,
) -> Result<Json<UebungEinlagen>, AppError> {
    let id = ctx.einsatz.id;
    crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        einlage::selbstlauf_setzen(conn, &merkmal, body.self_run).await
    })?;
    uebung::takt::zustellen(&state, id, &[]).await;
    einlagen_lesen(&state, id).await
}

// ── Auswertung (LLH-2724) ────────────────────────────────────────────────────────────────────
//
// Lesen geht auch nach dem Ende und nach dem Abschluss des Einsatzes und am Spiegel: Lese-Gate
// plus das Recht „Übung leiten“ im Rumpf (Geräte haben es nie). Schreiben wie die übrige Regie.

/// GET /api/incidents/{id}/exercises — die Übungen des Einsatzes, auch beendete, neueste zuerst.
pub async fn uebungen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<Vec<UebungEintrag>>, AppError> {
    ctx.fordere_recht(EinsatzRecht::Exercise)?;
    let mut conn = state.pool.acquire().await?;
    Ok(Json(auswertung::uebungen(&mut conn, ctx.einsatz.id).await?))
}

async fn auswertung_lesen(
    state: &AppState,
    id: i64,
    uebung_id: i64,
) -> Result<Json<UebungAuswertung>, AppError> {
    let mut conn = state.pool.acquire().await?;
    Ok(Json(
        auswertung::auswerten(&mut conn, id, uebung_id, Utc::now()).await?,
    ))
}

/// GET /api/incidents/{id}/exercises/{uid}/evaluation — Auswertung der Übung: Zusammenfassung,
/// Einlagen, Ereignisse gespielter Stellen, Kandidaten für „erfasst“. Keine Namen.
pub async fn auswertung(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
    PfadParam((_, uebung_id)): PfadParam<(i64, i64)>,
) -> Result<Json<UebungAuswertung>, AppError> {
    ctx.fordere_recht(EinsatzRecht::Exercise)?;
    auswertung_lesen(&state, ctx.einsatz.id, uebung_id).await
}

/// PUT /api/incidents/{id}/exercises/{uid}/evaluation/injects/{nr}/captured — die Regie ordnet
/// einer vorgelesenen Einlage die erfasste Meldung bzw. den ETB-Eintrag zu, setzt „nicht erfasst“
/// oder kehrt mit leerem Body-Objekt zum Vorschlag zurück.
pub async fn erfasst_setzen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    PfadParam((_, uebung_id, nr)): PfadParam<(i64, i64, i64)>,
    JsonBody(body): JsonBody<ErfasstZuordnung>,
) -> Result<Json<UebungAuswertung>, AppError> {
    let id = ctx.einsatz.id;
    crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        auswertung::erfasst_setzen(conn, &merkmal, uebung_id, nr, &body).await
    })?;
    auswertung_lesen(&state, id, uebung_id).await
}

/// PUT /api/incidents/{id}/exercises/{uid}/evaluation/injects/{nr}/reactions/{kind} — eine
/// erwartete Reaktion von Hand auf erfüllt oder offen, mit Notiz; ohne `met` gilt die Regel.
pub async fn reaktion_setzen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<UebungLeiten>,
    PfadParam((_, uebung_id, nr, art)): PfadParam<(i64, i64, i64, String)>,
    JsonBody(body): JsonBody<ReaktionSetzen>,
) -> Result<Json<UebungAuswertung>, AppError> {
    let art = Reaktion::parse(&art).ok_or(AppError::NotFound)?;
    let id = ctx.einsatz.id;
    crate::write_retry!(&state.pool, |conn| {
        let merkmal = uebung::check_uebungseinsatz(conn, id).await?;
        auswertung::reaktion_setzen(conn, &merkmal, uebung_id, nr, art, &body, Utc::now()).await
    })?;
    auswertung_lesen(&state, id, uebung_id).await
}
