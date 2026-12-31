use crate::app::AppState;
use crate::bereitstellungsraum::abruf::{self, AbrufDaten, Startwerte};
use crate::bereitstellungsraum::belegung_repo;
use crate::bereitstellungsraum::eintreffen::{
    self, EintreffenEingabe, EintreffenErgebnis, Gebucht, Rahmen,
};
use crate::bereitstellungsraum::repo::{self as br_repo, NeueDaten, PatchDaten};
use crate::bereitstellungsraum::{
    BrAbrufAufhebenEingabe, BrAbrufEingabe, BrAbrufErgebnis, BrAbrufKurz, BrAnzeige,
    BrBelegungAnzeige, BrBelegungKennzahlen, BrListenEintrag, BrStatus, BrVerlaufEintrag,
    ObjektTyp, BELEGUNG_NOTIZ_MAX, BEZEICHNUNG_MAX, NOTIZ_MAX, STANDORT_MAX,
};
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{
    EinsatzKontext, EinsatzLesezugriff, EinsatzSchreibfreigabe, EinsatzSchreibzugriff,
};
use crate::einsatz::modul::{
    Auftraege, Bereitstellungsraeume, Einheiten, Fahrzeuge, Nachforderungen,
};
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::geraet::{stelle, Bindungsart};
use crate::live::LiveEvent;
use crate::routes::support::{
    self, deserialize_optional_field, hoechstens, optional_max, optional_max_tri, parse_enum,
    parse_enum_opt, pflicht_max, pflicht_max_tri, trimme,
};
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Detail-Antwort: BR-Stamm + aktuell bereitgestellte Einheiten (mit ihren Fahrzeugen) +
/// einheitenlose Fahrzeuge + Kennzahlen der Belegung (LLH-1095, design.md D4).
#[derive(Debug, Serialize, ToSchema)]
pub struct BrDetail {
    #[serde(flatten)]
    pub br: BrAnzeige,
    pub einheiten: Vec<BrEinheitKurz>,
    /// Einheitenlose Fahrzeuge im Raum (`aktueller_br_id`); die Fahrzeuge der Einheiten stehen an
    /// der Einheit.
    pub fahrzeuge: Vec<BrFahrzeugKurz>,
    pub belegung: BrBelegungKennzahlen,
    /// Ab so vielen Minuten Wartezeit gilt eine Kraft als „wartet lange“ (LLH-2277), wie an
    /// `BrListenEintrag`.
    pub wartezeit_schwelle_min: i64,
}

/// Schlanke Einheiten-Info für den Detail-Response.
#[derive(Debug, Serialize, ToSchema)]
pub struct BrEinheitKurz {
    pub id: i64,
    pub name: String,
    /// Seit wann die Einheit im Raum steht (jüngster Eintritt oder Wechsel herein, UTC ohne
    /// Zone); fehlt ohne passendes Ereignis.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seit_at: Option<String>,
    /// Aktive Fahrzeuge der Einheit.
    pub fahrzeuge: Vec<BrEinheitFahrzeug>,
    /// Kennzeichen „nicht übernommen“ wie an `EinheitAnzeige` (LLH-1075, D3).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nicht_uebernommen_seit: Option<String>,
    /// Herkunft „unangemeldet“, dauerhaft (D3).
    pub unangemeldet: bool,
    /// Abruf, falls die Einheit abgerufen im Raum steht (LLH-1085, design.md D3).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub abruf: Option<BrAbrufKurz>,
}

/// Aktives Fahrzeug einer Einheit im Raum.
#[derive(Debug, Serialize, ToSchema)]
pub struct BrEinheitFahrzeug {
    pub id: i64,
    pub funkrufname: String,
}

/// Schlanke Fahrzeug-Info für den Detail-Response.
#[derive(Debug, Serialize, ToSchema)]
pub struct BrFahrzeugKurz {
    pub id: i64,
    pub funkrufname: String,
    /// Wie [`BrEinheitKurz::seit_at`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seit_at: Option<String>,
    /// Wie [`BrEinheitKurz::abruf`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub abruf: Option<BrAbrufKurz>,
}

// ---------- ETB-/SSE-Helfer ----------

pub(crate) fn sse_br(state: &AppState, einsatz_id: i64, br_id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Bereitstellungsraum, "br_id", br_id);
}

/// Meldet `bereitstellungsraum` für die Räume `raeume` und für jeden Raum, in dem eine der
/// `einheiten` steht, je Raum einmal (LLH-1095, design.md D7, Spec `bereitstellungsraum-belegung`,
/// „Belegung bleibt live aktuell“): das Detail zeigt die Fahrzeuge seiner Einheiten, und Leser
/// ohne Recht auf Einheiten oder Fahrzeuge erreicht `einheit`/`fahrzeug` nicht (LLH-1182). Liest
/// nach dem Commit; scheitert das Lesen, bleibt es bei einer Warnung und den Räumen aus `raeume`
/// (Muster `etb_system_degradiert`).
pub(super) async fn sse_br_fuer(
    state: &AppState,
    einsatz_id: i64,
    raeume: &[i64],
    einheiten: &[i64],
) {
    let mut ziele: Vec<i64> = raeume.to_vec();
    if !einheiten.is_empty() {
        let ids = serde_json::to_string(einheiten).unwrap_or_else(|_| "[]".into());
        match sqlx::query_scalar::<_, i64>(
            "SELECT DISTINCT aktueller_br_id FROM einsatz_einheit \
             WHERE einsatz_id = ? AND aktueller_br_id IS NOT NULL \
               AND id IN (SELECT value FROM json_each(?))",
        )
        .bind(einsatz_id)
        .bind(ids)
        .fetch_all(&state.pool)
        .await
        {
            Ok(gefunden) => ziele.extend(gefunden),
            Err(e) => tracing::warn!(
                einsatz_id,
                fehler = %e,
                "Bereitstellungsraum der Einheiten nicht lesbar, Live-Ereignis entfällt"
            ),
        }
    }
    ziele.sort_unstable();
    ziele.dedup();
    for br_id in ziele {
        sse_br(state, einsatz_id, br_id);
    }
}

/// [`sse_br_fuer`] für eine Einheit.
pub(super) async fn sse_br_der_einheit(state: &AppState, einsatz_id: i64, einheit_id: i64) {
    sse_br_fuer(state, einsatz_id, &[], &[einheit_id]).await;
}

// ---------- Detail-Helfer ----------

async fn lade_detail(state: &AppState, einsatz_id: i64, br_id: i64) -> Result<BrDetail, AppError> {
    let br = br_repo::laden(&state.pool, einsatz_id, br_id).await?;
    let letzte = belegung_repo::letztes_je_objekt(&state.pool, einsatz_id, Some(br_id)).await?;
    let mut abrufe = belegung_repo::abruf_je_objekt(&state.pool, einsatz_id, Some(br_id)).await?;
    let seit = |typ: ObjektTyp, id: i64| {
        letzte
            .iter()
            .find(|l| l.objekt_typ == typ && l.objekt_id == id)
            .and_then(|l| l.seit_at().map(str::to_string))
    };
    let einheiten: Vec<(i64, String, Option<String>, bool)> = sqlx::query_as(concat!(
        "SELECT e.id, e.name, ",
        crate::einheit::nicht_uebernommen_seit_sql!(),
        ", ",
        crate::einheit::unangemeldet_sql!(),
        " FROM einsatz_einheit e \
         WHERE e.aktueller_br_id = ? AND e.einsatz_id = ? AND e.aufgeloest_at IS NULL",
    ))
    .bind(br_id)
    .bind(einsatz_id)
    .fetch_all(&state.pool)
    .await?;
    // Fahrzeuge aller Einheiten im Raum in EINER Abfrage, im Speicher verteilt (D4).
    // Funkrufname wie in der Fahrzeugliste aufgelöst (LLH-1290), auch für die Reihenfolge.
    let einheit_fahrzeuge: Vec<(i64, i64, String)> = sqlx::query_as(concat!(
        "SELECT f.einheit_id, f.id, ",
        crate::fahrzeug::funkrufname_anzeige_sql!("f"),
        " AS funkrufname FROM einsatz_fahrzeug f \
         WHERE f.einsatz_id = ?2 AND f.beendet_at IS NULL AND f.einheit_id IN ( \
             SELECT e.id FROM einsatz_einheit e \
             WHERE e.aktueller_br_id = ?1 AND e.einsatz_id = ?2 AND e.aufgeloest_at IS NULL) \
         ORDER BY funkrufname, f.id",
    ))
    .bind(br_id)
    .bind(einsatz_id)
    .fetch_all(&state.pool)
    .await?;
    let einheiten = einheiten
        .into_iter()
        .map(
            |(id, name, nicht_uebernommen_seit, unangemeldet)| BrEinheitKurz {
                id,
                name,
                nicht_uebernommen_seit,
                unangemeldet,
                seit_at: seit(ObjektTyp::Einheit, id),
                abruf: abrufe.remove(&(ObjektTyp::Einheit, id)),
                fahrzeuge: einheit_fahrzeuge
                    .iter()
                    .filter(|(einheit, _, _)| *einheit == id)
                    .map(|(_, id, funkrufname)| BrEinheitFahrzeug {
                        id: *id,
                        funkrufname: funkrufname.clone(),
                    })
                    .collect(),
            },
        )
        .collect();
    let fahrzeuge: Vec<(i64, String)> = sqlx::query_as(concat!(
        "SELECT ef.id, ",
        crate::fahrzeug::funkrufname_anzeige_sql!("ef"),
        " FROM einsatz_fahrzeug ef \
         WHERE ef.aktueller_br_id = ? AND ef.einsatz_id = ? AND ef.beendet_at IS NULL",
    ))
    .bind(br_id)
    .bind(einsatz_id)
    .fetch_all(&state.pool)
    .await?;
    let fahrzeuge = fahrzeuge
        .into_iter()
        .map(|(id, funkrufname)| BrFahrzeugKurz {
            id,
            funkrufname,
            seit_at: seit(ObjektTyp::Fahrzeug, id),
            abruf: abrufe.remove(&(ObjektTyp::Fahrzeug, id)),
        })
        .collect();
    let belegung =
        belegung_repo::kennzahlen_aus(&state.pool, einsatz_id, Some(br_id), &letzte).await?;
    Ok(BrDetail {
        br,
        einheiten,
        fahrzeuge,
        belegung: belegung.get(&br_id).cloned().unwrap_or_default(),
        wartezeit_schwelle_min: br_repo::wartezeit_schwelle_min(&state.pool, einsatz_id).await?,
    })
}

// ============================== Routen ==============================

#[derive(Debug, Deserialize)]
pub struct ListeParams {
    pub status: Option<String>,
    pub abschnitt_id: Option<i64>,
}

/// GET /api/incidents/{id}/staging-areas — Räume mit Abschnittsname, Kennzahlen der
/// Belegung und den Einheiten im Raum (LLH-1095). Eine feste Zahl Abfragen für alle Räume.
pub async fn list(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Bereitstellungsraeume>,
    Query(params): Query<ListeParams>,
) -> Result<Json<Vec<BrListenEintrag>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    parse_enum_opt(
        BrStatus::parse,
        params.status.as_deref(),
        "Unbekannter BR-Status im Filter",
    )?;
    let mut liste = br_repo::list_eintraege(
        &state.pool,
        einsatz_id,
        br_repo::ListenFilter {
            status: params.status.as_deref(),
            abschnitt_id: params.abschnitt_id,
        },
    )
    .await?;
    // Stellenbindung (LFH-1042): ein BR-Gerät kennt nur seinen eigenen Raum, jedes andere Gerät
    // keinen.
    let sicht = stelle::sicht(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum);
    liste.retain(|z| sicht.sieht(z.br.id));
    Ok(Json(liste))
}

#[derive(Debug, Deserialize)]
pub struct AnlegenBody {
    pub bezeichnung: String,
    pub abschnitt_id: Option<i64>,
    pub standort: Option<String>,
    pub notiz: Option<String>,
    /// Koordinate (LLH-1107): beide oder keine, sonst 422.
    pub lat: Option<f64>,
    pub lon: Option<f64>,
}

/// POST /api/incidents/{id}/staging-areas
/// KEIN ETB-Eintrag (erst Inbetriebnahme ist lagerelevant). SSE.
pub async fn create(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Bereitstellungsraeume>,
    JsonBody(body): JsonBody<AnlegenBody>,
) -> Result<(StatusCode, Json<BrAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let bezeichnung = pflicht_max(&body.bezeichnung, "Bezeichnung", BEZEICHNUNG_MAX)?;
    let standort = optional_max(body.standort, "Standort", STANDORT_MAX)?;
    let notiz = optional_max(body.notiz, "Notiz", NOTIZ_MAX)?;

    let br = br_repo::create(
        &state.pool,
        einsatz_id,
        ctx.benutzer.id,
        NeueDaten {
            bezeichnung: &bezeichnung,
            abschnitt_id: body.abschnitt_id,
            standort: standort.as_deref(),
            notiz: notiz.as_deref(),
            lat: body.lat,
            lon: body.lon,
        },
    )
    .await?;
    sse_br(&state, einsatz_id, br.id);
    Ok((StatusCode::CREATED, Json(br)))
}

/// GET /api/incidents/{id}/staging-areas/{bid}
pub async fn detail(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Bereitstellungsraeume>,
    PfadParam((_eid, br_id)): PfadParam<(i64, i64)>,
) -> Result<Json<BrDetail>, AppError> {
    stelle::fordere_stelle(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum, br_id)?;
    let einsatz_id = ctx.einsatz.id;
    Ok(Json(lade_detail(&state, einsatz_id, br_id).await?))
}

/// GET /api/incidents/{id}/staging-areas/{bid}/history — Belegungsreihe des Raums,
/// ungeblättert, neueste zuerst (LLH-1095, design.md D5; Ausnahme von der Phasenregel in
/// `src/AGENTS.md`, „Antwortkompression und Phasenlisten“). Rechte wie das Detail; das BR-Gerät
/// liest nur den eigenen Raum (fremd 404). Auch ein stornierter oder aufgelöster Raum liefert
/// seine Reihe.
pub async fn verlauf(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Bereitstellungsraeume>,
    PfadParam((_eid, br_id)): PfadParam<(i64, i64)>,
) -> Result<Json<Vec<BrVerlaufEintrag>>, AppError> {
    stelle::fordere_stelle(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum, br_id)?;
    let einsatz_id = ctx.einsatz.id;
    br_repo::laden(&state.pool, einsatz_id, br_id).await?;
    Ok(Json(
        belegung_repo::verlauf(&state.pool, einsatz_id, br_id).await?,
    ))
}

/// GET /api/incidents/{id}/staging-areas/{bid}/expected — erwartete Kräfte aus
/// Nachforderungen mit Ziel = dieser Raum (LLH-1387, design.md D1–D3): Rechte wie das Detail und
/// dazu die Freigabe Nachforderungen (403 vor jedem Lesen); das BR-Gerät nur am eigenen Raum
/// (fremd 404). Ohne Freitexte außer Art und Rufnamen (`nachforderung::erwartet`).
pub async fn erwartet(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Bereitstellungsraeume>,
    PfadParam((_eid, br_id)): PfadParam<(i64, i64)>,
) -> Result<Json<Vec<crate::nachforderung::erwartet::ErwarteteKraft>>, AppError> {
    stelle::fordere_stelle(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum, br_id)?;
    // Leseweg: erwartete Kräfte.
    ctx.fordere_zielmodul::<Nachforderungen>(&state.pool)
        .await?;
    let einsatz_id = ctx.einsatz.id;
    br_repo::laden(&state.pool, einsatz_id, br_id).await?;
    Ok(Json(
        crate::nachforderung::erwartet::fuer_raum(&state.pool, einsatz_id, br_id).await?,
    ))
}

/// Query von `…/stamm-treffer` (LLH-1300).
#[derive(Debug, Deserialize)]
pub struct StammTrefferParams {
    pub suche: Option<String>,
}

/// GET /api/incidents/{id}/staging-areas/{bid}/master-data-matches?suche=… — Einheiten-Vorlagen
/// der Organisation als Treffer für „Eintreffen buchen“ (LLH-1300, design.md D2): Rechte wie das
/// Detail, das BR-Gerät nur am eigenen Raum (fremd 404). Kein Recht an den Stammdaten nötig; die
/// Projektion nennt nur Namen und Funkrufnamen, ab drei Zeichen, höchstens zehn.
pub async fn stamm_treffer(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Bereitstellungsraeume>,
    PfadParam((_eid, br_id)): PfadParam<(i64, i64)>,
    Query(params): Query<StammTrefferParams>,
) -> Result<Json<Vec<crate::bereitstellungsraum::stamm_treffer::StammTreffer>>, AppError> {
    use crate::bereitstellungsraum::stamm_treffer;
    let suche = stamm_treffer::check_suche(params.suche.as_deref())?;
    stelle::fordere_stelle(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum, br_id)?;
    let einsatz_id = ctx.einsatz.id;
    br_repo::laden(&state.pool, einsatz_id, br_id).await?;
    let Some(suche) = suche else {
        return Ok(Json(Vec::new()));
    };
    Ok(Json(
        stamm_treffer::suchen(&state.pool, einsatz_id, ctx.einsatz.org_id, &suche).await?,
    ))
}

#[derive(Debug, Deserialize)]
pub struct PatchBody {
    pub bezeichnung: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub abschnitt_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub standort: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub notiz: Option<Option<String>>,
    /// Koordinate (LLH-1107): fehlt = unverändert, `null` = entfernen.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lon: Option<Option<f64>>,
    /// Optimistisches Lock (LLH-1920, Muster UHS): der beim Öffnen gelesene `geaendert_at`.
    /// Stimmt er nicht mehr → 409. Fehlt er (Lagekarte, „Meine Änderung übernehmen“), wird
    /// ohne Prüfung geschrieben.
    pub basis_geaendert_at: Option<String>,
    /// Altwert des Orts (LLH-2745, Feld-CAS): der Kartenweg vergleicht nur die Koordinate.
    #[serde(default)]
    pub erwartet: Option<super::OrtErwartet>,
}

/// PATCH /api/incidents/{id}/staging-areas/{bid}
/// KEIN ETB-Eintrag, auch nicht für die Koordinate (LLH-1107, design.md D2): die Verortung geht
/// live über das Ereignis `bereitstellungsraum`. SSE.
pub async fn update(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Bereitstellungsraeume>,
    PfadParam((_eid, br_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PatchBody>,
) -> Result<Json<BrAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let bezeichnung = pflicht_max_tri(body.bezeichnung.as_deref(), "Bezeichnung", BEZEICHNUNG_MAX)?;
    let standort = optional_max_tri(body.standort, "Standort", STANDORT_MAX)?;
    let notiz = optional_max_tri(body.notiz, "Notiz", NOTIZ_MAX)?;
    let erwartet = body.erwartet.unwrap_or_default();
    let ort = super::ort_altwerte(
        (erwartet.lat, erwartet.lon),
        (body.lat.is_some(), body.lon.is_some()),
        ("lat", "lon"),
    )?;

    let daten = PatchDaten {
        bezeichnung: bezeichnung.as_deref(),
        abschnitt_id: body.abschnitt_id,
        standort: standort.as_ref().map(|o| o.as_deref()),
        notiz: notiz.as_ref().map(|o| o.as_deref()),
        lat: body.lat,
        lon: body.lon,
        basis_geaendert_at: body.basis_geaendert_at.as_deref(),
    };
    // Storniert und aufgelöst (409), fremd (404) und das Koordinatenpaar (422) prüft `update_tx` gegen den
    // Stand dieser Transaktion.
    let nachher = crate::write_retry!(&state.pool, |conn| {
        br_repo::update_tx(conn, einsatz_id, br_id, ctx.benutzer.id, &daten, &ort).await
    })?;
    sse_br(&state, einsatz_id, br_id);
    Ok(Json(nachher))
}

#[derive(Debug, Deserialize)]
pub struct StatusBody {
    pub status: String,
}

/// POST /api/incidents/{id}/staging-areas/{bid}/status
/// ETB-Spur bei → aktiv und → aufgeloest. SSE.
pub async fn status_wechsel(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Bereitstellungsraeume>,
    PfadParam((_eid, br_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<StatusBody>,
) -> Result<Json<BrAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let sicht = stelle::sicht(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum);
    stelle::fordere_stelle(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum, br_id)?;
    let status = parse_enum(BrStatus::parse, &body.status, "Unbekannter Status")?;
    // Ein BR-Gerät nimmt seinen Raum nur in Betrieb (LFH-1042); Auflösen bleibt bei der Leitung.
    if sicht != stelle::Sicht::Alle && status != BrStatus::Aktiv {
        return Err(AppError::Forbidden);
    }
    let vorher = br_repo::laden(&state.pool, einsatz_id, br_id).await?;
    if vorher.storniert_at.is_some() {
        return Err(AppError::Conflict(
            "Stornierter BR kann nicht geändert werden".into(),
        ));
    }
    // F06/LFH-244 Tier-A: Status-UPDATE + System-ETB-Eintrag atomar in EINER Tx
    // (BEGIN IMMEDIATE + Retry). Der ETB-Text ist aus `vorher` berechenbar — die
    // Bezeichnung ändert sich beim Status-Wechsel nicht, daher kein In-Tx-Reload nötig.
    // darf_uebergehen/Belegungs-Vorbedingung prüft `setze_status_tx` in der Tx; SSE erst
    // nach dem Commit (Reinheits-Kontrakt).
    let etb_text = crate::bereitstellungsraum::etb_text_status(&vorher.bezeichnung, &body.status);
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (nachher, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let nachher =
            br_repo::setze_status_tx(conn, einsatz_id, br_id, &body.status, ctx.benutzer.id)
                .await?;
        let etb_id = match &etb_text {
            Some(text) => Some(
                crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, text)
                    .await?,
            ),
            None => None,
        };
        Ok((nachher, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, etb_id);
    sse_br(&state, einsatz_id, br_id);
    Ok(Json(nachher))
}

/// DELETE /api/incidents/{id}/staging-areas/{bid}
/// Soft-Delete. KEIN ETB. SSE.
pub async fn stornieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Bereitstellungsraeume>,
    PfadParam((_eid, br_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    br_repo::storniere(&state.pool, einsatz_id, br_id, ctx.benutzer.id).await?;
    sse_br(&state, einsatz_id, br_id);
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct BelegungBody {
    pub objekt_typ: String,
    pub objekt_id: i64,
    pub art: String,
    pub notiz: Option<String>,
    /// Nur bei `wechsel`: der Raum, aus dem verlegt wird. Steht die Kraft inzwischen woanders,
    /// ist der Wechsel 409 (LLH-1521).
    pub von_br_id: Option<i64>,
}

/// POST /api/incidents/{id}/staging-areas/{bid}/occupancy
/// ETB bei Eintritt/Austritt/Wechsel mit realen Namen. SSE.
pub async fn belegung(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Bereitstellungsraeume>,
    PfadParam((_eid, br_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<BelegungBody>,
) -> Result<(StatusCode, Json<BrBelegungAnzeige>), AppError> {
    // `{bid}` ist bei jeder Art der eigene Raum des Geräts (Ziel von Eintritt und Wechsel, Quelle
    // des Austritts); ein Wechsel hinaus trägt den fremden Raum und ist damit 404 (LFH-1042).
    stelle::fordere_stelle(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum, br_id)?;
    let einsatz_id = ctx.einsatz.id;
    let notiz = optional_max(body.notiz, "Notiz", BELEGUNG_NOTIZ_MAX)?;

    let belegt = belegung_repo::belege_mit_folgen(
        &state.pool,
        einsatz_id,
        br_id,
        &body.objekt_typ,
        body.objekt_id,
        &body.art,
        notiz.as_deref(),
        body.von_br_id,
        ctx.benutzer.id,
    )
    .await?;
    let event = belegt.ereignis;

    // ETB-Spur (nicht pseudonym): Objektname laden und ETB schreiben. Ein Austritt nach einem
    // Abruf ist das Ausrücken und nennt dessen Ziel und den mit ausgetretenen Verband (LLH-1085,
    // design.md D8/D12).
    let br = br_repo::laden(&state.pool, einsatz_id, br_id).await?;
    let mitgenommen: Vec<String> = belegt.mitgenommen.iter().map(|(_, n)| n.clone()).collect();
    if let Some(etb_text) = belegungs_etb_text(
        &state.pool,
        einsatz_id,
        &br.bezeichnung,
        &event,
        belegt
            .vorher_abruf
            .as_ref()
            .map(|a| (a.ziel_anzeige.as_deref(), &mitgenommen[..])),
    )
    .await?
    {
        super::etb_system_degradiert(&state, einsatz_id, ctx.benutzer.id, &etb_text).await;
    }

    sse_br(&state, einsatz_id, br_id);
    // Kräfte-Ansichten (Einheiten/Fahrzeuge) live refetchen lassen: zusätzliches
    // objekt-typ-spezifisches SSE-Event (typisiert via `LiveEvent`, analog `person` in UHS).
    let objekt_event = match event.objekt_typ.as_str() {
        "einheit" => Some(LiveEvent::Einheit),
        "fahrzeug" => Some(LiveEvent::Fahrzeug),
        _ => None,
    };
    if let Some(ev) = objekt_event {
        let data = serde_json::json!({ "einsatz_id": einsatz_id, "objekt_id": event.objekt_id })
            .to_string();
        state.live.publiziere_event(einsatz_id, ev, data);
    }
    for (einheit_id, _) in &belegt.mitgenommen {
        super::einsatz_einheit::sse_einheit(&state, einsatz_id, *einheit_id);
    }
    Ok((StatusCode::CREATED, Json(event)))
}

/// POST /api/incidents/{id}/staging-areas/{bid}/occupancy/{belegung_id}/undo —
/// einen Austritt zurücknehmen (LLH-1924, Spec `bereitstellungsraum-belegung`, „Austritt
/// zurücknehmen“, design.md D3). Rechte wie das Austragen, auch am Gerät des Raums. ETB und Live
/// wie eine Belegung.
pub async fn belegung_zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Bereitstellungsraeume>,
    PfadParam((_eid, br_id, belegung_id)): PfadParam<(i64, i64, i64)>,
) -> Result<(StatusCode, Json<BrBelegungAnzeige>), AppError> {
    stelle::fordere_stelle(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum, br_id)?;
    let einsatz_id = ctx.einsatz.id;
    let event = belegung_repo::nimm_austritt_zurueck(
        &state.pool,
        einsatz_id,
        br_id,
        belegung_id,
        ctx.benutzer.id,
    )
    .await?;
    let br = br_repo::laden(&state.pool, einsatz_id, br_id).await?;
    if let Some(etb_text) =
        belegungs_etb_text(&state.pool, einsatz_id, &br.bezeichnung, &event, None).await?
    {
        super::etb_system_degradiert(&state, einsatz_id, ctx.benutzer.id, &etb_text).await;
    }
    sse_br(&state, einsatz_id, br_id);
    let objekt_event = match event.objekt_typ.as_str() {
        "einheit" => LiveEvent::Einheit,
        _ => LiveEvent::Fahrzeug,
    };
    let data =
        serde_json::json!({ "einsatz_id": einsatz_id, "objekt_id": event.objekt_id }).to_string();
    state.live.publiziere_event(einsatz_id, objekt_event, data);
    Ok((StatusCode::CREATED, Json(event)))
}

/// POST /api/incidents/{id}/staging-areas/{bid}/dispatch — eine Kraft aus dem Raum abrufen,
/// optional mit Ziel-Abschnitt (Unterstellung) und Auftrag, auf Wunsch gleich ausgerückt (LLH-1085,
/// design.md D2, D6–D11, D15). Belegung, Unterstellung, Auftrag samt Anordnung und genau ein
/// ETB-Eintrag entstehen in EINER Transaktion. Das BR-Gerät erreicht die Route nicht (fehlt in
/// seiner Routenliste, D2).
pub async fn abruf(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Bereitstellungsraeume>,
    PfadParam((_eid, br_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<BrAbrufEingabe>,
) -> Result<(StatusCode, Json<BrAbrufErgebnis>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let auftrag_text = trimme(body.auftrag_text);
    // Rechte der Zielmodule vor jedem Lesen (D7, Muster `meldung::auftrag_erteilen`).
    if body.abschnitt_id.is_some() {
        ctx.fordere_zielmodul_schreiben::<Einheiten>(&state.pool)
            .await?;
    }
    if auftrag_text.is_some() {
        ctx.fordere_zielmodul_schreiben::<Auftraege>(&state.pool)
            .await?;
    }
    stelle::fordere_stelle(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum, br_id)?;
    // Felder für sich (400).
    let typ = parse_enum(ObjektTyp::parse, &body.objekt_typ, "Unbekannter objekt_typ")?;
    if let Some(text) = auftrag_text.as_deref() {
        hoechstens(text, "Auftragstext", crate::auftrag::AUFTRAG_TEXT_MAX)?;
    }
    // Kraft und Abschnitt im Einsatz (404) vor dem Validator: dessen Empfängerprüfung meldete eine
    // fremde Kraft als 400 (D6).
    check_kraft_im_einsatz(&state.pool, einsatz_id, typ, body.objekt_id).await?;
    let abschnitt = match body.abschnitt_id {
        Some(abschnitt_id) => {
            let name: String = sqlx::query_scalar(
                "SELECT name FROM einsatzabschnitt WHERE id = ? AND einsatz_id = ?",
            )
            .bind(abschnitt_id)
            .bind(einsatz_id)
            .fetch_optional(&state.pool)
            .await?
            .ok_or(AppError::NotFound)?;
            Some((abschnitt_id, name))
        }
        None => None,
    };
    if typ == ObjektTyp::Fahrzeug && abschnitt.is_some() {
        return Err(AppError::UnprocessableEntity(
            "Ein Fahrzeug ohne Einheit hat keine Unterstellung; Abruf ohne Abschnitt".into(),
        ));
    }

    // Auftrag über die gemeinsame Validierung mit der Vorgabefrist der direkten Erfassung (D9).
    let now = crate::zeit::jetzt();
    let einst = crate::einsatz::einstellungen::laden_oder_default(&state.pool, einsatz_id).await?;
    let org_einst =
        crate::org::einstellungen::laden_oder_default(&state.pool, ctx.einsatz.org_id).await?;
    let validiert = match auftrag_text {
        Some(text) => {
            let (einheit_id, fahrzeug_id) = match typ {
                ObjektTyp::Einheit => (Some(body.objekt_id), None),
                ObjektTyp::Fahrzeug => (None, Some(body.objekt_id)),
            };
            let neu = crate::auftrag::NeuerAuftrag {
                auftrag_text: text,
                absicht: None,
                lage: None,
                ort: abschnitt.as_ref().map(|(_, name)| name.clone()),
                ort_lat: None,
                ort_lon: None,
                zeit: None,
                mittel: None,
                verbindung: None,
                sicherheit: None,
                weg: None,
                prioritaet: None,
                richtung: None,
                frist_at: None,
                erledigungsfrist_at: None,
                erteilt_at: None,
                empfaenger: vec![crate::auftrag::EmpfaengerEingabeReq {
                    empfaenger_typ: typ.as_str().into(),
                    abschnitt_id: None,
                    einheit_id,
                    person_id: None,
                    fahrzeug_id,
                    funktion_text: None,
                    funktion: None,
                    extern_kategorie: None,
                    extern_bezeichnung: None,
                }],
            };
            let frist = crate::einsatz::effektiv::effektive_auftrag_quittierung_frist_min(
                &einst, &org_einst,
            );
            Some(
                crate::auftrag::validate_neuer_auftrag(&state.pool, einsatz_id, &neu, &now, frist)
                    .await?,
            )
        }
        None => None,
    };
    let auftrag_daten = validiert.as_ref().map(|v| v.daten());
    let daten = AbrufDaten {
        objekt_typ: typ,
        objekt_id: body.objekt_id,
        abschnitt: abschnitt.as_ref().map(|(id, name)| (*id, name.as_str())),
        auftrag: auftrag_daten.as_ref(),
        ausgerueckt: body.ausgerueckt,
    };
    let startwerte = Startwerte {
        auftrag: einst.auftrag_startwert(),
        etb: einst.etb_startwert(),
        auto_etb: crate::einsatz::effektiv::effektiv_auto_etb_aktiv(&einst, &org_einst),
    };
    let (ergebnis, etb_id, hinweise) = crate::write_retry!(&state.pool, |conn| {
        let ergebnis =
            abruf::abruf_tx(conn, einsatz_id, br_id, &daten, startwerte, ctx.benutzer.id).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwerte.etb,
            &ergebnis.etb_text(),
        )
        .await?;
        // Eine als ablösende geplante Einheit ist abgerufen (LLH-1131), auch als Untereinheit
        // eines geplanten Verbands (LLH-1509); mitgenommene Untereinheiten zählen nicht, wie
        // beim Verband nur der Knoten.
        let hinweise = match typ {
            ObjektTyp::Einheit => {
                crate::abloesung::hinweis::anlaesse_tx(
                    conn,
                    einsatz_id,
                    body.objekt_id,
                    crate::benachrichtigung::BenachrichtigungBezugTyp::AbloeserAbgerufen,
                    ctx.benutzer.id,
                )
                .await?
            }
            ObjektTyp::Fahrzeug => Vec::new(),
        };
        Ok((ergebnis, etb_id, hinweise))
    })?;

    // Live nach dem Commit (D15).
    state.live.publiziere(einsatz_id, etb_id);
    super::abloesung::publish_kopplung(&state.pool, &state.live, einsatz_id, &[], &hinweise).await;
    sse_br(&state, einsatz_id, br_id);
    sse_kraefte(
        &state,
        einsatz_id,
        typ,
        body.objekt_id,
        &ergebnis.mitgenommen,
    );
    // Der Ziel-Abschnitt ändert den Abschnitt der Einheit, den die Zeilen ihrer versorgten
    // Personen per Join tragen (LLH-1682).
    if typ == ObjektTyp::Einheit && abschnitt.is_some() {
        super::einsatz_person::sse_versorgte_personen(&state, einsatz_id, &[body.objekt_id]).await;
    }
    if let Some(auftrag_id) = ergebnis.auftrag_id {
        crate::auftrag::nach_erteilung(&state, einsatz_id, auftrag_id, ctx.benutzer.id, &now)
            .await?;
    }
    let abruf = belegung_repo::laden(&state.pool, einsatz_id, ergebnis.abruf_id).await?;
    Ok((
        StatusCode::CREATED,
        Json(BrAbrufErgebnis {
            abruf,
            mitgenommen: ergebnis.mitgenommen.iter().map(|(id, _)| *id).collect(),
            auftrag_id: ergebnis.auftrag_id,
            auftrag_nr: ergebnis.auftrag_nr,
        }),
    ))
}

/// POST /api/incidents/{id}/staging-areas/{bid}/dispatch/void — einen Abruf
/// zurücknehmen, samt der mit abgerufenen Untereinheiten (LLH-1085, design.md D13). Unterstellung
/// und Auftrag bleiben, darum nur das BR-Schreibrecht (D7). Ereignisse und ETB in EINER
/// Transaktion.
pub async fn abruf_aufheben(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Bereitstellungsraeume>,
    PfadParam((_eid, br_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<BrAbrufAufhebenEingabe>,
) -> Result<Json<BrBelegungAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    stelle::fordere_stelle(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum, br_id)?;
    let typ = parse_enum(ObjektTyp::parse, &body.objekt_typ, "Unbekannter objekt_typ")?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (ergebnis, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let ergebnis = abruf::aufheben_tx(
            conn,
            einsatz_id,
            br_id,
            typ,
            body.objekt_id,
            ctx.benutzer.id,
        )
        .await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &ergebnis.etb_text(),
        )
        .await?;
        Ok((ergebnis, etb_id))
    })?;
    state.live.publiziere(einsatz_id, etb_id);
    sse_br(&state, einsatz_id, br_id);
    sse_kraefte(
        &state,
        einsatz_id,
        typ,
        body.objekt_id,
        &ergebnis.mitgenommen,
    );
    Ok(Json(
        belegung_repo::laden(&state.pool, einsatz_id, ergebnis.ereignis_id).await?,
    ))
}

/// Live `einheit` je betroffener Einheit bzw. `fahrzeug` für ein einheitenloses Fahrzeug
/// (LLH-1085, design.md D15).
fn sse_kraefte(
    state: &AppState,
    einsatz_id: i64,
    typ: ObjektTyp,
    objekt_id: i64,
    mitgenommen: &[(i64, String)],
) {
    match typ {
        ObjektTyp::Einheit => super::einsatz_einheit::sse_einheit(state, einsatz_id, objekt_id),
        ObjektTyp::Fahrzeug => super::einsatz_fahrzeug::sse_fahrzeug(state, einsatz_id, objekt_id),
    }
    for (einheit_id, _) in mitgenommen {
        super::einsatz_einheit::sse_einheit(state, einsatz_id, *einheit_id);
    }
}

/// Kraft gehört zum Einsatz, sonst 404 (D6); aufgelöst, entlassen und „im Raum“ prüft die
/// Transaktion.
async fn check_kraft_im_einsatz(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
    typ: ObjektTyp,
    objekt_id: i64,
) -> Result<(), AppError> {
    let sql = match typ {
        ObjektTyp::Einheit => "SELECT 1 FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
        ObjektTyp::Fahrzeug => "SELECT 1 FROM einsatz_fahrzeug WHERE id = ? AND einsatz_id = ?",
    };
    sqlx::query_scalar::<_, i64>(sql)
        .bind(objekt_id)
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(())
}

/// POST /api/incidents/{id}/staging-areas/{bid}/arrival — eine bekannte Kraft oder
/// eine unangemeldete Kraft einbuchen (LLH-1075, design.md D1–D12, Spec
/// `bereitstellungsraum-belegung`). `EinsatzSchreibfreigabe`, weil ein Replay auch nach dem
/// Abschluss des Einsatzes antworten muss (D8); `fordere_aktiv` folgt erst nach dem Replay.
pub async fn eintreffen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibfreigabe<Bereitstellungsraeume>,
    headers: HeaderMap,
    PfadParam((_eid, br_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<EintreffenEingabe>,
) -> Result<(StatusCode, Json<EintreffenErgebnis>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Felder für sich (400, auch der Erfassungszeitpunkt), dann der Zusammenhang „beides“ (422),
    // vor allem anderen (D2).
    let client_id = support::parse_client_id(body.client_id.as_deref())?;
    let zeitpunkt = support::meldezeitpunkt(body.zeitpunkt_at.as_deref(), chrono::Utc::now())?;
    let erfassung = eintreffen::check(&body)?;
    // Fremder Raum am Gerät: 404 vor jedem Schreiben (D7).
    stelle::fordere_stelle(ctx.geraet.as_ref(), Bindungsart::Bereitstellungsraum, br_id)?;
    // Eine unangemeldete Kraft oder eine aus den Stammdaten (LLH-1300) legt Einheit und Fahrzeuge
    // an: deren Rechte, 403 vor dem Schreiben.
    if erfassung.is_neuanlage() {
        ctx.fordere_zielmodul_schreiben::<Einheiten>(&state.pool)
            .await?;
        ctx.fordere_zielmodul_schreiben::<Fahrzeuge>(&state.pool)
            .await?;
    }
    // Der Verweis auf eine Nachforderung schreibt an der Einheit und liest die Nachforderung
    // (LLH-1387 D4): beide Rechte, 403 vor jedem Lesen. Ein Fahrzeug wird dabei zur Einheit
    // (LLH-1444); das Recht dafür ist wie bei „Als eigene Einheit führen“ das an den Einheiten.
    if body.nachforderung_id.is_some() {
        // Leseweg: der Bezug liest die Nachforderung.
        ctx.fordere_zielmodul::<Nachforderungen>(&state.pool)
            .await?;
        ctx.fordere_zielmodul_schreiben::<Einheiten>(&state.pool)
            .await?;
    }
    support::fordere_offline_queue_benutzer(&headers, &ctx.benutzer)?;
    // Replay vor dem Aktiv-Gate und vor jeder Zustandsprüfung (D8).
    if let Some(cid) = client_id.as_deref() {
        if let Some(b) = belegung_repo::mit_client_id(&state.pool, einsatz_id, cid).await? {
            return eintreffen_replay(&state, &ctx, br_id, b).await;
        }
    }
    ctx.fordere_aktiv()?;
    let eingang = crate::zeit::jetzt();
    let rahmen = Rahmen {
        einsatz_id,
        org_id: ctx.einsatz.org_id,
        br_id,
        benutzer_id: ctx.benutzer.id,
        zeitpunkt_at: &zeitpunkt,
        eingang_at: &eingang,
        client_id: client_id.as_deref(),
        etb_startwert: etb_startwert(&state.pool, einsatz_id).await?,
    };
    let gebucht = match crate::write_retry!(&state.pool, |conn| {
        eintreffen::eintreffen_tx(conn, &rahmen, &erfassung, body.nachforderung_id).await
    }) {
        Ok(g) => g,
        Err(fehler) => {
            // Rennen zweier Tabs: der Unique-Fehler rollt die ganze Buchung zurück; danach den
            // Gewinner lesen (Muster `meldung::repo::anlegen_idempotent`).
            if let Some(cid) = client_id.as_deref() {
                if let Some(b) = belegung_repo::mit_client_id(&state.pool, einsatz_id, cid).await? {
                    return eintreffen_replay(&state, &ctx, br_id, b).await;
                }
            }
            return Err(fehler);
        }
    };
    notify_eintreffen(&state, einsatz_id, br_id, &gebucht).await?;
    // Alle angeforderten Kräfte da: die Nachforderung ist eingetroffen (LLH-2296).
    if let (true, Some(nid)) = (gebucht.nachforderung_eingetroffen, gebucht.nachforderung_id) {
        super::nachforderung::nach_eintreffen_am_raum(&state, nid, ctx.benutzer.id).await?;
    }
    let ergebnis = gebucht
        .ergebnis(&state.pool, einsatz_id, erfassung.is_unangemeldet())
        .await?;
    Ok((StatusCode::CREATED, Json(ergebnis)))
}

/// Wiederholung einer schon gebuchten Erfassung (D8): gleicher Raum → das gespeicherte Ergebnis,
/// anderer Raum 422, die Erfassung einer anderen Person am Gerät 409 (LFH-892). Live und
/// Benachrichtigung der Meldung stellt `live_publikation_sicherstellen` nach, nur falls noch offen.
async fn eintreffen_replay(
    state: &AppState,
    ctx: &EinsatzKontext,
    br_id: i64,
    belegung: BrBelegungAnzeige,
) -> Result<(StatusCode, Json<EintreffenErgebnis>), AppError> {
    if belegung.br_id != br_id {
        return Err(AppError::UnprocessableEntity(
            "client_id gehört zu einem Eintreffen in einem anderen Bereitstellungsraum".into(),
        ));
    }
    if ctx.geraet.is_some() && belegung.erfasst_von != ctx.benutzer.id {
        return Err(AppError::Conflict("client_id bereits vergeben".into()));
    }
    let ergebnis = eintreffen::reconstruct(&state.pool, belegung).await?;
    if let Some(meldung_id) = ergebnis.meldung_id {
        notify_meldung(state, meldung_id).await?;
    }
    Ok((StatusCode::CREATED, Json(ergebnis)))
}

/// Live nach dem Commit (D12): ETB, Raum, Einheit und Fahrzeuge, Personen aus dem Fan-out, die
/// Ablösung bei begonnener Schicht (LLH-1128), bei unangemeldet das Meldungsbündel samt
/// Benachrichtigung und Auto-Frist-Erinnerung.
async fn notify_eintreffen(
    state: &AppState,
    einsatz_id: i64,
    br_id: i64,
    g: &Gebucht,
) -> Result<(), AppError> {
    state.live.publiziere(einsatz_id, g.etb_id);
    sse_br(state, einsatz_id, br_id);
    if let Some(einheit_id) = g.einheit_id {
        super::einsatz_einheit::sse_einheit(state, einsatz_id, einheit_id);
    }
    // Die Nachforderung nennt die verknüpfte Einheit (LLH-1387 D4).
    if g.nachforderung_id.is_some() {
        super::nachforderung::sse(state, einsatz_id);
    }
    // Eine unangemeldete Kraft bringt neue Fahrzeuge; ein bekanntes Fahrzeug steht im Raum oder
    // ist zur Einheit geworden (LLH-1444).
    if g.meldung_id.is_some() || g.objekt_typ == ObjektTyp::Fahrzeug || g.als_einheit {
        for ef_id in &g.fahrzeug_ids {
            super::einsatz_fahrzeug::sse_fahrzeug(state, einsatz_id, *ef_id);
        }
    }
    // Aus einer Vorlage gebildet (LLH-1300): Untereinheiten, Fahrzeuge und Räume, aus denen ein
    // freies Fahrzeug dabei ausgetreten ist (LLH-1288).
    for einheit_id in &g.gebildet.untereinheiten {
        super::einsatz_einheit::sse_einheit(state, einsatz_id, *einheit_id);
    }
    for ef_id in &g.gebildet.fahrzeuge {
        super::einsatz_fahrzeug::sse_fahrzeug(state, einsatz_id, *ef_id);
    }
    for raum in &g.gebildet.raeume {
        if *raum != br_id {
            sse_br(state, einsatz_id, *raum);
        }
    }
    for ep_id in &g.personen {
        super::einsatz_personal::sse_personal(&state.live, einsatz_id, *ep_id);
    }
    // Das Eintreffen hat die Schicht der Einheit begonnen (LLH-1128); eine geplante ablösende
    // Einheit ist am Raum eingetroffen (LLH-1131).
    super::abloesung::publish_kopplung(
        &state.pool,
        &state.live,
        einsatz_id,
        &g.abloesung,
        &g.hinweise,
    )
    .await;
    if let Some(meldung_id) = g.meldung_id {
        notify_meldung(state, meldung_id).await?;
    }
    Ok(())
}

/// Meldungsbündel genau einmal (Marker `live_published_at`) und die Auto-Frist-Erinnerung mit
/// eigenem Titel „Unangemeldete Kraft #n unbestätigt“ (design.md D5).
async fn notify_meldung(state: &AppState, meldung_id: i64) -> Result<(), AppError> {
    let jetzt = crate::zeit::jetzt();
    let meldung = crate::meldung::repo::laden(&state.pool, meldung_id, &jetzt).await?;
    crate::meldung::live_publikation_sicherstellen(state, &meldung).await?;
    crate::meldung::auto_frist_erinnerung_sicherstellen(
        state,
        &meldung,
        crate::meldung::AutoFristHerkunft::UnangemeldeteKraft,
    )
    .await?;
    Ok(())
}

/// Erstellt den ETB-Text für ein Belegungs-Event mit realem Objektnamen.
/// `ausgerueckt`: bei einem Austritt nach einem Abruf dessen Ziel und die mit ausgetretenen
/// Untereinheiten (LLH-1085, design.md D8).
async fn belegungs_etb_text(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
    br_bezeichnung: &str,
    event: &BrBelegungAnzeige,
    ausgerueckt: Option<(Option<&str>, &[String])>,
) -> Result<Option<String>, AppError> {
    // `belege()` hat die Objekt-Existenz bereits geprüft; ein fehlender Name
    // wäre ein inkonsistenter Zustand → NotFound statt leerer ETB-Text.
    let obj_name = match event.objekt_typ.as_str() {
        "einheit" => sqlx::query_scalar::<_, String>(
            "SELECT name FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
        )
        .bind(event.objekt_id)
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await?
        .ok_or(AppError::NotFound)?,
        "fahrzeug" => sqlx::query_scalar::<_, String>(concat!(
            "SELECT ",
            crate::fahrzeug::funkrufname_anzeige_sql!("ef"),
            " FROM einsatz_fahrzeug ef WHERE ef.id = ? AND ef.einsatz_id = ?",
        ))
        .bind(event.objekt_id)
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await?
        .ok_or(AppError::NotFound)?,
        _ => return Ok(None),
    };

    let text = match event.art.as_str() {
        // Rücknahme eines Austritts (LLH-1924): kein neues Eintreffen.
        "eintritt" if event.ruecknahme_von.is_some() => format!(
            "{} wieder im Bereitstellungsraum {}: Austragen zurückgenommen",
            obj_name, br_bezeichnung
        ),
        "eintritt" => crate::bereitstellungsraum::etb_text_eintritt(&obj_name, br_bezeichnung),
        "wechsel" => format!(
            "{} wechselt zu Bereitstellungsraum {}",
            obj_name, br_bezeichnung
        ),
        "austritt" => match ausgerueckt {
            Some((ziel, mitgenommen)) => crate::bereitstellungsraum::etb_text_ausgerueckt(
                &obj_name,
                mitgenommen,
                br_bezeichnung,
                ziel,
            ),
            None => format!(
                "{} verlässt Bereitstellungsraum {}",
                obj_name, br_bezeichnung
            ),
        },
        _ => return Ok(None),
    };
    Ok(Some(text))
}
