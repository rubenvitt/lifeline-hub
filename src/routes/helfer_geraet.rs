//! Helfergerät (LLH-2391, ADR-0153, Spec
//! `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`, „Server“).
//!
//! - Verwaltung durch den Admin ([`AdminUser`], Org aus dem angemeldeten Benutzer, nie aus dem
//!   Pfad): Liste, Org-QR anlegen und widerrufen, ein Gerät freischalten, ablehnen, sperren,
//!   entsperren und entfernen. Jede wirksame Aktion schreibt nach dem Commit einen Eintrag der
//!   Admin-Spur.
//! - Antrag des Geräts (`POST /api/helper-devices/enroll`): öffentlich, gedrosselt wie das
//!   Einlösen einer Helfer-Einladung (Fehlversuche über `rate_limit::code::Weg::HelferGeraet`,
//!   gelungene Anträge über `rate_limit::helfer_einloesung`); getrennt davon höchstens
//!   `geraet::ANTRAEGE_OFFEN_MAX` offene Anträge je Organisation (LLH-2398).
//! - Routen mit dem Geräteschlüssel stehen in `helfer::geraet::HELFERGERAET_ROUTEN`:
//!   `GET /api/helper-devices/me`, das als einzige jeden Zustand beantwortet
//!   ([`HelferGeraetSelbst`]); Katalog, Liste der laufenden Einsätze, Zielliste eines Einsatzes und
//!   Beitreten nur für ein freigeschaltetes Gerät ([`HelferGeraetZugriff`]), immer in dessen
//!   Organisation.

use crate::app::AppState;
use crate::auth::admin_audit::{schreibe, AdminAktion, AdminEintrag, Ziel, ZugangsAngaben};
use crate::auth::rate_limit::code::Weg;
use crate::auth::session::{AdminUser, SichererTransport};
use crate::error::AppError;
use crate::extract::{JsonBody, PeerIp, PfadParam};
use crate::geraet::repo::NeueHelferKopplung;
use crate::helfer::anmeldung::{self, HelferZielliste, HelferZustand, ProfilEingabe, ZielEingabe};
use crate::helfer::geraet::{
    self, GeraetZustand, HelferGeraetAnzeige, HelferGeraetEinsatz, HelferGeraetSelbst,
    HelferGeraetZugriff, Schaltung, SelbstanmeldungStand,
};
use crate::helfer::gruppe;
use crate::helfer::sichtung;
use crate::helfer::vermittlung::{ausgang, hub, MeldungArt};
use crate::personal::QualifikationRef;
use crate::routes::helfer::{AlteSitzung, EtbBeimAbmelden, KraftBeimAbmelden};
use crate::routes::support::pflicht_max;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use utoipa::ToSchema;

/// Ziel der Admin-Spur für den Org-QR.
const ORG_QR: &str = "Org-QR";

/// Antwort auf das Anlegen des Org-QR. Den Code trägt nur sie, einmal.
#[derive(Debug, Serialize, ToSchema)]
pub struct HelferGeraetEinladung {
    /// Der Code (8 Zeichen).
    pub code: String,
    /// `https://<server>/helfer-org#<CODE>`, wenn der Server seine öffentliche Adresse kennt;
    /// heute immer `null`, der Client baut die Adresse aus seinem Origin.
    #[schema(required)]
    pub url: Option<String>,
}

/// Body von `POST /api/helper-devices/enroll`.
#[derive(Debug, Deserialize)]
pub struct AntragBody {
    pub code: String,
    /// Name der Person, damit der Admin weiß, wessen Handy das ist.
    pub name: String,
    pub device_name: String,
    /// Geteiltes Gerät (Bereitschaftsgerät).
    #[serde(default)]
    pub shared: bool,
}

/// Antwort auf den Antrag: der Geräteschlüssel, nur hier und nur einmal.
#[derive(Debug, Serialize, ToSchema)]
pub struct HelferGeraetAntrag {
    /// `llh_hg_…`; die App legt ihn im Schlüsselbund ab und sendet ihn als
    /// `Authorization: Bearer`.
    pub key: String,
    pub state: GeraetZustand,
}

/// Antwort auf `GET /api/helper-devices/me`.
#[derive(Debug, Serialize, ToSchema)]
pub struct HelferGeraetSelbstAnzeige {
    pub state: GeraetZustand,
    /// Name der Organisation, bei der das Gerät beantragt ist.
    pub org_name: String,
    pub shared: bool,
    /// Warum die jüngste Kopplung dieses Geräts der letzten 24 Stunden endete, wenn der Server
    /// es sich gemerkt hat (`lead_changed`, `incident_closed`, LLH-2392); sonst `null`.
    #[schema(required)]
    pub last_end_reason: Option<crate::helfer::anmeldung::HelferEndeGrund>,
    /// Vorsichtungsverfahren, das die Organisation vorgibt (LLH-2449, Kennung aus
    /// `crates/lifeline-einsatz/src/helfer/vorsichtung.json`); `null` = keine Vorgabe, das Handy wählt selbst.
    #[schema(required)]
    pub triage_method: Option<String>,
}

/// Schreibt einen Eintrag der Admin-Spur zu einem Helfergerät; Ziel ist [`ORG_QR`] oder
/// [`geraet::spur_ziel`] (die Kennung, nie der Gerätename).
async fn spur(
    state: &AppState,
    admin: &AdminUser,
    aktion: AdminAktion,
    ziel: &str,
    peer_ip: Option<IpAddr>,
) {
    spur_mit(state, admin, aktion, ziel, None, peer_ip).await;
}

/// Wie [`spur`], mit Angaben (Namen einer Helfergruppe, LLH-2573).
async fn spur_mit(
    state: &AppState,
    admin: &AdminUser,
    aktion: AdminAktion,
    ziel: &str,
    angaben: Option<ZugangsAngaben>,
    peer_ip: Option<IpAddr>,
) {
    schreibe(
        &state.pool,
        AdminEintrag {
            aktion,
            akteur: &admin.0,
            ziel: Ziel::Helfergeraet(ziel),
            angaben,
            peer_ip,
        },
    )
    .await;
}

/// Angaben der Admin-Spur zu einer Helfergruppe: ihr Name, beim Umbenennen auch der vorige.
fn gruppen_angaben(name: &str, name_vorher: Option<String>) -> Option<ZugangsAngaben> {
    Some(ZugangsAngaben {
        name: Some(name.to_owned()),
        name_vorher,
        ..ZugangsAngaben::default()
    })
}

/// GET /api/helper-devices — die Helfergeräte der eigenen Organisation, Anträge zuerst.
pub async fn liste(
    State(state): State<AppState>,
    admin: AdminUser,
) -> Result<Json<Vec<HelferGeraetAnzeige>>, AppError> {
    Ok(Json(geraet::liste(&state.pool, admin.0.org_id).await?))
}

/// GET /api/helper-devices/invitations — Stand des gültigen Org-QR (ohne Code): erstellt und
/// eingelöst. 200 mit `null`, wenn es keinen gültigen gibt.
pub async fn einladung_stand(
    State(state): State<AppState>,
    admin: AdminUser,
) -> Result<Json<Option<geraet::HelferGeraetEinladungStand>>, AppError> {
    Ok(Json(
        geraet::einladung_stand(&state.pool, admin.0.org_id).await?,
    ))
}

/// POST /api/helper-devices/invitations — neuer Org-QR; ersetzt einen gültigen alten. 201 mit
/// dem Code.
pub async fn einladung_anlegen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    admin: AdminUser,
) -> Result<(StatusCode, Json<HelferGeraetEinladung>), AppError> {
    let (org_id, von) = (admin.0.org_id, admin.0.id);
    let code = crate::write_retry!(&state.pool, |conn| {
        geraet::einladung_anlegen(conn, org_id, von).await
    })?;
    spur(
        &state,
        &admin,
        AdminAktion::HelfergeraetEinladungAngelegt,
        ORG_QR,
        peer_ip,
    )
    .await;
    Ok((
        StatusCode::CREATED,
        Json(HelferGeraetEinladung { code, url: None }),
    ))
}

/// POST /api/helper-devices/invitations/revoke — Org-QR widerrufen. Beantragte und
/// freigeschaltete Geräte betrifft das nicht. Idempotent: ohne gültigen QR kein Eintrag.
pub async fn einladung_widerrufen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    admin: AdminUser,
) -> Result<StatusCode, AppError> {
    let org_id = admin.0.org_id;
    let widerrufen = crate::write_retry!(&state.pool, |conn| {
        geraet::einladung_widerrufen(conn, org_id).await
    })?;
    if widerrufen {
        spur(
            &state,
            &admin,
            AdminAktion::HelfergeraetEinladungWiderrufen,
            ORG_QR,
            peer_ip,
        )
        .await;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Gemeinsamer Weg der vier Schaltungen: 204; 404 fremd oder unbekannt; 422 außer der Reihe.
/// Steht das Gerät schon im Zielzustand, bleibt es ohne Eintrag (idempotent).
async fn schalten(
    state: &AppState,
    admin: &AdminUser,
    peer_ip: Option<IpAddr>,
    geraet_id: i64,
    schaltung: Schaltung,
) -> Result<StatusCode, AppError> {
    let (org_id, von) = (admin.0.org_id, admin.0.id);
    let geaendert = crate::write_retry!(&state.pool, |conn| {
        geraet::schalten(conn, org_id, geraet_id, schaltung, von).await
    })?;
    if geaendert {
        let aktion = match schaltung {
            Schaltung::Freischalten => AdminAktion::HelfergeraetFreigeschaltet,
            Schaltung::Ablehnen => AdminAktion::HelfergeraetAbgelehnt,
            Schaltung::Sperren => AdminAktion::HelfergeraetGesperrt,
            Schaltung::Entsperren => AdminAktion::HelfergeraetEntsperrt,
        };
        tracing::info!(
            geraet_id,
            aktion = aktion.as_str(),
            "Helfergerät geschaltet"
        );
        spur(state, admin, aktion, &geraet::spur_ziel(geraet_id), peer_ip).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// POST /api/helper-devices/{id}/confirm — Antrag freischalten.
pub async fn freischalten(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    admin: AdminUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    schalten(&state, &admin, peer_ip, id, Schaltung::Freischalten).await
}

/// POST /api/helper-devices/{id}/reject — Antrag ablehnen; die Zeile wird gelöscht.
pub async fn ablehnen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    admin: AdminUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    schalten(&state, &admin, peer_ip, id, Schaltung::Ablehnen).await
}

/// POST /api/helper-devices/{id}/deactivate — sperren. Nimmt Liste und Selbstanmeldung, beendet
/// aber keine laufende Helfer-Kopplung (die führt die Leitung).
pub async fn sperren(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    admin: AdminUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    schalten(&state, &admin, peer_ip, id, Schaltung::Sperren).await
}

/// POST /api/helper-devices/{id}/reactivate — ein gesperrtes Gerät wieder freischalten.
pub async fn entsperren(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    admin: AdminUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    schalten(&state, &admin, peer_ip, id, Schaltung::Entsperren).await
}

/// DELETE /api/helper-devices/{id} — Gerät in jedem Zustand entfernen; 404 fremd oder unbekannt.
pub async fn entfernen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    admin: AdminUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    let org_id = admin.0.org_id;
    crate::write_retry!(&state.pool, |conn| {
        geraet::entfernen(conn, org_id, id).await
    })?;
    tracing::info!(geraet_id = id, "Helfergerät entfernt");
    spur(
        &state,
        &admin,
        AdminAktion::HelfergeraetEntfernt,
        &geraet::spur_ziel(id),
        peer_ip,
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

/// Zählt einen Antrag mit ungültigem Code und schreibt ihn ins Anmelde-Audit, wie die
/// Helfer-Einladung.
async fn fehlversuch(state: &AppState, peer_ip: Option<IpAddr>) {
    if let Some(ip) = peer_ip {
        crate::auth::rate_limit::code::fehlversuch(Weg::HelferGeraet, ip);
    }
    tracing::warn!(peer_ip = ?peer_ip, "Antrag eines Helfergeräts abgewiesen");
    crate::auth::audit::schreibe(
        &state.pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::LoginFehlgeschlagen,
            benutzername: None,
            benutzer_id: None,
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            provider: crate::geraet::PROVIDER,
        },
    )
    .await;
}

/// POST /api/helper-devices/enroll `{code, name, device_name, shared}` — beantragt die
/// Freischaltung. 201 `{key, state: "pending"}`.
///
/// 400 Name oder Gerätename leer, zu lang oder mit Steuerzeichen; 401 Code unbekannt oder
/// widerrufen (zählt als Fehlversuch der Adresse); 422 `{reason: "requests_limit"}`, wenn die
/// Organisation schon [`geraet::ANTRAEGE_OFFEN_MAX`] offene Anträge hat (zählt weder als
/// Fehlversuch noch als gelungener Antrag der Adresse, LLH-2398); 429 nach zehn Fehlversuchen oder
/// zu vielen gelungenen Anträgen bzw. Einlösungen der Adresse.
pub async fn beantragen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    JsonBody(body): JsonBody<AntragBody>,
) -> Result<(StatusCode, Json<HelferGeraetAntrag>), AppError> {
    if let Some(ip) = peer_ip {
        if crate::auth::rate_limit::code::ist_gesperrt(Weg::HelferGeraet, ip) {
            return Err(AppError::TooManyRequests(
                "Zu viele fehlgeschlagene Versuche. Bitte kurz warten.".into(),
            ));
        }
        if crate::auth::rate_limit::helfer_einloesung::ist_gesperrt(ip) {
            return Err(AppError::TooManyRequests(
                "Zu viele Anmeldungen von dieser Adresse. Bitte später erneut versuchen.".into(),
            ));
        }
    }
    geraet::check_antrag(&body.name, &body.device_name)?;
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        geraet::antrag_anlegen(conn, &body.code, &body.name, &body.device_name, body.shared).await
    });
    let (geraet_id, key) = match ergebnis {
        Ok(t) => t,
        Err(AppError::Unauthorized) => {
            fehlversuch(&state, peer_ip).await;
            return Err(AppError::Unauthorized);
        }
        Err(e) => return Err(e),
    };
    if let Some(ip) = peer_ip {
        crate::auth::rate_limit::helfer_einloesung::vermerke(ip);
    }
    tracing::info!(geraet_id, peer_ip = ?peer_ip, "Helfergerät beantragt");
    Ok((
        StatusCode::CREATED,
        Json(HelferGeraetAntrag {
            key,
            state: GeraetZustand::Beantragt,
        }),
    ))
}

/// GET /api/helper-devices/me — Zustand der Freischaltung, in jedem Zustand lesbar, und der
/// gemerkte Grund des letzten Kopplungsendes; 401 ohne gültigen Schlüssel (unbekannt oder
/// entfernt).
pub async fn selbst(
    State(state): State<AppState>,
    g: HelferGeraetSelbst,
) -> Result<Json<HelferGeraetSelbstAnzeige>, AppError> {
    let org_name: String = sqlx::query_scalar("SELECT name FROM organisation WHERE id = ?")
        .bind(g.org_id)
        .fetch_one(&state.pool)
        .await?;
    let last_end_reason = geraet::load_letzter_ende_grund(&state.pool, g.geraet_id).await?;
    let triage_method: Option<String> =
        sqlx::query_scalar("SELECT vorsichtung_verfahren FROM org_einstellungen WHERE org_id = ?")
            .bind(g.org_id)
            .fetch_optional(&state.pool)
            .await?
            .flatten();
    Ok(Json(HelferGeraetSelbstAnzeige {
        state: g.zustand,
        org_name,
        shared: g.geteilt,
        last_end_reason,
        triage_method,
    }))
}

/// GET /api/helper-devices/me/qualifications — die aktiven Qualifikationen der Organisation des
/// Geräts, nach `sortier`, dann `id`.
pub async fn katalog(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
) -> Result<Json<Vec<QualifikationRef>>, AppError> {
    let liste = crate::personal::qualifikation_repo::liste(&state.pool, g.org_id).await?;
    Ok(Json(
        liste
            .into_iter()
            .map(|q| QualifikationRef {
                id: q.id,
                label: q.label,
            })
            .collect(),
    ))
}

/// GET /api/helper-devices/me/incidents — laufende Einsätze der Organisation des Geräts mit
/// offener Selbstanmeldung (ADR-0153): Stichwort, Ort, Beginn, führende Stelle.
pub async fn einsaetze(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
) -> Result<Json<Vec<HelferGeraetEinsatz>>, AppError> {
    Ok(Json(geraet::einsaetze(&state.pool, g.org_id).await?))
}

/// GET /api/helper-devices/me/incidents/{id}/targets — Einheiten und Fahrzeuge des Einsatzes wie
/// vor dem Einlösen, keine Personen. Auch ohne „Ortung im Einsatz“ der Organisation.
///
/// Antwort wie vor dem Einlösen ([`HelferZielliste`]).
///
/// 404 Einsatz unbekannt, beendet, gelöscht oder einer anderen Organisation
/// (ununterscheidbar); 409 `{reason: "enrollment_closed"}`, wenn die Selbstanmeldung aus ist,
/// und `{reason: "relay_unsupported"}` an einem Spiegel, der nicht vermittelbar ist, wie beim
/// Beitreten. Die Ziele eines vermittelbaren Spiegels sind die des Spiegels (LLH-2392).
pub async fn ziele(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
    PfadParam(einsatz_id): PfadParam<i64>,
) -> Result<Response, AppError> {
    match geraet::selbstanmeldung_stand(&state.pool, g.org_id, einsatz_id).await? {
        SelbstanmeldungStand::Geschlossen => return Err(geschlossen()),
        SelbstanmeldungStand::Offen { vermittelt: true } => {
            let mut conn = state.pool.acquire().await?;
            if hub::is_vermittelbar(&mut conn, einsatz_id).await?.is_none() {
                return Err(vermittelt());
            }
        }
        SelbstanmeldungStand::Offen { vermittelt: false } => {}
    }
    let ortung = crate::org::einstellungen::ortung_der_org(&state.pool, g.org_id).await?;
    Ok(Json(HelferZielliste {
        targets: anmeldung::zielliste(&state.pool, einsatz_id).await?,
        tracking_allowed: ortung.im_einsatz,
        person_tracking_allowed: ortung.personen,
    })
    .into_response())
}

/// GET /api/helper-devices/me/triage/incidents — Einsätze, an die das Gerät Sichtungen senden kann
/// (LLH-2444, E8/E15): aktive der Organisation mit Modul „Personen“, unabhängig von der
/// Selbstanmeldung; ein Spiegel mit `sendable: false`.
pub async fn sichtungsziele(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
) -> Result<Json<Vec<geraet::SichtungsZiel>>, AppError> {
    Ok(Json(geraet::sichtungsziele(&state.pool, g.org_id).await?))
}

/// POST /api/helper-devices/me/incidents/{id}/triage — gesammelte Sichtungen der Helfer-App an
/// einen Einsatz der eigenen Organisation senden (LLH-2444, ADR-0156). Unabhängig von der
/// Selbstanmeldung; Erfasser ist das Gerätekonto ([`geraet::konto_tx`]). 200 mit der Quittung je
/// Patient; eine Wiederholung legt nichts doppelt an.
///
/// An einem Spiegel, den ein ELW mit der Fähigkeit `helfer_sichtung` führt, reicht der Hub die
/// Sendung weiter (LLH-2450, ADR-0184): 202 `{status: "relayed"}`, bis das ELW geantwortet hat;
/// die Wiederholung der App bekommt dann dessen Quittung (200) oder Ablehnung
/// (`helfer::vermittlung::sichtung::antwort`).
///
/// 400 Sendung ungültig (nichts gespeichert); 401 Gerät gesperrt; 404 Einsatz unbekannt,
/// beendet, gelöscht oder fremd; 409 `{reason: "relayed_incident"}` an einem Spiegel ohne diesen
/// Weg, `{reason: "persons_module_hidden"}` ohne Modul „Personen“; 503 `relay_backlog`, wenn am
/// Einsatz zu viele Stücke auf das ELW warten.
pub async fn sichtung_senden(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
    PfadParam(einsatz_id): PfadParam<i64>,
    JsonBody(body): JsonBody<sichtung::SendungBody>,
) -> Result<Response, AppError> {
    use crate::helfer::vermittlung::sichtung as vermittelt;
    let jetzt = chrono::Utc::now();
    let sendung = sichtung::pruefe(body, jetzt)?;
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        geraet::check_freigeschaltet(conn, g.geraet_id).await?;
        let beginn = match sichtung::pruefe_ziel_tx(conn, g.org_id, einsatz_id).await? {
            Ok(beginn) => beginn,
            Err(sichtung::NichtZustellbar::Gespiegelt) => {
                let Some(ik) = vermittelt::vermittelbar_tx(conn, einsatz_id).await? else {
                    return Err(sichtung::NichtZustellbar::Gespiegelt.into());
                };
                let absender = vermittelt::Absender::Geraet(g.geraet_id);
                let stand =
                    vermittelt::vermittle_tx(conn, ik, einsatz_id, &absender, &sendung, jetzt)
                        .await?;
                return Ok(Err(stand));
            }
            // Bis hier nur gelesen: die Abweisung rollt nichts zurück, was bleiben müsste.
            Err(nicht) => return Err(nicht.into()),
        };
        let akteur = geraet::konto_tx(conn, g.geraet_id).await?;
        let u = sichtung::uebernehmen_tx(
            conn,
            einsatz_id,
            &beginn,
            akteur,
            sendung.name.as_deref(),
            &sendung,
            jetzt,
        )
        .await?;
        Ok(Ok((akteur, u)))
    })?;
    let (akteur, u) = match ergebnis {
        Ok(wert) => wert,
        Err(stand) => return Ok(vermittelt::antwort(stand)),
    };
    sichtung::melden(&state.pool, &state.live, einsatz_id, akteur, &u).await;
    Ok(Json(u.antwort).into_response())
}

/// POST /api/helper-devices/me/incidents/{id}/triage/state — Stand der eigenen Patienten im
/// Einsatz (LLH-2451, Rückkanal): aktuelle Kategorie, Storno und Verbleib je Patient, gefunden
/// nur über die Kennungen des Handys. Liest nur.
///
/// An einem Spiegel, an den der Hub Sichtungen weiterreicht, antwortet er aus dem Spiegel
/// (LLH-2608); hat sich das ELW länger als eine Minute nicht gemeldet, 202 `{status: "relayed"}`.
///
/// 400 Body ungültig; 401 Gerät gesperrt; 404 und 409 wie beim Senden
/// (`POST …/incidents/{id}/triage`), damit die App die Verbindung genauso löst.
pub async fn sichtung_stand(
    State(state): State<AppState>,
    g: HelferGeraetZugriff,
    PfadParam(einsatz_id): PfadParam<i64>,
    JsonBody(body): JsonBody<crate::helfer::sichtung_stand::StandBody>,
) -> Result<Response, AppError> {
    use crate::helfer::sichtung_stand;
    let anfragen = sichtung_stand::pruefe(body)?;
    let mut conn = state.pool.acquire().await?;
    geraet::check_freigeschaltet(&mut *conn, g.geraet_id).await?;
    let ziel = sichtung_stand::pruefe_ziel_tx(
        &mut *conn,
        g.org_id,
        einsatz_id,
        sichtung_stand::Abholer::Geraet,
    )
    .await??;
    if ziel == sichtung_stand::Ziel::Wartet {
        return Ok(crate::helfer::vermittlung::sichtung::antwort(
            crate::helfer::vermittlung::sichtung::Stand::Wartet,
        ));
    }
    let antwort =
        sichtung_stand::lesen_tx(&mut *conn, einsatz_id, &anfragen, chrono::Utc::now()).await?;
    Ok(Json(antwort).into_response())
}

/// 409 `enrollment_closed`: die Selbstanmeldung am Einsatz ist aus.
fn geschlossen() -> AppError {
    crate::routes::helfer::abgewiesen(
        StatusCode::CONFLICT,
        "Die Anmeldung aus der App ist für diesen Einsatz geschlossen.",
        geraet::GRUND_SELBSTANMELDUNG_GESCHLOSSEN,
    )
}

/// 409 `relay_unsupported`: ein Spiegel, den die Heimat nicht vermitteln kann (Direktkopplung
/// oder ein ELW ohne die Fähigkeit `helfer_vermittlung`, LLH-2392).
fn vermittelt() -> AppError {
    crate::routes::helfer::abgewiesen(
        StatusCode::CONFLICT,
        "Diesen Einsatz führt eine andere Stelle. Bitte den Einsatz-QR scannen.",
        geraet::GRUND_VERMITTLUNG_FEHLT,
    )
}

/// Body von `POST /api/helper-devices/me/incidents/{id}/join`.
#[derive(Debug, Deserialize)]
pub struct BeitretenBody {
    pub profile: ProfilEingabe,
    /// Einheit oder Fahrzeug; fehlt es, teilt die Einsatzleitung zu.
    #[serde(default)]
    pub target: Option<ZielEingabe>,
    /// „Mich orten lassen“; gegen den Org-Schalter 422.
    #[serde(default)]
    pub track: bool,
    /// „… auch als Person“; nur mit `track` (sonst 422 `person_tracking_needs_tracking`),
    /// gegen den Org-Schalter 422 `tracking_not_allowed`.
    #[serde(default)]
    pub track_person: bool,
    /// Alarm, aus dem die Anmeldung kommt; gehört er dem Gerät und ist er offen, merkt sich seine
    /// Empfängerzeile die neue Kopplung, sonst wird der Verweis ignoriert.
    #[serde(default)]
    pub alarm_id: Option<i64>,
}

/// POST /api/helper-devices/me/incidents/{id}/join — „Ich bin dabei“: Helfer-Kopplung im Zustand
/// `unbestaetigt` mit dem Profil, Gerätekonto und Sitzung wie beim Einlösen einer
/// Helfer-Einladung, nur ohne Einladung. 201 mit Set-Cookie und [`HelferZustand`].
///
/// An einem vermittelbaren Spiegel (LLH-2392, [`hub::is_vermittelbar`]) wird die Kopplung
/// vermittelt: sie trägt `vermittelt_an` und eine zufällige `ferne_kennung`, und die Meldung
/// `angemeldet` mit Profil und Wunschziel geht in derselben Transaktion in den Ausgang an das
/// ELW. Ziel-IDs sind die des Spiegels.
///
/// Eine offene Kopplung desselben Geräts endet in derselben Transaktion (`abgemeldet`; ein
/// ETB-Eintrag nur, wenn sie schon bestätigt war). Dasselbe gilt für die Helfer-Kopplung im
/// Cookie, etwa eine frühere Kopplung über den Einsatz-QR ohne Helfergerät: wie beim Einlösen
/// ersetzt das neue Cookie sie nicht still. Sperren des Geräts beendet keine laufende Kopplung,
/// nimmt aber dieses Beitreten (401, in der Transaktion noch einmal geprüft).
///
/// 400 Profil ungültig; 404 Einsatz unbekannt, beendet, gelöscht, ein eingefrorener Spiegel oder
/// einer anderen Organisation;
/// 409 `{reason: "person_session"}` mit einer Personensitzung im Cookie,
/// `{reason: "enrollment_closed"}` Selbstanmeldung aus, `{reason: "relay_unsupported"}` an einem
/// Spiegel, der nicht vermittelbar ist; 503 `{reason: "relay_backlog"}`, wenn der Ausgang des
/// Einsatzes voll ist; 422 Ziel fremd, `{reason: "person_tracking_needs_tracking"}`
/// `track_person` ohne `track`, `{reason: "tracking_not_allowed"}` ein Häkchen, das die
/// Organisation nicht erlaubt; 429 `{reason: "join_limit"}` mit `Retry-After`, wenn das Gerät in
/// der letzten Stunde schon zehn Kopplungen angelegt hat ([`geraet::check_beitritt_frei`]).
pub async fn beitreten(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    jar: CookieJar,
    g: HelferGeraetZugriff,
    PfadParam(einsatz_id): PfadParam<i64>,
    JsonBody(body): JsonBody<BeitretenBody>,
) -> Result<Response, AppError> {
    let alt = crate::routes::helfer::alte_sitzung(&state, &jar, secure).await?;
    if matches!(alt, AlteSitzung::Person) {
        return Err(crate::routes::helfer::personensitzung_abgewiesen());
    }
    let profil = anmeldung::check_profil(body.profile)?;
    anmeldung::check_ortungshaekchen(body.track, body.track_person)?;
    let ortung = crate::org::einstellungen::ortung_der_org(&state.pool, g.org_id).await?;
    if !anmeldung::is_ortungswunsch_erlaubt(ortung, body.track, body.track_person) {
        return Err(crate::routes::helfer::ortung_nicht_erlaubt());
    }
    let ip_text = peer_ip.map(|ip| ip.to_string());
    // Kennung der Kopplung beim ELW; gespeichert nur an einer vermittelten Kopplung.
    let ferne_kennung = uuid::Uuid::new_v4().to_string();
    let (neu, token, abgemeldet) = crate::write_retry!(&state.pool, |conn| {
        // Der Extractor hat den Zustand vor der Transaktion gelesen; inzwischen gesperrt oder
        // entfernt ist 401 wie am Eingang.
        geraet::check_freigeschaltet(conn, g.geraet_id).await?;
        let vermittelt_an =
            match geraet::selbstanmeldung_stand(&mut *conn, g.org_id, einsatz_id).await? {
                // Vor jedem Schreiben: die Abweisung rollt nichts zurück, was bleiben müsste.
                SelbstanmeldungStand::Geschlossen => return Err(geschlossen()),
                SelbstanmeldungStand::Offen { vermittelt: true } => {
                    match hub::is_vermittelbar(conn, einsatz_id).await? {
                        Some(ik) => Some(ik),
                        None => return Err(vermittelt()),
                    }
                }
                SelbstanmeldungStand::Offen { vermittelt: false } => None,
            };
        // Vor dem Beenden einer alten Kopplung: deren Meldung reiht sich über der Grenze ein,
        // das neue `join` nicht (503 `relay_backlog`, die Transaktion rollt zurück).
        if vermittelt_an.is_some() {
            ausgang::check_platz(conn, einsatz_id).await?;
        }
        let ziel = anmeldung::check_ziel_optional(conn, einsatz_id, body.target).await?;
        // Jedes Beitreten legt ein Kopplungskonto an: höchstens `BEITRITTE_MAX` je Gerät und
        // Fenster (429 `join_limit`, LLH-2398).
        geraet::check_beitritt_frei(conn, g.geraet_id).await?;
        let mut abgemeldet = Vec::new();
        let mut beendet = Vec::new();
        for offen in geraet::offene_kopplungen(conn, g.geraet_id).await? {
            beendet.push(offen.kopplung_id);
            abgemeldet.extend(
                crate::routes::helfer::abmelden_kopplung_tx(
                    conn,
                    offen.einsatz_id,
                    offen.kopplung_id,
                    offen.benutzer_id,
                    EtbBeimAbmelden::NurBestaetigt,
                    KraftBeimAbmelden::Bleibt,
                )
                .await?,
            );
        }
        if let AlteSitzung::Helfer(sitzung, konto) = &alt {
            if !beendet.contains(&sitzung.kopplung_id) {
                abgemeldet.extend(
                    crate::routes::helfer::abmelden_kopplung_tx(
                        conn,
                        sitzung.einsatz_id,
                        sitzung.kopplung_id,
                        *konto,
                        EtbBeimAbmelden::NurBestaetigt,
                        KraftBeimAbmelden::Bleibt,
                    )
                    .await?,
                );
            }
        }
        let (neu, token) = anmeldung::anlegen_tx(
            conn,
            NeueHelferKopplung {
                einsatz_id,
                org_id: g.org_id,
                einladung_id: None,
                erstellt_von: g.geschaltet_von,
                anzeigename: &profil.name,
                ziel,
                person_gewuenscht: body.track_person,
                qualifikationen: profil.qualifikationen.as_deref(),
                telefon: profil.telefon.as_deref(),
                helfer_geraet_id: Some(g.geraet_id),
                ortung_gewuenscht: body.track,
                vermittelt_an,
                ferne_kennung: vermittelt_an.map(|_| ferne_kennung.as_str()),
            },
            ip_text.as_deref(),
        )
        .await?;
        if let Some(alarm_id) = body.alarm_id {
            sqlx::query(
                "UPDATE helfer_alarm_empfaenger SET kopplung_id = ? WHERE alarm_id = ? AND geraet_id = ? \
                 AND alarm_id IN (SELECT id FROM helfer_alarm WHERE einsatz_id = ? AND beendet_at IS NULL)",
            )
            .bind(neu.kopplung_id)
            .bind(alarm_id)
            .bind(g.geraet_id)
            .bind(einsatz_id)
            .execute(&mut *conn)
            .await?;
        }
        if vermittelt_an.is_some() {
            let ziel = match ziel {
                Some(z) => Some(hub::ziel_verweis(conn, einsatz_id, z).await?),
                None => None,
            };
            let daten = hub::angemeldet_daten(
                &profil,
                ziel,
                body.track,
                body.track_person,
                &neu.laeuft_ab_at,
            );
            ausgang::einreihen(conn, neu.kopplung_id, MeldungArt::Angemeldet, daten).await?;
        }
        Ok((neu, token, abgemeldet))
    })?;
    for a in &abgemeldet {
        crate::routes::helfer::melde_abgemeldet(&state, a);
    }
    tracing::info!(
        kopplung_id = neu.kopplung_id,
        geraet_id = g.geraet_id,
        "Helfer über Helfergerät angemeldet"
    );
    state.live.publiziere_helfer(einsatz_id, neu.kopplung_id);
    crate::auth::audit::schreibe(
        &state.pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::LoginOk,
            benutzername: None,
            benutzer_id: Some(neu.benutzer_id),
            peer_ip: ip_text,
            provider: crate::geraet::PROVIDER,
        },
    )
    .await;
    let jar = jar.add(crate::routes::auth::geraet_session_cookie(token, secure));
    let zustand: HelferZustand = anmeldung::zustand(&state.pool, neu.kopplung_id).await?;
    Ok((StatusCode::CREATED, jar, Json(zustand)).into_response())
}

// ---------- Gruppen (LLH-2566) ----------

/// Body zum Anlegen und Umbenennen einer Gruppe.
#[derive(Debug, Deserialize, ToSchema)]
pub struct GruppeBody {
    pub name: String,
}

/// Antwort auf das Anlegen einer Gruppe.
#[derive(Debug, Serialize, ToSchema)]
pub struct GruppeAngelegt {
    pub id: i64,
}

/// Body von `PUT /api/helper-devices/{id}/groups`: ersetzt die Gruppen des Geräts.
#[derive(Debug, Deserialize, ToSchema)]
pub struct GeraetGruppenBody {
    pub group_ids: Vec<i64>,
}

fn gruppen_ziel(id: i64) -> String {
    format!("Helfergruppe #{id}")
}

/// GET /api/helper-groups — die Gruppen der eigenen Organisation mit Gerätezahl.
pub async fn gruppen_liste(
    State(state): State<AppState>,
    admin: AdminUser,
) -> Result<Json<Vec<gruppe::HelferGruppe>>, AppError> {
    Ok(Json(gruppe::liste(&state.pool, admin.0.org_id).await?))
}

/// POST /api/helper-groups — 201 `{id}`; 400 Name leer oder zu lang; 409 Name doppelt.
pub async fn gruppe_anlegen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    admin: AdminUser,
    JsonBody(body): JsonBody<GruppeBody>,
) -> Result<(StatusCode, Json<GruppeAngelegt>), AppError> {
    let name = pflicht_max(&body.name, "Name", gruppe::NAME_MAX)?;
    let org_id = admin.0.org_id;
    let id = crate::write_retry!(&state.pool, |conn| {
        gruppe::anlegen(conn, org_id, &name).await
    })?;
    spur_mit(
        &state,
        &admin,
        AdminAktion::HelfergruppeAngelegt,
        &gruppen_ziel(id),
        gruppen_angaben(&name, None),
        peer_ip,
    )
    .await;
    Ok((StatusCode::CREATED, Json(GruppeAngelegt { id })))
}

/// PATCH /api/helper-groups/{id} — umbenennen; 204, 404 fremd, 409 Name doppelt.
pub async fn gruppe_umbenennen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    admin: AdminUser,
    PfadParam(id): PfadParam<i64>,
    JsonBody(body): JsonBody<GruppeBody>,
) -> Result<StatusCode, AppError> {
    let name = pflicht_max(&body.name, "Name", gruppe::NAME_MAX)?;
    let org_id = admin.0.org_id;
    let vorher = crate::write_retry!(&state.pool, |conn| {
        gruppe::umbenennen(conn, org_id, id, &name).await
    })?;
    spur_mit(
        &state,
        &admin,
        AdminAktion::HelfergruppeUmbenannt,
        &gruppen_ziel(id),
        gruppen_angaben(&name, Some(vorher)),
        peer_ip,
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

/// DELETE /api/helper-groups/{id} — 204; 404 fremd oder unbekannt.
pub async fn gruppe_loeschen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    admin: AdminUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    let org_id = admin.0.org_id;
    let name = crate::write_retry!(&state.pool, |conn| {
        gruppe::loeschen(conn, org_id, id).await
    })?;
    spur_mit(
        &state,
        &admin,
        AdminAktion::HelfergruppeGeloescht,
        &gruppen_ziel(id),
        gruppen_angaben(&name, None),
        peer_ip,
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

/// PUT /api/helper-devices/{id}/groups — ersetzt die Gruppen des Geräts; 204; 404 für ein
/// fremdes Gerät oder eine fremde Gruppe (nichts ändert sich).
pub async fn geraet_gruppen_setzen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    admin: AdminUser,
    PfadParam(id): PfadParam<i64>,
    JsonBody(body): JsonBody<GeraetGruppenBody>,
) -> Result<StatusCode, AppError> {
    let org_id = admin.0.org_id;
    crate::write_retry!(&state.pool, |conn| {
        gruppe::set_geraet_gruppen(conn, org_id, id, &body.group_ids).await
    })?;
    spur(
        &state,
        &admin,
        AdminAktion::HelfergeraetGruppenGesetzt,
        &geraet::spur_ziel(id),
        peer_ip,
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}
