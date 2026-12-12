//! HTTP-Routen von Web Push (LLH-1223, design.md D3/D5; Spec `web-push`).
//!
//! GET    /api/web-push      — öffentlicher Schlüssel und ob diese Sitzung ein Abo hat
//! PUT    /api/web-push/subscription  — Abo dieses Browsers für diese Sitzung anmelden, samt der Wahl
//!                             „Mit Absender und Wortlaut“ und der stummen Arten des Geräts (204)
//! DELETE /api/web-push/subscription  — Abo dieser Sitzung abmelden (idempotent, 204)
//!
//! Ohne `--web-push` antworten alle drei 404 wie ein unbekannter Pfad. Das Abo hängt an der
//! Sitzung aus dem Cookie; Gerätesitzungen erreichen die Routen nicht (keine Routenliste, 403).

use crate::app::AppState;
use crate::auth::session::{hash_token, CurrentUser, SitzungsCookie};
use crate::benachrichtigung::BenachrichtigungArt;
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::instanz::spiegel::hinweis::Kanal;
use crate::web_push::krypto::{b64_lesen, browser_schluessel, AUTH_LAENGE};
use crate::web_push::{endpunkt_pruefen, repo, WebPush};
use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Höchstlänge eines Endpunkts. Die Dienste liefern heute unter 600 Zeichen.
pub const ENDPOINT_MAX: usize = 2048;

/// Stand von Web Push für diese Sitzung.
#[derive(Debug, Serialize, ToSchema)]
pub struct WebPushStand {
    /// Öffentlicher Schlüssel der Instanz (Base64url, unkomprimierter P-256-Punkt) für
    /// `pushManager.subscribe({ applicationServerKey })`.
    pub schluessel: String,
    /// Diese Sitzung hat ein Abo.
    pub angemeldet: bool,
    /// Das Abo dieser Sitzung zeigt Absender und Wortlaut (LLH-1369); ohne Abo `false`.
    pub inhalt: bool,
    /// Die stummen Eingangsarten am Abo dieser Sitzung (LLH-1482), in Katalogreihenfolge; ohne
    /// Abo leer.
    pub stumm: Vec<BenachrichtigungArt>,
    /// Push für diesen Nutzer läuft über einen gekoppelten Hub, der sein Konto kennt (LLH-1495,
    /// Spec `web-push`, „Push-Einstellung am gekoppelten ELW verweist auf den Hub“): statt des
    /// Schalters ein Hinweis mit Link; ein neues Abo lehnt der Server mit 422 ab.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ueber_hub: Option<PushUeberHub>,
}

/// Der Hub, über den Push läuft.
#[derive(Debug, Serialize, ToSchema)]
pub struct PushUeberHub {
    /// Name der Instanz, wie sie sich meldet.
    pub name: String,
    /// Adresse, unter der diese Instanz den Hub erreicht.
    pub adresse: String,
}

/// Der Hub, über den dieser Nutzer Push im Kanal `kanal` bekommt (LLH-2040: je Kanal getrennt).
pub(crate) async fn ueber_hub(
    state: &AppState,
    benutzer_id: i64,
    kanal: Kanal,
) -> Result<Option<PushUeberHub>, AppError> {
    let mut conn = state.pool.acquire().await?;
    Ok(
        crate::instanz::spiegel::hinweis::push_hub_fuer(&mut conn, benutzer_id, kanal)
            .await?
            .map(|(name, adresse)| PushUeberHub { name, adresse }),
    )
}

/// Höchstzahl der Einträge in `stumm`; mehr Arten gibt es nicht.
pub const STUMM_MAX: usize = BenachrichtigungArt::ALLE.len();

/// Abo eines Browsers, wie `PushSubscription.toJSON()` es liefert (`keys` flach gelegt).
#[derive(Debug, Deserialize)]
pub struct AboAnmeldung {
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
    /// „Mit Absender und Wortlaut“ (LLH-1369); fehlt es, bleibt das Abo ohne Inhalt.
    #[serde(default)]
    pub inhalt: bool,
    /// „Stumm auf diesem Gerät“ (LLH-1482): Wire-Werte der stummen Eingangsarten; fehlt es,
    /// ist keine stumm. Unbekannte Werte, Alarme und andere nicht stellbare Arten fallen still
    /// weg: ein abgelehntes Abo nähme dem Gerät auch die Alarme.
    #[serde(default)]
    pub stumm: Vec<String>,
}

fn web_push(state: &AppState) -> Result<&WebPush, AppError> {
    state.live.web_push().ok_or(AppError::NotFound)
}

/// Der Hash des Sitzungstokens; `CurrentUser` hat das Cookie schon geprüft.
fn sitzung(cookie: &SitzungsCookie) -> Result<String, AppError> {
    cookie
        .0
        .as_deref()
        .map(hash_token)
        .ok_or(AppError::Unauthorized)
}

/// GET /api/web-push
pub async fn stand(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    cookie: SitzungsCookie,
) -> Result<Json<WebPushStand>, AppError> {
    let wp = web_push(&state)?;
    let abo = repo::abo_wahl(&state.pool, &sitzung(&cookie)?).await?;
    let angemeldet = abo.is_some();
    let wahl = abo.unwrap_or_default();
    Ok(Json(WebPushStand {
        schluessel: wp.oeffentlicher_schluessel(),
        angemeldet,
        inhalt: wahl.inhalt,
        stumm: repo::stumm_bereinigt(&wahl.stumm),
        ueber_hub: ueber_hub(&state, benutzer.id, Kanal::WebPush).await?,
    }))
}

/// PUT /api/web-push/subscription — 400, wenn Endpunkt oder Schlüssel für sich nicht taugen (keine URL,
/// kein bekannter Push-Dienst, kein P-256-Punkt, mehr stumme Arten als es Arten gibt); dasselbe
/// Browserprofil hängt sein Abo an diese Sitzung um.
pub async fn anmelden(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    cookie: SitzungsCookie,
    JsonBody(req): JsonBody<AboAnmeldung>,
) -> Result<StatusCode, AppError> {
    let wp = web_push(&state)?;
    let endpoint = req.endpoint.trim();
    if endpoint.chars().count() > ENDPOINT_MAX {
        return Err(AppError::Validation(format!(
            "Endpunkt darf höchstens {ENDPOINT_MAX} Zeichen lang sein"
        )));
    }
    endpunkt_pruefen(endpoint, wp.dienste()).map_err(|g| AppError::Validation(g.into()))?;
    let p256dh = b64_lesen(req.p256dh.trim())
        .ok_or_else(|| AppError::Validation("p256dh ist kein Base64url".into()))?;
    browser_schluessel(&p256dh)
        .map_err(|_| AppError::Validation("p256dh ist kein P-256-Schlüssel".into()))?;
    let auth = b64_lesen(req.auth.trim())
        .ok_or_else(|| AppError::Validation("auth ist kein Base64url".into()))?;
    if auth.len() != AUTH_LAENGE {
        return Err(AppError::Validation("auth muss 16 Byte lang sein".into()));
    }
    if req.stumm.len() > STUMM_MAX {
        return Err(AppError::Validation(format!(
            "stumm darf höchstens {STUMM_MAX} Arten nennen"
        )));
    }
    let stumm: Vec<BenachrichtigungArt> = req
        .stumm
        .iter()
        .filter_map(|a| BenachrichtigungArt::parse(a))
        .collect();
    // Gekoppelter ELW (LLH-1495, design.md D7): ein Zustand, nicht das Feld, also 422. Bestehende
    // Abos bleiben und gelten nach dem Entkoppeln wieder.
    if let Some(hub) = ueber_hub(&state, benutzer.id, Kanal::WebPush).await? {
        return Err(AppError::UnprocessableEntity(format!(
            "Push läuft über {}.",
            hub.name
        )));
    }
    // Normalisiert speichern: ohne Auffüllung, wie der Versand sie liest.
    repo::anmelden(
        &state.pool,
        benutzer.id,
        &sitzung(&cookie)?,
        endpoint,
        &crate::web_push::krypto::b64(&p256dh),
        &crate::web_push::krypto::b64(&auth),
        &repo::Wahl {
            inhalt: req.inhalt,
            stumm,
        },
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// DELETE /api/web-push/subscription
pub async fn abmelden(
    State(state): State<AppState>,
    CurrentUser(_benutzer): CurrentUser,
    cookie: SitzungsCookie,
) -> Result<StatusCode, AppError> {
    web_push(&state)?;
    repo::abmelden(&state.pool, &sitzung(&cookie)?).await?;
    Ok(StatusCode::NO_CONTENT)
}
