//! Gerätekopplung (LFH-892): Verwaltung durch die Einsatzleitung und Einlösen des Codes.
//!
//! Herleitung: `openspec/changes/archive/2026-10-05-lfh-892-funktionsansichten-geraete/design.md` (D1, D3, D7).
//! Die Schranke einer Gerätesitzung steht nicht hier, sondern in `CurrentUser`
//! (`crate::geraet::darf_route`).

use crate::app::AppState;
use crate::auth::session::{self, SichererTransport};
use crate::einsatz::berechtigung::gesperrt_fuer_geraet;
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzLeitungszugriff, EinsatzLesezugriff};
use crate::einsatz::recht::{GeraeteKoppeln, RechtMarker};
use crate::error::AppError;
use crate::extract::{JsonBody, PeerIp, PfadParam};
use crate::geraet::repo::{self, KopplungAnzeige, NeueKopplung};
use crate::geraet::{
    code, Bindungsart, Funktionsansicht, GeraetAnzeige, Stelle, BEZEICHNUNG_MAX, PROVIDER,
    STANDARD_STUNDEN,
};
use crate::live::LiveEvent;
use crate::uhs::UhsStatus;
use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use utoipa::ToSchema;

/// Module einer Ansicht, die in diesem Einsatz einem gekoppelten Gerät gesperrt sind.
#[derive(Debug, Serialize, ToSchema)]
pub struct AnsichtSperre {
    pub ansicht: Funktionsansicht,
    /// Modul-Keys, die das Gerät nicht nutzen könnte. Leer: die Ansicht ist voll nutzbar.
    pub gesperrte_module: Vec<String>,
}

/// Eine Ansicht, die die Einsatzleitung koppeln kann, mit der Art ihrer Stelle.
#[derive(Debug, Serialize, ToSchema)]
pub struct AnsichtAuswahl {
    pub ansicht: Funktionsansicht,
    /// Art der Stelle, an die die Kopplung gebunden wird (`stelle_id`); fehlt ohne
    /// Stellenbindung.
    pub stellenart: Option<Bindungsart>,
    /// Ob die Kopplung die Stelle braucht. `false` mit `stellenart`: die Stelle ist wahlweise,
    /// ohne sie arbeitet das Gerät einsatzweit (Verpflegung, LLH-1048).
    pub stelle_pflicht: bool,
    /// Die Rechte eines Geräts dieser Ansicht (Schlüssel wie `meine_rechte`). Koppeln geht nur
    /// innerhalb der eigenen Rechte (`fordere_innerhalb_rechtegrenze`); die Oberfläche sperrt eine
    /// Ansicht darüber vorab (LLH-2525).
    pub rechte: Vec<String>,
}

/// Geräteübersicht der Einsatzleitung.
#[derive(Debug, Serialize, ToSchema)]
pub struct GeraeteUebersicht {
    pub kopplungen: Vec<KopplungAnzeige>,
    pub sperren: Vec<AnsichtSperre>,
    /// Die koppelbaren Ansichten in Bedienreihenfolge (LFH-1040): eine Ansicht steht hier erst,
    /// wenn sie verfügbar ist.
    pub ansichten: Vec<AnsichtAuswahl>,
}

/// Ein frisch ausgestellter Kopplungscode. Der Klartext verlässt den Server nur hier, einmal.
#[derive(Debug, Serialize, ToSchema)]
pub struct KopplungsCode {
    pub code: String,
    pub laeuft_ab_at: String,
}

/// Antwort auf das Anlegen und das Neuausstellen: Kopplung plus Code.
#[derive(Debug, Serialize, ToSchema)]
pub struct KopplungMitCode {
    pub kopplung: KopplungAnzeige,
    pub code: KopplungsCode,
}

/// GET /api/incidents/{id}/devices — alle Kopplungen und die Modulsperren je Ansicht. Nur mit
/// `incident:devices` (LLH-2282; mitgeliefert nur die Einsatzleitung); auch nach Abschluss
/// lesbar, solange der Einsatz lesbar ist.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<GeraeteUebersicht>, AppError> {
    ctx.fordere_recht(GeraeteKoppeln::RECHT)?;
    let kopplungen = repo::liste(&state.pool, ctx.einsatz.id).await?;
    let mut sperren = Vec::new();
    for ansicht in Funktionsansicht::ALLE
        .into_iter()
        .filter(|a| !a.nur_per_einladung() && !a.nur_intern())
    {
        let gesperrt = gesperrt_fuer_geraet(
            &state.pool,
            ctx.einsatz.id,
            ctx.einsatz.org_id,
            ansicht.lese_module(),
        )
        .await?;
        sperren.push(AnsichtSperre {
            ansicht,
            gesperrte_module: gesperrt.into_iter().map(str::to_string).collect(),
        });
    }
    let ansichten = Funktionsansicht::ALLE
        .into_iter()
        .filter(|a| a.ist_verfuegbar() && !a.nur_per_einladung())
        .map(|ansicht| AnsichtAuswahl {
            ansicht,
            stellenart: ansicht.stellenart(),
            stelle_pflicht: ansicht.ist_stellengebunden(),
            rechte: ansicht.rechte().keys(),
        })
        .collect();
    Ok(Json(GeraeteUebersicht {
        kopplungen,
        sperren,
        ansichten,
    }))
}

#[derive(Debug, Deserialize)]
pub struct NeueKopplungBody {
    pub ansicht: String,
    /// Stelle der stellengebundenen Ansichten, gleich welcher Art (LFH-1040). `uhs_id` gilt als
    /// derselbe Wert, wie vor der Verallgemeinerung.
    #[serde(alias = "uhs_id")]
    pub stelle_id: Option<i64>,
    pub bezeichnung: String,
    /// Ende der Kopplung (UTC, `YYYY-MM-DD HH:MM[:SS]`). Ohne Angabe [`STANDARD_STUNDEN`].
    pub laeuft_ab_at: Option<String>,
}

/// Normalisiert und prüft ein gewünschtes Ende (400 bei Form, Vergangenheit, über 72 h).
pub(crate) fn ende_aus(eingabe: Option<&str>) -> Result<String, AppError> {
    let jetzt = chrono::Utc::now();
    let ende = match eingabe {
        None => crate::zeit::formatiere_utc(jetzt + chrono::Duration::hours(STANDARD_STUNDEN)),
        Some(roh) => crate::zeit::normalisiere_eingabe(roh)
            .ok_or_else(|| AppError::Validation("Ungültiges Ende der Kopplung".into()))?,
    };
    repo::pruefe_ende(&ende, jetzt)?;
    Ok(ende)
}

/// Prüft die Stelle einer neuen Kopplung und liefert ihre Bezeichnung. Eine Stelle eines anderen
/// Einsatzes ist 404. Eine UHS oder ein Bereitstellungsraum, storniert oder aufgelöst, ist 422;
/// eine stornierte Betreuungsstelle 409, eine geschlossene ist zulässig (wie beim Verweis aus dem
/// Verbleib). Ein Einsatzabschnitt muss nur bestehen. Eine Verpflegungsstelle (LLH-1048): storniert
/// 409 (Lebenszyklus), aufgelöst 422 (Zustand), geplant und aktiv zulässig. Eine Einheit
/// (LLH-1579): aufgelöst 422.
async fn stelle_pruefen(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: Bindungsart,
    id: i64,
) -> Result<String, AppError> {
    match art {
        Bindungsart::Uhs => {
            let uhs = crate::uhs::repo::laden(pool, einsatz_id, id).await?;
            if uhs.storniert_at.is_some() || uhs.status == UhsStatus::Aufgeloest {
                return Err(AppError::UnprocessableEntity(
                    "Die UHS ist storniert oder aufgelöst".into(),
                ));
            }
            Ok(uhs.bezeichnung)
        }
        Bindungsart::Betreuungsstelle => {
            let stelle = crate::betreuung::repo::stelle_laden(pool, einsatz_id, id).await?;
            if stelle.storniert_at.is_some() {
                return Err(AppError::Conflict(
                    "Die Betreuungsstelle ist storniert".into(),
                ));
            }
            Ok(stelle.bezeichnung)
        }
        Bindungsart::Bereitstellungsraum => {
            let br = crate::bereitstellungsraum::repo::laden(pool, einsatz_id, id).await?;
            if br.storniert_at.is_some()
                || br.status == crate::bereitstellungsraum::BrStatus::Aufgeloest
            {
                return Err(AppError::UnprocessableEntity(
                    "Der Bereitstellungsraum ist storniert oder aufgelöst".into(),
                ));
            }
            Ok(br.bezeichnung)
        }
        Bindungsart::Einsatzabschnitt => {
            Ok(crate::einsatzabschnitt::repo::load(pool, einsatz_id, id)
                .await?
                .name)
        }
        // LLH-1579: nur eine aktive Einheit (eine aufgelöste hätte nichts mehr zu tun).
        Bindungsart::Einheit => {
            let (name, aufgeloest): (String, bool) = sqlx::query_as(
                "SELECT name, aufgeloest_at IS NOT NULL FROM einsatz_einheit \
                 WHERE id = ? AND einsatz_id = ?",
            )
            .bind(id)
            .bind(einsatz_id)
            .fetch_optional(pool)
            .await?
            .ok_or(AppError::NotFound)?;
            if aufgeloest {
                return Err(AppError::UnprocessableEntity(
                    "Die Einheit ist aufgelöst".into(),
                ));
            }
            Ok(name)
        }
        Bindungsart::Verpflegungsstelle => {
            let stelle =
                crate::verpflegung::repo::load_stelle_zustand(pool, einsatz_id, id).await?;
            if stelle.storniert {
                return Err(AppError::Conflict(
                    "Die Verpflegungsstelle ist storniert".into(),
                ));
            }
            if stelle.status == crate::verpflegung::stelle::VerpflegungsstelleStatus::Aufgeloest {
                return Err(AppError::UnprocessableEntity(
                    "Die Verpflegungsstelle ist aufgelöst".into(),
                ));
            }
            Ok(stelle.bezeichnung)
        }
    }
}

/// POST /api/incidents/{id}/devices — Kopplung anlegen und ersten Code ausstellen. Nur die
/// Einsatzleitung eines aktiven Einsatzes. Schreibt einen System-Eintrag ins ETB.
pub async fn anlegen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<GeraeteKoppeln>,
    JsonBody(body): JsonBody<NeueKopplungBody>,
) -> Result<(StatusCode, Json<KopplungMitCode>), AppError> {
    let ansicht = Funktionsansicht::parse(&body.ansicht)
        .ok_or_else(|| AppError::Validation(format!("Unbekannte Ansicht: {}", body.ansicht)))?;
    let bezeichnung = crate::routes::support::pflicht(&body.bezeichnung, "bezeichnung")?;
    if bezeichnung.chars().count() > BEZEICHNUNG_MAX {
        return Err(AppError::Validation(format!(
            "bezeichnung darf höchstens {BEZEICHNUNG_MAX} Zeichen haben"
        )));
    }
    // Helfer melden sich selbst über die Einladung an (Spec Helfer-App, „Anmelden“).
    if ansicht.nur_per_einladung() {
        return Err(AppError::UnprocessableEntity(format!(
            "{} entstehen nur über die Helfer-Einladung",
            ansicht.label()
        )));
    }
    // Die gespielte Leitstelle legt nur der Trainingsmodus an (LLH-2721).
    if ansicht.nur_intern() {
        return Err(AppError::UnprocessableEntity(format!(
            "{} entsteht nur im Trainingsmodus",
            ansicht.label()
        )));
    }
    if !ansicht.ist_verfuegbar() {
        return Err(AppError::UnprocessableEntity(format!(
            "Die Ansicht {} ist noch nicht verfügbar",
            ansicht.label()
        )));
    }
    // Nie mehr Rechte vergeben, als man selbst hat (LLH-2282, ADR-0170).
    ctx.fordere_innerhalb_rechtegrenze(
        &ansicht.rechte(),
        &format!("Die Ansicht {}", ansicht.label()),
    )?;
    let einsatz_id = ctx.einsatz.id;
    let (stelle, stelle_name) = match (ansicht.stellenart(), body.stelle_id) {
        // Wahlweise Stelle (Verpflegung, LLH-1048): ohne sie einsatzweit.
        (Some(_), None) if ansicht.stelle_wahlweise() => (None, None),
        (Some(_), None) => {
            return Err(AppError::Validation(format!(
                "{} braucht eine Stelle (stelle_id)",
                ansicht.label()
            )))
        }
        (None, Some(_)) => {
            return Err(AppError::Validation(format!(
                "{} ist an keine Stelle gebunden",
                ansicht.label()
            )))
        }
        (None, None) => (None, None),
        (Some(art), Some(id)) => {
            let name = stelle_pruefen(&state.pool, einsatz_id, art, id).await?;
            (Some(Stelle { art, id }), Some(name))
        }
    };
    let laeuft_ab_at = ende_aus(body.laeuft_ab_at.as_deref())?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_text = format!(
        "Gerät „{}“ als {} angelegt, Kopplung bis {} UTC.",
        repo::anzeigename(stelle_name.as_deref(), &bezeichnung),
        ansicht.label(),
        laeuft_ab_at
    );
    let von = ctx.benutzer.id;
    let (kopplung_id, code, code_bis, etb_id) = crate::write_retry!(&state.pool, |conn| {
        // Eine Einheit, die seit `stelle_pruefen` aufgelöst wurde, bekommt keine Kopplung mehr:
        // `einheit::repo::aufloesen_tx` widerruft nur, was es bei seinem Lauf schon gab (LLH-1579).
        if let Some(Stelle {
            art: Bindungsart::Einheit,
            id,
        }) = stelle
        {
            let aktiv: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM einsatz_einheit \
                 WHERE id = ? AND einsatz_id = ? AND aufgeloest_at IS NULL)",
            )
            .bind(id)
            .bind(einsatz_id)
            .fetch_one(&mut *conn)
            .await?;
            if !aktiv {
                return Err(AppError::UnprocessableEntity(
                    "Die Einheit ist aufgelöst".into(),
                ));
            }
        }
        let kopplung_id = repo::anlegen(
            conn,
            NeueKopplung {
                einsatz_id,
                org_id: ctx.einsatz.org_id,
                ansicht,
                stelle,
                stelle_name: stelle_name.as_deref(),
                bezeichnung: &bezeichnung,
                laeuft_ab_at: &laeuft_ab_at,
                von,
            },
        )
        .await?;
        let (code, code_bis) = repo::code_ausstellen(conn, kopplung_id, von).await?;
        let etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, &etb_text).await?;
        Ok((kopplung_id, code, code_bis, etb_id))
    })?;
    state.live.publiziere(einsatz_id, etb_id);
    if stelle.is_some_and(|s| s.art == Bindungsart::Verpflegungsstelle) {
        melde_verpflegungsstelle(&state, einsatz_id);
    }
    let kopplung = repo::laden(&state.pool, einsatz_id, kopplung_id).await?;
    Ok((
        StatusCode::CREATED,
        Json(KopplungMitCode {
            kopplung,
            code: KopplungsCode {
                code,
                laeuft_ab_at: code_bis,
            },
        }),
    ))
}

/// Eine Kopplung der Geräteübersicht; fremd, unbekannt oder eine Helfer-Kopplung → 404. Helfer
/// verwaltet die Leitung nur über `/api/incidents/{id}/helpers…` (Spec Helfer-App): Verlängern,
/// Widerruf und Code an der Helfer-Kopplung vorbei umgingen Wartezeit, Personenposition,
/// ETB-Wortlaut und Einladung.
async fn lade_geraet(
    state: &AppState,
    einsatz_id: i64,
    kopplung_id: i64,
) -> Result<KopplungAnzeige, AppError> {
    let k = repo::laden(&state.pool, einsatz_id, kopplung_id).await?;
    if k.ansicht.nur_per_einladung() {
        return Err(AppError::NotFound);
    }
    Ok(k)
}

/// POST /api/incidents/{id}/devices/{gid}/code — neuen Code ausstellen (Gerät getauscht, Browser
/// geleert). Der alte Code verfällt; beim Einlösen des neuen enden die alten Sitzungen.
pub async fn code_ausstellen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<GeraeteKoppeln>,
    PfadParam((_eid, kopplung_id)): PfadParam<(i64, i64)>,
) -> Result<Json<KopplungMitCode>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let k = lade_geraet(&state, einsatz_id, kopplung_id).await?; // 404 falls fremd oder Helfer

    // Ein neuer Code gibt die Ansicht neu aus: dieselbe Grenze wie beim Anlegen (LLH-2282).
    ctx.fordere_innerhalb_rechtegrenze(
        &k.ansicht.rechte(),
        &format!("Die Ansicht {}", k.ansicht.label()),
    )?;
    let von = ctx.benutzer.id;
    let (code, laeuft_ab_at) = crate::write_retry!(&state.pool, |conn| {
        repo::code_ausstellen(conn, kopplung_id, von).await
    })?;
    let kopplung = repo::laden(&state.pool, einsatz_id, kopplung_id).await?;
    Ok(Json(KopplungMitCode {
        kopplung,
        code: KopplungsCode { code, laeuft_ab_at },
    }))
}

/// Verlängert oder widerrufen: der Hinweis „Kopplung läuft ab“ (LLH-2277) ist für alle erledigt.
async fn kopplung_hinweis_erledigen(state: &AppState, einsatz_id: i64, kopplung_id: i64) {
    crate::benachrichtigung::erledigen(
        &state.pool,
        &state.live,
        einsatz_id,
        crate::benachrichtigung::BenachrichtigungArt::KopplungLaeuftAb,
        crate::benachrichtigung::BenachrichtigungBezugTyp::GeraetKopplung,
        &[kopplung_id],
    )
    .await;
}

#[derive(Debug, Deserialize)]
pub struct VerlaengernBody {
    pub laeuft_ab_at: String,
}

/// POST /api/incidents/{id}/devices/{gid}/extend — neues Ende (höchstens 72 h ab jetzt).
pub async fn verlaengern(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<GeraeteKoppeln>,
    PfadParam((_eid, kopplung_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<VerlaengernBody>,
) -> Result<Json<KopplungAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let k = lade_geraet(&state, einsatz_id, kopplung_id).await?; // 404 falls fremd oder Helfer

    // Verlängern hält die Ansicht am Leben: dieselbe Grenze wie beim Anlegen (LLH-2282).
    ctx.fordere_innerhalb_rechtegrenze(
        &k.ansicht.rechte(),
        &format!("Die Ansicht {}", k.ansicht.label()),
    )?;
    let ende = ende_aus(Some(&body.laeuft_ab_at))?;
    let von = ctx.benutzer.id;
    crate::write_retry!(&state.pool, |conn| {
        repo::verlaengern(conn, kopplung_id, &ende, von).await
    })?;
    kopplung_hinweis_erledigen(&state, einsatz_id, kopplung_id).await;
    Ok(Json(
        repo::laden(&state.pool, einsatz_id, kopplung_id).await?,
    ))
}

/// POST /api/incidents/{id}/devices/{gid}/revoke — das Gerät verliert sofort jeden Zugriff,
/// auch einen offenen Live-Kanal (design.md D7). Idempotent. Auch am abgeschlossenen Einsatz
/// erlaubt wäre sinnlos: dort ist jede Kopplung schon beendet, deshalb der Leitungszugriff.
pub async fn widerrufen(
    State(state): State<AppState>,
    ctx: EinsatzLeitungszugriff<GeraeteKoppeln>,
    PfadParam((_eid, kopplung_id)): PfadParam<(i64, i64)>,
) -> Result<Json<KopplungAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let vorher = lade_geraet(&state, einsatz_id, kopplung_id).await?; // 404 falls fremd oder Helfer
    let von = ctx.benutzer.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_text = format!(
        "Gerät „{}“ ({}) widerrufen von {}.",
        vorher.anzeigename,
        vorher.ansicht.label(),
        ctx.benutzer.anzeigename
    );
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        if repo::widerrufen(conn, kopplung_id, von).await? {
            Ok(Some(
                crate::etb::system_audit_tx(conn, einsatz_id, von, startwert, &etb_text).await?,
            ))
        } else {
            Ok(None)
        }
    })?;
    state.live.melde_kopplung_ende(kopplung_id);
    kopplung_hinweis_erledigen(&state, einsatz_id, kopplung_id).await;
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
        if an_verpflegungsstelle(&vorher) {
            melde_verpflegungsstelle(&state, einsatz_id);
        }
    }
    Ok(Json(
        repo::laden(&state.pool, einsatz_id, kopplung_id).await?,
    ))
}

#[derive(Debug, Deserialize)]
pub struct KoppelnBody {
    pub code: String,
}

/// POST /api/devices/pair — ein Gerät löst seinen Kopplungscode ein und bekommt eine
/// Gerätesitzung. Öffentlich (das Gerät hat noch keine Sitzung).
///
/// Reihenfolge wie beim App-Code (LFH-818): Sperre der Adresse (429) → Code prüfen. Jeder
/// Fehlschlag ist einheitlich 401, auch eine falsche Form, damit die Antwort nichts verrät.
/// Beide Ausgänge stehen in `auth_audit` (Anmeldeweg [`PROVIDER`]).
pub async fn koppeln(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    jar: CookieJar,
    JsonBody(body): JsonBody<KoppelnBody>,
) -> Result<(CookieJar, Json<GeraetAnzeige>), AppError> {
    if let Some(ip) = peer_ip {
        if crate::auth::rate_limit::code::ist_gesperrt(
            crate::auth::rate_limit::code::Weg::GeraetKoppeln,
            ip,
        ) {
            return Err(AppError::TooManyRequests(
                "Zu viele fehlgeschlagene Versuche. Bitte kurz warten.".to_string(),
            ));
        }
    }
    let ip_text = peer_ip.map(|ip| ip.to_string());
    let ergebnis = match code::normalisiere(&body.code) {
        None => Err(AppError::Unauthorized),
        Some(code) => {
            crate::write_retry!(&state.pool, |conn| {
                let ein = repo::einloesen(conn, &code, ip_text.as_deref()).await?;
                let token = session::anlegen_geraet(
                    conn,
                    ein.benutzer_id,
                    ein.kopplung_id,
                    &ein.laeuft_ab_at,
                )
                .await?;
                Ok((ein, token))
            })
        }
    };
    let (ein, token) = match ergebnis {
        Ok(wert) => wert,
        Err(AppError::Unauthorized) => {
            if let Some(ip) = peer_ip {
                crate::auth::rate_limit::code::fehlversuch(
                    crate::auth::rate_limit::code::Weg::GeraetKoppeln,
                    ip,
                );
            }
            tracing::warn!(peer_ip = ?peer_ip, "Gerätekopplung abgewiesen");
            crate::auth::audit::schreibe(
                &state.pool,
                crate::auth::audit::AuditEintrag {
                    ereignis: crate::auth::audit::Ereignis::LoginFehlgeschlagen,
                    benutzername: None,
                    benutzer_id: None,
                    peer_ip: ip_text.clone(),
                    provider: PROVIDER,
                },
            )
            .await;
            return Err(AppError::Unauthorized);
        }
        Err(e) => return Err(e),
    };
    if ein.alte_sitzungen > 0 {
        // Gerätetausch: der Live-Kanal des alten Geräts endet sofort.
        state.live.melde_kopplung_ende(ein.kopplung_id);
    }
    // Eine übrig gebliebene Sitzung im Browser (etwa einer Person) stünde sonst verwaist da.
    if let Some(alt) = session::sitzungs_token(&jar, secure) {
        let beendet = session::loeschen(&state.pool, alt).await?;
        state.live.melde_sitzung_ende(beendet);
    }
    let jar = jar.add(crate::routes::auth::geraet_session_cookie(token, secure));
    tracing::info!(kopplung_id = ein.kopplung_id, peer_ip = ?peer_ip, "Gerät gekoppelt");
    crate::auth::audit::schreibe(
        &state.pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::LoginOk,
            benutzername: None,
            benutzer_id: Some(ein.benutzer_id),
            peer_ip: ip_text,
            provider: PROVIDER,
        },
    )
    .await;

    let anzeige = repo::laden(&state.pool, ein.einsatz_id, ein.kopplung_id).await?;
    let etb_text = format!(
        "Gerät „{}“ ({}) gekoppelt.",
        anzeige.anzeigename,
        anzeige.ansicht.label()
    );
    // Nach dem Commit der Sitzung, nicht atomar: scheitert der Eintrag, ist das Gerät trotzdem
    // gekoppelt, und die Ereignisspur der Kopplung trägt die Einlösung.
    match crate::etb::system_audit(&state.pool, ein.einsatz_id, ein.benutzer_id, &etb_text).await {
        Ok(eintrag) => state.live.publiziere(ein.einsatz_id, eintrag.id),
        Err(e) => tracing::error!("ETB-Eintrag zur Gerätekopplung fehlgeschlagen: {e}"),
    }
    if an_verpflegungsstelle(&anzeige) {
        melde_verpflegungsstelle(&state, ein.einsatz_id);
    }
    Ok((
        jar,
        Json(geraet_anzeige(&anzeige, ein.einsatz_id, ein.kopplung_id)),
    ))
}

/// Ob die Kopplung an einer Verpflegungsstelle hängt (LLH-1048). Nur dort zeigt die Stelle die
/// Kopplung an (`VerpflegungsstelleAnzeige.geraet_gekoppelt`).
fn an_verpflegungsstelle(k: &KopplungAnzeige) -> bool {
    k.stelle_id.is_some() && k.ansicht.stellenart() == Some(Bindungsart::Verpflegungsstelle)
}

/// Meldet der Stellenliste der Verpflegung, dass sich `geraet_gekoppelt` einer Stelle geändert
/// haben kann (LLH-1316): sonst stünde „Stornieren“ bis zum nächsten Abruf falsch gesperrt oder
/// frei. Nutzlast nur `{einsatz_id}` wie jedes `verpflegung`-Ereignis.
fn melde_verpflegungsstelle(state: &AppState, einsatz_id: i64) {
    state
        .live
        .publiziere_einsatz(einsatz_id, LiveEvent::Verpflegung);
}

/// Selbstsicht eines Geräts aus seiner Kopplung.
pub fn geraet_anzeige(k: &KopplungAnzeige, einsatz_id: i64, kopplung_id: i64) -> GeraetAnzeige {
    GeraetAnzeige {
        kopplung_id,
        einsatz_id,
        ansicht: k.ansicht,
        uhs_id: k.uhs_id,
        stelle_id: k.stelle_id,
        stelle: k.stelle.clone(),
        bezeichnung: k.bezeichnung.clone(),
        laeuft_ab_at: k.laeuft_ab_at.clone(),
    }
}
