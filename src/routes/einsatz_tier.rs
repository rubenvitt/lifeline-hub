use crate::app::AppState;
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::Tiere;
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::live::LiveEvent;
use crate::person::repo as person_repo; // Org-Isolation der Halter-FK (404 bei fremder Person)
use crate::routes::support::{
    deserialize_optional_field, parse_enum, parse_enum_opt, pruefe_koordinate, trimme, trimme_tri,
};
use crate::tier::{
    darf_uebergehen, registrier_anzeige, repo as tier_repo, AbschlussGrund, Spezies, TierAnzeige,
    TierGeschlecht, TierMarker, TierStatus,
};
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;

// ---------- ETB-/SSE-Helfer (lokales Muster wie in anderen Routen) ----------

/// Dediziertes `tier`-SSE-Event OHNE sensible Payload (nur einsatz_id + tier_id);
/// Clients refetchen.
pub(crate) fn sse_tier(state: &AppState, einsatz_id: i64, tier_id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Tier, "tier_id", tier_id);
}

// ============================== Routen ==============================

#[derive(Debug, Deserialize)]
pub struct ListeParams {
    pub status: Option<String>,
    pub spezies: Option<String>,
    pub halter_person_id: Option<i64>,
}

/// GET /api/incidents/{id}/animals/marker — Tiere der Lagekarte ohne Halter, Kennzeichnung,
/// Notiz und Fundort-Text (LLH-2492). Gleiches Gate wie die Liste.
pub async fn marker(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Tiere>,
) -> Result<Json<Vec<TierMarker>>, AppError> {
    Ok(Json(tier_repo::marker(&state.pool, ctx.einsatz.id).await?))
}

/// GET /api/incidents/{id}/animals — Liste (Filter `?status=`, `?spezies=`, `?halter_person_id=`).
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Tiere>,
    Query(params): Query<ListeParams>,
) -> Result<Json<Vec<TierAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    parse_enum_opt(
        TierStatus::parse,
        params.status.as_deref(),
        "Unbekannter Status im Filter",
    )?;
    parse_enum_opt(
        Spezies::parse,
        params.spezies.as_deref(),
        "Unbekannte Spezies im Filter",
    )?;
    Ok(Json(
        tier_repo::liste(
            &state.pool,
            einsatz_id,
            params.status.as_deref(),
            params.spezies.as_deref(),
            params.halter_person_id,
        )
        .await?,
    ))
}

#[derive(Debug, Deserialize)]
pub struct AnlegenBody {
    /// Optional; Default `aktiv`. Erlaubt nur `aktiv` | `vermisst`.
    pub status: Option<String>,
    pub spezies: String,
    pub rasse_beschreibung: Option<String>,
    pub rufname: Option<String>,
    pub geschlecht: Option<String>,
    pub alter_geschaetzt: Option<i64>,
    pub farbe_beschreibung: Option<String>,
    pub kennzeichnung: Option<String>,
    pub groesse_gewicht: Option<String>,
    pub halter_person_id: Option<i64>,
    pub halter_kontakt: Option<String>,
    pub antreff_ort: Option<String>,
    /// Koordinate des Fundorts (WGS84), nur als Paar (LLH-1123); halbes Paar → 422.
    pub antreff_lat: Option<f64>,
    pub antreff_lon: Option<f64>,
    pub notiz: Option<String>,
}

/// POST /api/incidents/{id}/animals — Anlegen. Status ∈ {aktiv, vermisst}
/// (`abgeschlossen` → 422). Halter-Exklusivität → 422. Pseudonyme ETB-Spur + SSE.
pub async fn anlegen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Tiere>,
    JsonBody(body): JsonBody<AnlegenBody>,
) -> Result<(StatusCode, Json<TierAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Spezies (Pflicht) prüfen.
    parse_enum(
        Spezies::parse,
        &body.spezies,
        "Unbekannte oder fehlende Spezies",
    )?;
    // Status: Default aktiv; nur aktiv|vermisst erlaubt.
    let status = body.status.as_deref().unwrap_or("aktiv");
    if !matches!(status, "aktiv" | "vermisst") {
        return Err(AppError::UnprocessableEntity(
            "Beim Anlegen ist nur Status 'aktiv' oder 'vermisst' erlaubt".into(),
        ));
    }
    parse_enum_opt(
        TierGeschlecht::parse,
        body.geschlecht.as_deref(),
        "Unbekanntes Geschlecht",
    )?;
    // Halter-Exklusivität (zweite Verteidigungslinie zum DB-CHECK).
    if body.halter_person_id.is_some() && trimme(body.halter_kontakt.clone()).is_some() {
        return Err(AppError::UnprocessableEntity(
            "Halter-FK und Halter-Freitext schließen sich aus".into(),
        ));
    }
    pruefe_koordinate(
        body.antreff_lat,
        body.antreff_lon,
        "antreff_lat",
        "antreff_lon",
    )?;
    // Org-Isolation: gesetzte Halter-Person muss zu DIESEM Einsatz gehören (404 sonst).
    // Mustergleich zu `einsatz_uhs::platz_verfuegbarkeit` (Reservierungs-Ziel).
    if let Some(hp) = body.halter_person_id {
        person_repo::laden(&state.pool, einsatz_id, hp).await?;
    }

    let rasse = trimme(body.rasse_beschreibung);
    let rufname = trimme(body.rufname);
    let farbe = trimme(body.farbe_beschreibung);
    let kennzeichnung = trimme(body.kennzeichnung);
    let groesse = trimme(body.groesse_gewicht);
    let halter_kontakt = trimme(body.halter_kontakt);
    let antreff = trimme(body.antreff_ort);
    let notiz = trimme(body.notiz);

    // F06/LFH-244 Tier-A: Domänen-Write + System-ETB-Eintrag atomar in EINER Tx
    // (BEGIN IMMEDIATE + Retry). Der In-Tx-Reload liefert die frische Anzeige für ETB-Text
    // (Reg.-Nr. + Spezies) UND Response. SSE erst nach dem Commit.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (tier, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let (id, _reg) = tier_repo::anlegen_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            status,
            tier_repo::NeueDaten {
                spezies: &body.spezies,
                rasse_beschreibung: rasse.as_deref(),
                rufname: rufname.as_deref(),
                geschlecht: body.geschlecht.as_deref(),
                alter_geschaetzt: body.alter_geschaetzt,
                farbe_beschreibung: farbe.as_deref(),
                kennzeichnung: kennzeichnung.as_deref(),
                groesse_gewicht: groesse.as_deref(),
                halter_person_id: body.halter_person_id,
                halter_kontakt: halter_kontakt.as_deref(),
                antreff_ort: antreff.as_deref(),
                antreff_lat: body.antreff_lat,
                antreff_lon: body.antreff_lon,
                notiz: notiz.as_deref(),
            },
        )
        .await?;
        let tier = tier_repo::laden_tx(conn, einsatz_id, id).await?;
        // Pseudonyme ETB-Spur: nur Reg.-Nr. + Spezies (+ Status bei vermisst).
        let text =
            crate::tier::etb_text_erfasst(tier.registrier_nr, tier.spezies, status == "vermisst");
        let etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                .await?;
        Ok((tier, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_tier(&state, einsatz_id, tier.id);
    Ok((StatusCode::CREATED, Json(tier)))
}

/// GET /api/incidents/{id}/animals/{tid} — Detail (voller Datensatz). NICHT auditiert.
pub async fn detail(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Tiere>,
    PfadParam((_eid, tier_id)): PfadParam<(i64, i64)>,
) -> Result<Json<TierAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    Ok(Json(
        tier_repo::laden(&state.pool, einsatz_id, tier_id).await?,
    ))
}

#[derive(Debug, Deserialize)]
pub struct PatchBody {
    // Tri-State (LFH-266/F12): Feld absent = unverändert, `null` = leeren, Wert = setzen.
    // Die Halter-Felder weiter unten waren schon vorher tri-state und bleiben unberührt.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub rasse_beschreibung: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub rufname: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub geschlecht: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub alter_geschaetzt: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub farbe_beschreibung: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub kennzeichnung: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub groesse_gewicht: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub antreff_ort: Option<Option<String>>,
    /// Koordinate des Fundorts (LLH-1123): nur als Paar setzen oder leeren; der
    /// wirksame Zustand nach dem Patch wird geprüft (halbes Paar → 422).
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub antreff_lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub antreff_lon: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub notiz: Option<Option<String>>,
    /// `Some(null)` = explizit löschen; absent = unverändert.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub halter_person_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub halter_kontakt: Option<Option<String>>,
    /// Optimistisches Lock (LFH-299/F10): der beim Laden gelesene `geaendert_at`-Stand.
    /// Stimmt er nicht mehr → 409 statt stillem Overwrite. Fehlt er (Overwrite aus dem
    /// Konfliktdialog, Halter-Zuordnung aus der Personen-Detailseite), wird bewusst
    /// blind geschrieben.
    pub basis_geaendert_at: Option<String>,
    /// Altwert des Fundorts (LLH-2745, Feld-CAS): der Kartenweg vergleicht nur die Koordinate.
    #[serde(default)]
    pub erwartet: Option<TierErwartet>,
}

/// `erwartet` des Tiers: nur der Fundort (LLH-2745); andere Felder sind ein Feldfehler (400).
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TierErwartet {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub antreff_lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub antreff_lon: Option<Option<f64>>,
}

/// PATCH /api/incidents/{id}/animals/{tid} — Stammfelder (Identität, Halter,
/// Antreffort, Notiz). Halter-Exklusivität → 422. Storniert → 409. KEIN ETB
/// (Stammfelder sind nicht lagerelevant; vgl. E‑1-PATCH). SSE.
pub async fn aktualisieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Tiere>,
    PfadParam((_eid, tier_id)): PfadParam<(i64, i64)>,
    JsonBody(mut body): JsonBody<PatchBody>,
) -> Result<Json<TierAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    parse_enum_opt(
        TierGeschlecht::parse,
        body.geschlecht
            .as_ref()
            .and_then(|o| o.as_deref().map(str::trim).filter(|s| !s.is_empty())),
        "Unbekanntes Geschlecht",
    )?;
    let erwartet = body.erwartet.take().unwrap_or_default();
    let ort = super::ort_altwerte(
        (erwartet.antreff_lat, erwartet.antreff_lon),
        (body.antreff_lat.is_some(), body.antreff_lon.is_some()),
        ("antreff_lat", "antreff_lon"),
    )?;

    let vorher = tier_repo::laden(&state.pool, einsatz_id, tier_id).await?;
    if vorher.storniert_at.is_some() {
        return Err(AppError::Conflict(
            "Storniertes Tier kann nicht geändert werden".into(),
        ));
    }

    let kontakt_norm = body
        .halter_kontakt
        .map(|opt| opt.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));

    // Effektiven Halter-Zustand NACH dem Patch bestimmen (XOR als zweite
    // Verteidigungslinie zum DB-CHECK): ein Patch, der nur EIN Halter-Feld setzt,
    // während das andere bereits belegt ist, würde sonst beide setzen → DB-CHECK → 500.
    let effektiv_fk: Option<i64> = match body.halter_person_id {
        Some(opt) => opt,                // Some(Some(id)) = setzen, Some(None) = leeren
        None => vorher.halter_person_id, // unverändert
    };
    let effektiv_kontakt: Option<String> = match &kontakt_norm {
        Some(opt) => opt.clone(), // Some(Some(s)) = setzen, Some(None) = leeren
        None => vorher.halter_kontakt.clone(), // unverändert
    };
    if effektiv_fk.is_some() && effektiv_kontakt.is_some() {
        return Err(AppError::UnprocessableEntity(
            "Halter-FK und Halter-Freitext schließen sich aus".into(),
        ));
    }
    // Koordinate: wirksames Paar nach dem Patch prüfen (wie Schaden/UHS). Ein einzelnes
    // `antreff_lat: null` an einem verorteten Tier ergäbe ein halbes Paar → 422.
    pruefe_koordinate(
        body.antreff_lat.unwrap_or(vorher.antreff_lat),
        body.antreff_lon.unwrap_or(vorher.antreff_lon),
        "antreff_lat",
        "antreff_lon",
    )?;
    // Org-Isolation: ein gesetzter Halter-FK muss zu DIESEM Einsatz gehören (404 sonst).
    if let Some(Some(hp)) = body.halter_person_id {
        person_repo::laden(&state.pool, einsatz_id, hp).await?;
    }

    let geschlecht = trimme_tri(body.geschlecht);
    let rasse = trimme_tri(body.rasse_beschreibung);
    let rufname = trimme_tri(body.rufname);
    let farbe = trimme_tri(body.farbe_beschreibung);
    let kennzeichnung = trimme_tri(body.kennzeichnung);
    let groesse = trimme_tri(body.groesse_gewicht);
    let antreff = trimme_tri(body.antreff_ort);
    let notiz = trimme_tri(body.notiz);

    let tier = tier_repo::aktualisiere(
        &state.pool,
        einsatz_id,
        tier_id,
        ctx.benutzer.id,
        body.basis_geaendert_at.as_deref(),
        &ort,
        tier_repo::PatchDaten {
            rasse_beschreibung: rasse.as_ref().map(|o| o.as_deref()),
            rufname: rufname.as_ref().map(|o| o.as_deref()),
            geschlecht: geschlecht.as_ref().map(|o| o.as_deref()),
            alter_geschaetzt: body.alter_geschaetzt,
            farbe_beschreibung: farbe.as_ref().map(|o| o.as_deref()),
            kennzeichnung: kennzeichnung.as_ref().map(|o| o.as_deref()),
            groesse_gewicht: groesse.as_ref().map(|o| o.as_deref()),
            antreff_ort: antreff.as_ref().map(|o| o.as_deref()),
            antreff_lat: body.antreff_lat,
            antreff_lon: body.antreff_lon,
            notiz: notiz.as_ref().map(|o| o.as_deref()),
            halter_person_id: body.halter_person_id,
            halter_kontakt: kontakt_norm.as_ref().map(|o| o.as_deref()),
        },
    )
    .await?;
    sse_tier(&state, einsatz_id, tier_id);
    Ok(Json(tier))
}

#[derive(Debug, Deserialize)]
pub struct StatusBody {
    pub status: String,
    pub abschluss_grund: Option<String>,
    pub abschluss_ziel: Option<String>,
}

/// POST /api/incidents/{id}/animals/{tid}/status — validierter Status-Wechsel.
/// Unbekannter Zielstatus → 400; ungültiger Übergang → 422; `→ abgeschlossen`
/// ohne `abschluss_grund` → 422 (Pflicht nur im Zusammenhang mit dem Zielstatus),
/// mit unbekanntem `abschluss_grund` → 400 (Enum-Wert scheitert am Feld selbst);
/// storniert → 409. Pseudonyme ETB-Spur + SSE.
pub async fn status_wechsel(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Tiere>,
    PfadParam((_eid, tier_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<StatusBody>,
) -> Result<Json<TierAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    parse_enum(TierStatus::parse, &body.status, "Unbekannter Status")?;
    let vorher = tier_repo::laden(&state.pool, einsatz_id, tier_id).await?;
    if vorher.storniert_at.is_some() {
        return Err(AppError::Conflict(
            "Storniertes Tier kann nicht geändert werden".into(),
        ));
    }
    if !darf_uebergehen(vorher.status.as_str(), &body.status) {
        return Err(AppError::UnprocessableEntity(format!(
            "Status-Übergang {} → {} ist nicht erlaubt",
            vorher.status.as_str(),
            body.status
        )));
    }

    // → abgeschlossen erfordert gültigen abschluss_grund (Route + DB-CHECK). Die zwei
    // Fehlerfälle sind bewusst getrennt (LFH-305): das Feld ist NUR wegen des Zielstatus
    // Pflicht (Zusammenhang → 422), ein unbekannter Enum-Wert scheitert dagegen am Feld
    // selbst (→ 400). Der Enum-Check bleibt innerhalb dieses Guards — für andere
    // Zielstatus schreibt `setze_status_tx` den Grund gar nicht.
    // Abgrenzung: `einsatz_schaden.rs`/`abschliessen` ist ein DEDIZIERTER Aktions-Endpunkt,
    // dort ist der Grund unbedingt Pflicht und ein fehlender/leerer Wert deshalb 400.
    // Hier ist der Endpunkt generisch, die Pflicht entsteht erst aus dem Zielstatus.
    let grund = trimme(body.abschluss_grund.clone());
    let ziel = trimme(body.abschluss_ziel.clone());
    if body.status == "abgeschlossen" {
        match grund.as_deref() {
            None => {
                return Err(AppError::UnprocessableEntity(
                    "Abschluss erfordert einen abschluss_grund".into(),
                ))
            }
            Some(g) if AbschlussGrund::parse(g).is_none() => {
                return Err(AppError::Validation(format!(
                    "Unbekannter Abschlussgrund: {g}"
                )))
            }
            Some(_) => {}
        }
    }

    // Pseudonyme ETB-Spur (Spec-Tabelle): nie Rufname/Kennzeichnung/Halter/Ziel. Aus `vorher`
    // + `body` VOR der Tx berechenbar (kein In-Tx-Reload nötig).
    // LLH-1092: der Verbleib steht als Handlung da („Tier T-001 (Hund): an Tierarzt übergeben“),
    // die Spezies wie beim Erfassen; ein Wiederaufnehmen nimmt ihn sichtbar zurück.
    let r = registrier_anzeige(vorher.registrier_nr);
    let spezies = vorher.spezies.etb_label();
    let text = match body.status.as_str() {
        "abgeschlossen" => match grund.as_deref().and_then(AbschlussGrund::parse) {
            Some(AbschlussGrund::Sonstiges) | None => {
                format!("Tier {r} ({spezies}): Verbleib erfasst (Sonstiges)")
            }
            Some(g) => format!("Tier {r} ({spezies}): {}", g.etb_label()),
        },
        "aktiv" if vorher.status == TierStatus::Vermisst => {
            format!("Tier {r}: vermisst → aktiv (aufgefunden)")
        }
        "aktiv" if vorher.status == TierStatus::Abgeschlossen => {
            format!("Tier {r}: wieder aufgenommen (Verbleib zurückgenommen)")
        }
        "vermisst" if vorher.status == TierStatus::Abgeschlossen => {
            format!("Tier {r}: als vermisst gemeldet (Verbleib zurückgenommen)")
        }
        _ => format!("Tier {r}: {} → {}", vorher.status.as_str(), body.status),
    };
    // F06/LFH-244 Tier-A: Status-UPDATE + System-ETB-Eintrag atomar in EINER Tx.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        tier_repo::setze_status_tx(
            conn,
            einsatz_id,
            tier_id,
            &body.status,
            grund.as_deref(),
            ziel.as_deref(),
            ctx.benutzer.id,
        )
        .await?;
        let etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                .await?;
        Ok(etb_id)
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_tier(&state, einsatz_id, tier_id);
    Ok(Json(
        tier_repo::laden(&state.pool, einsatz_id, tier_id).await?,
    ))
}

/// DELETE /api/incidents/{id}/animals/{tid} — Stornieren (Soft-Delete).
/// Bereits storniert → 409. Pseudonyme ETB-Spur + SSE.
pub async fn stornieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Tiere>,
    PfadParam((_eid, tier_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let tier = tier_repo::laden(&state.pool, einsatz_id, tier_id).await?;
    // F06/LFH-244 Tier-A: Storno-UPDATE + System-ETB-Eintrag atomar in EINER Tx.
    let text = format!("Tier {} storniert", registrier_anzeige(tier.registrier_nr));
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        tier_repo::storniere_tx(conn, einsatz_id, tier_id, ctx.benutzer.id).await?;
        let etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                .await?;
        Ok(etb_id)
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_tier(&state, einsatz_id, tier_id);
    Ok(StatusCode::NO_CONTENT)
}

/// Einfaches CSV-Feld-Quoting (RFC 4180 + Formel-Injektions-Schutz), wie in
/// `routes::einsatz_person::csv_feld`.
fn csv_feld(s: &str) -> String {
    let s = if s.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{s}")
    } else {
        s.to_string()
    };
    format!("\"{}\"", s.replace('"', "\"\""))
}

/// CSV der Tiere wie `GET …/animals/export`; geteilt mit dem ZIP der Einsatzakte
/// (`openspec/changes/archive/2026-11-18-hsdhm2ki-einsatzakte/design.md` D6).
pub fn tiere_csv(tiere: &[TierAnzeige]) -> String {
    let mut csv =
        String::from("registrier_nr;status;spezies;rufname;rasse;geschlecht;alter;antreff_ort\n");
    for t in tiere {
        let alter = t
            .alter_geschaetzt
            .map(|a| a.to_string())
            .unwrap_or_default();
        csv.push_str(&format!(
            "{};{};{};{};{};{};{};{}\n",
            registrier_anzeige(t.registrier_nr),
            csv_feld(t.status.as_str()),
            csv_feld(t.spezies.as_str()),
            csv_feld(t.rufname.as_deref().unwrap_or("")),
            csv_feld(t.rasse_beschreibung.as_deref().unwrap_or("")),
            csv_feld(t.geschlecht.map(|g| g.as_str()).unwrap_or("")),
            alter,
            csv_feld(t.antreff_ort.as_deref().unwrap_or("")),
        ));
    }
    csv
}

/// GET /api/incidents/{id}/animals/export — CSV aller (nicht-stornierten) Tiere.
/// NICHT auditiert (Tiere sind keine besondere Kategorie).
pub async fn export(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Tiere>,
) -> Result<Response, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let tiere = tier_repo::liste(&state.pool, einsatz_id, None, None, None).await?;
    let csv = tiere_csv(&tiere);
    Ok((
        [(axum::http::header::CONTENT_TYPE, "text/csv; charset=utf-8")],
        csv,
    )
        .into_response())
}
