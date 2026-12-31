use super::einsatz_person::sse_person;
use crate::app::AppState;
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::{Personen, Unfallhilfsstellen};
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::geraet::{stelle, Bindungsart};
use crate::live::LiveEvent;
use crate::material::disposition_repo as material_repo;
use crate::material::EinsatzMaterialAnzeige;
use crate::person::{registrier_anzeige, repo as person_repo};
use crate::personal::quali_soll::{self, QualiSollEingabe};
use crate::routes::support::{
    deserialize_optional_field, parse_enum, parse_enum_opt, pflicht, pflicht_tri,
    pruefe_koordinate, trimme,
};
use crate::uhs::belegung_repo;
use crate::uhs::platz_repo::{self, NeuerPlatz, PatchPlatz};
use crate::uhs::repo::{self as uhs_repo, NeueDaten, PatchDaten};
use crate::uhs::{
    darf_uebergehen, BelegungAnzeige, BelegungRuecknahme, BelegungsArt, PlatzAnzeige, PlatzTyp,
    UhsAnzeige, UhsStatus, UhsTyp, Verfuegbarkeit,
};
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Detail-Antwort: UHS-Stamm + Plätze + aktuelle Belegungen + zugeordnetes Material.
#[derive(Debug, Serialize, ToSchema)]
pub struct UhsDetail {
    #[serde(flatten)]
    pub uhs: UhsAnzeige,
    pub plaetze: Vec<PlatzAnzeige>,
    pub belegungen: Vec<BelegungAnzeige>,
    /// Material am Ort: auch ohne Freigabe `material` (LLH-1182, wie an Einheit, Fahrzeug und
    /// Bereitstellungsraum; Entscheidung LLH-2198); leer für das UHS-Tablet (Scope-Matrix).
    pub material: Vec<EinsatzMaterialAnzeige>,
    /// Kräfte an der UHS (LFH-1045); leer für das UHS-Tablet (Scope-Matrix).
    pub kraefte: Vec<crate::uhs::kraefte::UhsKraft>,
    /// Plan als Hintergrund des Platz-Layouts (LFH-999); fehlt ohne Plan.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan: Option<crate::uhs::plan::UhsPlanAnzeige>,
}

/// Ein Platz als Antwort: ohne Freigabe `personen` ohne Reservierungsziel (LLH-2198).
async fn platz_antwort(
    state: &AppState,
    ctx: &crate::einsatz::kontext::EinsatzKontext,
    platz: PlatzAnzeige,
) -> Result<PlatzAnzeige, AppError> {
    // Leseweg: Personenbezug in der Antwort.
    Ok(if ctx.darf_modul(&state.pool, "personen").await? {
        platz
    } else {
        platz.ohne_personenbezug()
    })
}

// ---------- ETB-/SSE-Helfer (lokales Muster wie in anderen Routen) ----------

pub(crate) fn sse_uhs(state: &AppState, einsatz_id: i64, uhs_id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Uhs, "uhs_id", uhs_id);
}

// ============================== UHS-Routen ==============================

#[derive(Debug, Deserialize)]
pub struct ListeParams {
    pub status: Option<String>,
    pub abschnitt_id: Option<i64>,
}

/// GET /api/incidents/{id}/uhs — Liste (Filter `?status=`, `?abschnitt_id=`).
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Unfallhilfsstellen>,
    Query(params): Query<ListeParams>,
) -> Result<Json<Vec<UhsAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    parse_enum_opt(
        UhsStatus::parse,
        params.status.as_deref(),
        "Unbekannter UHS-Status im Filter",
    )?;
    let mut liste = uhs_repo::liste(
        &state.pool,
        einsatz_id,
        params.status.as_deref(),
        params.abschnitt_id,
    )
    .await?;
    // Stellenbindung (LFH-892): ein UHS-Gerät kennt nur seine eigene UHS, jedes andere Gerät
    // keine.
    let sicht = stelle::sicht(ctx.geraet.as_ref(), Bindungsart::Uhs);
    liste.retain(|u| sicht.sieht(u.id));
    Ok(Json(liste))
}

#[derive(Debug, Deserialize)]
pub struct AnlegenBody {
    pub typ: String,
    pub bezeichnung: String,
    pub abschnitt_id: Option<i64>,
    pub standort: Option<String>,
    pub notiz: Option<String>,
    /// Koordinate aus dem Ortsfeld (LLH-1114): nur als Paar im Bereich, sonst 422 wie beim PATCH.
    #[serde(default)]
    pub lat: Option<f64>,
    #[serde(default)]
    pub lon: Option<f64>,
}

/// POST /api/incidents/{id}/uhs — Anlegen (Status `geplant`). KEIN ETB-Eintrag
/// (Spec: erst die Inbetriebnahme ist lagerelevant). SSE.
pub async fn anlegen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Unfallhilfsstellen>,
    JsonBody(body): JsonBody<AnlegenBody>,
) -> Result<(StatusCode, Json<UhsAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    parse_enum(UhsTyp::parse, &body.typ, "Unbekannter UHS-Typ")?;
    let bezeichnung = pflicht(&body.bezeichnung, "Bezeichnung")?;
    let standort = trimme(body.standort);
    let notiz = trimme(body.notiz);
    pruefe_koordinate(body.lat, body.lon, "lat", "lon")?;

    let uhs = uhs_repo::anlegen(
        &state.pool,
        einsatz_id,
        ctx.benutzer.id,
        NeueDaten {
            typ: &body.typ,
            bezeichnung: &bezeichnung,
            abschnitt_id: body.abschnitt_id,
            standort: standort.as_deref(),
            notiz: notiz.as_deref(),
            lat: body.lat,
            lon: body.lon,
        },
    )
    .await?;
    sse_uhs(&state, einsatz_id, uhs.id);
    Ok((StatusCode::CREATED, Json(uhs)))
}

/// GET /api/incidents/{id}/uhs/{uid} — Detail (Stamm + Plätze + Belegungen + Material).
pub async fn detail(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Unfallhilfsstellen>,
    PfadParam((_eid, uhs_id)): PfadParam<(i64, i64)>,
) -> Result<Json<UhsDetail>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    stelle::fordere_uhs(ctx.geraet.as_ref(), uhs_id)?;
    let uhs = uhs_repo::laden(&state.pool, einsatz_id, uhs_id).await?;
    let mut plaetze = platz_repo::liste_je_uhs(&state.pool, uhs_id).await?;
    let mut belegungen = belegung_repo::liste_je_uhs(&state.pool, uhs_id).await?;
    // Personenbezug nur mit Freigabe `personen` (LLH-2198, wie die Betreuungsübersicht); ein
    // Gerät zusätzlich nur, wenn seine Ansicht das Modul führt.
    // Leseweg: Personenbezug in der Antwort.
    if !ctx.darf_modul(&state.pool, "personen").await? {
        plaetze = plaetze
            .into_iter()
            .map(PlatzAnzeige::ohne_personenbezug)
            .collect();
        belegungen = belegungen
            .into_iter()
            .map(BelegungAnzeige::ohne_personenbezug)
            .collect();
    }
    // Das Tablet liest hier weder Material noch Kräfte (Scope-Matrix); der Laptop die seiner UHS.
    // Sein Material liest das Tablet über die Materialliste (Reiter „Material“, LLH-2536).
    let ist_tablet = ctx
        .geraet
        .as_ref()
        .is_some_and(|g| g.ansicht == crate::geraet::Funktionsansicht::UhsTablet);
    // Material am Ort liest jeder Leser der UHS (LLH-1182); nur das Tablet nicht.
    let material = if ist_tablet {
        Vec::new()
    } else {
        let mut material =
            material_repo::list_je_uhs(&state.pool, einsatz_id, uhs_id, ctx.einsatz.ist_aktiv())
                .await?;
        // Der Laptop sieht nur seine UHS: Bestandsdoppel nur aus diesen Zeilen (LLH-1528).
        if ctx.geraet.is_some() {
            crate::material::limit_bestandsdoppel_to_rows(&mut material);
        }
        material
    };
    let kraefte = if ist_tablet {
        Vec::new()
    } else {
        crate::uhs::kraefte::liste(
            &state.pool,
            einsatz_id,
            Some(uhs_id),
            ctx.einsatz.ist_aktiv(),
        )
        .await?
    };
    let plan = crate::uhs::plan::repo::laden_optional(&state.pool, einsatz_id, uhs_id).await?;
    Ok(Json(UhsDetail {
        uhs,
        plaetze,
        belegungen,
        material,
        kraefte,
        plan,
    }))
}

#[derive(Debug, Deserialize)]
pub struct PatchBody {
    pub bezeichnung: Option<String>,
    /// `Some(null)` = explizit löschen; absent = unverändert. Serde-Default = absent.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub abschnitt_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub standort: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub notiz: Option<Option<String>>,
    /// lat/lon werden als Paar behandelt (Effektivzustand-Check im Handler). `Some(null)` = löschen.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lon: Option<Option<f64>>,
    /// Soll-Anzahl (LLH-1553), 1 bis [`crate::uhs::SOLL_ANZAHL_MAX`]; `null` = kein Soll.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub soll_anzahl: Option<Option<i64>>,
    /// Qualifikationssoll (LLH-1553); `null` oder `[]` = keins.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub quali_soll: Option<Option<Vec<QualiSollEingabe>>>,
    /// Optimistisches Lock (LFH-241/F10): der beim Laden gelesene `geaendert_at`-Stand.
    /// Stimmt er nicht mehr → 409 statt stillem Overwrite. Fehlt er (Overwrite aus dem
    /// Konfliktdialog), wird bewusst blind geschrieben.
    pub basis_geaendert_at: Option<String>,
    /// Altwert des Orts (LLH-2745, Feld-CAS): der Kartenweg vergleicht nur die Koordinate.
    #[serde(default)]
    pub erwartet: Option<super::OrtErwartet>,
}

/// PATCH /api/incidents/{id}/uhs/{uid} — Stammfelder. KEIN ETB-Eintrag.
pub async fn aktualisieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Unfallhilfsstellen>,
    PfadParam((_eid, uhs_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PatchBody>,
) -> Result<Json<UhsAnzeige>, AppError> {
    stelle::fordere_uhs(ctx.geraet.as_ref(), uhs_id)?;
    let einsatz_id = ctx.einsatz.id;
    // Feldprüfung des Solls (400) vor jedem Zusammenhang (LLH-1553).
    if let Some(Some(n)) = body.soll_anzahl {
        if !(1..=crate::uhs::SOLL_ANZAHL_MAX).contains(&n) {
            return Err(AppError::Validation(format!(
                "Soll-Anzahl von 1 bis {}",
                crate::uhs::SOLL_ANZAHL_MAX
            )));
        }
    }
    let quali_soll = quali_soll::form_tri(body.quali_soll)?;
    let erwartet = body.erwartet.unwrap_or_default();
    let ort = super::ort_altwerte(
        (erwartet.lat, erwartet.lon),
        (body.lat.is_some(), body.lon.is_some()),
        ("lat", "lon"),
    )?;
    let vorher = uhs_repo::laden(&state.pool, einsatz_id, uhs_id).await?; // 404 falls fremd
    if vorher.storniert_at.is_some() {
        return Err(AppError::Conflict(
            "Stornierte UHS kann nicht geändert werden".into(),
        ));
    }
    // Lebenszyklus wie storniert (LLH-1948, Spec `uhs-bearbeitung`); das Rennen schließt das Repo.
    if vorher.status == crate::uhs::UhsStatus::Aufgeloest {
        return Err(AppError::Conflict(
            "Aufgelöste UHS kann nicht geändert werden".into(),
        ));
    }

    // lat/lon als Paar: Effektivzustand nach dem Patch prüfen (422 statt 500).
    let eff_lat = body.lat.unwrap_or(vorher.lat);
    let eff_lon = body.lon.unwrap_or(vorher.lon);
    pruefe_koordinate(eff_lat, eff_lon, "lat", "lon")?;

    let bezeichnung = pflicht_tri(body.bezeichnung.as_deref(), "Bezeichnung")?;
    let standort = body
        .standort
        .map(|opt| opt.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    let notiz = body
        .notiz
        .map(|opt| opt.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    if let Some(gespeichert) = &quali_soll {
        quali_soll::pruefe_org(&state.pool, ctx.einsatz.org_id, gespeichert.as_deref()).await?;
    }

    let nachher = uhs_repo::aktualisiere(
        &state.pool,
        einsatz_id,
        uhs_id,
        ctx.benutzer.id,
        body.basis_geaendert_at.as_deref(),
        &ort,
        PatchDaten {
            bezeichnung: bezeichnung.as_deref(),
            abschnitt_id: body.abschnitt_id,
            standort: standort.as_ref().map(|o| o.as_deref()),
            notiz: notiz.as_ref().map(|o| o.as_deref()),
            lat: body.lat,
            lon: body.lon,
            soll_anzahl: body.soll_anzahl,
            quali_soll: quali_soll.as_ref().map(|o| o.as_deref()),
        },
    )
    .await?;
    sse_uhs(&state, einsatz_id, uhs_id);
    Ok(Json(nachher))
}

#[derive(Debug, Deserialize)]
pub struct StatusBody {
    pub status: String,
}

/// POST /api/incidents/{id}/uhs/{uid}/status — Status-Wechsel.
/// Ungültiger Übergang → 422. Auflösung bei aktiver Belegung → 409 (Repo).
/// ETB-Spur bei `→ aktiv` und `→ aufgeloest`. SSE.
pub async fn status_wechsel(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Unfallhilfsstellen>,
    PfadParam((_eid, uhs_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<StatusBody>,
) -> Result<Json<UhsAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    parse_enum(UhsStatus::parse, &body.status, "Unbekannter Status")?;
    let vorher = uhs_repo::laden(&state.pool, einsatz_id, uhs_id).await?;
    if vorher.storniert_at.is_some() {
        return Err(AppError::Conflict(
            "Stornierte UHS kann nicht geändert werden".into(),
        ));
    }
    if !darf_uebergehen(vorher.status.as_str(), &body.status) {
        return Err(AppError::UnprocessableEntity(format!(
            "Status-Übergang {} → {} ist nicht erlaubt",
            vorher.status.as_str(),
            body.status
        )));
    }
    // ETB-Text aus `vorher` (typ/bezeichnung bleiben beim Status-Wechsel unverändert,
    // also identisch zum Nachzustand). Damit VOR der Tx berechenbar (kein In-Tx-Reload).
    let etb_text = crate::uhs::etb_text_status(&vorher.bezeichnung, vorher.typ, &body.status);
    // F06/LFH-244 Tier-A: Status-UPDATE + (falls lagerelevant) System-ETB-Eintrag atomar
    // in EINER Tx (BEGIN IMMEDIATE + Retry). Startwert nur laden, wenn ein ETB-Eintrag
    // entsteht (Übergänge ohne Spur machen keinen Zusatz-Read). SSE erst nach dem Commit.
    // LFH-1045 (design.md D6): Auflösen löst die Kräfte der UHS in derselben Tx.
    let aufloesen = body.status == UhsStatus::Aufgeloest.as_str();
    let startwert = if etb_text.is_some() || aufloesen {
        Some(etb_startwert(&state.pool, einsatz_id).await?)
    } else {
        None
    };
    let (etb_ids, geloest) = crate::write_retry!(&state.pool, |conn| {
        uhs_repo::setze_status_tx(conn, einsatz_id, uhs_id, &body.status, ctx.benutzer.id).await?;
        let mut etb_ids = Vec::new();
        if let (Some(text), Some(sw)) = (etb_text.as_deref(), startwert) {
            etb_ids.push(
                crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, sw, text).await?,
            );
        }
        let geloest = if aufloesen {
            kraefte_loesen_tx(
                conn,
                einsatz_id,
                ctx.benutzer.id,
                startwert,
                uhs_id,
                &vorher,
            )
            .await?
        } else {
            None
        };
        etb_ids.extend(geloest);
        Ok((etb_ids, geloest.is_some()))
    })?;
    for etb_id in etb_ids {
        state.live.publiziere(einsatz_id, etb_id);
    }
    if geloest {
        state
            .live
            .publiziere_einsatz(einsatz_id, LiveEvent::Personal);
    }
    sse_uhs(&state, einsatz_id, uhs_id);
    Ok(Json(
        uhs_repo::laden(&state.pool, einsatz_id, uhs_id).await?,
    ))
}

/// DELETE /api/incidents/{id}/uhs/{uid} — Soft-Delete. Blockt mit 409 bei aktiver
/// Belegung und mit 422 bei Material an der UHS (Repo, LLH-1249). KEIN ETB-Eintrag (Spec: nur Lifecycle aktiv/aufgeloest).
pub async fn stornieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Unfallhilfsstellen>,
    PfadParam((_eid, uhs_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let vorher = uhs_repo::laden(&state.pool, einsatz_id, uhs_id).await?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    // LFH-1045 (design.md D6): Storno löst die Kräfte der UHS in derselben Tx.
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        uhs_repo::storniere_tx(conn, einsatz_id, uhs_id, ctx.benutzer.id).await?;
        kraefte_loesen_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            Some(startwert),
            uhs_id,
            &vorher,
        )
        .await
    })?;
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
        state
            .live
            .publiziere_einsatz(einsatz_id, LiveEvent::Personal);
    }
    sse_uhs(&state, einsatz_id, uhs_id);
    Ok(StatusCode::NO_CONTENT)
}

/// Löst die Kräfte einer UHS beim Auflösen oder Stornieren und schreibt, wenn es welche gab,
/// einen ETB-Systemeintrag (LFH-1045, design.md D6). Liefert dessen Kennung.
async fn kraefte_loesen_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    startwert: Option<i64>,
    uhs_id: i64,
    uhs: &UhsAnzeige,
) -> Result<Option<i64>, AppError> {
    let anzahl = crate::uhs::kraefte::alle_loesen_tx(conn, uhs_id).await?;
    match (anzahl, startwert) {
        (0, _) | (_, None) => Ok(None),
        (n, Some(sw)) => {
            let text = crate::uhs::kraefte::etb_text_alle_geloest(n, &uhs.bezeichnung);
            Ok(Some(
                crate::etb::system_audit_tx(conn, einsatz_id, benutzer_id, sw, &text).await?,
            ))
        }
    }
}

// ============================== Platz-Routen ==============================

#[derive(Debug, Deserialize)]
pub struct PlatzAnlegenBody {
    pub typ: String,
    pub bezeichnung: String,
    pub pos_x: Option<f64>,
    pub pos_y: Option<f64>,
}

/// POST /api/incidents/{id}/uhs/{uid}/seats — Platz anlegen. KEIN ETB. SSE.
pub async fn platz_anlegen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Unfallhilfsstellen>,
    PfadParam((_eid, uhs_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PlatzAnlegenBody>,
) -> Result<(StatusCode, Json<PlatzAnzeige>), AppError> {
    stelle::fordere_uhs(ctx.geraet.as_ref(), uhs_id)?;
    let einsatz_id = ctx.einsatz.id;
    parse_enum(PlatzTyp::parse, &body.typ, "Unbekannter Platz-Typ")?;
    let bezeichnung = pflicht(&body.bezeichnung, "Bezeichnung")?;
    // Existenz der UHS im Einsatz prüfen (404 sonst):
    uhs_repo::laden(&state.pool, einsatz_id, uhs_id).await?;

    let platz = platz_repo::anlegen(
        &state.pool,
        uhs_id,
        NeuerPlatz {
            typ: &body.typ,
            bezeichnung: &bezeichnung,
            pos_x: body.pos_x,
            pos_y: body.pos_y,
        },
    )
    .await?;
    sse_uhs(&state, einsatz_id, uhs_id);
    Ok((
        StatusCode::CREATED,
        Json(platz_antwort(&state, &ctx, platz).await?),
    ))
}

#[derive(Debug, Deserialize)]
pub struct PlatzBulkBody {
    pub typ: String,
    pub menge: i64,
}

/// POST /api/incidents/{id}/uhs/{uid}/seats/bulk — mehrere Plätze eines Typs mit
/// automatisch fortlaufenden Bezeichnungen anlegen (LFH-16, „nach Typ statt Name").
/// KEIN ETB (interne Logistik). SSE.
pub async fn plaetze_bulk_anlegen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Unfallhilfsstellen>,
    PfadParam((_eid, uhs_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PlatzBulkBody>,
) -> Result<(StatusCode, Json<Vec<PlatzAnzeige>>), AppError> {
    stelle::fordere_uhs(ctx.geraet.as_ref(), uhs_id)?;
    let einsatz_id = ctx.einsatz.id;
    let Some(typ) = PlatzTyp::parse(&body.typ) else {
        return Err(AppError::Validation("Unbekannter Platz-Typ".into()));
    };
    if !(1..=platz_repo::MENGE_MAX).contains(&body.menge) {
        return Err(AppError::UnprocessableEntity(format!(
            "Menge muss zwischen 1 und {} liegen",
            platz_repo::MENGE_MAX
        )));
    }
    uhs_repo::laden(&state.pool, einsatz_id, uhs_id).await?; // 404 falls fremd

    let plaetze = platz_repo::anlegen_bulk(
        &state.pool,
        uhs_id,
        typ.as_str(),
        typ.anzeige_label(),
        body.menge,
    )
    .await?;
    sse_uhs(&state, einsatz_id, uhs_id);
    // Leseweg: Personenbezug in der Antwort.
    let plaetze = if ctx.darf_modul(&state.pool, "personen").await? {
        plaetze
    } else {
        plaetze
            .into_iter()
            .map(PlatzAnzeige::ohne_personenbezug)
            .collect()
    };
    Ok((StatusCode::CREATED, Json(plaetze)))
}

#[derive(Debug, Deserialize)]
pub struct PlatzPatchBody {
    pub bezeichnung: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub pos_x: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub pos_y: Option<Option<f64>>,
}

/// PATCH /api/incidents/{id}/uhs/{uid}/seats/{pid} — Bezeichnung / pos_x / pos_y.
/// KEIN ETB (interne Logistik). SSE.
pub async fn platz_aktualisieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Unfallhilfsstellen>,
    PfadParam((_eid, uhs_id, pid)): PfadParam<(i64, i64, i64)>,
    JsonBody(body): JsonBody<PlatzPatchBody>,
) -> Result<Json<PlatzAnzeige>, AppError> {
    stelle::fordere_uhs(ctx.geraet.as_ref(), uhs_id)?;
    let einsatz_id = ctx.einsatz.id;
    uhs_repo::laden(&state.pool, einsatz_id, uhs_id).await?;

    let bezeichnung = pflicht_tri(body.bezeichnung.as_deref(), "Bezeichnung")?;
    let platz = platz_repo::aktualisiere(
        &state.pool,
        uhs_id,
        pid,
        PatchPlatz {
            bezeichnung: bezeichnung.as_deref(),
            pos_x: body.pos_x,
            pos_y: body.pos_y,
        },
    )
    .await?;
    sse_uhs(&state, einsatz_id, uhs_id);
    Ok(Json(platz_antwort(&state, &ctx, platz).await?))
}

#[derive(Debug, Deserialize)]
pub struct VerfuegbarkeitBody {
    pub verfuegbarkeit: String,
    pub reserviert_fuer_person_id: Option<i64>,
}

/// POST /api/incidents/{id}/uhs/{uid}/seats/{pid}/availability — setzt
/// Verfügbarkeit (+ ggf. Reservierungs-Ziel). KEIN ETB. SSE.
pub async fn platz_verfuegbarkeit(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Unfallhilfsstellen>,
    PfadParam((_eid, uhs_id, pid)): PfadParam<(i64, i64, i64)>,
    JsonBody(body): JsonBody<VerfuegbarkeitBody>,
) -> Result<Json<PlatzAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    stelle::fordere_uhs(ctx.geraet.as_ref(), uhs_id)?;
    uhs_repo::laden(&state.pool, einsatz_id, uhs_id).await?;

    parse_enum(
        Verfuegbarkeit::parse,
        &body.verfuegbarkeit,
        "Unbekannte Verfügbarkeit",
    )?;
    // Bei Reservierung: Person muss zum Einsatz gehören (404 sonst). Wer für eine Person
    // reserviert, braucht die Freigabe `personen` (LLH-2198), geprüft vor dem Laden der Person.
    if body.verfuegbarkeit == "reserviert" {
        let pid_ziel = body.reserviert_fuer_person_id.ok_or_else(|| {
            AppError::Validation("Reservierung erfordert eine Ziel-Person".into())
        })?;
        // Leseweg: die Reservierung ändert nur den Platz.
        ctx.fordere_zielmodul::<Personen>(&state.pool).await?;
        stelle::fordere_person(&state.pool, ctx.geraet.as_ref(), pid_ziel).await?;
        person_repo::laden(&state.pool, einsatz_id, pid_ziel).await?;
    }
    let platz = platz_repo::setze_verfuegbarkeit(
        &state.pool,
        uhs_id,
        pid,
        &body.verfuegbarkeit,
        body.reserviert_fuer_person_id,
    )
    .await?;
    sse_uhs(&state, einsatz_id, uhs_id);
    Ok(Json(platz_antwort(&state, &ctx, platz).await?))
}

/// DELETE /api/incidents/{id}/uhs/{uid}/seats/{pid} — Platz-Soft-Delete.
/// 409 bei aktiver Belegung. KEIN ETB. SSE.
pub async fn platz_stornieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Unfallhilfsstellen>,
    PfadParam((_eid, uhs_id, pid)): PfadParam<(i64, i64, i64)>,
) -> Result<StatusCode, AppError> {
    stelle::fordere_uhs(ctx.geraet.as_ref(), uhs_id)?;
    let einsatz_id = ctx.einsatz.id;
    uhs_repo::laden(&state.pool, einsatz_id, uhs_id).await?;

    platz_repo::storniere(&state.pool, uhs_id, pid).await?;
    sse_uhs(&state, einsatz_id, uhs_id);
    Ok(StatusCode::NO_CONTENT)
}

// ============================== Belegungs-Route ==============================

#[derive(Debug, Deserialize)]
pub struct BelegungBody {
    pub art: String,           // "eintritt" | "wechsel" | "austritt"
    pub uhs_id: Option<i64>,   // erforderlich bei eintritt/wechsel
    pub platz_id: Option<i64>, // optional (NULL = Inbox/Austritt)
    pub notiz: Option<String>,
}

/// POST /api/incidents/{id}/persons/{pid}/uhs-occupancy — Belegungs-Event.
/// Repo macht alles transaktional inkl. ETB-relevanter Effekte. Hier nur die
/// pseudonyme ETB-Spur (Spec ETB-Tabelle) + zwei SSE-Events (`uhs` + `person`).
pub async fn belegung(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Unfallhilfsstellen>,
    PfadParam((_eid, person_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<BelegungBody>,
) -> Result<(StatusCode, Json<BelegungAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let art = BelegungsArt::parse(&body.art)
        .ok_or_else(|| AppError::Validation("Unbekannte Belegungs-Art".into()))?;
    // Belegen ändert den Aufenthalt einer Person: Freigabe `personen` dazu (LLH-2198).
    ctx.fordere_zielmodul_schreiben::<Personen>(&state.pool)
        .await?;
    stelle::fordere_person(&state.pool, ctx.geraet.as_ref(), person_id).await?;
    let person = person_repo::laden(&state.pool, einsatz_id, person_id).await?;
    let notiz = trimme(body.notiz);
    // Stellenbindung (LFH-892): ein UHS-Gerät bucht nur in der eigenen UHS. Ein Wechsel bleibt
    // in ihr (Platz), ein Austritt nimmt nur aus ihr.
    match art {
        BelegungsArt::Eintritt => stelle::fordere_ziel_uhs(ctx.geraet.as_ref(), body.uhs_id)?,
        BelegungsArt::Wechsel => {
            stelle::fordere_ziel_uhs(ctx.geraet.as_ref(), person.aktuelle_uhs_id)?;
            stelle::fordere_ziel_uhs(ctx.geraet.as_ref(), body.uhs_id)?;
        }
        BelegungsArt::Austritt => {
            stelle::fordere_ziel_uhs(ctx.geraet.as_ref(), person.aktuelle_uhs_id)?
        }
    }

    // Für ETB-Texte brauchen wir den ehemaligen Platz/UHS (vor dem Event).
    let vorher_uhs = person.aktuelle_uhs_id;
    let vorher_platz = person.aktueller_platz_id;

    let event = match art {
        BelegungsArt::Eintritt => {
            let uhs = body.uhs_id.ok_or_else(|| {
                AppError::Validation("uhs_id ist bei eintritt erforderlich".into())
            })?;
            belegung_repo::eintritt(
                &state.pool,
                einsatz_id,
                person_id,
                uhs,
                body.platz_id,
                notiz.as_deref(),
                ctx.benutzer.id,
            )
            .await?
        }
        BelegungsArt::Wechsel => {
            let uhs = body.uhs_id.ok_or_else(|| {
                AppError::Validation("uhs_id ist bei wechsel erforderlich".into())
            })?;
            belegung_repo::wechsel(
                &state.pool,
                einsatz_id,
                person_id,
                uhs,
                body.platz_id,
                notiz.as_deref(),
                ctx.benutzer.id,
            )
            .await?
        }
        BelegungsArt::Austritt => {
            belegung_repo::austritt(
                &state.pool,
                einsatz_id,
                person_id,
                notiz.as_deref(),
                ctx.benutzer.id,
            )
            .await?
        }
    };

    // Pseudonyme ETB-Spur:
    let text = formatiere_belegungs_etb(
        &state.pool,
        person.registrier_nr,
        &event,
        art,
        vorher_uhs,
        vorher_platz,
    )
    .await?;
    if let Some(text) = text {
        super::etb_system_degradiert(&state, einsatz_id, ctx.benutzer.id, &text).await;
    }
    sse_uhs(&state, einsatz_id, event.uhs_id);
    sse_person(&state, einsatz_id, person_id);
    Ok((StatusCode::CREATED, Json(event)))
}

/// POST /api/incidents/{id}/persons/{pid}/uhs-occupancy/{belegung_id}/undo — den
/// Austritt einer Person aus einer UHS zurücknehmen (LLH-1924, Spec `personen-detail`, „Austritt
/// aus der UHS zurücknehmen“, design.md D3). Rechte und Stellenbindung wie der Austritt: ein
/// UHS-Gerät nur für die eigene UHS. Pseudonymer ETB-Eintrag, Live für UHS und Person.
pub async fn belegung_zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Unfallhilfsstellen>,
    PfadParam((_eid, person_id, belegung_id)): PfadParam<(i64, i64, i64)>,
) -> Result<(StatusCode, Json<BelegungRuecknahme>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Wie das Belegen: Freigabe `personen` dazu (LLH-2198).
    ctx.fordere_zielmodul_schreiben::<Personen>(&state.pool)
        .await?;
    stelle::fordere_person(&state.pool, ctx.geraet.as_ref(), person_id).await?;
    let austritt = belegung_repo::laden(&state.pool, einsatz_id, belegung_id).await?;
    if austritt.person_id != Some(person_id) {
        return Err(AppError::NotFound);
    }
    stelle::fordere_ziel_uhs(ctx.geraet.as_ref(), Some(austritt.uhs_id))?;
    let person = person_repo::laden(&state.pool, einsatz_id, person_id).await?;
    let r = belegung_repo::nimm_austritt_zurueck(
        &state.pool,
        einsatz_id,
        person_id,
        belegung_id,
        ctx.benutzer.id,
    )
    .await?;
    let uhs = uhs_repo::laden(&state.pool, einsatz_id, r.ereignis.uhs_id).await?;
    let ort = match r.ereignis.platz_id {
        Some(pid) => {
            platz_repo::laden(&state.pool, r.ereignis.uhs_id, pid)
                .await?
                .bezeichnung
        }
        None => "Inbox".into(),
    };
    let text = format!(
        "Person {}: wieder in {} ({ort}), Austragen zurückgenommen",
        registrier_anzeige(person.registrier_nr),
        uhs.bezeichnung
    );
    super::etb_system_degradiert(&state, einsatz_id, ctx.benutzer.id, &text).await;
    sse_uhs(&state, einsatz_id, r.ereignis.uhs_id);
    sse_person(&state, einsatz_id, person_id);
    Ok((
        StatusCode::CREATED,
        Json(BelegungRuecknahme {
            ereignis: r.ereignis,
            ohne_platz: r.ohne_platz,
        }),
    ))
}

/// Baut den pseudonymen ETB-Text gemäß Spec-Tabelle. Eigene Funktion, damit der
/// `auto_austritt`-Wrapper (unten) ihn wiederverwenden kann.
async fn formatiere_belegungs_etb(
    pool: &sqlx::SqlitePool,
    registrier_nr: i64,
    event: &BelegungAnzeige,
    art: BelegungsArt,
    vorher_uhs: Option<i64>,
    vorher_platz: Option<i64>,
) -> Result<Option<String>, AppError> {
    let r = registrier_anzeige(registrier_nr);
    let ziel_uhs = uhs_repo::laden(pool, event.einsatz_id, event.uhs_id).await?;
    let ziel_platz = match event.platz_id {
        Some(pid) => Some(platz_repo::laden(pool, event.uhs_id, pid).await?),
        None => None,
    };
    let text = match art {
        BelegungsArt::Eintritt => match &ziel_platz {
            Some(p) => format!(
                "Person {r}: Aufnahme in {} ({})",
                ziel_uhs.bezeichnung, p.bezeichnung
            ),
            None => format!("Person {r}: Aufnahme in {} (Inbox)", ziel_uhs.bezeichnung),
        },
        BelegungsArt::Wechsel => {
            let intern = vorher_uhs == Some(event.uhs_id);
            if intern {
                let von_label = match vorher_platz {
                    Some(vpid) => platz_repo::laden(pool, event.uhs_id, vpid)
                        .await
                        .ok()
                        .map(|p| p.bezeichnung)
                        .unwrap_or_else(|| "Inbox".into()),
                    None => "Inbox".into(),
                };
                let zu_label = ziel_platz
                    .as_ref()
                    .map(|p| p.bezeichnung.clone())
                    .unwrap_or_else(|| "Inbox".into());
                format!(
                    "Person {r}: Verlegung in {} ({} → {})",
                    ziel_uhs.bezeichnung, von_label, zu_label
                )
            } else {
                let von_bez = match vorher_uhs {
                    Some(id) => uhs_repo::laden(pool, event.einsatz_id, id)
                        .await
                        .ok()
                        .map(|u| u.bezeichnung)
                        .unwrap_or_default(),
                    None => String::new(),
                };
                let zu_label = ziel_platz
                    .as_ref()
                    .map(|p| format!(" ({})", p.bezeichnung))
                    .unwrap_or_default();
                format!(
                    "Person {r}: Verlegung {} → {}{}",
                    von_bez, ziel_uhs.bezeichnung, zu_label
                )
            }
        }
        // Ohne Notiz: sie ist Scrub der Belegung (LFH-752). Der automatische Austritt
        // (`uhs::hooks`) nennt seinen festen Anlass, das ist kein Scrub-Wert.
        BelegungsArt::Austritt => format!("Person {r}: verlässt {}", ziel_uhs.bezeichnung),
    };
    Ok(Some(text))
}
