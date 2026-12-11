use crate::app::AppState;
use crate::benachrichtigung::{
    self, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
};
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::Gefahrenzonen;
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::gefahr::repo::{self as gefahr_repo, BewertungDaten};
use crate::gefahr::{self, GefahrBewertungAnzeige, GefahrengebietAnzeige};
use crate::live::LiveEvent;
use crate::routes::support::{
    deserialize_optional_field, optional_max, optional_max_tri, parse_enum,
};
use axum::extract::State;
use axum::Json;
use serde::Deserialize;

/// SSE-Notify: die Gefahrenmatrix eines Gebiets hat sich geändert. Event-Tag `gefahr`.
fn sse_gefahr(state: &AppState, einsatz_id: i64, gefahrengebiet_id: i64) {
    state.live.publiziere_objekt(
        einsatz_id,
        LiveEvent::Gefahr,
        "gefahrengebiet_id",
        gefahrengebiet_id,
    );
}

/// GET /api/incidents/{id}/hazard-areas — alle Gefahrengebiete (Übersicht/Karten-Styling).
pub async fn gebiete(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Gefahrenzonen>,
) -> Result<Json<Vec<GefahrengebietAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    Ok(Json(
        gefahr_repo::gebiete_liste(&state.pool, einsatz_id).await?,
    ))
}

/// GET /api/incidents/{id}/hazard-areas/{gid}/matrix — gesetzte Zellen eines Gebiets.
pub async fn matrix(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Gefahrenzonen>,
    PfadParam((_eid, gid)): PfadParam<(i64, i64)>,
) -> Result<Json<Vec<GefahrBewertungAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Ownership-Gate: Gebiet muss zum Einsatz gehören (sonst NotFound).
    gefahr_repo::gebiet_laden(&state.pool, einsatz_id, gid).await?;
    Ok(Json(gefahr_repo::liste(&state.pool, gid).await?))
}

#[derive(Debug, Deserialize)]
pub struct BewertungBody {
    pub gefahrentyp: String,
    pub schutzobjekt: String,
    pub warnstufe: String,
    pub beschreibung: Option<String>,
    pub gemeldet_von: Option<String>,
}

/// PUT /api/incidents/{id}/hazard-areas/{gid}/matrix/rating — Zelle setzen (UPSERT).
pub async fn bewerten(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Gefahrenzonen>,
    PfadParam((_eid, gid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<BewertungBody>,
) -> Result<Json<GefahrBewertungAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let gebiet = gefahr_repo::gebiet_laden(&state.pool, einsatz_id, gid).await?; // Ownership-Gate

    // Unbekannter Enum-Wert = das Feld ist für sich unbrauchbar → 400 (LFH-305).
    // Die Kombinationsprüfung darunter bewertet erst den Zusammenhang → bleibt 422.
    parse_enum(
        gefahr::Gefahrentyp::parse,
        &body.gefahrentyp,
        format!("Unbekannter Gefahrentyp: {}", body.gefahrentyp),
    )?;
    parse_enum(
        gefahr::Schutzobjekt::parse,
        &body.schutzobjekt,
        format!("Unbekanntes Schutzobjekt: {}", body.schutzobjekt),
    )?;
    parse_enum(
        gefahr::Warnstufe::parse,
        &body.warnstufe,
        format!("Unbekannte Warnstufe: {}", body.warnstufe),
    )?;
    // Freitexte haben eine Grenze (LLH-1366); auch sie betrifft das Feld für sich → 400, vor
    // der Kombinationsprüfung.
    let beschreibung = optional_max(body.beschreibung, "Erläuterung", gefahr::BESCHREIBUNG_MAX)?;
    let gemeldet_von = optional_max(body.gemeldet_von, "Gemeldet von", gefahr::GEMELDET_VON_MAX)?;
    if !gefahr::kombination_gueltig(&body.gefahrentyp, &body.schutzobjekt) {
        return Err(AppError::UnprocessableEntity(format!(
            "Kombination {} × {} ist nicht zulässig",
            body.gefahrentyp, body.schutzobjekt
        )));
    }

    let alt =
        gefahr_repo::aktuelle_warnstufe(&state.pool, gid, &body.gefahrentyp, &body.schutzobjekt)
            .await?
            .unwrap_or_else(|| "keine".to_string());

    // F06/LFH-244 Tier-A: UPSERT + System-ETB-Eintrag atomar in EINER Tx (BEGIN IMMEDIATE
    // + Retry). ETB-Entscheidung/-Text folgen exakt dem alten Pfad: nur bei
    // Warnstufen-Änderung, aus der frisch geschriebenen Zelle (`z`) berechnet (der
    // Read-Vergleich gegen `alt` bleibt bewusst VOR der Tx — nur das Schreibpaar ist atomar).
    // SSE erst nach dem Commit (Reinheits-Kontrakt).
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (z, etb_id, war_akut) = crate::write_retry!(&state.pool, |conn| {
        let war_akut = gefahr_repo::gebiet_ist_akut_tx(conn, gid).await?;
        let z = gefahr_repo::upsert_bewertung_tx(
            conn,
            gid,
            BewertungDaten {
                gefahrentyp: &body.gefahrentyp,
                schutzobjekt: &body.schutzobjekt,
                warnstufe: &body.warnstufe,
                beschreibung: beschreibung.as_deref(),
                gemeldet_von: gemeldet_von.as_deref(),
                aktualisiert_von: ctx.benutzer.id,
            },
        )
        .await?;
        // Eine bestätigte Beurteilung nennt den letzten Stand (LLH-1090, design.md E4).
        gefahr_repo::beurteilung_auffrischen_tx(conn, gid, ctx.benutzer.id).await?;
        let mut etb_id = None;
        if z.warnstufe.as_str() != alt {
            let text = gefahr::etb_text_bewertung(
                z.gefahrentyp.as_str(),
                z.schutzobjekt.as_str(),
                gebiet.label.as_deref(),
                gid,
                z.warnstufe,
            );
            etb_id = Some(
                crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                    .await?,
            );
        }
        Ok((z, etb_id, war_akut))
    })?;
    super::etb_verteilen(&state, einsatz_id, etb_id);
    sse_gefahr(&state, einsatz_id, gid);
    // LLH-2330: steigt die Warnstufe des Gebiets auf „akut“, melden wie bei einer neuen Gefahr an
    // die Leser der Lagekarte; jede weitere Bewertung bleibt still.
    if z.warnstufe == gefahr::Warnstufe::Akut && !war_akut {
        benachrichtigung::melden(
            &state.pool,
            &state.live,
            Anlass::neu(
                einsatz_id,
                BenachrichtigungArt::GefahrVerschaerft,
                Bezug::neu(BenachrichtigungBezugTyp::Gefahrengebiet, gid),
            )
            .von(ctx.benutzer.id)
            .an(Adressat::ModulLeser("lagekarte")),
        )
        .await;
    }
    Ok(Json(z))
}

/// POST /api/incidents/{id}/hazard-areas/{gid}/assessment — Beurteilung der Matrix
/// bestätigen (LLH-1090). Ohne Body: setzt Zeit und Person am Gebiet und schreibt atomar einen
/// System-ETB-Eintrag; jede Bestätigung ist ein eigener Akt. Live danach `gefahr` und der Eintrag.
pub async fn beurteilen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Gefahrenzonen>,
    PfadParam((_eid, gid)): PfadParam<(i64, i64)>,
) -> Result<Json<GefahrengebietAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let gebiet = gefahr_repo::gebiet_laden(&state.pool, einsatz_id, gid).await?; // Ownership-Gate
    let text = gefahr::etb_text_beurteilung(gebiet.label.as_deref(), gid);
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        gefahr_repo::beurteilen_tx(conn, einsatz_id, gid, ctx.benutzer.id).await?;
        crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text).await
    })?;
    state.live.publiziere(einsatz_id, etb_id);
    sse_gefahr(&state, einsatz_id, gid);
    Ok(Json(
        gefahr_repo::gebiet_laden(&state.pool, einsatz_id, gid).await?,
    ))
}

/// PATCH-Body des Gefahrengebiets (LFH-306, Tri-State). `gefahrengebiet.label` ist nullable
/// (`migrations/0041`), deshalb muss der Ein-Feld-Body drei Fälle tragen: absent = Label
/// unverändert, `null`/`""` = Label leeren, Wert = setzen. Vorher kollabierte `trimme` die
/// ersten beiden Fälle zu `None` — ein Patch ohne `label` löschte das Label still.
#[derive(Debug, Deserialize)]
pub struct UmbenennenBody {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub label: Option<Option<String>>,
    /// Feld-CAS (LLH-1945, Spec `formularseiten`, „Einzelangabe prüft auf zwischenzeitliche
    /// Änderung“): die Bezeichnung beim Öffnen; fehlt = kein Vergleich, `null` = leer erwartet.
    pub erwartet: Option<UmbenennenErwartet>,
}

/// Altwert der Bezeichnung, dreiwertig wie [`UmbenennenBody`].
#[derive(Debug, Default, Deserialize)]
pub struct UmbenennenErwartet {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub label: Option<Option<String>>,
}

/// PATCH /api/incidents/{id}/hazard-areas/{gid} — Label des Gefahrengebiets ändern.
pub async fn umbenennen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Gefahrenzonen>,
    PfadParam((_eid, gid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<UmbenennenBody>,
) -> Result<Json<GefahrengebietAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let label = optional_max_tri(body.label, "Bezeichnung", gefahr::GEBIET_LABEL_MAX)?;
    let erwartet = body.erwartet.unwrap_or_default();
    crate::feld_cas::pruefe_felder(&[("label", erwartet.label.is_some(), label.is_some())], &[])?;
    let erwartet_label = optional_max_tri(erwartet.label, "Bezeichnung", gefahr::GEBIET_LABEL_MAX)?;
    let mut w = crate::feld_cas::ExpectedValues::new();
    w.push(
        "label",
        erwartet_label
            .as_ref()
            .map(|v| crate::feld_cas::ExpectedValue::Text(v.as_deref())),
    );
    gefahr_repo::gebiet_laden(&state.pool, einsatz_id, gid).await?; // Ownership-Gate
    let g = gefahr_repo::gebiet_umbenennen(
        &state.pool,
        einsatz_id,
        gid,
        label.as_ref().map(|v| v.as_deref()),
        &w,
    )
    .await?;
    sse_gefahr(&state, einsatz_id, gid);
    Ok(Json(g))
}
