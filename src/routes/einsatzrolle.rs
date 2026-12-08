//! Einsatzrollen der Organisation (LLH-2282, Entwurf
//! `docs/superpowers/specs/2026-12-07-ryz4tkb6-rechtematrix-einsatzrollen-design.md`, §3 und §6).
//!
//! - `GET /api/incident-roles`: mitgelieferte und eigene Rollen, jede angemeldete Person der Org
//!   (die Einsatzleitung weist aus dieser Liste zu).
//! - `GET /api/incident-roles/catalog`: der Rechtekatalog als Baum mit seinem Stand.
//! - `POST /api/incident-roles`, `PUT …/{rolle_id}`, `DELETE …/{rolle_id}`: nur System-Admin, mit
//!   Eintrag in der Admin-Spur. Ändern führt die Mitgliedschaften laufender Einsätze in derselben
//!   Transaktion nach und schreibt dort je einen ETB-Systemeintrag; Löschen ist gesperrt, solange
//!   die Rolle in einem laufenden Einsatz vergeben ist (409 `rolle_vergeben` mit den Einsätzen).
//! - `POST …/{rolle_id}/acknowledge`: nur System-Admin (LLH-2528). Bestätigt die neuen Rechte
//!   des Katalogs: hebt den Katalogstand der Rolle, ohne Rechte zu ändern.
//!
//! `org_id` stammt stets aus dem angemeldeten Konto, nie aus dem Body (Org-Isolation).

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::app::AppState;
use crate::auth::admin_audit::{self, AdminAktion, AdminEintrag, Ziel};
use crate::auth::session::{AdminUser, CurrentUser};
use crate::auth::Benutzer;
use crate::einsatz::recht::{katalog, mitgeliefert, neu_seit, EinsatzRecht, KATALOG_STAND};
use crate::einsatz::EinsatzRolle;
use crate::einsatzrolle::{
    self, pruefe_rechte, repo, zusammenfassung, Einsatzrolle, EinsatzrolleEingabe,
};
use crate::error::AppError;
use crate::extract::{JsonBody, PeerIp, PfadParam};
use crate::routes::support::{optional_max, pflicht_max};

/// Eine Einsatzrolle, wie Verwaltung und Reiter „Zugriff“ sie zeigen: mitgeliefert (`builtin`)
/// oder eigene der Org (`id`).
#[derive(Debug, Serialize, ToSchema)]
pub struct IncidentRole {
    /// Kennung einer eigenen Rolle; fehlt bei einer mitgelieferten.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<i64>,
    /// Schlüssel einer mitgelieferten Rolle (Wert von `einsatz_rolle`); fehlt bei einer eigenen.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub builtin: Option<EinsatzRolle>,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Wire-Schlüssel der Rechte, in der Ordnung des Katalogs.
    pub permissions: Vec<String>,
    /// Der Katalog ist neuer als der Stand, auf dem die Rolle zuletzt gespeichert wurde: sie
    /// kennt seine neuen Rechte nicht (fail-closed, Entwurf §3). Bei mitgelieferten nie.
    pub catalog_outdated: bool,
    /// Rechte des Katalogs, die nach dem Stand der Rolle dazukamen, in Katalogfolge (LLH-2528).
    /// Die Seite markiert sie, bis die Rolle gespeichert oder bestätigt ist. Gesetzt sind sie
    /// nicht von selbst (fail-closed). Bei mitgelieferten leer.
    pub new_permissions: Vec<String>,
    /// Was die Rolle darf, in einer Zeile.
    pub summary: String,
}

/// Der Rechtekatalog (Entwurf §1) mit seinem Stand (`katalog_stand` der Rollen).
#[derive(Debug, Serialize, ToSchema)]
pub struct PermissionCatalog {
    pub version: i64,
    pub groups: Vec<PermissionGroup>,
}

/// Eine Gruppe des Katalogs: `module`, `incident_admin`, `closing_privacy`, `leadership`.
#[derive(Debug, Serialize, ToSchema)]
pub struct PermissionGroup {
    pub key: String,
    pub permissions: Vec<CatalogPermission>,
}

/// Ein Recht im Katalog. Beschriftungen führt die Oberfläche.
#[derive(Debug, Serialize, ToSchema)]
pub struct CatalogPermission {
    pub key: String,
    /// Modulschlüssel bei Modulrechten.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub module: Option<String>,
    /// `record` oder `write` bei Modulrechten.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub level: Option<String>,
    /// Katalogstand, seit dem es das Recht gibt (LLH-2528, `recht::NEUE_RECHTE`).
    pub since: i64,
}

/// Body von Anlegen und Ändern. Ändern ersetzt alle drei Felder.
#[derive(Debug, Deserialize)]
pub struct IncidentRoleInput {
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub permissions: Vec<String>,
}

/// Name der mitgelieferten Rolle (Begriffe aus `frontend/src/einsatz/rollenVokabular.ts`).
fn name_mitgeliefert(rolle: EinsatzRolle) -> &'static str {
    match rolle {
        EinsatzRolle::Einsatzleitung => "Einsatzverwaltung",
        EinsatzRolle::Fuehrungspersonal => "Führungspersonal",
        EinsatzRolle::Mitarbeit => "Mitarbeit",
        EinsatzRolle::Beobachter => "Beobachter",
    }
}

fn anzeige_mitgeliefert(rolle: EinsatzRolle) -> IncidentRole {
    let rechte = mitgeliefert(rolle);
    IncidentRole {
        id: None,
        builtin: Some(rolle),
        name: name_mitgeliefert(rolle).to_string(),
        description: None,
        permissions: rechte.keys(),
        catalog_outdated: false,
        new_permissions: Vec::new(),
        summary: zusammenfassung(&rechte),
    }
}

fn anzeige(rolle: Einsatzrolle) -> IncidentRole {
    IncidentRole {
        id: Some(rolle.id),
        builtin: None,
        summary: zusammenfassung(&rolle.rechte),
        permissions: rolle.rechte.keys(),
        catalog_outdated: rolle.katalog_stand < KATALOG_STAND,
        new_permissions: neu_seit(rolle.katalog_stand),
        name: rolle.name,
        description: rolle.beschreibung,
    }
}

/// Prüft den Body: Freitext zuerst (400), dann der Name gegen die mitgelieferten Rollen (409),
/// dann die Rechte (400 unbekannt, 422 Zusammenhang, `einsatzrolle::pruefe_rechte`).
fn eingabe(body: IncidentRoleInput) -> Result<EinsatzrolleEingabe, AppError> {
    let name = pflicht_max(&body.name, "Name", einsatzrolle::NAME_MAX)?;
    // Eine eigene Rolle heißt nie wie eine mitgelieferte (LLH-2282): Auswahl und ETB nennten
    // sonst zwei Rollen gleich. Groß/Klein zählt nicht, der Wire-Schlüssel auch nicht.
    let klein = name.to_lowercase();
    if let Some(rolle) = EinsatzRolle::ALLE
        .iter()
        .find(|r| name_mitgeliefert(**r).to_lowercase() == klein || r.as_str() == klein)
    {
        return Err(AppError::Conflict(format!(
            "„{}“ ist eine mitgelieferte Rolle; bitte einen anderen Namen wählen",
            name_mitgeliefert(*rolle)
        )));
    }
    let beschreibung = optional_max(
        body.description,
        "Beschreibung",
        einsatzrolle::BESCHREIBUNG_MAX,
    )?;
    let rechte = pruefe_rechte(&body.permissions)?;
    Ok(EinsatzrolleEingabe {
        name,
        beschreibung,
        rechte,
    })
}

/// Ein Eintrag der Admin-Spur nach dem Commit (`src/AGENTS.md`, „Admin-Spur“).
async fn spur(
    state: &AppState,
    admin: &Benutzer,
    aktion: AdminAktion,
    name: &str,
    peer_ip: Option<std::net::IpAddr>,
) {
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion,
            akteur: admin,
            ziel: Ziel::Einsatzrolle(name),
            angaben: None,
            peer_ip,
        },
    )
    .await;
}

/// GET /api/incident-roles — mitgelieferte Rollen (Rang, Einsatzleitung zuerst), dann die eigenen
/// der Org nach Name.
pub async fn liste(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<Vec<IncidentRole>>, AppError> {
    let mut rollen: Vec<IncidentRole> = EinsatzRolle::ALLE
        .iter()
        .copied()
        .map(anzeige_mitgeliefert)
        .collect();
    rollen.extend(
        repo::list(&state.pool, benutzer.org_id)
            .await?
            .into_iter()
            .map(anzeige),
    );
    Ok(Json(rollen))
}

/// GET /api/incident-roles/catalog
pub async fn katalog_lesen(CurrentUser(_): CurrentUser) -> Json<PermissionCatalog> {
    let groups = katalog()
        .into_iter()
        .map(|g| PermissionGroup {
            key: g.key.to_string(),
            permissions: g
                .rechte
                .into_iter()
                .map(|r| CatalogPermission {
                    key: r.key,
                    module: r.modul.map(str::to_string),
                    level: r.stufe.map(str::to_string),
                    since: r.seit,
                })
                .collect(),
        })
        .collect();
    Json(PermissionCatalog {
        version: KATALOG_STAND,
        groups,
    })
}

/// POST /api/incident-roles — 201 mit der Rolle; 409 bei doppeltem Namen.
pub async fn anlegen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    JsonBody(body): JsonBody<IncidentRoleInput>,
) -> Result<(StatusCode, Json<IncidentRole>), AppError> {
    let neu = eingabe(body)?;
    let mut conn = state.pool.acquire().await?;
    let id = repo::create(&mut conn, admin.org_id, &neu, admin.id).await?;
    drop(conn);
    let rolle = repo::load(&state.pool, admin.org_id, id)
        .await?
        .ok_or(AppError::NotFound)?;
    spur(
        &state,
        &admin,
        AdminAktion::EinsatzrolleAngelegt,
        &rolle.name,
        peer_ip,
    )
    .await;
    Ok((StatusCode::CREATED, Json(anzeige(rolle))))
}

/// PUT /api/incident-roles/{rolle_id} — ersetzt Name, Beschreibung und Rechte und führt die Rolle
/// in allen laufenden Einsätzen nach (Entwurf §3). Nähme die Änderung einem Einsatz die letzte
/// Person mit „Zugriff verwalten“, ist das 409 mit allen solchen Einsätzen, und nichts ändert sich
/// (Entwurf §6).
pub async fn aendern(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(rolle_id): PfadParam<i64>,
    JsonBody(body): JsonBody<IncidentRoleInput>,
) -> Result<Json<IncidentRole>, AppError> {
    let neu = eingabe(body)?;
    let org_id = admin.org_id;
    let (rolle, traeger, etb) = crate::write_retry!(&state.pool, |conn| {
        let alt = repo::load(&mut *conn, org_id, rolle_id)
            .await?
            .ok_or(AppError::NotFound)?;
        repo::update(&mut *conn, org_id, rolle_id, &neu, admin.id).await?;
        let rolle = repo::load(&mut *conn, org_id, rolle_id)
            .await?
            .ok_or(AppError::NotFound)?;
        let traeger = crate::einsatz::repo::rolle_nachfuehren_tx(&mut *conn, &rolle).await?;
        let einsaetze: Vec<i64> = traeger.iter().map(|(e, _)| *e).collect();
        // Nur ein Verlust des Rechts kann die Invariante brechen; vorher verwalteten in diesen
        // Einsätzen die Personen mit dieser Rolle (Abzug = Rolle, nachgeführt bei jeder Änderung).
        if alt.rechte.hat_einsatzrecht(EinsatzRecht::Members)
            && !rolle.rechte.hat_einsatzrecht(EinsatzRecht::Members)
        {
            crate::einsatz::repo::fordere_zugriff_verwalten_bleibt_tx(&mut *conn, &einsaetze)
                .await?;
        }
        // Eine reine Änderung der Beschreibung lässt das ETB in Ruhe.
        let mut etb = Vec::new();
        if alt.rechte != rolle.rechte || alt.name != rolle.name {
            let text = if alt.name == rolle.name {
                format!("Rolle {} geändert", rolle.name)
            } else {
                format!("Rolle {} geändert, heißt jetzt {}", alt.name, rolle.name)
            };
            for &einsatz_id in &einsaetze {
                let startwert =
                    crate::einsatz::einstellungen::etb_startwert(&mut *conn, einsatz_id).await?;
                let etb_id =
                    crate::etb::system_audit_tx(&mut *conn, einsatz_id, admin.id, startwert, &text)
                        .await?;
                etb.push((einsatz_id, etb_id));
            }
        }
        Ok((rolle, traeger, etb))
    })?;
    // Nach dem Commit: ETB-Einträge verteilen (`src/AGENTS.md`, „ETB live verteilen“), der Kopf
    // der betroffenen Personen bekommt seine neuen Rechte, die Mitgliederliste ihren Namen.
    for (einsatz_id, etb_id) in etb {
        state.live.publiziere(einsatz_id, etb_id);
    }
    for (einsatz_id, konten) in &traeger {
        crate::routes::einsatz::mitglieder_geaendert_fuer(&state, *einsatz_id, konten).await;
    }
    spur(
        &state,
        &admin,
        AdminAktion::EinsatzrolleGeaendert,
        &rolle.name,
        peer_ip,
    )
    .await;
    Ok(Json(anzeige(rolle)))
}

/// POST /api/incident-roles/{rolle_id}/acknowledge — bestätigt die neuen Rechte des Katalogs
/// (LLH-2528): hebt den Katalogstand der Rolle, Name, Beschreibung und Rechte bleiben. Kein
/// ETB-Eintrag und keine Nachführung (die Mitgliedschaften tragen dieselben Rechte), aber ein
/// Eintrag in der Admin-Spur. 200 mit der Rolle; 404 bei fremder oder unbekannter.
pub async fn bestaetigen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(rolle_id): PfadParam<i64>,
) -> Result<Json<IncidentRole>, AppError> {
    let org_id = admin.org_id;
    let rolle = crate::write_retry!(&state.pool, |conn| {
        repo::acknowledge(&mut *conn, org_id, rolle_id).await?;
        repo::load(&mut *conn, org_id, rolle_id)
            .await?
            .ok_or(AppError::NotFound)
    })?;
    spur(
        &state,
        &admin,
        AdminAktion::EinsatzrolleBestaetigt,
        &rolle.name,
        peer_ip,
    )
    .await;
    Ok(Json(anzeige(rolle)))
}

/// DELETE /api/incident-roles/{rolle_id} — 204; 409 `rolle_vergeben` mit den Einsätzen, solange die Rolle in einem
/// laufenden vergeben ist. Abgeschlossene Einsätze behalten ihren Abzug.
pub async fn loeschen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(rolle_id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    let org_id = admin.org_id;
    let name = crate::write_retry!(&state.pool, |conn| {
        let rolle = repo::load(&mut *conn, org_id, rolle_id)
            .await?
            .ok_or(AppError::NotFound)?;
        repo::delete(&mut *conn, org_id, rolle_id).await?;
        Ok(rolle.name)
    })?;
    spur(
        &state,
        &admin,
        AdminAktion::EinsatzrolleGeloescht,
        &name,
        peer_ip,
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}
