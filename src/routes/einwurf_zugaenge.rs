//! Einwurf-Zugänge verwalten (LLH-1654, Spec `einwurf-zugang`, design.md D11): Zugänge für
//! Absender ohne Signatur anlegen, den Schlüssel wechseln und widerrufen. Lesen darf, wer die
//! Verwaltung sieht; schreiben nur der System-Admin, immer für die eigene Org. Die Einwürfe
//! selbst nimmt `public_api::einwurf` an.
//!
//! Der Schlüssel verlässt den Server genau zweimal: in der Antwort auf das Anlegen und auf den
//! Wechsel. Er steht in keiner Liste, keiner Logzeile und keinem Eintrag der Admin-Spur.

use crate::alarmuebernahme::repo::{self, Einsatzvorschlag, Quelle, QuelleArt};
use crate::alarmuebernahme::{Deutung, Profil};
use crate::app::AppState;
use crate::auth::admin_audit::{self, AdminAktion, AdminEintrag, Ziel, ZugangsAngaben};
use crate::auth::session::{AdminUser, CurrentUser};
use crate::error::AppError;
use crate::extract::{JsonBody, PeerIp, PfadParam};
use crate::public_api::einwurf::{self, EinwurfTransport, EinwurfZugang, Freigabe, Transport};
use crate::public_api::scope::Scope;
use crate::routes::anbindungen::{check_gueltig_bis, check_name, gesperrt_grund};
use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Ein Einwurf-Zugang, wie die Seite „Anbindungen“ ihn zeigt. Ohne Schlüssel.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EinwurfZugangAnzeige {
    pub id: String,
    pub name: String,
    /// Der Zweck: `alarmmeldungen:write` oder `positionen:write`.
    pub scope: Scope,
    pub gueltig_bis: Option<String>,
    /// „gültig bis“ ist verstrichen; der Zugang verhält sich wie widerrufen.
    pub is_abgelaufen: bool,
    pub angelegt_at: String,
    pub schluessel_gewechselt_at: Option<String>,
    pub widerrufen_at: Option<String>,
    /// Anzeigename des Admins, der widerrufen hat.
    pub widerrufen_von_name: Option<String>,
    /// Letzter angenommener Einwurf, höchstens minütlich fortgeschrieben.
    pub zuletzt_genutzt_at: Option<String>,
    /// Wie der Absender Alarmmeldungen schickt (LLH-1192); bei Positionen ohne Bedeutung.
    pub profil: Profil,
    /// Die vermerkte Freigabe des Aufgabenträgers. Ohne sie werden Alarmmeldungen nur abgelegt.
    pub freigabe: Option<Freigabe>,
    /// Was aus der letzten Alarmmeldung wurde, und wann sie kam.
    pub letzte_deutung: Option<Deutung>,
    pub letzte_meldung_at: Option<String>,
}

impl EinwurfZugangAnzeige {
    fn mit_letzter(mut self, letzte: Option<&(Option<Deutung>, String)>) -> Self {
        if let Some((deutung, at)) = letzte {
            self.letzte_deutung = *deutung;
            self.letzte_meldung_at = Some(at.clone());
        }
        self
    }

    fn aus(z: &EinwurfZugang, jetzt: &str) -> Self {
        EinwurfZugangAnzeige {
            id: z.id.clone(),
            name: z.name.clone(),
            scope: z.scope,
            gueltig_bis: z.gueltig_bis.clone(),
            is_abgelaufen: z.is_abgelaufen(jetzt),
            angelegt_at: z.angelegt_at.clone(),
            schluessel_gewechselt_at: z.schluessel_gewechselt_at.clone(),
            widerrufen_at: z.widerrufen_at.clone(),
            widerrufen_von_name: z.widerrufen_von_name.clone(),
            zuletzt_genutzt_at: z.zuletzt_genutzt_at.clone(),
            profil: z.profil,
            freigabe: z.freigabe.clone(),
            letzte_deutung: None,
            letzte_meldung_at: None,
        }
    }
}

/// Die Einwurf-Zugänge der Org, ob Einwürfe hier angenommen werden und über welchen Weg.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EinwurfZugaengeListe {
    pub zugaenge: Vec<EinwurfZugangAnzeige>,
    /// Gesetzt, wenn diese Instanz sich für die Org bei einem Hub meldet: Anlegen und Wechsel
    /// sind dann gesperrt, und Einwürfe werden abgelehnt.
    pub gesperrt_grund: Option<String>,
    /// Wie Einwürfe diese Instanz erreichen. Bei `http` nimmt sie Einwürfe unverschlüsselt an,
    /// bei `keiner` lehnt sie jeden ab.
    pub transport: EinwurfTransport,
}

/// Ein frisch ausgestellter Schlüssel. Er verlässt den Server nur hier, einmal.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EinwurfZugangSchluessel {
    pub zugang: EinwurfZugangAnzeige,
    /// `llh_ew_` und 43 Zeichen. Die Adresse baut die Oberfläche daraus.
    pub schluessel: String,
}

/// Body des Anlegens.
#[derive(Debug, Deserialize)]
pub struct EinwurfZugangEingabe {
    pub name: String,
    pub scope: String,
    #[serde(default)]
    pub gueltig_bis: Option<String>,
}

/// Der Zweck eines Einwurf-Zugangs: einer der beiden schreibenden Scopes (400 sonst).
fn check_scope(roh: &str) -> Result<Scope, AppError> {
    Scope::parse(roh)
        .filter(|s| einwurf::ZWECKE.contains(s))
        .ok_or_else(|| AppError::Validation(format!("scope: unbekannter Wert „{roh}“")))
}

fn angaben(z: &EinwurfZugang) -> Option<ZugangsAngaben> {
    Some(ZugangsAngaben {
        zugang_id: Some(z.id.clone()),
        scopes: Some(vec![z.scope.as_str().to_string()]),
        ..Default::default()
    })
}

/// GET /api/admin/intake-credentials — alle Einwurf-Zugänge der eigenen Org, widerrufene
/// eingeschlossen.
pub async fn liste(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    transport: Transport,
) -> Result<Json<EinwurfZugaengeListe>, AppError> {
    if !benutzer.darf_admin_bereich() {
        return Err(AppError::Forbidden);
    }
    let jetzt = crate::zeit::jetzt();
    let mut conn = state.pool.acquire().await?;
    let letzte = repo::letzte_deutungen(&mut conn, benutzer.org_id).await?;
    let zugaenge = einwurf::liste(&mut conn, benutzer.org_id)
        .await?
        .iter()
        .map(|z| EinwurfZugangAnzeige::aus(z, &jetzt).mit_letzter(letzte.get(&z.id)))
        .collect();
    Ok(Json(EinwurfZugaengeListe {
        zugaenge,
        gesperrt_grund: gesperrt_grund(&mut conn, benutzer.org_id).await?,
        transport: transport.lage(!crate::extract::vertraute_proxys().is_empty()),
    }))
}

/// POST /api/admin/intake-credentials — legt einen Zugang an und gibt seinen Schlüssel aus.
/// Admin-Spur `einwurf_zugang_angelegt`.
pub async fn anlegen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    JsonBody(body): JsonBody<EinwurfZugangEingabe>,
) -> Result<(StatusCode, Json<EinwurfZugangSchluessel>), AppError> {
    let jetzt = crate::zeit::jetzt();
    let name = check_name(&body.name)?;
    let scope = check_scope(&body.scope)?;
    let gueltig_bis = check_gueltig_bis(body.gueltig_bis.as_deref(), &jetzt)?;
    let (org_id, von) = (admin.org_id, admin.id);
    let (z, schluessel) = crate::write_retry!(&state.pool, |conn| {
        if let Some(grund) = gesperrt_grund(&mut *conn, org_id).await? {
            return Err(AppError::Conflict(grund));
        }
        let (id, schluessel) = einwurf::anlegen(
            &mut *conn,
            org_id,
            &name,
            scope,
            gueltig_bis.as_deref(),
            Some(von),
            &jetzt,
        )
        .await?;
        let z = einwurf::load_in_org(&mut *conn, org_id, &id)
            .await?
            .ok_or_else(|| AppError::Internal("Einwurf-Zugang verschwunden".into()))?;
        Ok((z, schluessel))
    })?;
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::EinwurfZugangAngelegt,
            akteur: &admin,
            ziel: Ziel::EinwurfZugang(&z.name),
            angaben: angaben(&z),
            peer_ip,
        },
    )
    .await;
    Ok((
        StatusCode::CREATED,
        Json(EinwurfZugangSchluessel {
            zugang: EinwurfZugangAnzeige::aus(&z, &jetzt),
            schluessel,
        }),
    ))
}

/// POST /api/admin/intake-credentials/{id}/key — gibt dem Zugang einen neuen Schlüssel.
/// Der alte gilt ab sofort nicht mehr. Ein widerrufener Zugang und der gekoppelte ELW: 409.
/// Admin-Spur `einwurf_zugang_schluessel_gewechselt`.
pub async fn schluessel_wechseln(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<String>,
) -> Result<Json<EinwurfZugangSchluessel>, AppError> {
    let jetzt = crate::zeit::jetzt();
    let org_id = admin.org_id;
    let (z, schluessel) = crate::write_retry!(&state.pool, |conn| {
        // Erst die Existenz, dann die Sperre: ein fremder Zugang bleibt 404, auch am ELW.
        if einwurf::load_in_org(&mut *conn, org_id, &id)
            .await?
            .is_none()
        {
            return Err(AppError::NotFound);
        }
        if let Some(grund) = gesperrt_grund(&mut *conn, org_id).await? {
            return Err(AppError::Conflict(grund));
        }
        let schluessel = einwurf::schluessel_wechseln(&mut *conn, org_id, &id, &jetzt)
            .await?
            .ok_or(AppError::NotFound)?;
        let z = einwurf::load_in_org(&mut *conn, org_id, &id)
            .await?
            .ok_or(AppError::NotFound)?;
        Ok((z, schluessel))
    })?;
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::EinwurfZugangSchluesselGewechselt,
            akteur: &admin,
            ziel: Ziel::EinwurfZugang(&z.name),
            angaben: angaben(&z),
            peer_ip,
        },
    )
    .await;
    Ok(Json(EinwurfZugangSchluessel {
        zugang: EinwurfZugangAnzeige::aus(&z, &jetzt),
        schluessel,
    }))
}

/// POST /api/admin/intake-credentials/{id}/revoke — wirkt sofort. Idempotent; die Admin-Spur
/// schreibt nur die Wirkung. Auch am gekoppelten ELW möglich.
pub async fn widerrufen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<String>,
) -> Result<Json<EinwurfZugangAnzeige>, AppError> {
    let jetzt = crate::zeit::jetzt();
    let (org_id, von) = (admin.org_id, admin.id);
    // Der Stand für Antwort und Spur kommt aus derselben Transaktion wie der Widerruf.
    let (wirkung, z) = crate::write_retry!(&state.pool, |conn| {
        let wirkung = einwurf::widerrufen(&mut *conn, org_id, &id, Some(von), &jetzt)
            .await?
            .ok_or(AppError::NotFound)?;
        let z = einwurf::load_in_org(&mut *conn, org_id, &id)
            .await?
            .ok_or(AppError::NotFound)?;
        Ok((wirkung, z))
    })?;
    if wirkung {
        admin_audit::schreibe(
            &state.pool,
            AdminEintrag {
                aktion: AdminAktion::EinwurfZugangWiderrufen,
                akteur: &admin,
                ziel: Ziel::EinwurfZugang(&z.name),
                angaben: angaben(&z),
                peer_ip,
            },
        )
        .await;
    }
    Ok(Json(EinwurfZugangAnzeige::aus(&z, &jetzt)))
}

/// Body der Änderung (LLH-1192). Fehlt ein Feld, bleibt es; `freigabe: null` entfernt die
/// Freigabe.
#[derive(Debug, Deserialize)]
pub struct EinwurfZugangAenderung {
    #[serde(default)]
    pub profil: Option<String>,
    #[serde(
        default,
        deserialize_with = "crate::routes::support::deserialize_optional_field"
    )]
    pub freigabe: Option<Option<FreigabeEingabe>>,
}

/// Die Freigabe des Aufgabenträgers, wie der Admin sie vermerkt.
#[derive(Debug, Deserialize)]
pub struct FreigabeEingabe {
    /// Wer freigegeben hat (Stelle, nicht Person), höchstens 200 Zeichen.
    pub stelle: String,
    /// Datum der Freigabe, `YYYY-MM-DD`, nicht in der Zukunft.
    pub am: String,
}

/// So lang darf die freigebende Stelle sein.
pub const FREIGABE_STELLE_MAX: usize = 200;

fn check_profil(roh: &str) -> Result<Profil, AppError> {
    Profil::parse(roh)
        .filter(|p| p.is_einwurf())
        .ok_or_else(|| AppError::Validation(format!("profil: unbekannter Wert „{roh}“")))
}

pub fn check_freigabe(f: &FreigabeEingabe, jetzt: &str) -> Result<(String, String), AppError> {
    let stelle =
        crate::routes::support::pflicht_max(&f.stelle, "freigabe.stelle", FREIGABE_STELLE_MAX)?;
    if stelle.chars().any(char::is_control) {
        return Err(AppError::Validation(
            "freigabe.stelle: keine Steuerzeichen".into(),
        ));
    }
    let am = chrono::NaiveDate::parse_from_str(f.am.trim(), "%Y-%m-%d")
        .ok()
        .filter(|d| crate::zeit::JAHRE.contains(&chrono::Datelike::year(d)))
        .ok_or_else(|| AppError::Validation("freigabe.am: Datum als JJJJ-MM-TT".into()))?;
    if am.format("%Y-%m-%d").to_string().as_str() > &jetzt[..10] {
        return Err(AppError::UnprocessableEntity(
            "freigabe.am liegt in der Zukunft".into(),
        ));
    }
    Ok((stelle, am.format("%Y-%m-%d").to_string()))
}

/// Ein Zugang für Alarmmeldungen der Org, der noch gilt; sonst 404 bzw. 409.
async fn alarmzugang_tx(
    conn: &mut sqlx::SqliteConnection,
    org_id: i64,
    id: &str,
    jetzt: &str,
) -> Result<EinwurfZugang, AppError> {
    let z = einwurf::load_in_org(&mut *conn, org_id, id)
        .await?
        .ok_or(AppError::NotFound)?;
    if z.scope != Scope::AlarmmeldungenWrite {
        return Err(AppError::UnprocessableEntity(
            "Profil, Freigabe und Probealarm gibt es nur für Zugänge für Alarmmeldungen.".into(),
        ));
    }
    if z.is_widerrufen() || z.is_abgelaufen(jetzt) {
        return Err(AppError::Conflict(
            "Der Zugang ist widerrufen oder abgelaufen.".into(),
        ));
    }
    if let Some(grund) = gesperrt_grund(&mut *conn, org_id).await? {
        return Err(AppError::Conflict(grund));
    }
    Ok(z)
}

/// PATCH /api/admin/intake-credentials/{id} — Profil und Freigabe eines Zugangs für
/// Alarmmeldungen (LLH-1192, Design-Doc D2 und D5). Nur der System-Admin. Admin-Spur
/// `einwurf_zugang_profil_geaendert`, `einwurf_zugang_freigabe_vermerkt` bzw.
/// `einwurf_zugang_freigabe_entfernt`, je nur mit Wirkung.
pub async fn aendern(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<String>,
    JsonBody(body): JsonBody<EinwurfZugangAenderung>,
) -> Result<Json<EinwurfZugangAnzeige>, AppError> {
    let jetzt = crate::zeit::jetzt();
    let profil = body.profil.as_deref().map(check_profil).transpose()?;
    let freigabe = match &body.freigabe {
        None => None,
        Some(None) => Some(None),
        Some(Some(f)) => Some(Some(check_freigabe(f, &jetzt)?)),
    };
    let (org_id, von) = (admin.org_id, admin.id);
    let (vorher, z) = crate::write_retry!(&state.pool, |conn| {
        let vorher = alarmzugang_tx(&mut *conn, org_id, &id, &jetzt).await?;
        if let Some(p) = profil {
            einwurf::profil_setzen(&mut *conn, org_id, &id, p).await?;
        }
        if let Some(f) = &freigabe {
            let paar = f.as_ref().map(|(s, a)| (s.as_str(), a.as_str()));
            einwurf::freigabe_setzen(&mut *conn, org_id, &id, paar, von, &jetzt).await?;
        }
        let z = einwurf::load_in_org(&mut *conn, org_id, &id)
            .await?
            .ok_or(AppError::NotFound)?;
        Ok((vorher, z))
    })?;
    let mut aktionen = Vec::new();
    if vorher.profil != z.profil {
        aktionen.push(AdminAktion::EinwurfZugangProfilGeaendert);
    }
    let freigabe_kern = |f: &Option<Freigabe>| f.as_ref().map(|f| (f.stelle.clone(), f.am.clone()));
    if freigabe_kern(&vorher.freigabe) != freigabe_kern(&z.freigabe) {
        aktionen.push(if z.freigabe.is_some() {
            AdminAktion::EinwurfZugangFreigabeVermerkt
        } else {
            AdminAktion::EinwurfZugangFreigabeEntfernt
        });
    }
    for aktion in aktionen {
        admin_audit::schreibe(
            &state.pool,
            AdminEintrag {
                aktion,
                akteur: &admin,
                ziel: Ziel::EinwurfZugang(&z.name),
                angaben: angaben(&z),
                peer_ip,
            },
        )
        .await;
    }
    let letzte = {
        let mut conn = state.pool.acquire().await?;
        repo::letzte_deutungen(&mut conn, org_id).await?
    };
    Ok(Json(
        EinwurfZugangAnzeige::aus(&z, &jetzt).mit_letzter(letzte.get(&z.id)),
    ))
}

/// POST /api/admin/intake-credentials/{id}/test-alarm — legt einen Probealarm als
/// Einsatzvorschlag an (LLH-1192, Design-Doc D9), auch ohne vermerkte Freigabe. Er löst keinen
/// Hinweis aus. Am gekoppelten ELW 409 (LLH-1679). Admin-Spur `einwurf_zugang_probealarm`.
pub async fn probealarm(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<String>,
) -> Result<(StatusCode, Json<Einsatzvorschlag>), AppError> {
    let jetzt = crate::zeit::jetzt();
    let org_id = admin.org_id;
    let (z, v) = crate::write_retry!(&state.pool, |conn| {
        let z = alarmzugang_tx(&mut *conn, org_id, &id, &jetzt).await?;
        // Am gekoppelten ELW nimmt der Hub die Alarme an (LLH-1679, ADR-0202): kein Vorschlag hier.
        if let Some(grund) = gesperrt_grund(&mut *conn, org_id).await? {
            return Err(AppError::Conflict(grund));
        }
        let quelle = Quelle {
            art: QuelleArt::Probe,
            org_id,
            zugang_id: &z.id,
            name: &z.name,
            profil: z.profil,
        };
        let vorschlag_id = repo::probealarm_tx(&mut *conn, &quelle, &jetzt).await?;
        let v = repo::laden(&mut *conn, org_id, vorschlag_id, &jetzt)
            .await?
            .ok_or_else(|| AppError::Internal("Probealarm verschwunden".into()))?;
        Ok((z, v))
    })?;
    state.live.publiziere_einsatzvorschlaege(org_id);
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::EinwurfZugangProbealarm,
            akteur: &admin,
            ziel: Ziel::EinwurfZugang(&z.name),
            angaben: angaben(&z),
            peer_ip,
        },
    )
    .await;
    Ok((StatusCode::CREATED, Json(v)))
}
