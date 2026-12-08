use crate::app::AppState;
use crate::auth::session::{AdminUser, CurrentUser};
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::{Fernmeldewesen, ModulMarker};
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::katalog::Betriebsart;
use crate::live::LiveEvent;
use crate::routes::support::{
    deserialize_optional_field, hoechstens, optional_max, parse_enum, pflicht, trimme_tri,
};
use crate::sprechgruppe::repo as sg_repo;
use crate::sprechgruppe::{
    Sprechgruppe, SprechgruppeAnzeige, SprechgruppeAuchLokal, BEDINGUNG_MAX,
};
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::Json;
use serde::Deserialize;

// ---------------------------------------------------------------------------
// Request-Bodies
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct KatalogBody {
    pub bezeichnung: String,
    pub betriebsart: String,
    pub hinweis: Option<String>,
    pub netz: Option<String>,
    pub sicherheit: Option<String>,
    #[serde(default)]
    pub sortier: i64,
}

#[derive(Debug, Deserialize)]
pub struct EinsatzLokalBody {
    pub bezeichnung: String,
    pub betriebsart: String,
    pub hinweis: Option<String>,
    pub netz: Option<String>,
    pub sicherheit: Option<String>,
}

// ---------------------------------------------------------------------------
// Normalisierte / validierte Repräsentation (Katalog)
// ---------------------------------------------------------------------------

#[derive(Debug)]
struct NormalisierterKatalog {
    bezeichnung: String,
    betriebsart: String,
    hinweis: Option<String>,
    netz: Option<String>,
    sicherheit: Option<String>,
    sortier: i64,
}

impl NormalisierterKatalog {
    fn daten(&self) -> sg_repo::KatalogDaten<'_> {
        sg_repo::KatalogDaten {
            bezeichnung: &self.bezeichnung,
            betriebsart: &self.betriebsart,
            hinweis: self.hinweis.as_deref(),
            netz: self.netz.as_deref(),
            sicherheit: self.sicherheit.as_deref(),
            sortier: self.sortier,
        }
    }
}

/// Trimmt `bezeichnung` (leer → `Validation`), prüft `betriebsart` via
/// `Betriebsart::parse` (ungültig → `Validation`), trimmt `hinweis`
/// (leer → `None`), `netz` und `sicherheit` dazu mit Grenze [`BEDINGUNG_MAX`] (400).
fn normalisiere_katalog(body: KatalogBody) -> Result<NormalisierterKatalog, AppError> {
    let bezeichnung = pflicht(&body.bezeichnung, "Bezeichnung")?;
    parse_enum(
        Betriebsart::parse,
        &body.betriebsart,
        format!(
            "Ungültige Betriebsart «{}» — erlaubt: TMO, DMO",
            body.betriebsart
        ),
    )?;
    let hinweis = body
        .hinweis
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    Ok(NormalisierterKatalog {
        bezeichnung,
        betriebsart: body.betriebsart,
        hinweis,
        netz: optional_max(body.netz, "Netz", BEDINGUNG_MAX)?,
        sicherheit: optional_max(body.sicherheit, "Sicherheit", BEDINGUNG_MAX)?,
        sortier: body.sortier,
    })
}

/// PATCH-Body des **Katalogs** (LFH-306, Tri-State): jedes Feld ist optional —
/// absent = unverändert. Bewusst getrennt von [`KatalogBody`]: der POST muss
/// `bezeichnung`/`betriebsart` weiterhin strukturell erzwingen.
///
/// **Kein `#[serde(default)]` an `sortier`** — und genau das ist hier der teure Fehler
/// gewesen: `SprechgruppeFormModal` sendet `{bezeichnung, betriebsart, hinweis}` OHNE
/// `sortier`, der alte Body trug `#[serde(default)] sortier: i64`, also setzte jede
/// Hinweis-Änderung die Sortierung still auf 0 und verschob den Eintrag in der
/// Katalogliste. Belegt von `patch_ohne_sortier_behaelt_sortier`
/// (`tests/sprechgruppe_katalog.rs`).
#[derive(Debug, Deserialize)]
pub struct PatchKatalog {
    pub bezeichnung: Option<String>,
    pub betriebsart: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub hinweis: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub netz: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub sicherheit: Option<Option<String>>,
    pub sortier: Option<i64>,
}

#[derive(Debug)]
struct PatchNormalisiert {
    bezeichnung: Option<String>,
    betriebsart: Option<String>,
    hinweis: Option<Option<String>>,
    netz: Option<Option<String>>,
    sicherheit: Option<Option<String>>,
    sortier: Option<i64>,
}

impl PatchNormalisiert {
    fn patch(&self) -> sg_repo::KatalogPatch<'_> {
        sg_repo::KatalogPatch {
            bezeichnung: self.bezeichnung.as_deref(),
            betriebsart: self.betriebsart.as_deref(),
            hinweis: self.hinweis.as_ref().map(|v| v.as_deref()),
            netz: self.netz.as_ref().map(|v| v.as_deref()),
            sicherheit: self.sicherheit.as_ref().map(|v| v.as_deref()),
            sortier: self.sortier,
        }
    }
}

/// Prüft nur die **gesendeten** Felder: leere `bezeichnung` → 400, unbekannte
/// `betriebsart` → 400 (LFH-305-Konvention). Die Prüfungen dürfen nicht auf den
/// Absent-Zweig durchschlagen, sonst wäre jeder Teil-Patch abgelehnt.
fn normalisiere_patch_katalog(body: PatchKatalog) -> Result<PatchNormalisiert, AppError> {
    let bezeichnung = match body.bezeichnung {
        Some(b) => {
            let b = pflicht(&b, "Bezeichnung")?;
            Some(b)
        }
        None => None,
    };
    if let Some(ba) = &body.betriebsart {
        parse_enum(
            Betriebsart::parse,
            ba,
            format!("Ungültige Betriebsart «{ba}» — erlaubt: TMO, DMO"),
        )?;
    }
    Ok(PatchNormalisiert {
        bezeichnung,
        betriebsart: body.betriebsart,
        hinweis: trimme_tri(body.hinweis),
        netz: bedingung_tri(body.netz, "Netz")?,
        sicherheit: bedingung_tri(body.sicherheit, "Sicherheit")?,
        sortier: body.sortier,
    })
}

/// Tri-State-Feld `netz`/`sicherheit`: getrimmt, leer ist der Leerwunsch, sonst höchstens
/// [`BEDINGUNG_MAX`] Zeichen (400).
fn bedingung_tri(
    wert: Option<Option<String>>,
    feld: &str,
) -> Result<Option<Option<String>>, AppError> {
    let wert = trimme_tri(wert);
    if let Some(Some(w)) = &wert {
        hoechstens(w, feld, BEDINGUNG_MAX)?;
    }
    Ok(wert)
}

/// Body von `PATCH /api/incidents/{id}/talk-groups/{sg}` (LLH-2413): Tri-State wie
/// [`PatchKatalog`], ohne `sortier`.
#[derive(Debug, Deserialize)]
pub struct PatchEinsatzLokal {
    pub bezeichnung: Option<String>,
    pub betriebsart: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub hinweis: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub netz: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub sicherheit: Option<Option<String>>,
}

/// Dieselbe Prüfung wie `normalisiere_patch_katalog`; `sortier` gibt es hier nicht.
fn normalisiere_patch_lokal(body: PatchEinsatzLokal) -> Result<PatchNormalisiert, AppError> {
    normalisiere_patch_katalog(PatchKatalog {
        bezeichnung: body.bezeichnung,
        betriebsart: body.betriebsart,
        hinweis: body.hinweis,
        netz: body.netz,
        sicherheit: body.sicherheit,
        sortier: None,
    })
}

// ---------------------------------------------------------------------------
// Normalisierung einsatz-lokal
// ---------------------------------------------------------------------------

struct NormalisierterLokal {
    bezeichnung: String,
    betriebsart: String,
    hinweis: Option<String>,
    netz: Option<String>,
    sicherheit: Option<String>,
}

fn normalisiere_lokal(body: EinsatzLokalBody) -> Result<NormalisierterLokal, AppError> {
    let bezeichnung = pflicht(&body.bezeichnung, "Bezeichnung")?;
    parse_enum(
        Betriebsart::parse,
        &body.betriebsart,
        format!(
            "Ungültige Betriebsart «{}» — erlaubt: TMO, DMO",
            body.betriebsart
        ),
    )?;
    let hinweis = body
        .hinweis
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    Ok(NormalisierterLokal {
        bezeichnung,
        betriebsart: body.betriebsart,
        hinweis,
        netz: optional_max(body.netz, "Netz", BEDINGUNG_MAX)?,
        sicherheit: optional_max(body.sicherheit, "Sicherheit", BEDINGUNG_MAX)?,
    })
}

// ---------------------------------------------------------------------------
// Query-Struct für Katalog-Liste
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ListeQuery {
    pub nur_aktive: Option<bool>,
}

// ---------------------------------------------------------------------------
// Handler: Katalog
// ---------------------------------------------------------------------------

/// GET /api/talk-groups — aktive Katalog-Einträge der eigenen Org.
/// Query-Param `nur_aktive` (default: true). Alle eingeloggten Nutzer.
pub async fn liste_katalog(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    Query(q): Query<ListeQuery>,
) -> Result<Json<Vec<SprechgruppeAnzeige>>, AppError> {
    let nur_aktive = q.nur_aktive.unwrap_or(true);
    let sgs = sg_repo::liste_katalog(&state.pool, benutzer.org_id, nur_aktive).await?;
    Ok(Json(sgs.iter().map(Sprechgruppe::anzeige).collect()))
}

/// GET /api/talk-groups/also-local — Admin. Katalog-Sprechgruppen, deren Name ein Einsatz
/// zugleich als Einsatz-Sprechgruppe trägt (LLH-1645, Altbestand).
pub async fn liste_auch_lokal(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
) -> Result<Json<Vec<SprechgruppeAuchLokal>>, AppError> {
    Ok(Json(
        sg_repo::liste_auch_lokal(&state.pool, benutzer.org_id).await?,
    ))
}

/// POST /api/talk-groups — Admin. Dublette → Conflict; Name einer Einsatz-Sprechgruppe in einem
/// Einsatz → Conflict (LLH-1645).
pub async fn anlegen(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    JsonBody(body): JsonBody<KatalogBody>,
) -> Result<(StatusCode, Json<SprechgruppeAnzeige>), AppError> {
    let n = normalisiere_katalog(body)?;
    let sg = sg_repo::anlegen_katalog(&state.pool, benutzer.org_id, n.daten()).await?;
    Ok((StatusCode::CREATED, Json(sg.anzeige())))
}

/// PATCH /api/talk-groups/{id} — Admin, echter Teil-Patch (LFH-306):
/// Feld absent = unverändert, `null`/`""` bei `hinweis` = leeren. Konflikte wie beim Anlegen.
pub async fn aktualisieren(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    PfadParam(id): PfadParam<i64>,
    JsonBody(body): JsonBody<PatchKatalog>,
) -> Result<Json<SprechgruppeAnzeige>, AppError> {
    let n = normalisiere_patch_katalog(body)?;
    let sg = sg_repo::patche_katalog(&state.pool, benutzer.org_id, id, n.patch()).await?;
    Ok(Json(sg.anzeige()))
}

/// POST /api/talk-groups/{id}/deactivate — Admin (Soft-Delete).
pub async fn deaktivieren(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    sg_repo::deaktiviere(&state.pool, benutzer.org_id, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// Handler: Einsatz-scoped
// ---------------------------------------------------------------------------

/// GET /api/incidents/{einsatz_id}/talk-groups — aktiver Katalog + einsatz-lokal.
/// Lesezugriff erforderlich; kein Modul-Key (Sprechgruppen sind modulübergreifend).
pub async fn liste_fuer_einsatz(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<Vec<SprechgruppeAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // org_id kommt vom Einsatz, nicht vom Aufrufer (Cross-Org-Zugriff möglich).
    let sgs = sg_repo::liste_fuer_einsatz(&state.pool, ctx.einsatz.org_id, einsatz_id).await?;
    Ok(Json(sgs.iter().map(Sprechgruppe::anzeige).collect()))
}

/// POST /api/incidents/{einsatz_id}/talk-groups — einsatz-lokale Sprechgruppe anlegen.
/// Schreibrecht im Fernmeldewesen + aktiver Einsatz. Name einer Katalog-Sprechgruppe → Conflict
/// (LLH-1645).
pub async fn anlegen_einsatz_lokal(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff,
    JsonBody(body): JsonBody<EinsatzLokalBody>,
) -> Result<(StatusCode, Json<SprechgruppeAnzeige>), AppError> {
    // Die Routen bleiben modul-los (`PFAD_KEY`), das Schreiben gehört dem Fernmeldewesen
    // (LLH-2282): eine eigene Rolle ohne dieses Recht ändert keine Sprechgruppe.
    ctx.fordere_modul_schreiben(Fernmeldewesen::KEY)?;
    let einsatz_id = ctx.einsatz.id;
    let n = normalisiere_lokal(body)?;
    // org_id kommt vom Einsatz, nicht vom Aufrufer (Cross-Org-Zugriff möglich).
    let (sg, neu) = sg_repo::anlegen_einsatz_lokal(
        &state.pool,
        ctx.einsatz.org_id,
        einsatz_id,
        &n.bezeichnung,
        &n.betriebsart,
        sg_repo::Zusatz {
            hinweis: n.hinweis.as_deref(),
            netz: n.netz.as_deref(),
            sicherheit: n.sicherheit.as_deref(),
        },
    )
    .await?;
    // Nur das wirksame Anlegen meldet (LLH-2413); der idempotente Treffer ändert nichts.
    if neu {
        state
            .live
            .publiziere_einsatz(einsatz_id, LiveEvent::Sprechgruppe);
    }
    Ok((StatusCode::CREATED, Json(sg.anzeige())))
}

/// PATCH /api/incidents/{id}/talk-groups/{sg} — einsatz-lokale Sprechgruppe ändern (LLH-2413).
/// Schreibrecht + aktiver Einsatz; Katalogzeile oder Sprechgruppe eines anderen Einsatzes → 404,
/// Name im Einsatz oder Katalog vorhanden → 409. Live nur bei wirksamer Änderung; kein ETB.
pub async fn aendern_einsatz_lokal(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff,
    PfadParam((_, sg_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PatchEinsatzLokal>,
) -> Result<Json<SprechgruppeAnzeige>, AppError> {
    // Die Routen bleiben modul-los (`PFAD_KEY`), das Schreiben gehört dem Fernmeldewesen
    // (LLH-2282): eine eigene Rolle ohne dieses Recht ändert keine Sprechgruppe.
    ctx.fordere_modul_schreiben(Fernmeldewesen::KEY)?;
    let einsatz_id = ctx.einsatz.id;
    let n = normalisiere_patch_lokal(body)?;
    let (sg, geaendert) = sg_repo::aendere_einsatz_lokal(
        &state.pool,
        ctx.einsatz.org_id,
        einsatz_id,
        sg_id,
        sg_repo::LokalPatch {
            bezeichnung: n.bezeichnung.as_deref(),
            betriebsart: n.betriebsart.as_deref(),
            hinweis: n.hinweis.as_ref().map(|v| v.as_deref()),
            netz: n.netz.as_ref().map(|v| v.as_deref()),
            sicherheit: n.sicherheit.as_ref().map(|v| v.as_deref()),
        },
    )
    .await?;
    if geaendert {
        state
            .live
            .publiziere_einsatz(einsatz_id, LiveEvent::Sprechgruppe);
    }
    Ok(Json(sg.anzeige()))
}

/// DELETE /api/incidents/{id}/talk-groups/{sg} — einsatz-lokale Sprechgruppe entfernen
/// (LLH-2413). Noch Teilnehmer → 409 (die Stellen löst der Aufrufer vorher); Katalogzeile,
/// fremder Einsatz oder schon weg → 404. Live bei wirksamem Entfernen; kein ETB.
pub async fn entfernen_einsatz_lokal(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff,
    PfadParam((_, sg_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    // Die Routen bleiben modul-los (`PFAD_KEY`), das Schreiben gehört dem Fernmeldewesen
    // (LLH-2282): eine eigene Rolle ohne dieses Recht ändert keine Sprechgruppe.
    ctx.fordere_modul_schreiben(Fernmeldewesen::KEY)?;
    let einsatz_id = ctx.einsatz.id;
    sg_repo::entferne_einsatz_lokal(&state.pool, ctx.einsatz.org_id, einsatz_id, sg_id).await?;
    state
        .live
        .publiziere_einsatz(einsatz_id, LiveEvent::Sprechgruppe);
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalisiere_leere_bezeichnung_ist_validation() {
        let b = KatalogBody {
            bezeichnung: "  ".into(),
            betriebsart: "TMO".into(),
            hinweis: None,
            netz: None,
            sicherheit: None,
            sortier: 0,
        };
        assert!(matches!(
            normalisiere_katalog(b).unwrap_err(),
            AppError::Validation(_)
        ));
    }

    #[test]
    fn normalisiere_ungueltige_betriebsart_ist_validation() {
        let b = KatalogBody {
            bezeichnung: "412".into(),
            betriebsart: "XX".into(),
            hinweis: None,
            netz: None,
            sicherheit: None,
            sortier: 0,
        };
        assert!(matches!(
            normalisiere_katalog(b).unwrap_err(),
            AppError::Validation(_)
        ));
    }

    #[test]
    fn normalisiere_ok_trimmt() {
        let b = KatalogBody {
            bezeichnung: " 412 ".into(),
            betriebsart: "TMO".into(),
            hinweis: Some("  ".into()),
            netz: Some(" Gateway ".into()),
            sicherheit: Some("".into()),
            sortier: 0,
        };
        let n = normalisiere_katalog(b).unwrap();
        assert_eq!(n.bezeichnung, "412");
        assert_eq!(n.hinweis, None);
        assert_eq!(n.netz.as_deref(), Some("Gateway"));
        assert_eq!(n.sicherheit, None);
    }
}
