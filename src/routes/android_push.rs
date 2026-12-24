//! HTTP-Routen der Android-Meldungen bei geschlossener App (LLH-2633, ADR-0197).
//!
//! GET    /api/android-push?kennung=…       — Stand dieses Geräts (Anmeldung samt Bindung an diese
//!                                            Sitzung, Wahl)
//! PUT    /api/android-push/registration    — Gerät für diese Sitzung anmelden, samt Wahl „Mit
//!                                            Absender und Wortlaut“ und stummer Arten (204)
//! DELETE /api/android-push/registration    — eigene Anmeldung abmelden (idempotent, 204)
//! POST   /api/android-push/unregister      — ohne Sitzung, gegen das Geheimnis (immer 204)
//! GET    /api/android-push/live?kennung=…  — Strom des Dauerdiensts, ohne Sitzung, mit
//!                                            `Authorization: Bearer <geheimnis>`
//!
//! Wie iOS-Push hängt die Anmeldung an Konto und Gerät (`kennung`), nicht an der Sitzung; die
//! Sitzung merkt sich die Zeile nur, damit Logout und „Sitzungen beenden“ sie mitnehmen.
//! Gerätesitzungen erreichen die Routen mit Sitzung nicht (keine Routenliste, 403). Kein Schalter
//! am Server: der Weg braucht keinen Dienst außerhalb.

use crate::android_push::{repo, AndroidPushEreignis};
use crate::app::AppState;
use crate::auth::session::{hash_token, CurrentUser, SitzungsCookie};
use crate::auth::Benutzer;
use crate::benachrichtigung::{
    BenachrichtigungArt, BenachrichtigungEreignis, BenachrichtigungStufe,
};
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::live::strom;
use crate::routes::web_push::STUMM_MAX;
use crate::web_push::krypto::b64_lesen;
use crate::web_push::repo::{stumm_bereinigt, Wahl};
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::convert::Infallible;
use std::time::Duration;
use tokio_stream::StreamExt;
use utoipa::ToSchema;

/// Länge des Geheimnisses: 32 Byte, als Base64url erzeugt vom Gerät.
const GEHEIMNIS_BYTES: usize = 32;
/// Ströme je Anmeldung: einer, und einer zum Überlappen beim Neuverbinden.
const STROEME_JE_GERAET: usize = 2;
/// Takt, in dem ein Strom prüft, ob seine Anmeldung noch besteht (abgemeldet, Logout, Konto
/// deaktiviert); danach endet er, und das Gerät erfährt es beim Neuverbinden (401).
const PRUEF_TAKT: Duration = Duration::from_secs(60);
/// Eigener Schlüsselraum der Stromzulassung: Benutzer zählen positiv, Helfergeräte klein negativ.
const ZULASSUNG_BASIS: i64 = i64::MIN / 2;

/// Stand der Android-Meldungen für dieses Gerät.
#[derive(Debug, Serialize, ToSchema)]
pub struct AndroidPushStand {
    /// Dieses Gerät ist für den angemeldeten Nutzer angemeldet.
    pub angemeldet: bool,
    /// Die Anmeldung hängt an der Sitzung dieser Anfrage; nur dann nimmt ein Logout sie mit.
    pub an_dieser_sitzung: bool,
    /// Die Anmeldung zeigt Absender und Wortlaut; ohne Anmeldung `false`.
    pub inhalt: bool,
    /// Die stummen Eingangsarten dieses Geräts, in Katalogreihenfolge; ohne Anmeldung leer.
    pub stumm: Vec<BenachrichtigungArt>,
}

#[derive(Debug, Deserialize)]
pub struct KennungAbfrage {
    pub kennung: String,
}

#[derive(Debug, Deserialize)]
pub struct StromAbfrage {
    pub kennung: String,
    /// Die letzte Benachrichtigung, die das Gerät kennt; jüngere offene reicht der Strom nach.
    #[serde(default)]
    pub seit: Option<i64>,
}

/// Anmeldung eines Geräts.
#[derive(Debug, Deserialize)]
pub struct AndroidPushAnmeldung {
    /// Zufällige UUID, die die App je Server erzeugt und behält.
    pub kennung: String,
    /// 32 Byte als Base64url: das Geheimnis, mit dem der Dauerdienst sich ausweist.
    pub geheimnis: String,
    #[serde(default)]
    pub inhalt: bool,
    #[serde(default)]
    pub stumm: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct KennungBody {
    pub kennung: String,
}

#[derive(Debug, Deserialize)]
pub struct AbmeldenBody {
    pub kennung: String,
    pub geheimnis: String,
}

fn sitzung(cookie: &SitzungsCookie) -> Result<String, AppError> {
    cookie
        .0
        .as_deref()
        .map(hash_token)
        .ok_or(AppError::Unauthorized)
}

fn kennung_pruefen(kennung: &str) -> Result<(), AppError> {
    uuid::Uuid::parse_str(kennung)
        .map(|_| ())
        .map_err(|_| AppError::Validation("kennung ist keine UUID".into()))
}

/// GET /api/android-push?kennung=…
pub async fn stand(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    cookie: SitzungsCookie,
    Query(abfrage): Query<KennungAbfrage>,
) -> Result<Json<AndroidPushStand>, AppError> {
    kennung_pruefen(&abfrage.kennung)?;
    let anmeldung = repo::anmeldung(&state.pool, benutzer.id, &abfrage.kennung).await?;
    let an_dieser_sitzung = anmeldung.is_some()
        && repo::an_sitzung(
            &state.pool,
            benutzer.id,
            &abfrage.kennung,
            &sitzung(&cookie)?,
        )
        .await?;
    let (angemeldet, inhalt, stumm) = match anmeldung {
        Some(a) => {
            let arten: Vec<BenachrichtigungArt> = a
                .stumm
                .iter()
                .filter_map(|s| BenachrichtigungArt::parse(s))
                .collect();
            (true, a.inhalt, stumm_bereinigt(&arten))
        }
        None => (false, false, Vec::new()),
    };
    Ok(Json(AndroidPushStand {
        angemeldet,
        an_dieser_sitzung,
        inhalt,
        stumm,
    }))
}

/// PUT /api/android-push/registration — 400, wenn ein Feld für sich nicht taugt; 422 bei einer
/// Kennung, die mit anderem Geheimnis einem anderen Konto gehört ([`repo::anmelden`]).
pub async fn anmelden(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    cookie: SitzungsCookie,
    JsonBody(req): JsonBody<AndroidPushAnmeldung>,
) -> Result<StatusCode, AppError> {
    kennung_pruefen(&req.kennung)?;
    let geheimnis = req.geheimnis.trim();
    if !b64_lesen(geheimnis).is_some_and(|b| b.len() == GEHEIMNIS_BYTES) {
        return Err(AppError::Validation(
            "geheimnis muss 32 Byte als Base64url sein".into(),
        ));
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
    repo::anmelden(
        &state.pool,
        benutzer.id,
        &sitzung(&cookie)?,
        &req.kennung,
        geheimnis,
        &Wahl {
            inhalt: req.inhalt,
            stumm,
        },
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// DELETE /api/android-push/registration
pub async fn abmelden(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    JsonBody(req): JsonBody<KennungBody>,
) -> Result<StatusCode, AppError> {
    repo::abmelden(&state.pool, benutzer.id, &req.kennung).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// POST /api/android-push/unregister — ohne Sitzung (öffentlich): die App meldet beim Entfernen
/// eines Servers ab. Die Antwort ist immer 204 und verrät nicht, ob Kennung und Geheimnis
/// stimmten.
pub async fn abmelden_mit_geheimnis(
    State(state): State<AppState>,
    JsonBody(req): JsonBody<AbmeldenBody>,
) -> Result<StatusCode, AppError> {
    repo::abmelden_mit_geheimnis(&state.pool, &req.kennung, req.geheimnis.trim()).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn bearer(headers: &HeaderMap) -> Option<&str> {
    let wert = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let (art, geheimnis) = wert.split_once(' ')?;
    art.eq_ignore_ascii_case("bearer")
        .then(|| geheimnis.trim())
        .filter(|g| !g.is_empty())
}

/// Die jüngste Benachrichtigung des Nutzers; 0 ohne eine.
async fn letzte_id(pool: &SqlitePool, benutzer_id: i64) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar::<_, Option<i64>>(
        "SELECT MAX(id) FROM benachrichtigung WHERE benutzer_id = ?",
    )
    .bind(benutzer_id)
    .fetch_one(pool)
    .await?
    .unwrap_or(0))
}

/// Das SSE-Ereignis einer Zustellung an dieses Gerät, oder keins: Stilles nie, eine auf dem
/// Gerät stumme Art nie (ein Alarm immer), eine Quittung als `quittiert`.
async fn ereignis(
    pool: &SqlitePool,
    anmeldung_id: i64,
    benutzer: &Benutzer,
    e: &BenachrichtigungEreignis,
) -> Option<Event> {
    if e.quittiert {
        let daten = serde_json::json!({
            "b": e.benachrichtigung_id,
            "e": e.einsatz_id,
            "bis": e.gelesen_bis,
        });
        return Some(
            Event::default()
                .event(AndroidPushEreignis::Quittiert.as_str())
                .data(daten.to_string()),
        );
    }
    if e.stufe == BenachrichtigungStufe::Still {
        return None;
    }
    let wahl = repo::wahl(pool, anmeldung_id).await.ok().flatten()?;
    if e.stufe != BenachrichtigungStufe::Alarm && wahl.ist_stumm(e.art) {
        return None;
    }
    match crate::ios_push::inhalt::klartext(pool, benutzer, e, wahl.inhalt).await {
        Ok(k) => serde_json::to_string(&k).ok().map(|daten| {
            Event::default()
                .event(AndroidPushEreignis::Benachrichtigung.as_str())
                .data(daten)
        }),
        Err(fehler) => {
            tracing::warn!(%fehler, "Android-Meldung: Text der Benachrichtigung nicht gebildet");
            None
        }
    }
}

/// GET /api/android-push/live?kennung=…&seit=… — Strom des Dauerdiensts (SSE). 401 ohne gültige
/// Anmeldung: dann schaltet die App den Server ab. Beim Verbinden zuerst die offenen
/// Benachrichtigungen nach `seit` (unquittiert, höchstens [`repo`]-Fenster von 12 Stunden), dann
/// `stand` mit der jüngsten Kennung, danach live `benachrichtigung` (Klartext wie bei iOS-Push)
/// und `quittiert`. Grenze und Lebensdauer wie die übrigen Ströme (`live::strom`).
pub async fn live(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(abfrage): Query<StromAbfrage>,
) -> Result<Response, AppError> {
    let geheimnis = bearer(&headers).ok_or(AppError::Unauthorized)?;
    let anmeldung = repo::pruefen(&state.pool, &abfrage.kennung, geheimnis)
        .await?
        .ok_or(AppError::Unauthorized)?;
    let benutzer = crate::ios_push::personen(&state.pool, &[anmeldung.benutzer_id])
        .await?
        .remove(&anmeldung.benutzer_id)
        .ok_or(AppError::Unauthorized)?;
    let platz = state.live.stroeme.belegen_bis(
        ZULASSUNG_BASIS.saturating_add(anmeldung.id),
        STROEME_JE_GERAET,
    )?;
    // Vor dem ersten Lesen abonniert: was danach entsteht, kommt live; was davor lag, nach.
    let rx = state.live.android_push().abonnieren();
    let pool = state.pool.clone();
    let bis = letzte_id(&pool, benutzer.id).await?;
    let mut vorab = Vec::new();
    if let Some(seit) = abfrage.seit {
        let offen = crate::benachrichtigung::repo::liste(
            &pool,
            benutzer.id,
            true,
            None,
            chrono::Utc::now(),
        )
        .await?;
        for z in offen
            .into_iter()
            .rev()
            .filter(|z| z.id > seit && z.id <= bis)
        {
            let e = BenachrichtigungEreignis {
                einsatz_id: z.einsatz_id,
                benachrichtigung_id: z.id,
                art: z.art,
                stufe: z.stufe,
                bezug_typ: z.bezug_typ,
                bezug_id: z.bezug_id,
                quittiert: false,
                gelesen_bis: None,
                gerufen_at: z.gerufen_at,
            };
            if let Some(ev) = ereignis(&pool, anmeldung.id, &benutzer, &e).await {
                vorab.push(Ok::<_, Infallible>(ev));
            }
        }
    }
    vorab.push(Ok(Event::default()
        .event(AndroidPushEreignis::Stand.as_str())
        .data(serde_json::json!({ "bis": bis }).to_string())));

    let (anmeldung_id, benutzer_id) = (anmeldung.id, benutzer.id);
    let benutzer = std::sync::Arc::new(benutzer);
    let live_pool = pool.clone();
    let live = futures::StreamExt::flat_map(
        futures::StreamExt::then(
            // Ein Rückstand beendet den Strom: das Gerät verbindet neu und holt über `seit` nach.
            tokio_stream::wrappers::BroadcastStream::new(rx)
                .take_while(|n| n.is_ok())
                .filter_map(|n| n.ok()),
            move |zustellung| {
                let (pool, benutzer) = (live_pool.clone(), benutzer.clone());
                async move {
                    let mut events = Vec::new();
                    for (_, e) in zustellung.iter().filter(|(b, _)| *b == benutzer_id) {
                        if let Some(ev) = ereignis(&pool, anmeldung_id, &benutzer, e).await {
                            events.push(Ok::<_, Infallible>(ev));
                        }
                    }
                    events
                }
            },
        ),
        futures::stream::iter,
    );
    let kennung = anmeldung.kennung.clone();
    let besteht = async move {
        let mut takt =
            tokio::time::interval_at(tokio::time::Instant::now() + PRUEF_TAKT, PRUEF_TAKT);
        loop {
            takt.tick().await;
            match repo::besteht(&pool, anmeldung_id, &kennung).await {
                Ok(true) => {}
                Ok(false) => return,
                Err(fehler) => {
                    tracing::warn!(%fehler, "Android-Meldung: Anmeldung nicht prüfbar")
                }
            }
        }
    };
    let verbunden = tokio_stream::once(Ok(Event::default().comment("verbunden")))
        .chain(tokio_stream::once(strom::retry_ereignis()))
        .chain(tokio_stream::iter(vorab));
    let feed = futures::StreamExt::take_until(
        verbunden.chain(strom::mit_heartbeat(live, state.live.stroeme.heartbeat())),
        besteht,
    );
    Ok(Sse::new(strom::begrenzt(
        feed,
        platz,
        state.live.stroeme.lebensdauer(),
    ))
    .keep_alive(KeepAlive::default())
    .into_response())
}
