use super::einsatz_personal::sse_personal;
use crate::app::AppState;
use crate::benachrichtigung::{
    self, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
};
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::{Bereitstellungsraeume, Einheiten, Fahrzeuge, Material};
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::fahrzeug::besatzung_repo;
use crate::fahrzeug::disposition_repo::{self, AdhocDaten, FahrzeugPatch};
use crate::fahrzeug::status_repo;
use crate::fahrzeug::{
    EinsatzFahrzeugAnzeige, EntlassungAntwort, EntlassungRuecknahmeAntwort, EntlassungVorzustand,
    FahrzeugPatchAntwort, StatusRuecknahmeBeleg,
};
use crate::fahrzeug::{ADHOC_TEXT_MAX, BEMERKUNG_MAX};
use crate::fuehrung::Fuehrungsfunktion;
use crate::katalog::StatusKategorie;
use crate::kraefte_disposition;
use crate::live::LiveEvent;
use crate::routes::support::{
    deserialize_optional_field, optional_max, optional_max_tri, parse_flag, pflicht_max,
    pruefe_koordinate, trimme_tri,
};
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::Json;
use serde::Deserialize;

/// SSE-Notify (Lage-Karte): Fahrzeug-Disposition hat sich geändert.
pub(crate) fn sse_fahrzeug(state: &AppState, einsatz_id: i64, ef_id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Fahrzeug, "fahrzeug_id", ef_id);
}

/// Meldet nach dem Commit, dass ein Fahrzeug oder eine Einheit mit Handstatus wieder verfügbar
/// ist (Spec `benachrichtigungen`, „Einheit oder Fahrzeug wieder verfügbar“, design.md D11): an
/// EL und S3, ohne den Auslöser. Ob der Wechsel zählt, entscheidet der Aufrufer mit
/// [`StatusKategorie::wird_wieder_verfuegbar`] auf dem Vor- und Nachzustand seiner Transaktion.
pub(super) async fn wieder_verfuegbar_melden(
    state: &AppState,
    einsatz_id: i64,
    bezug: Bezug,
    ausloeser: i64,
) {
    benachrichtigung::melden(
        &state.pool,
        &state.live,
        Anlass::neu(einsatz_id, BenachrichtigungArt::WiederVerfuegbar, bezug)
            .von(ausloeser)
            .an(Adressat::Funktion(Fuehrungsfunktion::El))
            .an(Adressat::Funktion(Fuehrungsfunktion::S3)),
    )
    .await;
}

#[derive(Debug, Deserialize)]
pub struct ListeParams {
    /// `1` = statt der aktiven die entlassenen Fahrzeuge (LLH-1079, Nachweis).
    #[serde(default)]
    entlassene: Option<String>,
}

/// GET /api/incidents/{id}/vehicles — aktive Fahrzeuge (aufgelöst), mit `?entlassene=1` die
/// entlassenen (Spec `kraefte-entlassung`). Stornierte liefert keine der beiden. Nur
/// Mitglieder/höhere Berechtigung.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Fahrzeuge>,
    Query(params): Query<ListeParams>,
) -> Result<Json<Vec<EinsatzFahrzeugAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let aktiv = ctx.einsatz.ist_aktiv();
    Ok(Json(
        if parse_flag(params.entlassene.as_deref(), "entlassene")? {
            disposition_repo::list_entlassene(&state.pool, einsatz_id, aktiv).await?
        } else {
            disposition_repo::liste(&state.pool, einsatz_id, aktiv).await?
        },
    ))
}

#[derive(Debug, Deserialize)]
pub struct AdhocBody {
    pub funkrufname: String,
    pub fahrzeugtyp: Option<String>,
    pub kennzeichen: Option<String>,
    pub opta: Option<String>,
    pub traegerorganisation: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct DisponierenBody {
    pub fahrzeug_id: Option<i64>,
    pub adhoc: Option<AdhocBody>,
}

/// POST /api/incidents/{id}/vehicles — Stamm-Fahrzeug disponieren ODER Ad-hoc anlegen.
/// Schreibberechtigt + aktiver Einsatz. Schreibt ETB-Eintrag.
pub async fn disponieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    JsonBody(body): JsonBody<DisponierenBody>,
) -> Result<(StatusCode, Json<EinsatzFahrzeugAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Validierung + Aufbereitung VOR der Tx (Vorladen/Guards bleiben außerhalb des Tx-Bodys).
    enum Vorbereitet {
        Stamm(i64),
        Adhoc {
            funkrufname: String,
            fahrzeugtyp: Option<String>,
            kennzeichen: Option<String>,
            opta: Option<String>,
            traegerorganisation: Option<String>,
        },
    }
    let vorbereitet = match (body.fahrzeug_id, body.adhoc) {
        (Some(fahrzeug_id), None) => Vorbereitet::Stamm(fahrzeug_id),
        // Grenzen (LLH-1073 design.md D8, `src/AGENTS.md`, „Eingabegrenzen“): 400 vor der
        // Transaktion; der Funkrufname geht unverändert ins ETB.
        (None, Some(adhoc)) => Vorbereitet::Adhoc {
            funkrufname: pflicht_max(&adhoc.funkrufname, "Funkrufname", ADHOC_TEXT_MAX)?,
            fahrzeugtyp: optional_max(adhoc.fahrzeugtyp, "Fahrzeugtyp", ADHOC_TEXT_MAX)?,
            kennzeichen: optional_max(adhoc.kennzeichen, "Kennzeichen", ADHOC_TEXT_MAX)?,
            opta: optional_max(adhoc.opta, "OPTA", ADHOC_TEXT_MAX)?,
            traegerorganisation: optional_max(
                adhoc.traegerorganisation,
                "Trägerorganisation",
                ADHOC_TEXT_MAX,
            )?,
        },
        (None, None) => {
            return Err(AppError::Validation(
                "Entweder fahrzeug_id (Stamm) oder adhoc angeben".into(),
            ))
        }
        (Some(_), Some(_)) => {
            return Err(AppError::Validation(
                "Entweder fahrzeug_id (Stamm) oder adhoc angeben, nicht beides".into(),
            ))
        }
    };

    // F06/LFH-244 Tier-A: Domänen-Write (Disposition) + System-ETB atomar in EINER Tx
    // (BEGIN IMMEDIATE + Retry). Der In-Tx-Reload liefert die aufgelöste Anzeige (funkrufname)
    // für ETB-Text UND Response. SSE erst nach dem Commit (Reinheits-Kontrakt).
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let disponiert = match &vorbereitet {
            // Ein entlassenes oder storniertes Fahrzeug wird wieder aufgenommen (LLH-1079, D7).
            Vorbereitet::Stamm(fahrzeug_id) => {
                disposition_repo::disponiere_stamm_tx(
                    conn,
                    einsatz_id,
                    ctx.einsatz.org_id,
                    *fahrzeug_id,
                    ctx.benutzer.id,
                )
                .await?
            }
            Vorbereitet::Adhoc {
                funkrufname,
                fahrzeugtyp,
                kennzeichen,
                opta,
                traegerorganisation,
            } => disposition_repo::disponiere_adhoc_tx(
                conn,
                einsatz_id,
                ctx.einsatz.org_id,
                AdhocDaten {
                    funkrufname: funkrufname.as_str(),
                    fahrzeugtyp: fahrzeugtyp.as_deref(),
                    kennzeichen: kennzeichen.as_deref(),
                    opta: opta.as_deref(),
                    traegerorganisation: traegerorganisation.as_deref(),
                },
                ctx.benutzer.id,
            )
            .await
            .map(|id| crate::entlassung::Disponiert {
                id,
                reaktiviert: false,
            })?,
        };
        let anzeige =
            disposition_repo::load_anzeige_tx(conn, einsatz_id, disponiert.id, true).await?;
        let text = if disponiert.reaktiviert {
            crate::fahrzeug::etb_text_erneut_disponiert(&anzeige.funkrufname)
        } else {
            crate::fahrzeug::etb_text_disponiert(&anzeige.funkrufname)
        };
        let etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                .await?;
        Ok((anzeige, etb_id))
    })?;
    // `fahrzeug` frischt das Einsatztagebuch nicht auf, der Eintrag geht eigens hinaus
    // (LLH-1952).
    state.live.publiziere(einsatz_id, etb_id);
    sse_fahrzeug(&state, einsatz_id, anzeige.id);
    Ok((StatusCode::CREATED, Json(anzeige)))
}

#[derive(Debug, Deserialize)]
/// Body der Fahrzeug-Sammelroute. `fahrzeug_ids` sind Stamm-IDs (`fahrzeug.id`), anders als
/// `fahrzeug_id` im Personal-Body (`routes::einsatz_personal::SammelBody`), der die
/// Einsatzzeile meint.
pub struct SammelBody {
    /// Stamm-IDs (`fahrzeug.id`), höchstens `kraefte_disposition::SAMMEL_MAX` vor dem Entdoppeln.
    pub fahrzeug_ids: Vec<i64>,
    /// Ziel-Einheit (`einsatz_einheit.id`).
    pub einheit_id: Option<i64>,
}

/// POST /api/incidents/{id}/vehicles/bulk — mehrere Stamm-Fahrzeuge in einem Schritt
/// disponieren und optional einer Einheit zuordnen (LLH-1100, Spec `kraefte-disposition`). Alles
/// oder nichts wie beim Personal (422 mit Gründen je Zeile); mit Einheit gilt auch das Recht am
/// Modul Einheiten. Keine Zeitachse (D6). Ein ETB-Sammeleintrag in der Transaktion, Ereignisse
/// nach dem Commit. Liefert die disponierten Fahrzeuge.
pub async fn sammel_disponieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    JsonBody(body): JsonBody<SammelBody>,
) -> Result<(StatusCode, Json<Vec<EinsatzFahrzeugAnzeige>>), AppError> {
    if body.einheit_id.is_some() {
        ctx.fordere_zielmodul_schreiben::<Einheiten>(&state.pool)
            .await?;
    }
    let ids = kraefte_disposition::check_ids(&body.fahrzeug_ids)?;
    let einsatz_id = ctx.einsatz.id;
    let kontext = kraefte_disposition::Kontext {
        einsatz_id,
        org_id: ctx.einsatz.org_id,
        benutzer_id: ctx.benutzer.id,
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (ergebnis, etb_id, anzeigen) = crate::write_retry!(&state.pool, |conn| {
        let ergebnis = kraefte_disposition::disponiere_fahrzeuge_tx(
            conn,
            kontext,
            &ids,
            body.einheit_id,
            kraefte_disposition::Regeln::SAMMEL,
        )
        .await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &kraefte_disposition::etb_text_fahrzeuge(&ergebnis),
        )
        .await?;
        let mut anzeigen = Vec::with_capacity(ergebnis.fahrzeuge.len());
        for f in &ergebnis.fahrzeuge {
            anzeigen
                .push(disposition_repo::load_anzeige_tx(conn, einsatz_id, f.ef_id, true).await?);
        }
        Ok((ergebnis, etb_id, anzeigen))
    })?;
    // Das ETB-Ereignis gehört dazu: die Modul-Ereignisse frischen das Einsatztagebuch nicht auf.
    state.live.publiziere(einsatz_id, etb_id);
    for f in &ergebnis.fahrzeuge {
        sse_fahrzeug(&state, einsatz_id, f.ef_id);
    }
    if let Some(e) = &ergebnis.einheit {
        super::einsatz_einheit::sse_einheit(&state, einsatz_id, e.id);
        // Steht die Einheit in einem Bereitstellungsraum, kommen ihre Fahrzeuge dorthin mit
        // (LLH-1095, D7).
        super::einsatz_bereitstellungsraum::sse_br_der_einheit(&state, einsatz_id, e.id).await;
    }
    Ok((StatusCode::CREATED, Json(anzeigen)))
}

#[derive(Debug, Deserialize)]
pub struct DispoPatchBody {
    pub status_id: Option<i64>,
    /// Tri-State (F12-c/LFH-266): fehlend = unverändert, `null`/`""` = leeren, Wert = setzen.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub bemerkung: Option<Option<String>>,
    /// Ad-hoc-Angaben (LLH-1073, design.md D1), symmetrisch zum Ad-hoc-Body; an einem
    /// Stamm-Fahrzeug 422. `funkrufname` ist Pflicht: `null` oder leer → 400.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub funkrufname: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub fahrzeugtyp: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub kennzeichen: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub traegerorganisation: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub opta: Option<Option<String>>,
    /// Feld-CAS (LLH-1945, Spec `formularseiten`, „Einzelangabe prüft auf zwischenzeitliche
    /// Änderung“): je Feld der Wert beim Öffnen; fehlt = kein Vergleich, `null` = leer erwartet.
    pub erwartet: Option<DispoErwartet>,
}

/// Altwerte der Disposition, dreiwertig wie [`DispoPatchBody`]. `status_id` ist der gesehene
/// Status (`null` = kein Status): hat ihn inzwischen jemand gewechselt, 409 `veraltet` statt eines
/// stillen Überschreibens. [`status_setzen_intern`] vergleicht nicht: dort hat niemand einen
/// Status gesehen.
#[derive(Debug, Default, Deserialize)]
pub struct DispoErwartet {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub status_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub bemerkung: Option<Option<String>>,
    pub funkrufname: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub fahrzeugtyp: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub kennzeichen: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub traegerorganisation: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub opta: Option<Option<String>>,
}

/// Der Statuswechsel eines Fahrzeugs in der Transaktion, nachdem `update_tx` geschrieben hat:
/// Zeitachse der Einheit (LFH-552), das gemerkte Ereignis für „Rückgängig“ (D8) und der
/// System-ETB. Ohne Wechsel nichts. Geteilt von [`update`] und [`status_setzen_intern`].
#[allow(clippy::too_many_arguments)]
async fn status_wechsel_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    ef_id: i64,
    startwert: i64,
    jetzt: &str,
    vorher: &EinsatzFahrzeugAnzeige,
    nachher: &EinsatzFahrzeugAnzeige,
) -> Result<(crate::zeitachse::repo::Beruehrt, Option<i64>), AppError> {
    let mut beruehrt = crate::zeitachse::repo::Beruehrt::default();
    let mut etb_id = None;
    if vorher.status_id != nachher.status_id {
        // LFH-552: ein markierter Status wirkt über die Einheit des Fahrzeugs auf deren
        // Zeitachse (erstes Fahrzeug bzw. alle für die Entlassung) und per Fan-out auf die
        // ihrer Personen; deren Leser erreicht nach dem Commit `personal`.
        if let Some(sid) = nachher.status_id {
            if let Some((_, id, b)) = crate::zeitachse::repo::aus_fahrzeugstatus_tx(
                conn,
                einsatz_id,
                benutzer_id,
                ef_id,
                sid,
                jetzt,
            )
            .await?
            {
                beruehrt = b;
                // Für „Rückgängig“: der Server merkt sich das Ereignis (D8).
                disposition_repo::merke_status_ereignis_tx(conn, einsatz_id, ef_id, id).await?;
            }
        }
        etb_id = Some(
            crate::etb::system_audit_tx(
                conn,
                einsatz_id,
                benutzer_id,
                startwert,
                &crate::fahrzeug::etb_text_status_wechsel(
                    &nachher.funkrufname,
                    vorher.status_label.as_deref(),
                    nachher.status_label.as_deref(),
                ),
            )
            .await?,
        );
    }
    Ok((beruehrt, etb_id))
}

/// Setzt den Status eines Fahrzeugs ohne weitere Angaben, mit allem, was [`update`] bei einem
/// Wechsel tut (ETB, Zeitachse, Live-Meldungen, „wieder verfügbar“). Für die Statusfolge der
/// Helfer-App (LLH-2154, `helfer::status_folgt`); ein entlassenes Fahrzeug → 409 wie dort.
/// Liefert, ob sich der Status geändert hat.
pub(crate) async fn status_setzen_intern(
    state: &AppState,
    einsatz_id: i64,
    ef_id: i64,
    status_id: i64,
    benutzer_id: i64,
) -> Result<bool, AppError> {
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let keine = crate::feld_cas::ExpectedValues::new();
    let (vorher, nachher, beruehrt, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        let patch = FahrzeugPatch {
            status_id: Some(status_id),
            gesetzt_von: Some(benutzer_id),
            bemerkung: None,
            funkrufname: None,
            fahrzeugtyp: None,
            kennzeichen: None,
            traegerorganisation: None,
            opta: None,
        };
        disposition_repo::update_tx(conn, einsatz_id, ef_id, patch, &keine).await?;
        let nachher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        let (beruehrt, etb_id) = status_wechsel_tx(
            conn,
            einsatz_id,
            benutzer_id,
            ef_id,
            startwert,
            &jetzt,
            &vorher,
            &nachher,
        )
        .await?;
        Ok((vorher, nachher, beruehrt, etb_id))
    })?;
    if vorher.status_id == nachher.status_id {
        return Ok(false);
    }
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    sse_fahrzeug(state, einsatz_id, ef_id);
    if let Some(einheit_id) = nachher.einheit_id {
        super::einsatz_einheit::sse_einheit(state, einsatz_id, einheit_id);
    }
    for ep_id in &beruehrt.personen {
        sse_personal(state, einsatz_id, *ep_id);
    }
    super::abloesung::publish_kopplung(state, einsatz_id, &beruehrt.abloesung, &beruehrt.hinweise)
        .await;
    if StatusKategorie::wird_wieder_verfuegbar(vorher.status_kategorie, nachher.status_kategorie) {
        wieder_verfuegbar_melden(
            state,
            einsatz_id,
            Bezug::neu(BenachrichtigungBezugTyp::Fahrzeug, ef_id),
            benutzer_id,
        )
        .await;
    }
    Ok(true)
}

/// PATCH /api/incidents/{id}/vehicles/{ef_id} — Status, Bemerkung und bei Ad-hoc-Fahrzeugen
/// Funkrufname, Typ, Kennzeichen, Träger und OPTA (LLH-1073). Ein Statuswechsel schreibt einen
/// ETB-Eintrag, geänderte Angaben zusammen einen weiteren; die Bemerkung keinen. Reihenfolge:
/// 400 (Feld) → 422 (Altwert ohne Änderung desselben Felds) → 404 (Zeile) → 409 (beendet) → 422
/// (Angaben an einem Stamm-Fahrzeug) → 409 `veraltet` (ein Altwert aus `erwartet` ist überholt).
pub async fn update(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<DispoPatchBody>,
) -> Result<Json<FahrzeugPatchAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Status muss (aktiv) zur Org gehören.
    if let Some(sid) = body.status_id {
        if !status_repo::ist_in_org(&state.pool, ctx.einsatz.org_id, sid).await? {
            return Err(AppError::Validation("Unbekannter Status".into()));
        }
    }

    // Bemerkung ist Tri-State (F12-c/LFH-266): absent = unverändert, `null` oder ""/Whitespace
    // = leeren (Spalte auf NULL), Wert = setzen. Das Trimmen/Leer-Kollabieren und die Grenzen
    // (LLH-1073 design.md D8) prüft die Route vor jedem Zusammenhang, das Repo bleibt dumm.
    let bemerkung = optional_max_tri(body.bemerkung, "Bemerkung", BEMERKUNG_MAX)?;
    let funkrufname = body
        .funkrufname
        .map(|f| pflicht_max(f.as_deref().unwrap_or(""), "Funkrufname", ADHOC_TEXT_MAX))
        .transpose()?;
    let fahrzeugtyp = optional_max_tri(body.fahrzeugtyp, "Fahrzeugtyp", ADHOC_TEXT_MAX)?;
    let kennzeichen = optional_max_tri(body.kennzeichen, "Kennzeichen", ADHOC_TEXT_MAX)?;
    let traeger = optional_max_tri(
        body.traegerorganisation,
        "Trägerorganisation",
        ADHOC_TEXT_MAX,
    )?;
    let opta = optional_max_tri(body.opta, "OPTA", ADHOC_TEXT_MAX)?;
    fn tri(w: &Option<Option<String>>) -> Option<Option<&str>> {
        w.as_ref().map(|o| o.as_deref())
    }

    // Feld-CAS (LLH-1945): Altwert nur mit Änderung desselben Felds (422), nach allen 400; Formen
    // wie der Patch (getrimmt, leer = ohne Angabe).
    let erwartet = body.erwartet.unwrap_or_default();
    crate::feld_cas::pruefe_felder(
        &[
            (
                "status_id",
                erwartet.status_id.is_some(),
                body.status_id.is_some(),
            ),
            (
                "bemerkung",
                erwartet.bemerkung.is_some(),
                bemerkung.is_some(),
            ),
            (
                "funkrufname",
                erwartet.funkrufname.is_some(),
                funkrufname.is_some(),
            ),
            (
                "fahrzeugtyp",
                erwartet.fahrzeugtyp.is_some(),
                fahrzeugtyp.is_some(),
            ),
            (
                "kennzeichen",
                erwartet.kennzeichen.is_some(),
                kennzeichen.is_some(),
            ),
            (
                "traegerorganisation",
                erwartet.traegerorganisation.is_some(),
                traeger.is_some(),
            ),
            ("opta", erwartet.opta.is_some(), opta.is_some()),
        ],
        &[],
    )?;
    let erwartet_bemerkung = trimme_tri(erwartet.bemerkung);
    let erwartet_funkrufname = erwartet.funkrufname.as_deref().map(str::trim);
    let erwartet_typ = trimme_tri(erwartet.fahrzeugtyp);
    let erwartet_kennzeichen = trimme_tri(erwartet.kennzeichen);
    let erwartet_traeger = trimme_tri(erwartet.traegerorganisation);
    let erwartet_opta = trimme_tri(erwartet.opta);
    let altwerte = {
        use crate::feld_cas::ExpectedValue::{Integer, Text};
        fn text(v: &Option<Option<String>>) -> Option<crate::feld_cas::ExpectedValue<'_>> {
            v.as_ref().map(|v| Text(v.as_deref()))
        }
        let mut w = crate::feld_cas::ExpectedValues::new();
        w.push("status_id", erwartet.status_id.map(Integer));
        w.push("bemerkung", text(&erwartet_bemerkung));
        w.push(
            "snap_funkrufname",
            erwartet_funkrufname.map(|n| Text(Some(n))),
        );
        w.push("snap_fahrzeugtyp", text(&erwartet_typ));
        w.push("snap_kennzeichen", text(&erwartet_kennzeichen));
        w.push("snap_traegerorganisation", text(&erwartet_traeger));
        w.push("snap_opta", text(&erwartet_opta));
        w
    };

    let patch = FahrzeugPatch {
        status_id: body.status_id,
        gesetzt_von: Some(ctx.benutzer.id),
        bemerkung: tri(&bemerkung),
        funkrufname: funkrufname.as_deref(),
        fahrzeugtyp: tri(&fahrzeugtyp),
        kennzeichen: tri(&kennzeichen),
        traegerorganisation: tri(&traeger),
        opta: tri(&opta),
    };

    // F06/LFH-244 Tier-A: Update + (bedingter) System-ETB atomar in EINER Tx. Der ETB-Text
    // braucht die frische Anzeige (neues Status-Label) → In-Tx-Reload. Auch den Vorzustand
    // (status_id/-label) liest die Tx selbst, sonst verschluckte ein paralleler Wechsel zurück
    // auf den alten Status ETB, Zeitachse und Ereignis. SSE erst nach dem Commit.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let (vorher, nachher, beruehrt, traegt_fuehrungsstelle, etb_ids) =
        crate::write_retry!(&state.pool, |conn| {
            let mut etb_ids = Vec::new();
            let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
            disposition_repo::update_tx(conn, einsatz_id, ef_id, patch, &altwerte).await?;
            let nachher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
            let (beruehrt, status_etb) = status_wechsel_tx(
                conn,
                einsatz_id,
                ctx.benutzer.id,
                ef_id,
                startwert,
                &jetzt,
                &vorher,
                &nachher,
            )
            .await?;
            etb_ids.extend(status_etb);
            // LLH-1073, design.md D1: ein Eintrag für alle geänderten Ad-hoc-Angaben.
            let angaben_text = crate::fahrzeug::etb_text_angaben(&vorher, &nachher);
            let mut traegt_fuehrungsstelle = false;
            if let Some(text) = angaben_text {
                etb_ids.push(
                    crate::etb::system_audit_tx(
                        conn,
                        einsatz_id,
                        ctx.benutzer.id,
                        startwert,
                        &text,
                    )
                    .await?,
                );
                traegt_fuehrungsstelle =
                    crate::einsatz::fuehrungsstelle::traegt_fahrzeug_tx(conn, ef_id).await?;
            }
            Ok((vorher, nachher, beruehrt, traegt_fuehrungsstelle, etb_ids))
        })?;
    for etb_id in etb_ids {
        state.live.publiziere(einsatz_id, etb_id);
    }
    let has_status_changed = vorher.status_id != nachher.status_id;
    let has_angaben_changed = vorher.funkrufname != nachher.funkrufname
        || vorher.fahrzeugtyp != nachher.fahrzeugtyp
        || vorher.kennzeichen != nachher.kennzeichen
        || vorher.traegerorganisation != nachher.traegerorganisation
        || vorher.opta != nachher.opta;
    sse_fahrzeug(&state, einsatz_id, ef_id);
    // Die Einheit zeigt den Status ihrer Fahrzeuge und leitet ihren eigenen daraus ab (LFH-609),
    // dazu Funkrufname und Typ (LLH-1073); `fahrzeug` erreicht ihre Leser ohne Fahrzeugrecht
    // nicht (LLH-1182). Ebenso das Detail des Bereitstellungsraums und die Führungsstelle im
    // Kopf, die den Funkrufnamen zeigen.
    if has_status_changed || has_angaben_changed {
        if let Some(einheit_id) = nachher.einheit_id {
            super::einsatz_einheit::sse_einheit(&state, einsatz_id, einheit_id);
        }
    }
    if has_angaben_changed {
        // Der eigene Raum eines einheitenlosen Fahrzeugs und der Raum seiner Einheit (LLH-1095,
        // D7), je Raum einmal.
        super::einsatz_bereitstellungsraum::sse_br_fuer(
            &state,
            einsatz_id,
            nachher.aktueller_br_id.as_slice(),
            nachher.einheit_id.as_slice(),
        )
        .await;
        if traegt_fuehrungsstelle {
            crate::routes::einsatz::kopf_geaendert(&state, einsatz_id).await;
        }
    }
    // Der Fan-out hat die Zeitachse dieser Personen geschrieben; ihre Leser mit nur
    // Personalrecht erreicht weder `fahrzeug` noch `einheit` (LLH-1185).
    for ep_id in &beruehrt.personen {
        sse_personal(&state, einsatz_id, *ep_id);
    }
    // Eintreffen oder Entlassung der Einheit hat ihre Schicht berührt (LLH-1128), Alarmierung
    // oder Eintreffen einer geplanten ablösenden Einheit ist ein Hinweis (LLH-1131).
    super::abloesung::publish_kopplung(&state, einsatz_id, &beruehrt.abloesung, &beruehrt.hinweise)
        .await;
    // Vor- und Nachzustand stammen aus der Transaktion: ein wiederholter Patch mit demselben
    // Status meldet nicht noch einmal.
    if StatusKategorie::wird_wieder_verfuegbar(vorher.status_kategorie, nachher.status_kategorie) {
        wieder_verfuegbar_melden(
            &state,
            einsatz_id,
            Bezug::neu(BenachrichtigungBezugTyp::Fahrzeug, ef_id),
            ctx.benutzer.id,
        )
        .await;
    }
    // Beleg für „Rückgängig“ (LLH-1781, design.md D8), nur bei einem echten Wechsel.
    let status_ruecknahme = match (has_status_changed, nachher.status_id, &nachher.status_seit) {
        (true, Some(status_id), Some(status_seit)) => Some(StatusRuecknahmeBeleg {
            vorher_status_id: vorher.status_id,
            status_id,
            status_seit: status_seit.clone(),
        }),
        _ => None,
    };
    Ok(Json(FahrzeugPatchAntwort {
        fahrzeug: nachher,
        status_ruecknahme,
    }))
}

/// POST /api/incidents/{id}/vehicles/{ef_id}/status/undo — „Rückgängig“ nach einem
/// Statuswechsel (LLH-1781, Spec `fahrzeugstatus-quittung`, Change
/// `eon26eat-status-und-bedienung`, design.md D8). Body ist der Beleg aus der Antwort des
/// Status-PATCH. Status inzwischen anders → 409 `veraltet`; andere Person, abgelaufene Frist oder
/// eine Zeitachse, die das Streichen nicht trägt → 409 mit Grund. Ein ETB-Eintrag, Live-Meldungen
/// wie beim Wechsel, keine Benachrichtigung.
pub async fn status_zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id)): PfadParam<(i64, i64)>,
    JsonBody(beleg): JsonBody<StatusRuecknahmeBeleg>,
) -> Result<Json<EinsatzFahrzeugAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let (ergebnis, anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        let ergebnis = disposition_repo::status_zuruecknehmen_tx(
            conn,
            einsatz_id,
            ef_id,
            ctx.benutzer.id,
            &jetzt,
            &beleg,
        )
        .await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::fahrzeug::etb_text_statuswechsel_zurueckgenommen(
                &anzeige.funkrufname,
                anzeige.status_label.as_deref(),
                vorher.status_label.as_deref(),
            ),
        )
        .await?;
        Ok((ergebnis, anzeige, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_fahrzeug(&state, einsatz_id, ef_id);
    if let Some(einheit_id) = ergebnis.einheit_id {
        super::einsatz_einheit::sse_einheit(&state, einsatz_id, einheit_id);
    }
    for ep_id in &ergebnis.beruehrt.personen {
        sse_personal(&state, einsatz_id, *ep_id);
    }
    super::abloesung::publish_kopplung(
        &state,
        einsatz_id,
        &ergebnis.beruehrt.abloesung,
        &ergebnis.beruehrt.hinweise,
    )
    .await;
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/vehicles/{ef_id}/stand-down — aus dem Einsatz entlassen (LLH-1079,
/// Spec `kraefte-entlassung`): die Zeile bleibt, Besatzung, Einheit, Bereitstellungsraum und
/// Führungsstelle gehen, Auftragsempfänger bleiben. Ohne Rückfrage; der Rückweg „Rückgängig“ ist
/// `…/stand-down/undo` mit dem gelieferten Vorzustand (LLH-1722), der Block „Entlassen“
/// nimmt `…/reactivate`. Schreibt ETB-Eintrag; ein beendetes Fahrzeug → 409. Liefert das
/// entlassene Fahrzeug und seinen Vorzustand.
pub async fn entlassen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id)): PfadParam<(i64, i64)>,
) -> Result<Json<EntlassungAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    // F06/LFH-244 Tier-A: Bindungen lösen, Austritt, Endzustand und System-ETB atomar in EINER
    // Tx. Was das Fahrzeug außerhalb des Fahrzeugmoduls trug, liefert `entlassen_tx`; SSE erst
    // nach dem Commit.
    let (ergebnis, anzeige, etb_ids) = crate::write_retry!(&state.pool, |conn| {
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        let ergebnis =
            disposition_repo::entlassen_tx(conn, einsatz_id, ef_id, ctx.benutzer.id, &jetzt)
                .await?;
        // Der Rückweg steht die ganze Frist an der Zeile (LLH-2325), nicht nur im Hinweis.
        crate::entlassung::merke_vorzustand_tx(
            conn,
            crate::entlassung::VorzustandTabelle::Fahrzeug,
            einsatz_id,
            ef_id,
            &ergebnis.vorzustand(&jetzt),
        )
        .await?;
        let mut etb_ids = Vec::new();
        etb_ids.push(
            crate::etb::system_audit_tx(
                conn,
                einsatz_id,
                ctx.benutzer.id,
                startwert,
                &crate::fahrzeug::etb_text_entlassen(
                    &vorher.funkrufname,
                    ergebnis.einheit.as_ref().map(|(_, name)| name.as_str()),
                    ergebnis.material.len(),
                ),
            )
            .await?,
        );
        // Die Ortung endet mit dem Fahrzeug (LLH-2091): eigener Eintrag in derselben Tx.
        if ergebnis.ortung.is_some() {
            etb_ids.push(
                crate::etb::system_audit_tx(
                    conn,
                    einsatz_id,
                    ctx.benutzer.id,
                    startwert,
                    &crate::fahrzeug::etb_text_getrennt(&vorher.funkrufname),
                )
                .await?,
            );
        }
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        Ok((ergebnis, anzeige, etb_ids))
    })?;
    let vorzustand = ergebnis.vorzustand(&jetzt);
    for etb_id in etb_ids {
        state.live.publiziere(einsatz_id, etb_id);
    }
    melde_entlassen(&state, einsatz_id, ef_id, &ergebnis).await;
    Ok(Json(EntlassungAntwort {
        fahrzeug: anzeige,
        vorzustand,
    }))
}

/// POST /api/incidents/{id}/vehicles/{ef_id}/stand-down/undo — „Rückgängig“ nach dem
/// Entlassen (LLH-1722, Spec `kraefte-entlassung`, design.md D5): den Vorzustand hält die Zeile seit
/// dem Entlassen (LLH-2325), der Body (Vorzustand aus der Antwort von `…/stand-down`) ist
/// optional und gilt nur ohne gemerkten. Nur die entlassende Person, nur dieses Entlassen, höchstens
/// [`crate::entlassung::RUECKNAHME_FRIST_MINUTEN`] danach, sonst 409. Was inzwischen anders
/// gebunden ist oder wofür das Modulrecht fehlt, bleibt aus und steht in `ausgelassen`. Ein
/// ETB-Eintrag, Live-Meldungen wie beim Entlassen, keine Benachrichtigung.
pub async fn zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id)): PfadParam<(i64, i64)>,
    body: Option<JsonBody<EntlassungVorzustand>>,
) -> Result<Json<EntlassungRuecknahmeAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Der gemerkte Vorzustand geht vor (LLH-2325); ohne ihn der Body (Hinweis eines Clients vor
    // LLH-2325), ohne beides ein leerer, an dem der Riegel mit 409 ablehnt.
    let mut vorzustand = crate::entlassung::gemerkter_vorzustand(
        &state.pool,
        crate::entlassung::VorzustandTabelle::Fahrzeug,
        einsatz_id,
        ef_id,
    )
    .await?
    .or(body.map(|JsonBody(v)| v))
    .unwrap_or_default();
    // Listen von außen: gedeckelt vor dem Entdoppeln, dann entdoppelt (`src/AGENTS.md`,
    // „Eingabegrenzen“).
    for (feld, liste) in [
        ("Besatzung", &mut vorzustand.besatzung),
        ("Beladung", &mut vorzustand.beladung),
    ] {
        if liste.len() > crate::fahrzeug::RUECKNAHME_LISTE_MAX {
            return Err(AppError::Validation(format!(
                "{feld} darf höchstens {} Einträge haben",
                crate::fahrzeug::RUECKNAHME_LISTE_MAX
            )));
        }
        liste.sort_unstable();
        liste.dedup();
    }
    let rechte = disposition_repo::RuecknahmeRechte {
        einheiten: ctx
            .darf_zielmodul_schreiben::<Einheiten>(&state.pool)
            .await?,
        material: ctx
            .darf_zielmodul_schreiben::<Material>(&state.pool)
            .await?,
        bereitstellungsraeume: ctx
            .darf_zielmodul_schreiben::<Bereitstellungsraeume>(&state.pool)
            .await?,
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let (ergebnis, anzeige, etb_ids) = crate::write_retry!(&state.pool, |conn| {
        let ergebnis = disposition_repo::zuruecknehmen_tx(
            conn,
            einsatz_id,
            ef_id,
            ctx.benutzer.id,
            &jetzt,
            &vorzustand,
            rechte,
        )
        .await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        let mut etb_ids = vec![
            crate::etb::system_audit_tx(
                conn,
                einsatz_id,
                ctx.benutzer.id,
                startwert,
                &crate::fahrzeug::etb_text_entlassung_zurueckgenommen(
                    &anzeige.funkrufname,
                    &ergebnis.ausgelassen,
                ),
            )
            .await?,
        ];
        // Die wiederhergestellte Ortung steht wie beim Koppeln im ETB (LLH-2091).
        if let Some(k) = &ergebnis.ortung {
            etb_ids.push(
                crate::etb::system_audit_tx(
                    conn,
                    einsatz_id,
                    ctx.benutzer.id,
                    startwert,
                    &crate::fahrzeug::etb_text_gekoppelt(
                        &anzeige.funkrufname,
                        &k.zugang_name,
                        &k.kennung,
                    ),
                )
                .await?,
            );
        }
        Ok((ergebnis, anzeige, etb_ids))
    })?;
    // Live wie beim Entlassen: dieselben Leser, nur in der Gegenrichtung.
    for etb_id in etb_ids {
        state.live.publiziere(einsatz_id, etb_id);
    }
    melde_ruecknahme(&state, einsatz_id, ef_id, &ergebnis).await;
    Ok(Json(EntlassungRuecknahmeAntwort {
        fahrzeug: anzeige,
        ausgelassen: ergebnis.ausgelassen,
    }))
}

/// Live nach dem Entlassen eines Fahrzeugs (`entlassen`, auch aus dem Entlassen einer ganzen
/// Einheit, LLH-2541), ohne die ETB-Einträge.
pub(super) async fn melde_entlassen(
    state: &AppState,
    einsatz_id: i64,
    ef_id: i64,
    ergebnis: &disposition_repo::Entlassen,
) {
    sse_fahrzeug(state, einsatz_id, ef_id);
    // Die Zuordnung an der Führungsstelle ist gelöscht (LFH-1106): deren Leser hängen am
    // Ereignis `einsatz`. `fahrzeug` erreicht Einheiten- und Personalleser ohne Fahrzeugrecht
    // nicht: die Einheit verliert ein Mitglied, die Besatzung ihr Fahrzeug. Das Detail des
    // Bereitstellungsraums listet seine Fahrzeuge und hängt nur an `bereitstellungsraum`
    // (LLH-1182).
    if ergebnis.trug_fuehrungsstelle {
        crate::routes::einsatz::kopf_geaendert(state, einsatz_id).await;
    }
    // Ebenso der Raum der Einheit, die das Fahrzeug verliert (LLH-1095, D7), je Raum einmal.
    let einheit_vorher = ergebnis.einheit.as_ref().map(|(id, _)| *id);
    super::einsatz_bereitstellungsraum::sse_br_fuer(
        state,
        einsatz_id,
        ergebnis.br_id.as_slice(),
        einheit_vorher.as_slice(),
    )
    .await;
    if let Some(einheit_id) = einheit_vorher {
        super::einsatz_einheit::sse_einheit(state, einsatz_id, einheit_id);
    }
    for ep_id in &ergebnis.besatzung {
        sse_personal(state, einsatz_id, *ep_id);
    }
    // Die Beladung steht jetzt ohne Ort (LLH-1224 D13): Live je Posten.
    for em_id in &ergebnis.material {
        super::einsatz_material::sse_material(state, einsatz_id, *em_id);
    }
}

/// Live nach der Rücknahme (`zuruecknehmen`, auch aus der Rücknahme einer ganzen Einheit,
/// LLH-2541), ohne die ETB-Einträge.
pub(super) async fn melde_ruecknahme(
    state: &AppState,
    einsatz_id: i64,
    ef_id: i64,
    ergebnis: &disposition_repo::Ruecknahme,
) {
    sse_fahrzeug(state, einsatz_id, ef_id);
    if ergebnis.fuehrungsstelle {
        crate::routes::einsatz::kopf_geaendert(state, einsatz_id).await;
    }
    super::einsatz_bereitstellungsraum::sse_br_fuer(
        state,
        einsatz_id,
        ergebnis.br_id.as_slice(),
        ergebnis.einheit_id.as_slice(),
    )
    .await;
    if let Some(einheit_id) = ergebnis.einheit_id {
        super::einsatz_einheit::sse_einheit(state, einsatz_id, einheit_id);
    }
    for ep_id in &ergebnis.besatzung {
        sse_personal(state, einsatz_id, *ep_id);
    }
    for em_id in &ergebnis.beladung {
        super::einsatz_material::sse_material(state, einsatz_id, *em_id);
    }
}

/// POST /api/incidents/{id}/vehicles/{ef_id}/annul — Fehldisposition stornieren (LLH-1079,
/// design.md D3): nur mit unverändertem Status, ohne Bindung und Spur und in den ersten
/// 15 Minuten, sonst 422 mit dem Grund; ein beendetes Fahrzeug → 409. ETB-Eintrag.
pub async fn stornieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let etb_ids = crate::write_retry!(&state.pool, |conn| {
        disposition_repo::require_aktiv_tx(conn, einsatz_id, ef_id).await?;
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        let ortung =
            disposition_repo::stornieren_tx(conn, einsatz_id, ef_id, ctx.benutzer.id, &jetzt)
                .await?;
        let mut etb_ids = vec![
            crate::etb::system_audit_tx(
                conn,
                einsatz_id,
                ctx.benutzer.id,
                startwert,
                &crate::fahrzeug::etb_text_storniert(&vorher.funkrufname),
            )
            .await?,
        ];
        // Die Ortung endet mit dem Fahrzeug (LLH-2091).
        if ortung.is_some() {
            etb_ids.push(
                crate::etb::system_audit_tx(
                    conn,
                    einsatz_id,
                    ctx.benutzer.id,
                    startwert,
                    &crate::fahrzeug::etb_text_getrennt(&vorher.funkrufname),
                )
                .await?,
            );
        }
        Ok(etb_ids)
    })?;
    for etb_id in etb_ids {
        state.live.publiziere(einsatz_id, etb_id);
    }
    sse_fahrzeug(&state, einsatz_id, ef_id);
    Ok(StatusCode::NO_CONTENT)
}

/// POST /api/incidents/{id}/vehicles/{ef_id}/reactivate — ein entlassenes oder storniertes
/// Fahrzeug erneut disponieren (LLH-1079, design.md D7): Block „Entlassen“ (auch für Ad-hoc) und
/// Rückgängig nach dem Entlassen. Initialstatus neu. Aktiv → 409. ETB-Eintrag.
pub async fn reaktivieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id)): PfadParam<(i64, i64)>,
) -> Result<Json<EinsatzFahrzeugAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        disposition_repo::reaktivieren_tx(
            conn,
            einsatz_id,
            ctx.einsatz.org_id,
            ef_id,
            ctx.benutzer.id,
        )
        .await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::fahrzeug::etb_text_erneut_disponiert(&anzeige.funkrufname),
        )
        .await?;
        Ok((anzeige, etb_id))
    })?;
    state.live.publiziere(einsatz_id, etb_id);
    sse_fahrzeug(&state, einsatz_id, ef_id);
    Ok(Json(anzeige))
}

/// Abfrage des Rückgängig nach „Vom Fahrzeug lösen“ (LLH-1924): `nur_wenn_frei=1` lehnt mit 409
/// ab, wenn die Person inzwischen auf einem anderen Fahrzeug sitzt.
#[derive(Debug, Default, Deserialize)]
pub struct BesatzungZuruecknahmeParams {
    nur_wenn_frei: Option<String>,
}

/// PUT /api/incidents/{id}/vehicles/{ef_id}/crew/{ep_id} — Kraft als Besatzung
/// zuordnen (LFH-9, exklusiv: Wechsel überschreibt; mit `nur_wenn_frei=1` nicht, LLH-1924).
/// Append-only System-ETB + SSE.
pub async fn besatzung_zuordnen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id, ep_id)): PfadParam<(i64, i64, i64)>,
    Query(params): Query<BesatzungZuruecknahmeParams>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let nur_wenn_frei = parse_flag(params.nur_wenn_frei.as_deref(), "nur_wenn_frei")?;
    // Vorladen: aufgelöste Fahrzeug-Anzeige für den ETB-Text (funkrufname ist über die
    // Besatzungs-Zuordnung stabil). F06/LFH-244 Tier-A: Zuordnung + System-ETB atomar in EINER Tx.
    let fahrzeug =
        disposition_repo::load_anzeige(&state.pool, einsatz_id, ef_id, ctx.einsatz.ist_aktiv())
            .await?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        if nur_wenn_frei {
            besatzung_repo::require_besatzung_frei_tx(conn, einsatz_id, ef_id, ep_id).await?;
        }
        // Schon auf diesem Fahrzeug: unverändert, ohne ETB und ohne Meldung, wie das Zuordnen zu
        // einer Einheit (LLH-1262). Sonst schriebe ein zweites Rückgängig die Zuordnung noch
        // einmal (Review LLH-1924).
        let schon: Option<Option<i64>> = sqlx::query_scalar(
            "SELECT fahrzeug_id FROM einsatz_personal WHERE id = ? AND einsatz_id = ?",
        )
        .bind(ep_id)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?;
        if schon == Some(Some(ef_id)) {
            return Ok(None);
        }
        let person = besatzung_repo::ordne_besatzung_zu_tx(conn, einsatz_id, ef_id, ep_id).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::fahrzeug::etb_text_besatzung_zugeordnet(&fahrzeug.funkrufname, &[person]),
        )
        .await?;
        Ok(Some(etb_id))
    })?;
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
        sse_fahrzeug(&state, einsatz_id, ef_id);
        sse_personal(&state, einsatz_id, ep_id);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Body von `POST …/vehicles/{ef_id}/crew` (LLH-1073 D12).
#[derive(Debug, Deserialize)]
pub struct BesatzungBody {
    /// Personen des Einsatzes (`einsatz_personal.id`); höchstens `SAMMEL_MAX`, entdoppelt.
    pub ep_ids: Vec<i64>,
    /// Wo jede von ihnen beim Auslösen stand; steht eine woanders, 409 `veraltet` für alle. Fehlt
    /// es, wird ohne Vergleich geschrieben.
    #[serde(default)]
    pub expected: Option<super::einsatz_personal::PlatzierungErwartet>,
}

/// Die Personenliste beim Übernehmen: leer oder mehr als `SAMMEL_MAX` (gezählt vor dem
/// Entdoppeln) → 400 vor jeder Abfrage (`src/AGENTS.md`, „Eingabegrenzen“).
fn check_ep_ids(ids: &[i64]) -> Result<Vec<i64>, AppError> {
    let max = crate::kraefte_disposition::SAMMEL_MAX;
    if ids.is_empty() {
        return Err(AppError::Validation("Mindestens eine Person wählen".into()));
    }
    if ids.len() > max {
        return Err(AppError::Validation(format!(
            "Höchstens {max} Personen je Besatzung"
        )));
    }
    Ok(crate::kraefte_disposition::dedupe(ids, |id| *id))
}

/// POST /api/incidents/{id}/vehicles/{ef_id}/crew — mehrere Personen in einem Schritt als
/// Besatzung zuordnen („Personal der Einheit übernehmen“, LLH-1073, design.md D12). Alles oder
/// nichts: Fahrzeug beendet → 409, unbekannt → 404; Vorprüfung der Personen in einer Abfrage
/// (unbekannt oder fremd, beendet → 422 mit Grund je Person), dann ein UPDATE. Mit `expected` muss
/// das Fahrzeug zur gesehenen Einheit gehören (sonst 422 wie `…/placement`). Additiv und
/// exklusiv wie der Einzelweg. Genau ein ETB-Eintrag für alle, die neu aufsitzen; wer schon auf
/// dem Fahrzeug sitzt, ändert nichts. Ereignisse für das Ziel, jedes verlassene Fahrzeug und jede
/// Person.
pub async fn besatzung_uebernehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<BesatzungBody>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let ep_ids = check_ep_ids(&body.ep_ids)?;
    let erwartet = body.expected.map(|e| e.platzierung()).transpose()?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (neu, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let fahrzeug = disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
        disposition_repo::require_aktiv_tx(conn, einsatz_id, ef_id).await?;
        let personen = besatzung_repo::check_besatzung_menge_tx(conn, einsatz_id, &ep_ids).await?;
        if let Some(platz) = erwartet {
            besatzung_repo::require_platz_tx(conn, einsatz_id, &ep_ids, platz).await?;
            // Umgesetzt wird innerhalb der gesehenen Einheit; ist das Fahrzeug inzwischen woanders,
            // säßen die Personen sonst auf dem einer fremden.
            if fahrzeug.einheit_id != platz.einheit_id {
                return Err(AppError::UnprocessableEntity(format!(
                    "Das Fahrzeug «{}» gehört nicht zur Einheit der Personen",
                    fahrzeug.funkrufname
                )));
            }
        }
        let neu: Vec<besatzung_repo::PersonDerMenge> = personen
            .into_iter()
            .filter(|p| p.vorher != Some(ef_id))
            .collect();
        if neu.is_empty() {
            return Ok((neu, None));
        }
        let ids: Vec<i64> = neu.iter().map(|p| p.ep_id).collect();
        besatzung_repo::zuordnen_besatzung_menge_tx(conn, einsatz_id, ef_id, &ids).await?;
        let namen: Vec<String> = neu.iter().map(|p| p.name.clone()).collect();
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::fahrzeug::etb_text_besatzung_zugeordnet(&fahrzeug.funkrufname, &namen),
        )
        .await?;
        Ok((neu, Some(etb_id)))
    })?;
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
        sse_fahrzeug(&state, einsatz_id, ef_id);
    }
    let mut verlassen: Vec<i64> = neu.iter().filter_map(|p| p.vorher).collect();
    verlassen.sort_unstable();
    verlassen.dedup();
    for alt in verlassen {
        sse_fahrzeug(&state, einsatz_id, alt);
    }
    for p in &neu {
        sse_personal(&state, einsatz_id, p.ep_id);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// DELETE /api/incidents/{id}/vehicles/{ef_id}/crew/{ep_id} — Kraft aus der
/// Fahrzeug-Besatzung freigeben (LFH-9). Append-only System-ETB + SSE.
pub async fn besatzung_freigeben(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id, ep_id)): PfadParam<(i64, i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Vorladen: aufgelöste Fahrzeug-Anzeige für den ETB-Text (funkrufname ist über die
    // Besatzungs-Freigabe stabil). F06/LFH-244 Tier-A: Freigabe + System-ETB atomar in EINER Tx.
    let fahrzeug =
        disposition_repo::load_anzeige(&state.pool, einsatz_id, ef_id, ctx.einsatz.ist_aktiv())
            .await?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        let person = besatzung_repo::gib_besatzung_frei_tx(conn, einsatz_id, ef_id, ep_id).await?;
        crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &format!(
                "Fahrzeug «{}»: «{}» aus der Besatzung freigegeben",
                fahrzeug.funkrufname, person
            ),
        )
        .await
    })?;
    state.live.publiziere(einsatz_id, etb_id);
    sse_fahrzeug(&state, einsatz_id, ef_id);
    sse_personal(&state, einsatz_id, ep_id);
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct PositionBody {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lon: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub tz_fachaufgabe: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub tz_organisation: Option<Option<String>>,
    /// Feld-CAS (LLH-1945): je Feld der Wert zu Beginn der Handlung; fehlt = kein Vergleich.
    pub erwartet: Option<crate::routes::support::LageErwartet>,
}

/// PATCH /api/incidents/{id}/vehicles/{ef_id}/position — reine Lage-Pflege, KEIN ETB.
pub async fn position(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Fahrzeuge>,
    PfadParam((_eid, ef_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PositionBody>,
) -> Result<Json<EinsatzFahrzeugAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let erwartet = body.erwartet.unwrap_or_default();
    let altwerte = erwartet.altwerte(&[
        ("lat", body.lat.is_some()),
        ("lon", body.lon.is_some()),
        ("tz_fachaufgabe", body.tz_fachaufgabe.is_some()),
        ("tz_organisation", body.tz_organisation.is_some()),
    ])?;
    // Effektivzustand für die Paar-Validierung: vorhandene lat/lon (404 falls fremd).
    let vorher: (Option<f64>, Option<f64>) =
        sqlx::query_as("SELECT lat, lon FROM einsatz_fahrzeug WHERE id = ? AND einsatz_id = ?")
            .bind(ef_id)
            .bind(einsatz_id)
            .fetch_optional(&state.pool)
            .await?
            .ok_or(AppError::NotFound)?;
    let eff_lat = body.lat.unwrap_or(vorher.0);
    let eff_lon = body.lon.unwrap_or(vorher.1);
    pruefe_koordinate(eff_lat, eff_lon, "lat", "lon")?;

    let nachher = disposition_repo::update_position(
        &state.pool,
        einsatz_id,
        ef_id,
        disposition_repo::PositionPatch {
            lat: body.lat,
            lon: body.lon,
            tz_fachaufgabe: body.tz_fachaufgabe.as_ref().map(|o| o.as_deref()),
            tz_organisation: body.tz_organisation.as_ref().map(|o| o.as_deref()),
        },
        ctx.einsatz.ist_aktiv(),
        &altwerte,
    )
    .await?;
    sse_fahrzeug(&state, einsatz_id, ef_id);
    Ok(Json(nachher))
}
