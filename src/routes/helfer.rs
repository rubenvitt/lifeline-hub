//! Helfer-App (Spec `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`, ADR-0101).
//!
//! - Routen der Leitung am Einsatz unter `/api/incidents/{id}/helpers…`. Recht wie beim Koppeln:
//!   [`EinsatzLeitungszugriff`] (Einsatzleitung, nur aktiver Einsatz). Der Pfadparameter heißt
//!   `{id}`, weil `EinsatzKontext` den Einsatz unter diesem Namen liest.
//! - Öffentliche Wege der App vor der Anmeldung: Zielliste und Einlösen
//!   (`/api/devices/helpers/…`), gedrosselt wie `/api/devices/pair`.
//! - Bestätigen, Ablehnen, Abmelden und Verlängern durch die Leitung
//!   (`/api/incidents/{id}/helpers/{gid}/…`, `…/helpers/revoke` für alle).
//! - Der eigene Zustand der Helfer-Kopplung (`/api/devices/me`) und das Senden der Position
//!   (`/api/devices/me/position`), nur mit [`HelferSitzung`]; die Schranke der Routenliste steht
//!   in `CurrentUser` (`crate::geraet::darf_route`).
//! - Jede Änderung an einer Helfer-Kopplung meldet `helfer` an die Einsatzleitung
//!   (`LiveHub::publiziere_helfer`), nur mit Kennungen.

use crate::app::AppState;
use crate::auth::session::{self, CurrentUser, SichererTransport};
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::EinsatzLeitungszugriff;
use crate::einsatz::modul::{Einheiten, Fahrzeuge, Personal};
use crate::einsatz::recht::HelferVerwalten;
use crate::error::AppError;
use crate::extract::{JsonBody, PeerIp, PfadParam};
use crate::geraet::repo::{self as geraet_repo, NeueHelferKopplung};
use crate::geraet::{Funktionsansicht, GeraetKontext, PROVIDER};
use crate::helfer::anmeldung::{
    self, HelferZielliste, HelferZustand, Profil, ProfilEingabe, ZielEingabe,
};
use crate::helfer::bestaetigung::{self, Bestaetigt, Bestaetigung};
use crate::helfer::einladung::{self, HelferEinladungAnzeige};
use crate::helfer::geraet;
use crate::helfer::position::{self, Abweisung};
use crate::helfer::vermittlung;
use crate::helfer::{self, HelferAnzeige};
use crate::ortung::{self, Ortungsziel};
use axum::extract::{FromRequestParts, State};
use axum::http::request::Parts;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use utoipa::ToSchema;

/// Helfer-Übersicht der Leitung: die gültige Einladung (ohne Code) und alle Helfer-Kopplungen.
#[derive(Debug, Serialize, ToSchema)]
pub struct HelferUebersicht {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub invitation: Option<HelferEinladungAnzeige>,
    pub helpers: Vec<HelferAnzeige>,
    /// „Ortung im Einsatz“ der Organisation; aus, gibt es Einladung und Anmeldung trotzdem, nur
    /// ohne Ortung (LLH-2391).
    pub tracking_enabled: bool,
    /// „Auch Personen orten“ der Organisation; die Leitung ordnet nur dann Personen zu.
    pub person_tracking_allowed: bool,
    /// Selbstanmeldung aus der App (Helfergerät, ADR-0153): der Einsatz steht in der Liste der
    /// freigeschalteten Geräte der Organisation.
    pub enrollment_open: bool,
    /// Eine Anmeldung aus der App lässt sich vermitteln: an einem eigenen Einsatz immer, an einem
    /// Spiegel nur, wenn die Heimat sie vermitteln kann (`vermittlung::hub::is_vermittelbar`).
    pub relay_supported: bool,
    /// Nur am Spiegel: Name der führenden Gegenstelle.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub led_by: Option<String>,
}

/// Baut die Übersicht eines Einsatzes samt Ortungsfreigabe der Organisation.
async fn baue_uebersicht(
    state: &AppState,
    einsatz_id: i64,
    org_id: i64,
) -> Result<HelferUebersicht, AppError> {
    let ortung = crate::org::einstellungen::ortung_der_org(&state.pool, org_id).await?;
    let enrollment_open: bool =
        sqlx::query_scalar("SELECT helfer_selbstanmeldung <> 0 FROM einsatz WHERE id = ?")
            .bind(einsatz_id)
            .fetch_one(&state.pool)
            .await?;
    let led_by = geraet::fuehrende_gegenstelle(&state.pool, einsatz_id).await?;
    let relay_supported = match led_by {
        None => true,
        Some(_) => {
            let mut conn = state.pool.acquire().await?;
            vermittlung::hub::is_vermittelbar(&mut conn, einsatz_id)
                .await?
                .is_some()
        }
    };
    Ok(HelferUebersicht {
        invitation: einladung::gueltige(&state.pool, einsatz_id).await?,
        helpers: helfer::liste(&state.pool, einsatz_id).await?,
        tracking_enabled: ortung.im_einsatz,
        person_tracking_allowed: ortung.personen,
        enrollment_open,
        relay_supported,
        led_by,
    })
}

#[derive(Debug, Deserialize)]
pub struct NeueEinladungBody {
    /// Gültigkeit in Minuten; Vorgabe [`einladung::VORGABE_MINUTEN`].
    pub valid_minutes: Option<i64>,
}

/// GET /api/incidents/{id}/helpers — gültige Einladung und Helfer des Einsatzes.
pub async fn uebersicht(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
) -> Result<Json<HelferUebersicht>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    Ok(Json(
        baue_uebersicht(&state, einsatz_id, ctx.einsatz.org_id).await?,
    ))
}

/// POST /api/incidents/{id}/helpers/invitations — neue Einladung; ersetzt eine gültige alte.
/// Auch ohne „Ortung im Einsatz“ der Organisation: Ortung ist ein Häkchen der Anmeldung
/// (LLH-2391). 400 bei einer Gültigkeit über 72 h; 409 an einem Spiegel und an einem Review-Einsatz
/// (`helfer::review_zugang::VERWALTET`, ADR-0158).
pub async fn einladung_anlegen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
    JsonBody(body): JsonBody<NeueEinladungBody>,
) -> Result<(StatusCode, Json<HelferEinladungAnzeige>), AppError> {
    let minuten = einladung::pruefe_minuten(body.valid_minutes)?;
    let einsatz_id = ctx.einsatz.id;
    let von = ctx.benutzer.id;
    let schalter = &state.review_zugang;
    let anzeige = crate::write_retry!(&state.pool, |conn| {
        crate::helfer::review_zugang::fordere_nicht_verwaltet(conn, schalter, einsatz_id).await?;
        einladung::anlegen(conn, einsatz_id, minuten, von).await
    })?;
    Ok((StatusCode::CREATED, Json(anzeige)))
}

/// Body von `PUT /api/incidents/{id}/helpers/enrollment`.
#[derive(Debug, Deserialize)]
pub struct SelbstanmeldungBody {
    pub open: bool,
}

/// PUT /api/incidents/{id}/helpers/enrollment `{open}` — öffnet oder schließt die
/// Selbstanmeldung aus der App (Helfergerät, ADR-0153). 204; eine wirksame Änderung schreibt
/// „Selbstanmeldung aus der App geöffnet“ bzw. „… geschlossen“ ins ETB, eine ohne Änderung nichts.
/// Laufende Helfer-Kopplungen betrifft das nicht. 409 an einem Spiegel (Schreibschutz).
pub async fn selbstanmeldung_schalten(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
    JsonBody(body): JsonBody<SelbstanmeldungBody>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let von = ctx.benutzer.id;
    let offen = body.open;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        let geaendert = sqlx::query(
            "UPDATE einsatz SET helfer_selbstanmeldung = ? \
             WHERE id = ? AND helfer_selbstanmeldung <> ?",
        )
        .bind(offen)
        .bind(einsatz_id)
        .bind(offen)
        .execute(&mut *conn)
        .await?
        .rows_affected()
            > 0;
        if !geaendert {
            return Ok(None);
        }
        let text = if offen {
            "Selbstanmeldung aus der App geöffnet"
        } else {
            "Selbstanmeldung aus der App geschlossen"
        };
        Ok(Some(
            crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, text).await?,
        ))
    })?;
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// POST /api/incidents/{id}/helpers/invitations/{einladung_id}/revoke — Einladung widerrufen.
/// Angemeldete Helfer betrifft das nicht. Idempotent; fremde Einladung 404; 409 an einem
/// Review-Einsatz (ADR-0158).
pub async fn einladung_widerrufen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
    PfadParam((_eid, einladung_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let schalter = &state.review_zugang;
    crate::write_retry!(&state.pool, |conn| {
        crate::helfer::review_zugang::fordere_nicht_verwaltet(conn, schalter, einsatz_id).await?;
        einladung::widerrufen(conn, einsatz_id, einladung_id).await
    })?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------- Anmelden (öffentlich) ----------

/// Wert von `reason` im 409 des Einlösens mit einer Personensitzung im Cookie. Die Seite zeigt
/// dann „erst abmelden“ (Spec Helfer-App, „Eigenes Konto“).
pub const GRUND_PERSONENSITZUNG: &str = "person_session";

#[derive(Debug, Deserialize)]
pub struct EinloesenBody {
    pub code: String,
    /// Name ohne Profil (ältere Apps); mit `profile` gilt dessen Name.
    #[serde(default)]
    pub display_name: Option<String>,
    /// Profil der Kraft (LLH-2391): Name, Qualifikationen, Telefon. Ersetzt `display_name`.
    #[serde(default)]
    pub profile: Option<ProfilEingabe>,
    /// Pflicht; fehlt es, ist das 400 (ein fremdes 422).
    #[serde(default)]
    pub target: Option<ZielEingabe>,
    /// „Mich orten lassen“; fehlt es (ältere Apps), gilt es als gewählt, auch wenn die
    /// Organisation Ortung nicht erlaubt (dann ohne 422). Ausdrücklich gewählt gegen den
    /// Org-Schalter ist 422 `tracking_not_allowed`.
    #[serde(default)]
    pub track: Option<bool>,
    /// „Mich als Person orten“; nur mit `track` (sonst 422 `person_tracking_needs_tracking`),
    /// gegen den Org-Schalter 422 `tracking_not_allowed`.
    #[serde(default)]
    pub track_person: bool,
}

impl EinloesenBody {
    /// Das geprüfte Profil: `profile`, sonst `display_name` ohne Qualifikationen und Telefon.
    fn profil(&self) -> Result<Profil, AppError> {
        match &self.profile {
            Some(p) => anmeldung::check_profil(p.clone()),
            None => Ok(Profil {
                name: anmeldung::check_anzeigename(
                    self.display_name.as_deref().unwrap_or_default(),
                )?,
                qualifikationen: None,
                telefon: None,
            }),
        }
    }
}

/// Body von `POST /api/devices/helpers/targets`: der Code steht im Body, nicht in der Adresse,
/// damit er in keinem Zugriffsprotokoll landet (Spec „Scannen“: er steht im Fragment).
#[derive(Debug, Deserialize)]
pub struct ZieleBody {
    pub code: String,
}

/// Wert von `reason` im 422, wenn die Einladung [`einladung::EINLOESUNGEN_MAX`] erreicht hat.
pub const GRUND_EINLADUNG_AUSGESCHOEPFT: &str = "invitation_exhausted";

/// Wert von `reason` im 422 von Einlösen und Beitreten, wenn `track` oder `track_person`
/// gewählt ist, die Organisation es aber nicht erlaubt (LLH-2391).
pub const GRUND_ORTUNG_NICHT_ERLAUBT: &str = "tracking_not_allowed";

/// Wert von `reason` im 422 von Einlösen und Beitreten, wenn `track_person` ohne `track` gewählt
/// ist (LLH-2391): die Person orten setzt „Mich orten lassen“ voraus.
pub const GRUND_PERSONENORTUNG_OHNE_ORTUNG: &str = "person_tracking_needs_tracking";

/// 422 [`GRUND_PERSONENORTUNG_OHNE_ORTUNG`] für Einlösen und Beitreten
/// ([`anmeldung::check_ortungshaekchen`]); als [`AppError::HelferAbgewiesen`], damit er durch `?`
/// geht (LLH-2398).
pub(crate) fn personenortung_ohne_ortung() -> AppError {
    AppError::HelferAbgewiesen {
        status: StatusCode::UNPROCESSABLE_ENTITY,
        meldung: "Als Person orten geht nur mit „Mich orten lassen“".into(),
        reason: GRUND_PERSONENORTUNG_OHNE_ORTUNG,
        retry_after_s: None,
    }
}

/// 422 [`GRUND_ORTUNG_NICHT_ERLAUBT`] für Einlösen und Beitreten.
pub(crate) fn ortung_nicht_erlaubt() -> Response {
    abgewiesen(
        StatusCode::UNPROCESSABLE_ENTITY,
        "Die Organisation erlaubt diese Ortung nicht",
        GRUND_ORTUNG_NICHT_ERLAUBT,
    )
}

/// Die ausgeschöpfte Einladung als 422 mit Grund; jeder andere Fehler bleibt, wie er ist.
fn ausgeschoepft(e: AppError) -> Result<Response, AppError> {
    match e {
        AppError::UnprocessableEntity(m) if m == einladung::AUSGESCHOEPFT => Ok(abgewiesen(
            StatusCode::UNPROCESSABLE_ENTITY,
            &m,
            GRUND_EINLADUNG_AUSGESCHOEPFT,
        )),
        e => Err(e),
    }
}

/// 429, solange die Quelle ihre gelungenen Einlösungen im Fenster aufgebraucht hat
/// (`rate_limit::helfer_einloesung`).
fn fordere_einloesung_frei(peer_ip: Option<IpAddr>) -> Result<(), AppError> {
    match peer_ip {
        Some(ip) if crate::auth::rate_limit::helfer_einloesung::ist_gesperrt(ip) => {
            Err(AppError::TooManyRequests(
                "Zu viele Anmeldungen von dieser Adresse. Bitte später erneut versuchen.".into(),
            ))
        }
        _ => Ok(()),
    }
}

/// 429, solange die Adresse auf dem Weg der Helfer-Einladung gesperrt ist (eigener Zähler,
/// `rate_limit::code`, AUTH-12).
fn fordere_nicht_gesperrt(peer_ip: Option<IpAddr>) -> Result<(), AppError> {
    match peer_ip {
        Some(ip)
            if crate::auth::rate_limit::code::ist_gesperrt(
                crate::auth::rate_limit::code::Weg::HelferEinladung,
                ip,
            ) =>
        {
            Err(AppError::TooManyRequests(
                "Zu viele fehlgeschlagene Versuche. Bitte kurz warten.".to_string(),
            ))
        }
        _ => Ok(()),
    }
}

/// Zählt einen Fehlversuch mit ungültigem Code und schreibt ihn ins Anmelde-Audit.
async fn fehlversuch(state: &AppState, peer_ip: Option<IpAddr>) {
    if let Some(ip) = peer_ip {
        crate::auth::rate_limit::code::fehlversuch(
            crate::auth::rate_limit::code::Weg::HelferEinladung,
            ip,
        );
    }
    tracing::warn!(peer_ip = ?peer_ip, "Helfer-Einladung abgewiesen");
    crate::auth::audit::schreibe(
        &state.pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::LoginFehlgeschlagen,
            benutzername: None,
            benutzer_id: None,
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            provider: PROVIDER,
        },
    )
    .await;
}

/// Welche Sitzung das Cookie beim Einlösen (oder beim Beitreten über ein Helfergerät) trägt.
pub(crate) enum AlteSitzung {
    /// Keine gültige, oder die eines anderen Geräts: sie bleibt, wie sie ist, das neue Cookie
    /// ersetzt sie im Gerät.
    Keine,
    /// Ein Personenkonto (409 `person_session`).
    Person,
    /// Eine laufende Helfer-Kopplung dieses Geräts: das neue Einlösen meldet sie ab, sonst hielte
    /// sie ihren Platz als Ortungsgerät und ihre Person bis zum Ablauf fest.
    Helfer(GeraetKontext, i64),
}

pub(crate) async fn alte_sitzung(
    state: &AppState,
    jar: &CookieJar,
    secure: bool,
) -> Result<AlteSitzung, AppError> {
    let Some(token) = session::sitzungs_token(jar, secure) else {
        return Ok(AlteSitzung::Keine);
    };
    match session::sitzung_aus_token(&state.pool, token).await {
        Ok((benutzer, Some(g), _)) if g.ansicht == Funktionsansicht::Helfer => {
            Ok(AlteSitzung::Helfer(g, benutzer.id))
        }
        Ok((_, Some(_), _)) | Err(AppError::Unauthorized) => Ok(AlteSitzung::Keine),
        Ok((benutzer, None, _)) => Ok(
            if geraet_repo::ist_geraetekonto(&state.pool, benutzer.id).await? {
                AlteSitzung::Keine
            } else {
                AlteSitzung::Person
            },
        ),
        Err(e) => Err(e),
    }
}

/// 409 `{reason: "person_session"}`: das Cookie trägt ein Personenkonto
/// ([`AlteSitzung::Person`]); Einlösen und Beitreten ersetzen es nicht.
pub(crate) fn personensitzung_abgewiesen() -> Response {
    (
        StatusCode::CONFLICT,
        Json(serde_json::json!({
            "error": "Mit einem persönlichen Konto angemeldet. Bitte erst abmelden.",
            "reason": GRUND_PERSONENSITZUNG,
        })),
    )
        .into_response()
}

/// POST /api/devices/helpers/targets `{code}` — Einheiten und Fahrzeuge des Einsatzes der
/// Einladung (Name, Rufname, taktisches Zeichen), keine Personen, dazu die Ortungsschalter der
/// Organisation für die Häkchen. Löst den Code nicht ein. Auch ohne „Ortung im Einsatz“.
/// 401 bei ungültigem Code, gedrosselt wie das Einlösen; 422 `{reason: "invitation_exhausted"}`.
pub async fn ziele(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    JsonBody(body): JsonBody<ZieleBody>,
) -> Result<Response, AppError> {
    fordere_nicht_gesperrt(peer_ip)?;
    let (_, einsatz_id, org_id) = match einladung::einladung_pruefen(&state.pool, &body.code).await
    {
        Ok(t) => t,
        Err(AppError::Unauthorized) => {
            fehlversuch(&state, peer_ip).await;
            return Err(AppError::Unauthorized);
        }
        Err(e) => return ausgeschoepft(e),
    };
    let ortung = crate::org::einstellungen::ortung_der_org(&state.pool, org_id).await?;
    Ok(Json(HelferZielliste {
        targets: anmeldung::zielliste(&state.pool, einsatz_id).await?,
        tracking_allowed: ortung.im_einsatz,
        person_tracking_allowed: ortung.personen,
    })
    .into_response())
}

/// POST /api/devices/helpers/redeem — löst eine Helfer-Einladung ein: Helfer-Kopplung im Zustand
/// `unbestaetigt` (2 h), Gerätekonto und Sitzung. 201 mit Set-Cookie und [`HelferZustand`].
///
/// Mit `profile` (LLH-2391) stehen Qualifikationen und Telefon an der Kopplung. Ortung ist ein
/// Häkchen (`track`, `track_person`); auch ohne „Ortung im Einsatz“ der Organisation geht das
/// Einlösen, dann ohne Ortung. Ohne `track` (ältere Apps) gilt die Ortung als gewählt.
///
/// 401 Code ungültig (gedrosselt); 409 `{reason: "person_session"}` mit einer Personensitzung im
/// Cookie; 400 Name leer, zu lang oder mit Steuerzeichen, Profil ungültig, Ziel fehlt; 422 Ziel
/// fremd, `{reason: "invitation_exhausted"}` Einladung ausgeschöpft,
/// `{reason: "person_tracking_needs_tracking"}` `track_person` mit `track: false`,
/// `{reason: "tracking_not_allowed"}` ein Häkchen gegen den Org-Schalter; 429
/// gesperrt (Fehlversuche) oder zu viele Einlösungen der Quelle. Ein abgewiesenes Einlösen zählt
/// nicht als Einlösung.
pub async fn einloesen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    jar: CookieJar,
    JsonBody(body): JsonBody<EinloesenBody>,
) -> Result<Response, AppError> {
    fordere_nicht_gesperrt(peer_ip)?;
    fordere_einloesung_frei(peer_ip)?;
    let alt = alte_sitzung(&state, &jar, secure).await?;
    if matches!(alt, AlteSitzung::Person) {
        return Ok(personensitzung_abgewiesen());
    }
    let profil = body.profil()?;
    // Ältere Apps schicken kein `track` und orteten bisher immer: der fehlende Wert gilt als
    // `true`, auch wenn die Organisation Ortung nicht erlaubt, und wird nicht gegen den
    // Org-Schalter geprüft (kein 422). Ihre erste Sendung bekommt dann 403 `tracking_off`, das
    // sie kennen: sie ruhen mit dem richtigen Text und senden, sobald die Organisation die Ortung
    // einschaltet. Mit `false` bekämen sie `tracking_not_requested`, das sie als „von der
    // Einsatzleitung entfernt“ lesen.
    let track = body.track.unwrap_or(true);
    anmeldung::check_ortungshaekchen(track, body.track_person)?;
    let ip_text = peer_ip.map(|ip| ip.to_string());
    // Die Org-Einstellung vor der Schreibtransaktion lesen: sie liegt auf einer eigenen
    // Verbindung des Pools.
    let ortung = match einladung::einladung_pruefen(&state.pool, &body.code).await {
        Ok((_, _, org_id)) => crate::org::einstellungen::ortung_der_org(&state.pool, org_id).await,
        Err(e) => Err(e),
    };
    // Gegen den Org-Schalter zählt nur ein ausdrückliches `track` (siehe oben).
    let wunsch = ortung.map(|freigabe| {
        anmeldung::is_ortungswunsch_erlaubt(freigabe, body.track == Some(true), body.track_person)
    });
    let ergebnis = match wunsch {
        Ok(false) => return Ok(ortung_nicht_erlaubt()),
        Ok(true) => crate::write_retry!(&state.pool, |conn| {
            let (einladung_id, einsatz_id, org_id) =
                einladung::einladung_einloesen(conn, &body.code).await?;
            let ziel = anmeldung::check_ziel(conn, einsatz_id, body.target).await?;
            let erstellt_von = einladung::ersteller(conn, einladung_id).await?;
            let (neu, token) = anmeldung::anlegen_tx(
                conn,
                NeueHelferKopplung {
                    einsatz_id,
                    org_id,
                    einladung_id: Some(einladung_id),
                    erstellt_von,
                    anzeigename: &profil.name,
                    ziel: Some(ziel),
                    person_gewuenscht: body.track_person,
                    qualifikationen: profil.qualifikationen.as_deref(),
                    telefon: profil.telefon.as_deref(),
                    helfer_geraet_id: None,
                    ortung_gewuenscht: track,
                    // Einen Einsatz-QR gibt es am Spiegel nicht (die Einladung wird nicht
                    // gespiegelt): Einlösen ist immer lokal.
                    vermittelt_an: None,
                    ferne_kennung: None,
                },
                ip_text.as_deref(),
            )
            .await?;
            let abgemeldet = match &alt {
                AlteSitzung::Helfer(g, konto) => abmelden_tx(conn, g, *konto).await?,
                AlteSitzung::Keine | AlteSitzung::Person => None,
            };
            Ok((neu, token, einsatz_id, abgemeldet))
        }),
        Err(e) => Err(e),
    };
    let (neu, token, einsatz_id, abgemeldet) = match ergebnis {
        Ok(wert) => wert,
        Err(AppError::Unauthorized) => {
            fehlversuch(&state, peer_ip).await;
            return Err(AppError::Unauthorized);
        }
        Err(e) => return ausgeschoepft(e),
    };
    if let Some(ip) = peer_ip {
        crate::auth::rate_limit::helfer_einloesung::vermerke(ip);
    }
    if let Some(a) = &abgemeldet {
        melde_abgemeldet(&state, a);
    }
    tracing::info!(kopplung_id = neu.kopplung_id, peer_ip = ?peer_ip, "Helfer angemeldet");
    state.live.publiziere_helfer(einsatz_id, neu.kopplung_id);
    // Review-Zugang (ADR-0158): nur mit Startschalter und nur an der Review-Einladung bestätigt
    // der Server gleich selbst; die Antwort hier bleibt `unbestaetigt`.
    crate::helfer::review_zugang::nach_einloesen(&state, neu.kopplung_id);
    crate::auth::audit::schreibe(
        &state.pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::LoginOk,
            benutzername: None,
            benutzer_id: Some(neu.benutzer_id),
            peer_ip: ip_text,
            provider: PROVIDER,
        },
    )
    .await;
    let jar = jar.add(crate::routes::auth::geraet_session_cookie(token, secure));
    let zustand = anmeldung::zustand(&state.pool, neu.kopplung_id).await?;
    Ok((StatusCode::CREATED, jar, Json(zustand)).into_response())
}

// ---------- Eigener Zustand (Helfer-Sitzung) ----------

/// Extractor: eine gültige Sitzung einer Helfer-Kopplung. Zieht [`CurrentUser`] (Sitzung,
/// Routenliste der Ansicht); jede andere Sitzung, auch eine Person, ist 403.
///
/// Vorher die ferne Helfer-Kopplung am ELW (LLH-2392): Trägt die Anfrage die Extension
/// [`vermittlung::fern::FerneHelferSitzung`], die nur `helfer::vermittlung::fern` im Prozess
/// setzt, gilt deren Kopplung ohne Cookie, solange sie gültig und fern ist (sonst 401).
pub struct HelferSitzung(pub GeraetKontext);

impl FromRequestParts<AppState> for HelferSitzung {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        if let Some(ferne) = parts
            .extensions
            .get::<vermittlung::fern::FerneHelferSitzung>()
            .cloned()
        {
            let g = vermittlung::fern::load_kontext(&state.pool, ferne.kopplung_id)
                .await?
                .ok_or(AppError::Unauthorized)?;
            parts.extensions.insert(g.clone());
            return Ok(HelferSitzung(g));
        }
        CurrentUser::from_request_parts(parts, state).await?;
        match parts.extensions.get::<GeraetKontext>() {
            Some(g) if g.ansicht == Funktionsansicht::Helfer => Ok(HelferSitzung(g.clone())),
            _ => Err(AppError::Forbidden),
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct ZielAendernBody {
    #[serde(default)]
    pub target: Option<ZielEingabe>,
}

/// GET /api/devices/me — der eigene Zustand der Helfer-Kopplung. Nach dem Ende ist die Sitzung
/// ungültig (401).
pub async fn zustand(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
) -> Result<Json<HelferZustand>, AppError> {
    Ok(Json(anmeldung::zustand(&state.pool, g.kopplung_id).await?))
}

/// PUT /api/devices/me — Ziel ändern, nur im Zustand `unbestaetigt` (sonst 409); 400 ohne Ziel,
/// 422 bei einem fremden. An einer vermittelten Kopplung (LLH-2392) geht das neue Ziel als
/// Meldung `ziel_geaendert` an das ELW; 503 `relay_backlog`, wenn der Ausgang des Einsatzes voll
/// ist.
pub async fn ziel_aendern(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
    JsonBody(body): JsonBody<ZielAendernBody>,
) -> Result<Json<HelferZustand>, AppError> {
    crate::write_retry!(&state.pool, |conn| {
        let vermittelt = vermittlung::hub::load_vermittelt_an(conn, g.kopplung_id)
            .await?
            .is_some();
        if vermittelt {
            vermittlung::ausgang::check_platz(conn, g.einsatz_id).await?;
        }
        let ziel = anmeldung::check_ziel(conn, g.einsatz_id, body.target).await?;
        geraet_repo::helfer_ziel_setzen(conn, g.kopplung_id, ziel).await?;
        if vermittelt {
            let verweis = vermittlung::hub::ziel_verweis(conn, g.einsatz_id, ziel).await?;
            vermittlung::ausgang::einreihen(
                conn,
                g.kopplung_id,
                vermittlung::MeldungArt::ZielGeaendert,
                serde_json::json!({ "ziel": verweis }),
            )
            .await?;
        }
        Ok(())
    })?;
    // Gedrosselt (LLH-2193, GER-09): das Ziel wechselt, wer den Code hat, so oft er will.
    state
        .live
        .publiziere_helfer_selbst(g.einsatz_id, g.kopplung_id);
    Ok(Json(anmeldung::zustand(&state.pool, g.kopplung_id).await?))
}

// ---------- Aufträge (Helfer-Sitzung, Stufe 2, ADR-0111) ----------

/// Wert von `reason` im 403, solange die Leitung den Helfer nicht bestätigt hat.
pub const GRUND_NICHT_BESTAETIGT: &str = "not_confirmed";

/// 403 `not_confirmed`, wenn die Kopplung nicht bestätigt ist.
async fn fordere_bestaetigt(
    state: &AppState,
    g: &GeraetKontext,
) -> Result<Option<Response>, AppError> {
    if helfer::auftraege::is_confirmed(&state.pool, g.kopplung_id).await? {
        return Ok(None);
    }
    Ok(Some(abgewiesen(
        StatusCode::FORBIDDEN,
        "Die Einsatzleitung hat dich noch nicht bestätigt",
        GRUND_NICHT_BESTAETIGT,
    )))
}

/// GET /api/devices/me/tasks — die Aufträge an Einheit, Fahrzeug oder Person der Kopplung, neueste
/// zuerst. 403 `not_confirmed` vor der Bestätigung.
pub async fn auftraege(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
) -> Result<Response, AppError> {
    if let Some(abweisung) = fordere_bestaetigt(&state, &g).await? {
        return Ok(abweisung);
    }
    let tasks = helfer::auftraege::list_own(&state.pool, g.kopplung_id).await?;
    Ok(Json(helfer::auftraege::HelperTaskList { tasks }).into_response())
}

/// POST /api/devices/me/tasks/{aid}/recipients/{empf}/acknowledge — „Übernommen“. Derselbe
/// Quittungsablauf wie am Auftrag (`auftrag::quittung`); 404 für eine fremde Zeile, 422 für einen
/// aufgehobenen Auftrag, 403 `not_confirmed` vor der Bestätigung. An einer vermittelten Kopplung
/// 202 über [`quittung_vermitteln`].
pub async fn auftrag_quittieren(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
    PfadParam((auftrag_id, empfaenger_id)): PfadParam<(i64, i64)>,
) -> Result<Response, AppError> {
    if let Some(abweisung) = fordere_bestaetigt(&state, &g).await? {
        return Ok(abweisung);
    }
    if !helfer::auftraege::is_own_row(&state.pool, g.kopplung_id, auftrag_id, empfaenger_id).await?
    {
        return Err(AppError::NotFound);
    }
    if let Some(antwort) = quittung_vermitteln(
        &state,
        &g,
        auftrag_id,
        empfaenger_id,
        "acknowledge",
        serde_json::Map::new(),
    )
    .await?
    {
        return Ok(antwort);
    }
    let benutzer_id: i64 =
        sqlx::query_scalar("SELECT benutzer_id FROM geraet_kopplung WHERE id = ?")
            .bind(g.kopplung_id)
            .fetch_one(&state.pool)
            .await?;
    crate::auftrag::quittung::acknowledge(
        &state,
        g.einsatz_id,
        auftrag_id,
        empfaenger_id,
        benutzer_id,
    )
    .await?;
    let auftrag = helfer::auftraege::load_own(&state.pool, g.kopplung_id, auftrag_id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(auftrag).into_response())
}

/// An einer vermittelten Kopplung des Hubs (LLH-2392, ADR-0153) schreibt ein Schritt der App an
/// einer eigenen Empfängerzeile nicht in den Spiegel: Er geht als Meldung `quittung` an das ELW,
/// das ihn über dieselbe Route der Helfer-App ausführt (`vermittlung::fern`), und kommt mit dem
/// nächsten Abgleich in den Spiegel zurück. Antwort 202 mit dem Auftrag, wie er im Spiegel steht;
/// 422 für einen aufgehobenen Auftrag, 503 `relay_backlog`, wenn der Ausgang des Einsatzes voll
/// ist. `None` an jeder anderen
/// Kopplung. `ende` ist das Ende der Route, `zusatz` Grund oder Rückmeldung.
async fn quittung_vermitteln(
    state: &AppState,
    g: &GeraetKontext,
    auftrag_id: i64,
    empfaenger_id: i64,
    ende: &str,
    zusatz: serde_json::Map<String, serde_json::Value>,
) -> Result<Option<Response>, AppError> {
    let vermittelt = {
        let mut conn = state.pool.acquire().await?;
        vermittlung::hub::load_vermittelt_an(&mut *conn, g.kopplung_id)
            .await?
            .is_some()
    };
    if !vermittelt {
        return Ok(None);
    }
    let schritt = vermittlung::fern::quittung_schritt(ende)
        .ok_or_else(|| AppError::Internal(format!("Kein Quittungsschritt zur Route {ende}")))?;
    crate::write_retry!(&state.pool, |conn| {
        // Wie der lokale Weg (`auftrag::zeile`, `auftrag::quittung`): ein aufgehobener Auftrag
        // nimmt keinen Schritt an, er geht gar nicht erst an das ELW.
        let aufgehoben: bool = sqlx::query_scalar(
            "SELECT aufgehoben_at IS NOT NULL FROM auftrag WHERE id = ? AND einsatz_id = ?",
        )
        .bind(auftrag_id)
        .bind(g.einsatz_id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(AppError::NotFound)?;
        if aufgehoben {
            return Err(AppError::UnprocessableEntity(
                "Der Auftrag ist aufgehoben".into(),
            ));
        }
        vermittlung::ausgang::check_platz(conn, g.einsatz_id).await?;
        let auftrag =
            vermittlung::abbildung::nach_aussen(conn, g.einsatz_id, "auftrag", auftrag_id).await?;
        let empfaenger = vermittlung::abbildung::nach_aussen(
            conn,
            g.einsatz_id,
            "auftrag_empfaenger",
            empfaenger_id,
        )
        .await?;
        let mut daten = zusatz.clone();
        daten.insert("auftrag".into(), serde_json::json!(auftrag));
        daten.insert("empfaenger".into(), serde_json::json!(empfaenger));
        daten.insert("schritt".into(), schritt.into());
        vermittlung::ausgang::einreihen(
            conn,
            g.kopplung_id,
            vermittlung::MeldungArt::Quittung,
            serde_json::Value::Object(daten),
        )
        .await
    })?;
    let auftrag = helfer::auftraege::load_own(&state.pool, g.kopplung_id, auftrag_id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Some((StatusCode::ACCEPTED, Json(auftrag)).into_response()))
}

/// Body von `POST …/decline`: der optionale Grund.
#[derive(Debug, Default, Deserialize)]
pub struct HelperDeclineBody {
    #[serde(default)]
    pub reason: Option<String>,
}

/// Body von `POST …/complete`: die optionale Rückmeldung.
#[derive(Debug, Default, Deserialize)]
pub struct HelperDoneBody {
    #[serde(default)]
    pub report: Option<String>,
}

/// Gemeinsamer Ablauf der Zeilenschritte (LLH-2154): bestätigt, eigene Zeile, Schritt über
/// `auftrag::zeile`, Antwort der neue Stand des Auftrags. An einer vermittelten Kopplung 202 über
/// [`quittung_vermitteln`].
async fn zeilenschritt(
    state: &AppState,
    g: &GeraetKontext,
    auftrag_id: i64,
    empfaenger_id: i64,
    schritt: crate::auftrag::zeile::Schritt,
) -> Result<Response, AppError> {
    if let Some(abweisung) = fordere_bestaetigt(state, g).await? {
        return Ok(abweisung);
    }
    if !helfer::auftraege::is_own_row(&state.pool, g.kopplung_id, auftrag_id, empfaenger_id).await?
    {
        return Err(AppError::NotFound);
    }
    use crate::auftrag::zeile::Schritt;
    let (ende, zusatz) = match &schritt {
        Schritt::Annehmen => ("accept", None),
        Schritt::Ablehnen { grund } => ("decline", grund.as_ref().map(|t| ("grund", t))),
        Schritt::Erledigen { rueckmeldung } => (
            "complete",
            rueckmeldung.as_ref().map(|r| ("rueckmeldung", r)),
        ),
    };
    let zusatz: serde_json::Map<String, serde_json::Value> = zusatz
        .map(|(k, v)| (k.to_owned(), serde_json::Value::from(v.as_str())))
        .into_iter()
        .collect();
    if let Some(antwort) =
        quittung_vermitteln(state, g, auftrag_id, empfaenger_id, ende, zusatz).await?
    {
        return Ok(antwort);
    }
    let benutzer_id: i64 =
        sqlx::query_scalar("SELECT benutzer_id FROM geraet_kopplung WHERE id = ?")
            .bind(g.kopplung_id)
            .fetch_one(&state.pool)
            .await?;
    crate::auftrag::zeile::ausfuehren(
        state,
        g.einsatz_id,
        auftrag_id,
        empfaenger_id,
        benutzer_id,
        schritt,
    )
    .await?;
    let auftrag = helfer::auftraege::load_own(&state.pool, g.kopplung_id, auftrag_id)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(auftrag).into_response())
}

/// POST /api/devices/me/tasks/{aid}/recipients/{empf}/accept — „Annehmen“ (schließt die Quittung
/// ein). 404 fremde Zeile, 422 aufgehoben/erledigt oder schon abgelehnt, 403 `not_confirmed`.
pub async fn auftrag_annehmen(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
    PfadParam((auftrag_id, empfaenger_id)): PfadParam<(i64, i64)>,
) -> Result<Response, AppError> {
    zeilenschritt(
        &state,
        &g,
        auftrag_id,
        empfaenger_id,
        crate::auftrag::zeile::Schritt::Annehmen,
    )
    .await
}

/// POST /api/devices/me/tasks/{aid}/recipients/{empf}/decline — „Ablehnen“ mit optionalem Grund
/// (≤ 500 Zeichen). 422 nach einer Annahme.
pub async fn auftrag_ablehnen(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
    PfadParam((auftrag_id, empfaenger_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<HelperDeclineBody>,
) -> Result<Response, AppError> {
    let grund = crate::routes::support::optional_max(
        body.reason,
        "reason",
        crate::auftrag::zeile::ABLEHNUNGSGRUND_MAX,
    )?;
    zeilenschritt(
        &state,
        &g,
        auftrag_id,
        empfaenger_id,
        crate::auftrag::zeile::Schritt::Ablehnen { grund },
    )
    .await
}

/// POST /api/devices/me/tasks/{aid}/recipients/{empf}/complete — „Erledigt“ mit optionaler
/// Rückmeldung (≤ 2.000 Zeichen). 422 ohne vorherige Annahme.
pub async fn auftrag_erledigen(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
    PfadParam((auftrag_id, empfaenger_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<HelperDoneBody>,
) -> Result<Response, AppError> {
    let rueckmeldung = crate::routes::support::optional_max(
        body.report,
        "report",
        crate::auftrag::zeile::RUECKMELDUNG_MAX,
    )?;
    zeilenschritt(
        &state,
        &g,
        auftrag_id,
        empfaenger_id,
        crate::auftrag::zeile::Schritt::Erledigen { rueckmeldung },
    )
    .await
}

/// Body von `PUT /api/devices/me/push`: die Push-Anmeldung der iOS-Helfer-App, wie die
/// Lifeline-App sie bildet (ADR-0090).
#[derive(Debug, Deserialize)]
pub struct HelperPushBody {
    /// Zufällige UUID, die das Gerät erzeugt und behält (AAD der Verschlüsselung).
    pub registration_id: String,
    /// Geräte-Token von APNs, Hex.
    pub token: String,
    /// `sandbox` oder `production`.
    pub environment: String,
    /// 32 Byte als Base64url: der Schlüssel des Geräts für die Nutzlast.
    pub key: String,
    /// iOS erlaubt der App Critical Alerts (LLH-2158); fehlt bei älteren Apps, dann `false`.
    #[serde(default)]
    pub critical_alerts: bool,
}

const PUSH_TOKEN_MAX: usize = 200;

/// PUT /api/devices/me/push — Push-Anmeldung der Helfer-App (ersetzt eine vorige); 204. Erlaubt
/// schon vor der Bestätigung, zugestellt wird erst danach (`helfer::pager`). 400 bei falschem
/// Feld.
pub async fn push_anmelden(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
    JsonBody(body): JsonBody<HelperPushBody>,
) -> Result<StatusCode, AppError> {
    let (kennung, token, umgebung, schluessel) = body.pruefen()?;
    helfer::push::save_registration(
        &state.pool,
        &helfer::push::HelferPushAnmeldung {
            kopplung_id: g.kopplung_id,
            kennung,
            token,
            umgebung,
            schluessel,
            kritisch: body.critical_alerts,
        },
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

impl HelperPushBody {
    /// Prüft die Felder: `(kennung, token, umgebung, schluessel)`, 400 bei falschem Feld. Auch für
    /// `PUT /api/helper-devices/me/push` (ADR-0176).
    pub fn pruefen(
        &self,
    ) -> Result<(String, String, crate::ios_push::relais::Umgebung, [u8; 32]), AppError> {
        let kennung = self.registration_id.trim();
        uuid::Uuid::parse_str(kennung)
            .map_err(|_| AppError::Validation("registration_id ist keine UUID".into()))?;
        let token = self.token.trim();
        if token.is_empty()
            || token.len() > PUSH_TOKEN_MAX
            || !token.chars().all(|c| c.is_ascii_hexdigit())
        {
            return Err(AppError::Validation(format!(
                "token muss 1 bis {PUSH_TOKEN_MAX} Hex-Zeichen lang sein"
            )));
        }
        let umgebung = match self.environment.as_str() {
            "sandbox" => crate::ios_push::relais::Umgebung::Sandbox,
            "production" => crate::ios_push::relais::Umgebung::Production,
            _ => {
                return Err(AppError::Validation(
                    "environment muss sandbox oder production sein".into(),
                ))
            }
        };
        let schluessel: [u8; 32] = crate::web_push::krypto::b64_lesen(self.key.trim())
            .and_then(|b| b.try_into().ok())
            .ok_or_else(|| AppError::Validation("key muss 32 Byte als Base64url sein".into()))?;
        Ok((kennung.to_string(), token.to_string(), umgebung, schluessel))
    }
}

/// DELETE /api/devices/me/push — meldet die Push-Anmeldung ab; 204, auch ohne Anmeldung.
pub async fn push_abmelden(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
) -> Result<StatusCode, AppError> {
    let mut conn = state.pool.acquire().await?;
    helfer::push::delete_registration(&mut conn, g.kopplung_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------- Position senden (Helfer-Sitzung) ----------

/// Wert von `reason` im 403 einer Sendung, wenn „Ortung im Einsatz“ der Organisation aus ist.
pub const GRUND_ORTUNG_AUS: &str = "tracking_off";

/// Wert von `reason` im 403 einer Sendung, wenn die Kraft bei der Anmeldung „Mich orten lassen“
/// nicht gewählt hat (`ortung_gewuenscht = 0`, LLH-2391). Die App startet dann keinen
/// Ortungsdienst.
pub const GRUND_ORTUNG_NICHT_GEWUENSCHT: &str = "tracking_not_requested";

/// Body von `PUT /api/devices/me/position`: eine Position (`lat`, `lon`, `recorded_at`) oder
/// `paused`.
#[derive(Debug, Deserialize)]
pub struct PositionBody {
    #[serde(default)]
    pub lat: Option<f64>,
    #[serde(default)]
    pub lon: Option<f64>,
    /// Genauigkeit in Metern; angenommen, aber nicht gespeichert.
    #[serde(default)]
    pub accuracy_m: Option<f64>,
    /// Zeitpunkt der Messung am Gerät, RFC 3339.
    #[serde(default)]
    pub recorded_at: Option<String>,
    /// `true` pausiert die Ortung, `false` setzt sie fort; dann ohne Koordinate.
    #[serde(default)]
    pub paused: Option<bool>,
}

/// Antwort von `PUT /api/devices/me/position`.
#[derive(Debug, Serialize, ToSchema)]
pub struct PositionAntwort {
    /// Mindestens ein Ziel hat die Position übernommen; `false` bei einer älteren als der
    /// gespeicherten, während einer Pause und beim Pausieren selbst.
    pub stored: bool,
    /// Uhrzeit des Servers (UTC, `%Y-%m-%d %H:%M:%S`).
    pub server_time: String,
}

/// Abweisung mit Grund (`{error, reason}`), wie `tracker_taken` beim Bestätigen.
pub(crate) fn abgewiesen(status: StatusCode, meldung: &str, grund: &str) -> Response {
    (
        status,
        Json(serde_json::json!({ "error": meldung, "reason": grund })),
    )
        .into_response()
}

/// Prüft eine Position vor der Transaktion: ein fehlendes Feld und ein Zeitpunkt, der kein
/// RFC 3339 ist, sind 400 (das Feld für sich, `src/AGENTS.md`, Statuscode-Konvention); eine
/// Koordinate außerhalb des Bereichs ist 422 (`pruefe_koordinate`, Spec „Fehlerwerte“).
fn pruefe_position(body: &PositionBody) -> Result<(f64, f64, String), AppError> {
    let (Some(lat), Some(lon), Some(zeitpunkt)) = (body.lat, body.lon, body.recorded_at.as_deref())
    else {
        return Err(AppError::Validation(
            "Erwartet lat, lon und recorded_at oder paused".into(),
        ));
    };
    chrono::DateTime::parse_from_rfc3339(zeitpunkt).map_err(|_| {
        AppError::Validation("recorded_at muss ein Zeitpunkt nach RFC 3339 sein".into())
    })?;
    crate::routes::support::pruefe_koordinate(Some(lat), Some(lon), "lat", "lon")?;
    Ok((lat, lon, zeitpunkt.to_string()))
}

/// PUT /api/devices/me/position — die Helfer-App sendet ihre Position oder pausiert.
///
/// - 200 `{stored, server_time}`; geschrieben wird an das Ziel nur als Ortungsgerät, an die
///   Person nur mit Zuordnung und „Auch Personen orten“ (Quelle `helfer`, Zeitpunkt geklemmt).
/// - `{paused: true}` setzt `pausiert_at` und löscht die Personenposition, `{paused: false}`
///   setzt fort; beides erst ab `aktiv` (sonst 409 `unconfirmed`), und nur eine Änderung
///   erreicht die Leitung, gedrosselt (LLH-2193).
/// - 401 Sitzung ungültig (beendet, Einsatz beendet); 403 `{reason: "tracking_not_requested"}`
///   ohne „Mich orten lassen“ (vor jeder anderen Prüfung, auch für `paused`), `"tracking_off"`
///   Ortung der Organisation aus, `"no_role"` weder Ortungsgerät noch Person, `"target_removed"`
///   Ziel aufgelöst oder weg; 409 `{reason: "unconfirmed"}` noch nicht bestätigt, nichts
///   gespeichert; 400 Feld fehlt oder Zeitpunkt kein RFC 3339; 422 Koordinate außerhalb des
///   Bereichs.
/// - An einer vermittelten Kopplung des Hubs (LLH-2392, ADR-0153) dieselben Prüfungen, aber kein
///   Schreiben: Die Position bleibt nur im Speicher (`vermittlung::positionen`), bis das ELW sie
///   im Abgleich abholt (`stored: true`). Pause und Fortsetzen setzen nur `pausiert_at` und gehen
///   als Meldung an das ELW, das die Personenposition löscht; 503 `relay_backlog`, wenn der
///   Ausgang des Einsatzes voll ist.
pub async fn position_senden(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
    JsonBody(body): JsonBody<PositionBody>,
) -> Result<Response, AppError> {
    let sendekontext = position::load_sendekontext(&state.pool, g.kopplung_id).await?;
    if !sendekontext.ortung_gewuenscht {
        return Ok(abgewiesen(
            StatusCode::FORBIDDEN,
            "Bei der Anmeldung wurde keine Ortung gewählt",
            GRUND_ORTUNG_NICHT_GEWUENSCHT,
        ));
    }
    // Vor der Schreibtransaktion: die Org-Einstellung liegt auf einer eigenen Verbindung.
    let ortung =
        crate::org::einstellungen::ortung_der_org(&state.pool, sendekontext.org_id).await?;
    if !ortung.im_einsatz {
        return Ok(abgewiesen(
            StatusCode::FORBIDDEN,
            "Die Ortung ist für diese Organisation ausgeschaltet",
            GRUND_ORTUNG_AUS,
        ));
    }
    let einsatz_id = g.einsatz_id;
    let kopplung_id = g.kopplung_id;
    let antwort = |stored| {
        Json(PositionAntwort {
            stored,
            server_time: crate::zeit::jetzt(),
        })
        .into_response()
    };

    let vermittelt = sendekontext.vermittelt;

    if let Some(pausiert) = body.paused {
        let ergebnis = crate::write_retry!(&state.pool, |conn| {
            let ergebnis = position::pausieren(conn, kopplung_id, pausiert).await?;
            if vermittelt && matches!(&ergebnis, Ok(p) if p.geaendert) {
                // Erst nach der Prüfung des Zustands: eine unbestätigte Kopplung bleibt 409.
                vermittlung::ausgang::check_platz(conn, einsatz_id).await?;
                let art = if pausiert {
                    vermittlung::MeldungArt::Pausiert
                } else {
                    vermittlung::MeldungArt::Fortgesetzt
                };
                vermittlung::ausgang::einreihen(conn, kopplung_id, art, serde_json::json!({}))
                    .await?;
            }
            Ok(ergebnis)
        })?;
        // Auch beim Fortsetzen: Eine Sendung, die vor der Pause durch die Prüfung lief und erst
        // danach im Puffer landete, ginge sonst nach dem Fortsetzen noch an das ELW.
        if vermittelt {
            vermittlung::positionen::vergiss(&state.pool, kopplung_id);
        }
        let p = match ergebnis {
            Ok(p) => p,
            Err(a) => {
                return Ok(abgewiesen(
                    StatusCode::CONFLICT,
                    "Die Leitung hat die Anmeldung noch nicht bestätigt",
                    a.grund(),
                ))
            }
        };
        if p.geaendert {
            state.live.publiziere_helfer_selbst(einsatz_id, kopplung_id);
        }
        if let Some(pid) = p.person {
            ortung::publiziere(&state, einsatz_id, Ortungsziel::Person(pid));
        }
        return Ok(antwort(false));
    }

    let (lat, lon, zeitpunkt) = pruefe_position(&body)?;
    if vermittelt {
        let ergebnis = crate::write_retry!(&state.pool, |conn| {
            position::check_vermittelt(conn, kopplung_id, ortung.personen).await
        })?;
        let kennung = match ergebnis {
            Ok(Some(kennung)) => kennung,
            Ok(None) => return Ok(antwort(false)),
            Err(a) => return Ok(abweisung_antwort(a)),
        };
        // Wie `position::senden`: der Zeitpunkt des Geräts geklemmt, im Paket in UTC.
        let zeitpunkt = ortung::klemme_zeitpunkt(&zeitpunkt, &crate::zeit::jetzt());
        let zeitpunkt = chrono::DateTime::parse_from_rfc3339(&zeitpunkt).map_or(zeitpunkt, |t| {
            crate::zeit::formatiere_utc(t.with_timezone(&chrono::Utc))
        });
        vermittlung::positionen::merke(
            &state.pool,
            kopplung_id,
            vermittlung::HelferPosition {
                kennung,
                lat,
                lon,
                genauigkeit: body.accuracy_m.filter(|g| g.is_finite() && *g >= 0.0),
                zeitpunkt,
            },
        );
        state
            .live
            .publiziere_helfer_position(einsatz_id, kopplung_id);
        return Ok(antwort(true));
    }
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        position::senden(
            conn,
            einsatz_id,
            kopplung_id,
            ortung.personen,
            lat,
            lon,
            &zeitpunkt,
        )
        .await
    })?;
    let gesendet = match ergebnis {
        Ok(gesendet) => gesendet,
        Err(a) => return Ok(abweisung_antwort(a)),
    };
    for ziel in &gesendet.geaendert {
        ortung::publiziere(&state, einsatz_id, *ziel);
    }
    if gesendet.gespeichert {
        state
            .live
            .publiziere_helfer_position(einsatz_id, kopplung_id);
    }
    Ok(antwort(gesendet.gespeichert))
}

/// Die Antwort auf eine abgewiesene Sendung (`reason` aus [`Abweisung::grund`]).
fn abweisung_antwort(a: Abweisung) -> Response {
    let (status, meldung) = match a {
        Abweisung::Unbestaetigt => (
            StatusCode::CONFLICT,
            "Die Leitung hat die Anmeldung noch nicht bestätigt",
        ),
        Abweisung::KeineRolle => (
            StatusCode::FORBIDDEN,
            "Dieses Gerät ortet weder ein Ziel noch eine Person",
        ),
        Abweisung::ZielEntfernt => (StatusCode::FORBIDDEN, "Das Ziel gibt es nicht mehr"),
    };
    abgewiesen(status, meldung, a.grund())
}

// ---------- Bestätigen, Ablehnen, Entfernen (Leitung) ----------

/// Wert von `reason` im 409 des Bestätigens, wenn das Ziel schon ein Ortungsgerät hat; `holder`
/// nennt dessen Kopplung (Spec Helfer-App, „Ein Ortungsgerät je Ziel“).
pub const GRUND_ORTUNGSGERAET_BELEGT: &str = "tracker_taken";

/// Wert von `reason` im 409 des Bestätigens, wenn das gespeicherte Ziel nicht mehr das ist, das die
/// Leitung gesehen hat (`expected_target`, LLH-2194): der Helfer hat es inzwischen geändert.
pub const GRUND_ZIEL_GEAENDERT: &str = "target_changed";

/// Warum das Bestätigen nichts geschrieben hat.
enum NichtBestaetigt {
    Belegt(i64),
    OrtungNichtGewuenscht,
    ZielGeaendert,
}

/// „Als Kraft aufnehmen“ beim Bestätigen (LLH-2391): eine Ad-hoc-Kraft aus dem Profil.
#[derive(Debug, Deserialize)]
pub struct AufnahmeEingabe {
    /// `fuehrer`, `unterfuehrer` oder `mannschaft`; ein anderer Wert ist 400.
    #[serde(default)]
    pub strength_position: Option<String>,
    /// Funktion der Kraft; fehlt sie, die erste Qualifikation des Profils in Katalogreihenfolge,
    /// sonst die erste des Profils.
    #[serde(default)]
    pub function: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct BestaetigenBody {
    /// Korrigiertes Ziel; fehlt es, bleibt das gewählte.
    #[serde(default)]
    pub target: Option<ZielEingabe>,
    /// Das Ziel, das die Leitung gesehen hat; weicht das gespeicherte ab, ist es 409
    /// `target_changed` (LLH-2194). Beim ersten Bestätigen Pflicht, wenn `target` fehlt.
    #[serde(default)]
    pub expected_target: Option<ZielEingabe>,
    /// Vorhandene Kraft in `einsatz_personal`. Zuordnen ist kein Orten: die Position geht nur
    /// mit „Mich als Person orten“ und „Auch Personen orten“ der Organisation an sie.
    #[serde(default)]
    pub person_id: Option<i64>,
    pub is_tracker: bool,
    /// Das bisherige Ortungsgerät des Ziels verliert die Rolle an diesen Helfer.
    #[serde(default)]
    pub replace: bool,
    /// Als Ad-hoc-Kraft aufnehmen (LLH-2391), an der Einheit, wenn das Ziel eine ist.
    #[serde(default)]
    pub admit: Option<AufnahmeEingabe>,
    /// Einen Stammsatz (`personal.id`) disponieren und zuordnen (LLH-2391).
    #[serde(default)]
    pub personal_id: Option<i64>,
}

impl BestaetigenBody {
    /// Die gewählte Kraft, geprüft ohne Datenbank: Stärke-Position und Funktion wie beim
    /// Disponieren (400, das Feld für sich, vor der Kombination); höchstens eine von `admit`,
    /// `person_id` und `personal_id` (422, eine Feld-Kombination). Den Katalog für die Vorgabe
    /// der Funktion ergänzt der Aufrufer.
    fn kraft(&self) -> Result<bestaetigung::KraftWahl, AppError> {
        use bestaetigung::{Aufnahme, KraftWahl};
        let aufnahme = match &self.admit {
            Some(a) => {
                let staerke_position = crate::routes::support::trimme(a.strength_position.clone());
                if let Some(p) = staerke_position.as_deref() {
                    crate::routes::support::parse_enum(
                        crate::staerke::StaerkePosition::parse,
                        p,
                        "Ungültige Stärke-Position",
                    )?;
                }
                let funktion = crate::routes::support::optional_max(
                    a.function.clone(),
                    "Funktion",
                    crate::personal::ADHOC_TEXT_MAX,
                )?;
                Some(Aufnahme {
                    staerke_position,
                    funktion,
                    katalog: Vec::new(),
                })
            }
            None => None,
        };
        let angaben = usize::from(aufnahme.is_some())
            + usize::from(self.person_id.is_some())
            + usize::from(self.personal_id.is_some());
        if angaben > 1 {
            return Err(AppError::UnprocessableEntity(
                "Höchstens eines von admit, person_id und personal_id angeben".into(),
            ));
        }
        Ok(match (aufnahme, self.person_id, self.personal_id) {
            (Some(a), _, _) => KraftWahl::Aufnahme(a),
            (None, Some(pid), _) => KraftWahl::Vorhanden(pid),
            (None, None, Some(stamm)) => KraftWahl::Stammsatz(stamm),
            (None, None, None) => KraftWahl::Keine,
        })
    }
}

/// POST /api/incidents/{id}/helpers/{gid}/confirm — bestätigt einen wartenden Helfer (`aktiv`,
/// 72 h ab jetzt) oder ändert Ziel, Kraft und Ortungsrolle eines aktiven. Ein ETB-Eintrag.
///
/// Die Bestätigung gilt nur für das Ziel, das die Leitung gesehen hat (`expected_target`,
/// LLH-2194): ein unbestätigter Helfer darf sein Ziel bis dahin selbst ändern. Ein Helfer ohne
/// Ziel (Selbstanmeldung) wird ohne Ziel bestätigt, wenn `target` fehlt.
///
/// Die Kraft (LLH-2391): `admit` legt in derselben Transaktion eine Ad-hoc-Kraft aus dem Profil
/// an (an der Einheit, wenn das Ziel eine ist), `personal_id` disponiert einen Stammsatz,
/// `person_id` ordnet eine vorhandene Kraft zu; höchstens eines davon. Eine neue Kraft kommt an
/// die Einheit des Ziels bzw. als Besatzung auf das Fahrzeug des Ziels und an dessen Einheit
/// ([`bestaetigung::Platz`]); `admit` an einer Kopplung mit noch aktiver Kraft behält diese.
/// Mit `admit` oder `personal_id` gilt wie bei `POST …/personnel/bulk` auch das Recht am Modul
/// Personal und für den Platz das an Einheiten bzw. Fahrzeugen (403 vor jedem Schreiben).
///
/// 400 Stärke-Position oder Funktion ungültig; 404 fremd, Stammsatz
/// unbekannt; 409 abgelehnt oder beendet, Stammsatz schon disponiert, `{reason:
/// "target_changed"}`, wenn das gespeicherte Ziel nicht `expected_target` ist, oder `{reason:
/// "tracker_taken", holder}`, wenn das Ziel schon ein Ortungsgerät hat und `replace` fehlt; 422
/// mehr als eine Kraft, Ziel oder Person fremd, erstes Bestätigen ohne `target` und
/// `expected_target` bei einem Helfer mit Ziel, Ortungsgerät ohne Ziel, Stammsatz außer Dienst, `{reason:
/// "tracking_not_requested"}` Ortungsgerät, obwohl die Kraft „Mich orten lassen“ nicht gewählt
/// hat (die App sendet dann nicht).
pub async fn bestaetigen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
    PfadParam((_eid, kopplung_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<BestaetigenBody>,
) -> Result<Response, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let org_id = ctx.einsatz.org_id;
    let mut kraft = body.kraft()?;
    // Modulfreigabe der Zielmodule vor jedem Schreiben, für das Ziel, das jetzt gilt; ändert es
    // sich bis zur Transaktion so, dass es mehr braucht, ist es 409 `target_changed`.
    let geprueft = match &kraft {
        bestaetigung::KraftWahl::Aufnahme(_) | bestaetigung::KraftWahl::Stammsatz(_) => {
            ctx.fordere_zielmodul_schreiben::<Personal>(&state.pool)
                .await?;
            let mut conn = state.pool.acquire().await?;
            let ziel = match body.target {
                Some(t) => Some(t.spalte()),
                None => bestaetigung::stand(&mut conn, einsatz_id, kopplung_id)
                    .await?
                    .ziel(),
            };
            let platz = bestaetigung::platz_der_kraft(&mut conn, einsatz_id, ziel).await?;
            drop(conn);
            if platz.einheit_id.is_some() {
                ctx.fordere_zielmodul_schreiben::<Einheiten>(&state.pool)
                    .await?;
            }
            if platz.fahrzeug_id.is_some() {
                ctx.fordere_zielmodul_schreiben::<Fahrzeuge>(&state.pool)
                    .await?;
            }
            Some(platz)
        }
        bestaetigung::KraftWahl::Keine | bestaetigung::KraftWahl::Vorhanden(_) => None,
    };
    if let bestaetigung::KraftWahl::Aufnahme(a) = &mut kraft {
        if a.funktion.is_none() {
            a.katalog = crate::personal::qualifikation_repo::liste(&state.pool, org_id)
                .await?
                .into_iter()
                .map(|q| q.label)
                .collect();
        }
    }
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let von = ctx.benutzer.id;
    let leitung = &ctx.benutzer.anzeigename;
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        let stand = bestaetigung::stand(conn, einsatz_id, kopplung_id).await?;
        // Nur an einem offenen Helfer; einen abgelehnten oder beendeten meldet `bestaetigen` (409).
        let offen = stand.ist_unbestaetigt() || stand.ist_aktiv();
        match body.expected_target {
            Some(gesehen) if offen && stand.ziel() != Some(gesehen.spalte()) => {
                return Ok(Err(NichtBestaetigt::ZielGeaendert));
            }
            None if body.target.is_none() && stand.ist_unbestaetigt() && stand.ziel().is_some() => {
                return Err(AppError::UnprocessableEntity(
                    "Bitte das angezeigte Ziel mitschicken".into(),
                ));
            }
            _ => {}
        }
        let ziel = match body.target {
            Some(t) => Some(anmeldung::check_ziel(conn, einsatz_id, Some(t)).await?),
            None => stand.ziel(),
        };
        if let Some(geprueft) = &geprueft {
            let platz = bestaetigung::platz_der_kraft(conn, einsatz_id, ziel).await?;
            if platz.braucht_mehr_als(geprueft) {
                return Ok(Err(NichtBestaetigt::ZielGeaendert));
            }
        }
        let eingabe = Bestaetigung {
            ziel,
            // Je Versuch neu: `write_retry!` kann den Block wiederholen.
            kraft: kraft.clone(),
            org_id,
            ortungsgeraet: body.is_tracker,
            ersetzen: body.replace,
            von,
        };
        match bestaetigung::bestaetigen(conn, &stand, eingabe).await? {
            Bestaetigt::Belegt { halter } => Ok(Err(NichtBestaetigt::Belegt(halter))),
            Bestaetigt::OrtungNichtGewuenscht => Ok(Err(NichtBestaetigt::OrtungNichtGewuenscht)),
            Bestaetigt::Ja {
                erstmals,
                ziel_name,
                person_name,
                ersetzt,
                alte_person,
                kraft,
            } => {
                let text = match &kraft {
                    Some(k) if k.aufgenommen => bestaetigung::etb_text_aufnahme(
                        &stand.anzeigename,
                        leitung,
                        erstmals,
                        ziel_name.as_deref(),
                        body.is_tracker,
                        ersetzt.as_deref(),
                    ),
                    _ => bestaetigung::etb_text(
                        &stand.anzeigename,
                        leitung,
                        erstmals,
                        ziel_name.as_deref(),
                        person_name.as_deref(),
                        body.is_tracker,
                        ersetzt.as_deref(),
                    ),
                };
                let etb_id =
                    crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, &text).await?;
                Ok(Ok((etb_id, alte_person, kraft)))
            }
        }
    })?;
    let (etb_id, alte_person, neue_kraft) = match ergebnis {
        Ok(wert) => wert,
        Err(NichtBestaetigt::Belegt(halter)) => {
            return Ok((
                StatusCode::CONFLICT,
                Json(serde_json::json!({
                    "error": "Das Ziel hat schon ein Ortungsgerät",
                    "reason": GRUND_ORTUNGSGERAET_BELEGT,
                    "holder": halter,
                })),
            )
                .into_response())
        }
        Err(NichtBestaetigt::OrtungNichtGewuenscht) => {
            return Ok(abgewiesen(
                StatusCode::UNPROCESSABLE_ENTITY,
                "Die Kraft hat „Mich orten lassen“ nicht gewählt",
                GRUND_ORTUNG_NICHT_GEWUENSCHT,
            ))
        }
        Err(NichtBestaetigt::ZielGeaendert) => {
            return Ok(abgewiesen(
                StatusCode::CONFLICT,
                "Der Helfer hat sein Ziel inzwischen geändert",
                GRUND_ZIEL_GEAENDERT,
            ))
        }
    };
    state.live.publiziere(einsatz_id, etb_id);
    state.live.publiziere_helfer(einsatz_id, kopplung_id);
    if let Some(pid) = alte_person {
        ortung::publiziere(&state, einsatz_id, Ortungsziel::Person(pid));
    }
    if let Some(k) = neue_kraft {
        crate::routes::einsatz_personal::sse_personal(&state, einsatz_id, k.ep_id);
        if let Some(eid) = k.einheit_id {
            crate::routes::einsatz_einheit::sse_einheit(&state, einsatz_id, eid);
        }
        if let Some(fid) = k.fahrzeug_id {
            crate::routes::einsatz_fahrzeug::sse_fahrzeug(&state, einsatz_id, fid);
        }
    }
    Ok(Json(helfer::laden(&state.pool, einsatz_id, kopplung_id).await?).into_response())
}

/// POST /api/incidents/{id}/helpers/{gid}/reject — lehnt einen wartenden Helfer ab: `abgelehnt`,
/// Sitzungen weg, ETB-Eintrag. 404 fremd; 409, wenn er nicht mehr wartet.
pub async fn ablehnen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
    PfadParam((_eid, kopplung_id)): PfadParam<(i64, i64)>,
) -> Result<Json<HelferAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let von = ctx.benutzer.id;
    let leitung = &ctx.benutzer.anzeigename;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        let stand = bestaetigung::stand(conn, einsatz_id, kopplung_id).await?;
        if !geraet_repo::helfer_ablehnen(conn, kopplung_id, von).await? {
            return Err(AppError::Conflict(
                "Nur eine wartende Anmeldung lässt sich ablehnen".into(),
            ));
        }
        let text = format!("Helfer „{}“ abgelehnt von {leitung}.", stand.anzeigename);
        crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, &text).await
    })?;
    state.live.melde_kopplung_ende(kopplung_id);
    state.live.publiziere(einsatz_id, etb_id);
    state.live.publiziere_helfer(einsatz_id, kopplung_id);
    Ok(Json(
        helfer::laden(&state.pool, einsatz_id, kopplung_id).await?,
    ))
}

/// Beendet eine Helfer-Kopplung (ein Schritt der Transaktion): Widerruf wie beim Gerät; die
/// gemeinsame Endstelle löscht die Position einer zugeordneten Person (Spec „Personenposition“,
/// `helfer::ende`). Liefert, ob beendet wurde.
async fn helfer_beenden(
    conn: &mut sqlx::SqliteConnection,
    kopplung_id: i64,
    von: i64,
) -> Result<bool, AppError> {
    geraet_repo::widerrufen(conn, kopplung_id, von).await
}

/// Live nach dem Ende einer Kopplung, die vielleicht eine Helfer-Kopplung ist (nach dem Commit):
/// `helfer` an die Leitung und, mit Person, deren Ereignis der Lagekarte. Für Wege, die nicht
/// wissen, ob sie einen Helfer beendet haben (Einheit auflösen). Ein Lesefehler steht nur im Log:
/// geschrieben ist schon alles.
pub(crate) async fn melde_helfer_ende(state: &AppState, einsatz_id: i64, kopplung_id: i64) {
    let zeile: Result<Option<Option<i64>>, sqlx::Error> = sqlx::query_scalar(
        "SELECT person_id FROM geraet_kopplung WHERE id = ? AND ansicht = 'helfer'",
    )
    .bind(kopplung_id)
    .fetch_optional(&state.pool)
    .await;
    match zeile {
        Ok(Some(person_id)) => {
            state.live.publiziere_helfer(einsatz_id, kopplung_id);
            if let Some(pid) = person_id {
                ortung::publiziere(state, einsatz_id, Ortungsziel::Person(pid));
            }
        }
        Ok(None) => {}
        Err(e) => tracing::warn!(error = %e, kopplung_id, "Helfer-Ende nicht gemeldet"),
    }
}

/// Live nach [`helfer::ende::raeume_abgelaufene`] (nach dem Commit).
fn melde_geraeumt(state: &AppState, geraeumt: &[helfer::ende::Geraeumt]) {
    for g in geraeumt {
        state.live.publiziere_helfer(g.einsatz_id, g.kopplung_id);
        ortung::publiziere(state, g.einsatz_id, Ortungsziel::Person(g.person_id));
    }
}

/// Ergebnis von [`abmelden_tx`]: ETB-Eintrag (nur nach der Bestätigung), Einsatz und Person der
/// abgemeldeten Kopplung.
pub(crate) struct Abgemeldet {
    /// Fehlt, wenn die Abmeldung kein ETB schreibt (unbestätigte Kopplung, LLH-2193, oder
    /// [`EtbBeimAbmelden::NurBestaetigt`]).
    etb_id: Option<i64>,
    einsatz_id: i64,
    kopplung_id: i64,
    person_id: Option<i64>,
    /// Die mit „Ich bin raus“ entlassene Kraft und was sie außerhalb des Personals trug.
    entlassen: Option<(i64, crate::routes::einsatz_personal::Betroffen)>,
    /// Eine vermittelte Kopplung des Hubs (LLH-2392): ihre gemerkte Position fällt.
    vermittelt: bool,
}

/// Was eine Abmeldung mit der zugeordneten Kraft macht.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum KraftBeimAbmelden {
    /// Sie bleibt (Abmelden in der App, Logout, neues Einlösen oder Beitreten).
    Bleibt,
    /// „Ich bin raus“ (LLH-2391): eine noch aktive Kraft wird entlassen, Akteur ist das
    /// Gerätekonto. Hat die Leitung sie schon entlassen, bleibt es dabei.
    Entlassen,
}

/// Wann eine Abmeldung einen ETB-Eintrag schreibt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum EtbBeimAbmelden {
    /// Außer für eine unbestätigte Kopplung (Abmelden in der App, Logout, neues Einlösen):
    /// einen unbestätigten Helfer hat noch kein Mensch gesehen (LLH-2193, GER-02).
    AusserUnbestaetigt,
    /// Nur für eine bestätigte Kopplung: eine unbestätigte kennt das ETB noch nicht (zweites
    /// Beitreten desselben Helfergeräts, LLH-2193).
    NurBestaetigt,
}

/// Die Kraft meldet sich ab (ein Schritt der Transaktion): Kopplung beendet wie ein Widerruf durch
/// das Gerät selbst, Ereignis `abgemeldet`, Personenposition gelöscht, ETB-Eintrag unter dem
/// Gerätekonto. `None`, wenn die Kopplung schon beendet war.
///
/// Ein unbestätigter Helfer schreibt nichts ins ETB (LLH-2193, GER-02): ihn hat noch kein Mensch
/// gesehen, und Name und Häufigkeit stünden sonst in der Hand dessen, der den ausgehängten QR
/// hat. Die Kopplungsspur hält das Ende trotzdem fest.
async fn abmelden_tx(
    conn: &mut sqlx::SqliteConnection,
    g: &GeraetKontext,
    geraetekonto: i64,
) -> Result<Option<Abgemeldet>, AppError> {
    abmelden_kopplung_tx(
        conn,
        g.einsatz_id,
        g.kopplung_id,
        geraetekonto,
        EtbBeimAbmelden::AusserUnbestaetigt,
        KraftBeimAbmelden::Bleibt,
    )
    .await
}

/// [`abmelden_tx`] für eine Kopplung nach Kennung, mit der Wahl, wann das ETB schreibt und was
/// mit der zugeordneten Kraft geschieht. Mit [`KraftBeimAbmelden::Entlassen`] entlässt sie eine
/// noch aktive Kraft wie `…/stand-down` (`entlassen_tx`, Zeitachse), und der eine ETB-Eintrag
/// nennt beides.
///
/// Eine vermittelte Kopplung am Hub (LLH-2392) endet hier wie jede andere, aber ohne ETB und ohne
/// Entlassen: der Einsatz ist ein Spiegel, beides geschieht am ELW. Dafür geht eine Meldung in
/// den Ausgang, immer, auch über der Grenze des Ausgangs: `raus` nur für „Ich bin raus“
/// ([`KraftBeimAbmelden::Entlassen`]) an einer `aktiv`en Kopplung, sonst `abgemeldet` (Logout,
/// neues Einlösen oder Beitreten, „Ich bin raus“ vor der Bestätigung).
pub(crate) async fn abmelden_kopplung_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    kopplung_id: i64,
    geraetekonto: i64,
    etb: EtbBeimAbmelden,
    kraft: KraftBeimAbmelden,
) -> Result<Option<Abgemeldet>, AppError> {
    use crate::personal::disposition_repo;
    let stand = bestaetigung::stand(conn, einsatz_id, kopplung_id).await?;
    if vermittlung::hub::load_vermittelt_an(conn, kopplung_id)
        .await?
        .is_some()
    {
        if !geraet_repo::abmelden(conn, kopplung_id, geraetekonto).await? {
            return Ok(None);
        }
        // Nur „Ich bin raus“ entlässt; Logout, neues Einlösen oder Beitreten nicht (Spec).
        let art = if kraft == KraftBeimAbmelden::Entlassen && stand.ist_aktiv() {
            vermittlung::MeldungArt::Raus
        } else {
            vermittlung::MeldungArt::Abgemeldet
        };
        vermittlung::ausgang::einreihen(conn, kopplung_id, art, serde_json::json!({})).await?;
        return Ok(Some(Abgemeldet {
            etb_id: None,
            einsatz_id,
            kopplung_id,
            person_id: stand.person_id,
            entlassen: None,
            vermittelt: true,
        }));
    }
    let mit_etb = match etb {
        EtbBeimAbmelden::AusserUnbestaetigt => !stand.has_unbestaetigt_zustand(),
        EtbBeimAbmelden::NurBestaetigt => stand.ist_aktiv(),
    };
    // Vor dem Ende gefragt: nur eine bestätigte Kopplung trägt eine Kraft, und nur eine aktive
    // wird entlassen (nach dem Entlassen durch die Leitung kein zweites Mal).
    let zu_entlassen = match (kraft, stand.person_id) {
        (KraftBeimAbmelden::Entlassen, Some(ep_id)) if stand.ist_aktiv() => {
            disposition_repo::lebenszustand_tx(conn, einsatz_id, ep_id)
                .await?
                .is_none()
                .then_some(ep_id)
        }
        _ => None,
    };
    if !geraet_repo::abmelden(conn, kopplung_id, geraetekonto).await? {
        return Ok(None);
    }
    let entlassen = match zu_entlassen {
        Some(ep_id) => {
            let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
            let betroffen = crate::routes::einsatz_personal::Betroffen::load_entlassen_tx(
                conn,
                einsatz_id,
                ep_id,
                vorher.fahrzeug_id,
            )
            .await?;
            let jetzt = crate::zeit::jetzt();
            disposition_repo::entlassen_tx(conn, einsatz_id, ep_id, geraetekonto, &jetzt).await?;
            Some((ep_id, betroffen))
        }
        None => None,
    };
    let etb_id = if mit_etb {
        let startwert = crate::einsatz::einstellungen::laden_oder_default(&mut *conn, einsatz_id)
            .await?
            .etb_startwert();
        let text = if entlassen.is_some() {
            format!(
                "Helfer „{}“ hat sich abgemeldet und wurde entlassen.",
                stand.anzeigename
            )
        } else {
            format!("Helfer „{}“ hat sich abgemeldet.", stand.anzeigename)
        };
        Some(crate::etb::system_audit_tx(conn, einsatz_id, geraetekonto, startwert, &text).await?)
    } else {
        None
    };
    Ok(Some(Abgemeldet {
        etb_id,
        einsatz_id,
        kopplung_id,
        person_id: stand.person_id,
        entlassen,
        vermittelt: false,
    }))
}

/// Live nach [`abmelden_tx`] (nach dem Commit).
pub(crate) fn melde_abgemeldet(state: &AppState, a: &Abgemeldet) {
    if a.vermittelt {
        vermittlung::positionen::vergiss(&state.pool, a.kopplung_id);
    }
    melde_abgemeldet_live(&state.live, a);
}

/// [`melde_abgemeldet`] für Wege ohne `AppState` (die ferne Kopplung am ELW, LLH-2392).
pub(crate) fn melde_abgemeldet_live(live: &crate::live::LiveHub, a: &Abgemeldet) {
    live.melde_kopplung_ende(a.kopplung_id);
    if let Some(etb_id) = a.etb_id {
        live.publiziere(a.einsatz_id, etb_id);
    }
    live.publiziere_helfer(a.einsatz_id, a.kopplung_id);
    if let Some(pid) = a.person_id {
        ortung::publiziere_live(live, a.einsatz_id, Ortungsziel::Person(pid));
    }
}

/// POST /api/devices/me/leave — „Ich bin raus“ (LLH-2391, Spec Helfer-App eigenes Handy,
/// „Ich bin raus“): beendet die Kopplung mit Grund `abgemeldet` und entlässt in derselben
/// Transaktion die zugeordnete Kraft, wenn sie noch aktiv ist (Akteur: Gerätekonto). Ein
/// ETB-Eintrag, nur für eine bestätigte Kopplung. 204; die Sitzung ist danach ungültig (401),
/// das Cookie wird entfernt. Anders als `POST /api/auth/logout`, das nicht entlässt. An einer
/// vermittelten Kopplung (LLH-2392) entlässt das ELW; hier geht nur die Meldung in den Ausgang,
/// auch wenn er voll ist ([`abmelden_kopplung_tx`]).
pub async fn raus(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    HelferSitzung(g): HelferSitzung,
    SichererTransport(secure): SichererTransport,
    jar: CookieJar,
) -> Result<(CookieJar, StatusCode), AppError> {
    let (geraetekonto, abgemeldet) = crate::write_retry!(&state.pool, |conn| {
        let geraetekonto: i64 =
            sqlx::query_scalar("SELECT benutzer_id FROM geraet_kopplung WHERE id = ?")
                .bind(g.kopplung_id)
                .fetch_one(&mut *conn)
                .await?;
        let abgemeldet = abmelden_kopplung_tx(
            conn,
            g.einsatz_id,
            g.kopplung_id,
            geraetekonto,
            EtbBeimAbmelden::NurBestaetigt,
            KraftBeimAbmelden::Entlassen,
        )
        .await?;
        Ok((geraetekonto, abgemeldet))
    })?;
    if let Some(a) = &abgemeldet {
        melde_abgemeldet(&state, a);
        if let Some((ep_id, betroffen)) = &a.entlassen {
            crate::routes::einsatz_personal::sse_personal(&state, a.einsatz_id, *ep_id);
            betroffen.melden(&state, a.einsatz_id).await;
        }
    }
    tracing::info!(kopplung_id = g.kopplung_id, peer_ip = ?peer_ip, "Helfer: Ich bin raus");
    crate::auth::audit::schreibe(
        &state.pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::Logout,
            benutzername: None,
            benutzer_id: Some(geraetekonto),
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            provider: PROVIDER,
        },
    )
    .await;
    let jar = session::sitzungs_cookie_raeumen(jar, secure);
    Ok((jar, StatusCode::NO_CONTENT))
}

/// Wert von `reason` im 409 von „Frei“, solange ein eigener Auftrag angenommen und offen ist.
pub const GRUND_AUFTRAG_ANGENOMMEN: &str = "task_accepted";

/// POST /api/devices/me/available — „Frei“ ohne Auftrag (LLH-2156): meldet Ziel (Fahrzeug bzw.
/// Einheit) und zugeordnete Person frei, soweit ihr Status gebunden ist
/// ([`helfer::status_folgt::frei_melden`]); 204, auch wenn nichts gebunden war. 403
/// `not_confirmed` vor der Bestätigung, 409 `task_accepted`, solange ein eigener Auftrag
/// angenommen und offen ist (dann gilt „Erledigt“). An einer vermittelten Kopplung (LLH-2392)
/// geht die Meldung `frei` an das ELW, das dieselbe Route ausführt: 202, 503 `relay_backlog` bei
/// vollem Ausgang.
pub async fn frei(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
) -> Result<Response, AppError> {
    if let Some(abweisung) = fordere_bestaetigt(&state, &g).await? {
        return Ok(abweisung);
    }
    if helfer::auftraege::has_accepted_open(&state.pool, g.kopplung_id).await? {
        return Ok(abgewiesen(
            StatusCode::CONFLICT,
            "Ein angenommener Auftrag ist noch offen",
            GRUND_AUFTRAG_ANGENOMMEN,
        ));
    }
    let vermittelt = {
        let mut conn = state.pool.acquire().await?;
        vermittlung::hub::load_vermittelt_an(&mut *conn, g.kopplung_id)
            .await?
            .is_some()
    };
    if vermittelt {
        crate::write_retry!(&state.pool, |conn| {
            vermittlung::ausgang::check_platz(conn, g.einsatz_id).await?;
            vermittlung::ausgang::einreihen(
                conn,
                g.kopplung_id,
                vermittlung::MeldungArt::Frei,
                serde_json::json!({}),
            )
            .await
        })?;
        return Ok(StatusCode::ACCEPTED.into_response());
    }
    let benutzer_id: i64 =
        sqlx::query_scalar("SELECT benutzer_id FROM geraet_kopplung WHERE id = ?")
            .bind(g.kopplung_id)
            .fetch_one(&state.pool)
            .await?;
    let geaendert =
        helfer::status_folgt::frei_melden(&state, g.einsatz_id, g.kopplung_id, benutzer_id).await?;
    tracing::info!(
        kopplung_id = g.kopplung_id,
        geaendert,
        "Helfer: Frei ohne Auftrag"
    );
    Ok(StatusCode::NO_CONTENT.into_response())
}

/// POST /api/devices/me/triage — gesammelte Sichtungen der Helfer-App an den Einsatz der
/// Kopplung senden (LLH-2444, ADR-0156, E9/E14). Erst nach der Bestätigung durch die
/// Einsatzleitung (403 `not_confirmed`); Erfasser ist das Gerätekonto der Kopplung, der Name
/// „gesichtet von“ ihr Anzeigename (`triaged_by` im Body gilt hier nicht). Eine vermittelte
/// Kopplung sendet über die Vermittlung an das ELW (LLH-2450, ADR-0184; Erfasser dort ihr
/// Stellvertreter-Konto), sonst 409 `relayed_incident`. Sonst wie
/// `POST /api/helper-devices/me/incidents/{id}/triage`.
pub async fn sichtung_senden(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
    JsonBody(body): JsonBody<crate::helfer::sichtung::SendungBody>,
) -> Result<Response, AppError> {
    use crate::helfer::sichtung::{self, NichtZustellbar};
    if let Some(abweisung) = fordere_bestaetigt(&state, &g).await? {
        return Ok(abweisung);
    }
    let jetzt = chrono::Utc::now();
    let sendung = sichtung::pruefe(body, jetzt)?;
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        if let Some(an) = vermittlung::hub::load_vermittelt_an(conn, g.kopplung_id).await? {
            let ik = vermittlung::sichtung::vermittelbar_tx(conn, g.einsatz_id).await?;
            let kennung: Option<String> =
                sqlx::query_scalar("SELECT ferne_kennung FROM geraet_kopplung WHERE id = ?")
                    .bind(g.kopplung_id)
                    .fetch_one(&mut *conn)
                    .await?;
            let (Some(ik), Some(ferne_kennung)) = (ik.filter(|ik| *ik == an), kennung) else {
                return Ok(Err(Err(NichtZustellbar::Gespiegelt)));
            };
            let absender = vermittlung::sichtung::Absender::Kopplung {
                kopplung_id: g.kopplung_id,
                ferne_kennung,
            };
            let stand = vermittlung::sichtung::vermittle_tx(
                conn,
                ik,
                g.einsatz_id,
                &absender,
                &sendung,
                jetzt,
            )
            .await?;
            return Ok(Err(Ok(stand)));
        }
        let (akteur, name, org_id): (i64, Option<String>, i64) = sqlx::query_as(
            "SELECT k.benutzer_id, NULLIF(TRIM(k.anzeigename), ''), e.org_id \
             FROM geraet_kopplung k JOIN einsatz e ON e.id = k.einsatz_id WHERE k.id = ?",
        )
        .bind(g.kopplung_id)
        .fetch_one(&mut *conn)
        .await?;
        let beginn = match sichtung::pruefe_ziel_tx(conn, org_id, g.einsatz_id).await? {
            Ok(beginn) => beginn,
            Err(nicht) => return Ok(Err(Err(nicht))),
        };
        let u = sichtung::uebernehmen_tx(
            conn,
            g.einsatz_id,
            &beginn,
            akteur,
            name.as_deref(),
            &sendung,
            jetzt,
        )
        .await?;
        Ok(Ok((akteur, u)))
    })?;
    let (akteur, u) = match ergebnis {
        Ok(wert) => wert,
        Err(Ok(stand)) => return Ok(vermittlung::sichtung::antwort(stand)),
        Err(Err(nicht)) => return Ok(nicht.antwort()),
    };
    sichtung::melden(&state, g.einsatz_id, akteur, &u).await;
    Ok(Json(u.antwort).into_response())
}

/// POST /api/devices/me/triage/state — Stand der eigenen Patienten im Einsatz der Kopplung
/// (LLH-2451, Rückkanal). Bedingungen und Antworten wie `POST /api/devices/me/triage`
/// (bestätigt, nicht vermittelt, Ziel geprüft); sonst wie
/// `POST /api/helper-devices/me/incidents/{id}/triage/state`. Liest nur.
pub async fn sichtung_stand(
    State(state): State<AppState>,
    HelferSitzung(g): HelferSitzung,
    JsonBody(body): JsonBody<crate::helfer::sichtung_stand::StandBody>,
) -> Result<Response, AppError> {
    use crate::helfer::sichtung::{self, NichtZustellbar};
    use crate::helfer::sichtung_stand;
    if let Some(abweisung) = fordere_bestaetigt(&state, &g).await? {
        return Ok(abweisung);
    }
    let anfragen = sichtung_stand::pruefe(body)?;
    let mut conn = state.pool.acquire().await?;
    if vermittlung::hub::load_vermittelt_an(&mut *conn, g.kopplung_id)
        .await?
        .is_some()
    {
        return Ok(NichtZustellbar::Gespiegelt.antwort());
    }
    let org_id: i64 = sqlx::query_scalar(
        "SELECT e.org_id FROM geraet_kopplung k JOIN einsatz e ON e.id = k.einsatz_id \
         WHERE k.id = ?",
    )
    .bind(g.kopplung_id)
    .fetch_one(&mut *conn)
    .await?;
    if let Err(nicht) = sichtung::pruefe_ziel_tx(&mut *conn, org_id, g.einsatz_id).await? {
        return Ok(nicht.antwort());
    }
    let antwort =
        sichtung_stand::lesen_tx(&mut *conn, g.einsatz_id, &anfragen, chrono::Utc::now()).await?;
    Ok(Json(antwort).into_response())
}

/// `POST /api/auth/logout` mit der Sitzung einer Helfer-Kopplung (Spec Helfer-App, „Enden“):
/// beendet die Kopplung, bevor der Logout die Sitzung löscht. Der Platz als Ortungsgerät wird
/// frei, die Person verschwindet von der Karte, die Leitung sieht das Ende live.
pub(crate) async fn abmelden_durch_geraet(
    state: &AppState,
    g: &GeraetKontext,
    geraetekonto: i64,
) -> Result<(), AppError> {
    let abgemeldet = crate::write_retry!(&state.pool, |conn| {
        abmelden_tx(conn, g, geraetekonto).await
    })?;
    if let Some(a) = abgemeldet {
        melde_abgemeldet(state, &a);
    }
    Ok(())
}

/// POST /api/incidents/{id}/helpers/{gid}/revoke — meldet einen Helfer ab: Sitzungen weg,
/// Position der Person gelöscht, ETB-Eintrag. Idempotent; 404 fremd.
pub async fn entfernen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
    PfadParam((_eid, kopplung_id)): PfadParam<(i64, i64)>,
) -> Result<Json<HelferAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let von = ctx.benutzer.id;
    let leitung = &ctx.benutzer.anzeigename;
    let beendet = crate::write_retry!(&state.pool, |conn| {
        let stand = bestaetigung::stand(conn, einsatz_id, kopplung_id).await?;
        if !helfer_beenden(conn, kopplung_id, von).await? {
            return Ok(None);
        }
        let text = format!("Helfer „{}“ abgemeldet von {leitung}.", stand.anzeigename);
        let etb_id = crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, &text).await?;
        Ok(Some((etb_id, stand.person_id)))
    })?;
    state.live.melde_kopplung_ende(kopplung_id);
    if let Some((etb_id, person_id)) = beendet {
        state.live.publiziere(einsatz_id, etb_id);
        state.live.publiziere_helfer(einsatz_id, kopplung_id);
        if let Some(pid) = person_id {
            ortung::publiziere(&state, einsatz_id, Ortungsziel::Person(pid));
        }
    }
    Ok(Json(
        helfer::laden(&state.pool, einsatz_id, kopplung_id).await?,
    ))
}

/// POST /api/incidents/{id}/helpers/revoke — meldet alle laufenden Helfer des Einsatzes ab, mit
/// einem Sammeleintrag im ETB. Liefert die Übersicht.
pub async fn alle_entfernen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
) -> Result<Json<HelferUebersicht>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let von = ctx.benutzer.id;
    let leitung = &ctx.benutzer.anzeigename;
    let (beendet, etb_id, geraeumt) = crate::write_retry!(&state.pool, |conn| {
        // Abgelaufene beendet niemand mehr; ihre Personenposition geht hier mit.
        let geraeumt = helfer::ende::raeume_abgelaufene(conn, Some(einsatz_id)).await?;
        let offen: Vec<(i64, Option<i64>)> = sqlx::query_as(
            "SELECT id, person_id FROM geraet_kopplung \
             WHERE einsatz_id = ? AND ansicht = 'helfer' AND widerrufen_at IS NULL \
               AND laeuft_ab_at > datetime('now') ORDER BY id",
        )
        .bind(einsatz_id)
        .fetch_all(&mut *conn)
        .await?;
        let mut beendet = Vec::new();
        for (id, person_id) in offen {
            if helfer_beenden(conn, id, von).await? {
                beendet.push((id, person_id));
            }
        }
        let etb_id = if beendet.is_empty() {
            None
        } else {
            let text = format!("{} Helfer abgemeldet von {leitung}.", beendet.len());
            Some(crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, &text).await?)
        };
        Ok((beendet, etb_id, geraeumt))
    })?;
    melde_geraeumt(&state, &geraeumt);
    for (id, person_id) in &beendet {
        state.live.melde_kopplung_ende(*id);
        state.live.publiziere_helfer(einsatz_id, *id);
        if let Some(pid) = person_id {
            ortung::publiziere(&state, einsatz_id, Ortungsziel::Person(*pid));
        }
    }
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    Ok(Json(
        baue_uebersicht(&state, einsatz_id, ctx.einsatz.org_id).await?,
    ))
}

/// POST /api/incidents/{id}/helpers/{gid}/extend — neues Ende eines bestätigten Helfers, wie
/// `POST /api/incidents/{id}/devices/{gid}/extend` (höchstens 72 h ab jetzt). 404 fremd; 409,
/// wenn er nicht aktiv ist.
pub async fn verlaengern(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<HelferVerwalten>,
    PfadParam((_eid, kopplung_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<crate::routes::geraet::VerlaengernBody>,
) -> Result<Json<HelferAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let ende = crate::routes::geraet::ende_aus(Some(&body.laeuft_ab_at))?;
    let von = ctx.benutzer.id;
    crate::write_retry!(&state.pool, |conn| {
        let stand = bestaetigung::stand(conn, einsatz_id, kopplung_id).await?;
        if !stand.ist_aktiv() {
            return Err(AppError::Conflict(
                "Nur ein bestätigter Helfer lässt sich verlängern".into(),
            ));
        }
        geraet_repo::verlaengern(conn, kopplung_id, &ende, von).await
    })?;
    state.live.publiziere_helfer(einsatz_id, kopplung_id);
    Ok(Json(
        helfer::laden(&state.pool, einsatz_id, kopplung_id).await?,
    ))
}
