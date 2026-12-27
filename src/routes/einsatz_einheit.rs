use super::einsatz_fahrzeug::sse_fahrzeug;
use super::einsatz_material::sse_material;
use super::einsatz_personal::sse_personal;
use crate::app::AppState;
use crate::benachrichtigung::{BenachrichtigungBezugTyp, Bezug};
use crate::einheit::repo::{self as einheit_repo, EinheitDaten, EinheitPatch};
use crate::einheit::{
    aus_nachforderung, aus_vorlage, entlassung, mitglied_repo, EinheitAnzeige,
    EinheitStatusAntwort, BEMERKUNG_MAX, FUNKRUFNAME_MAX,
};
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::{
    Bereitstellungsraeume, Einheiten, Einsatzabschnitte, Fahrzeuge, Material, Nachforderungen,
    Personal, Unfallhilfsstellen,
};
use crate::einsatz::verbindungen::{self, VerbindungBody};
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::feld_cas::{self, ExpectedValue, ExpectedValues};
use crate::live::LiveEvent;
use crate::personal::quali_soll::{self, QualiSollEingabe};
use crate::routes::support::{
    deserialize_optional_field, optional_max, optional_max_tri, parse_flag, pflicht_max,
    pruefe_koordinate,
};
use crate::staerke::Staerke;
use crate::status_ruecknahme::HandStatusRuecknahmeBeleg;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::Json;
use serde::de::IgnoredAny;
use serde::Deserialize;

/// SSE-Notify (Lage-Karte): Einheit hat sich geändert. Frontend filtert per Event-Name.
pub(crate) fn sse_einheit(state: &AppState, einsatz_id: i64, einheit_id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Einheit, "einheit_id", einheit_id);
}

/// Lädt nur den Einheiten-Namen (für ETB-Texte) einer aktiven Einheit; `NotFound`, falls nicht
/// zum Einsatz, `Conflict`, falls aufgelöst (LLH-1079, jeder Schreibweg fragt hier oder über
/// [`einheit_repo::require_aktiv_tx`]).
async fn einheit_name(state: &AppState, einsatz_id: i64, eid: i64) -> Result<String, AppError> {
    let (name, aufgeloest) = sqlx::query_as::<_, (String, Option<String>)>(
        "SELECT name, aufgeloest_at FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
    )
    .bind(eid)
    .bind(einsatz_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or(AppError::NotFound)?;
    match aufgeloest {
        None => Ok(name),
        Some(_) => Err(AppError::Conflict("Die Einheit ist aufgelöst".into())),
    }
}

/// Schreibwege ohne eigene Transaktion fragen vorab, ob die Einheit aktiv ist (LLH-1079).
async fn require_aktiv(state: &AppState, einsatz_id: i64, eid: i64) -> Result<(), AppError> {
    let mut conn = state.pool.acquire().await?;
    einheit_repo::require_aktiv_tx(&mut conn, einsatz_id, eid).await
}

#[derive(Debug, Deserialize)]
pub struct ListeParams {
    /// `1` = statt der aktiven die aufgelösten Einheiten (LLH-1079, Nachweis).
    #[serde(default)]
    aufgeloeste: Option<String>,
}

/// GET /api/incidents/{id}/units — aktive Einheiten (aufgelöst), mit `?aufgeloeste=1` die
/// aufgelösten (Spec `kraefte-entlassung`). Nur Lesezugriff.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Einheiten>,
    Query(params): Query<ListeParams>,
) -> Result<Json<Vec<EinheitAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let mut liste = if parse_flag(params.aufgeloeste.as_deref(), "aufgeloeste")? {
        einheit_repo::list_aufgeloeste(&state.pool, einsatz_id).await?
    } else {
        einheit_repo::liste(&state.pool, einsatz_id).await?
    };
    // Ein Abschnittsgerät (LFH-1043) sieht nur die Einheiten seines Teilbaums.
    if let Some(b) = crate::geraet::abschnitt::bereich(&state.pool, ctx.geraet.as_ref()).await? {
        liste.retain(|e| b.einheiten.contains(&e.id));
    }
    // Wer welche Angabe zuletzt geändert hat (LLH-1834): nicht an Gerätesitzungen, wie Kopf und
    // Führungsstelle — ein Gerät bekommt keine Benutzernamen.
    if ctx.geraet.is_some() {
        for e in &mut liste {
            e.vermerke.clear();
        }
    }
    Ok(Json(liste))
}

#[derive(Debug, Deserialize)]
pub struct EinheitBody {
    pub name: String,
    pub abschnitt_id: Option<i64>,
    pub ueber_einheit_id: Option<i64>,
    pub typ_id: Option<i64>,
    pub fuehrer_id: Option<i64>,
    pub soll_fuehrer: Option<i64>,
    pub soll_unterfuehrer: Option<i64>,
    pub soll_mannschaft: Option<i64>,
    /// Eigenes Qualifikationssoll (LLH-1553); fehlt, `null` oder `[]` = erbt vom Typ.
    #[serde(default)]
    pub quali_soll: Option<Vec<QualiSollEingabe>>,
    pub bemerkung: Option<String>,
    /// LFH-614: eigener Funkrufname der Einheit (Freitext, leer = nicht gepflegt).
    pub funkrufname: Option<String>,
    /// Telefon und weitere Verbindungen (LLH-1134), in Eingabefolge.
    pub verbindungen: Option<Vec<VerbindungBody>>,
    /// Abgelöst durch `verbindungen` (LLH-1134): gesetzt → 400, nie still verworfen.
    pub kommunikationsmittel: Option<IgnoredAny>,
    /// Abgelöst durch `verbindungen` (LLH-1134): gesetzt → 400, nie still verworfen.
    pub erreichbarkeit: Option<IgnoredAny>,
    #[serde(default)]
    pub sortier: i64,
    pub sprechgruppe_ids: Option<Vec<i64>>,
    /// Disponierte Fahrzeuge (`einsatz_fahrzeug.id`), die der neuen Einheit angehören sollen
    /// („Als eigene Einheit führen“, LLH-1073 D9); höchstens `SAMMEL_MAX`, entdoppelt.
    pub fahrzeug_ids: Option<Vec<i64>>,
}

/// Die Fahrzeugliste beim Bilden (LLH-1073 D9): höchstens [`SAMMEL_MAX`] Einträge, gezählt vor
/// dem Entdoppeln (`src/AGENTS.md`, „Eingabegrenzen“), sonst 400; leer heißt ohne Fahrzeug.
///
/// [`SAMMEL_MAX`]: crate::kraefte_disposition::SAMMEL_MAX
fn check_fahrzeug_ids(ids: Option<&[i64]>) -> Result<Vec<i64>, AppError> {
    let ids = ids.unwrap_or_default();
    let max = crate::kraefte_disposition::SAMMEL_MAX;
    if ids.len() > max {
        return Err(AppError::Validation(format!(
            "Höchstens {max} Fahrzeuge je Einheit"
        )));
    }
    Ok(crate::kraefte_disposition::dedupe(ids, |id| *id))
}

/// POST /api/incidents/{id}/units — Einheit bilden, optional mit Fahrzeugen („Als eigene
/// Einheit führen“, LLH-1073, Spec `fahrzeug-bearbeitung`). Alles oder nichts in einem
/// `write_retry!` (design.md D9): Einheit, Sprechgruppen, Vorprüfung der Fahrzeuge (unbekannt,
/// beendet, schon in einer Einheit → 422 mit Grund je Fahrzeug), Zuordnung, die mitkommende
/// Besatzung ohne Einheit (D10) und die ETB-Einträge. Recht nur am Modul Einheiten, wie
/// `PUT …/vehicles/{ef_id}`. Kein Zeitachsen-Ereignis aus dem Status der Fahrzeuge (D11).
pub async fn bilden(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    JsonBody(body): JsonBody<EinheitBody>,
) -> Result<(StatusCode, Json<EinheitAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let org_id = ctx.einsatz.org_id;
    // Listen vor jedem Schreiben begrenzen (LFH-937, `src/AGENTS.md`, „Eingabegrenzen“).
    let sprechgruppe_ids = body
        .sprechgruppe_ids
        .map(crate::sprechgruppe::normalisiere_ids)
        .transpose()?;
    let fahrzeug_ids = check_fahrzeug_ids(body.fahrzeug_ids.as_deref())?;
    // Der Name geht ins ETB (LLH-1073 design.md D8): Grenze vor jedem Schreiben.
    let name = pflicht_max(&body.name, "Name", crate::einheit::NAME_MAX)?;
    // Freitexte ebenso vor jedem Schreiben (LLH-1242, Spec `eingabegrenzen`).
    let bemerkung = optional_max(body.bemerkung, "Bemerkung", BEMERKUNG_MAX)?;
    let funkrufname = optional_max(body.funkrufname, "Funkrufname", FUNKRUFNAME_MAX)?;
    verbindungen::lehne_altfelder_ab(
        body.kommunikationsmittel.is_some(),
        body.erreichbarkeit.is_some(),
    )?;
    let neue_verbindungen = body
        .verbindungen
        .map(verbindungen::pruefe_liste)
        .transpose()?;
    Staerke::from_options(
        body.soll_fuehrer,
        body.soll_unterfuehrer,
        body.soll_mannschaft,
    )
    .map_err(AppError::Validation)?;
    let quali_soll = quali_soll::form_opt(body.quali_soll.as_deref())?;
    if let Some(ids) = &sprechgruppe_ids {
        crate::sprechgruppe::repo::pruefe_zuordenbar(&state.pool, org_id, einsatz_id, ids).await?;
    }
    let daten = EinheitDaten {
        name: &name,
        abschnitt_id: body.abschnitt_id,
        ueber_einheit_id: body.ueber_einheit_id,
        typ_id: body.typ_id,
        soll_fuehrer: body.soll_fuehrer,
        soll_unterfuehrer: body.soll_unterfuehrer,
        soll_mannschaft: body.soll_mannschaft,
        quali_soll: quali_soll.as_deref(),
        bemerkung: bemerkung.as_deref(),
        funkrufname: funkrufname.as_deref(),
        sortier: body.sortier,
        tz_fachaufgabe: None,
        tz_organisation: None,
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (id, fahrzeuge, besatzung, raeume, etb_ids) = crate::write_retry!(&state.pool, |conn| {
        let fahrzeuge = if fahrzeug_ids.is_empty() {
            Vec::new()
        } else {
            mitglied_repo::check_fahrzeug_menge_tx(conn, einsatz_id, &fahrzeug_ids).await?
        };
        let id =
            einheit_repo::anlegen_tx(conn, einsatz_id, org_id, &daten, ctx.benutzer.id).await?;
        if let Some(ids) = &sprechgruppe_ids {
            crate::sprechgruppe::repo::ersetzen_tx(
                conn,
                einsatz_id,
                crate::sprechgruppe::repo::Zuordnungsziel::Einheit(id),
                ids,
            )
            .await?;
        }
        if let Some(liste) = &neue_verbindungen {
            verbindungen::ersetzen_tx(conn, einsatz_id, verbindungen::Bezug::Einheit(id), liste)
                .await?;
        }
        let mut besatzung = Vec::new();
        let mut raeume = Vec::new();
        if !fahrzeuge.is_empty() {
            raeume = mitglied_repo::zuordnen_fahrzeug_menge_tx(
                conn,
                einsatz_id,
                id,
                &fahrzeug_ids,
                ctx.benutzer.id,
            )
            .await?;
            besatzung =
                mitglied_repo::mitnehmen_besatzung_tx(conn, einsatz_id, id, &fahrzeug_ids).await?;
        }
        let mut texte = vec![crate::einheit::etb_text_gebildet(&name)];
        texte.extend(
            fahrzeuge
                .iter()
                .map(|f| crate::einheit::etb_text_fahrzeug_zugeordnet(&name, &f.funkrufname)),
        );
        if !besatzung.is_empty() {
            let namen: Vec<String> = besatzung.iter().map(|(_, n)| n.clone()).collect();
            texte.push(crate::einheit::etb_text_kraefte_zugeordnet(&name, &namen));
        }
        let mut etb_ids = Vec::with_capacity(texte.len());
        for text in &texte {
            etb_ids.push(
                crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, text)
                    .await?,
            );
        }
        Ok((id, fahrzeuge, besatzung, raeume, etb_ids))
    })?;
    // Das ETB-Ereignis gehört dazu: die Modul-Ereignisse frischen das Einsatztagebuch nicht auf.
    for etb_id in etb_ids {
        state.live.publiziere(einsatz_id, etb_id);
    }
    sse_einheit(&state, einsatz_id, id);
    for f in &fahrzeuge {
        sse_fahrzeug(&state, einsatz_id, f.ef_id);
    }
    for (ep_id, _) in &besatzung {
        sse_personal(&state, einsatz_id, *ep_id);
    }
    // Ein Fahrzeug ohne Einheit verlässt beim Bilden seinen Raum (LLH-1288).
    for br_id in raeume {
        super::einsatz_bereitstellungsraum::sse_br(&state, einsatz_id, br_id);
    }
    let anzeige = einheit_repo::laden(&state.pool, einsatz_id, id).await?;
    Ok((StatusCode::CREATED, Json(anzeige)))
}

#[derive(Debug, Deserialize)]
pub struct AusNachforderungBody {
    pub nachforderung_id: i64,
    /// Je Zeile eine neue Einheit (`name`) oder eine bestehende (`einheit_id`), LLH-1383 D3.
    #[serde(default)]
    pub einheiten: Vec<aus_nachforderung::ZeileEingabe>,
    /// Einheitstyp der neuen Einheiten.
    #[serde(default)]
    pub typ_id: Option<i64>,
    /// In den Bereitstellungsraum des Ziels buchen (D5); fehlt = nein.
    #[serde(default)]
    pub in_bereitstellungsraum: bool,
    /// Freier Verbleib (LLH-2296): ein Bereitstellungsraum des Einsatzes …
    #[serde(default)]
    pub br_id: Option<i64>,
    /// … oder ein Einsatzabschnitt; höchstens eines der drei Felder.
    #[serde(default)]
    pub abschnitt_id: Option<i64>,
}

/// POST /api/incidents/{id}/units/from-resource-request — eine eingetroffene Nachforderung als
/// Einheit übernehmen (LLH-1383, design.md D2–D6, Spec `nachforderung-einheit`): neue Einheiten
/// anlegen oder bestehende verknüpfen, auf Wunsch in den Bereitstellungsraum des Ziels buchen, ein
/// ETB-Eintrag. Reihenfolge: Gate Einheiten → 400 (Zeilen) → 403 (Freigabe Nachforderungen, bei
/// Buchung Bereitstellungsräume) vor jedem Lesen → in der Transaktion 404/422/409. Antwort 201 mit
/// der Nachforderung.
pub async fn aus_nachforderung(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    JsonBody(body): JsonBody<AusNachforderungBody>,
) -> Result<(StatusCode, Json<crate::nachforderung::NachforderungAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let zeilen = aus_nachforderung::check_zeilen(&body.einheiten)?;
    let verbleib = aus_nachforderung::Verbleib::aus_feldern(
        body.in_bereitstellungsraum,
        body.br_id,
        body.abschnitt_id,
    )?;
    // Der Bezug liest die Nachforderung: erst die Freigabe ihres Moduls, sonst verriete 404 gegen
    // 201 ihre Existenz (Muster `routes/einsatz_material.rs::disponieren`).
    // Leseweg: der Bezug liest die Nachforderung.
    ctx.fordere_zielmodul::<Nachforderungen>(&state.pool)
        .await?;
    fordere_verbleib(&ctx, &state.pool, verbleib).await?;
    let jetzt = crate::zeit::jetzt();
    let rahmen = aus_nachforderung::Rahmen {
        einsatz_id,
        org_id: ctx.einsatz.org_id,
        benutzer_id: ctx.benutzer.id,
        nachforderung_id: body.nachforderung_id,
        typ_id: body.typ_id,
        verbleib,
        mit_eintreffen: false,
        jetzt: &jetzt,
        etb_startwert: etb_startwert(&state.pool, einsatz_id).await?,
    };
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        aus_nachforderung::uebernehmen_tx(conn, &rahmen, &zeilen).await
    })?;
    // Live nach dem Commit (D12).
    notify_aus_nachforderung(&state, einsatz_id, &ergebnis).await;
    let n = crate::nachforderung::repo::load(&state.pool, body.nachforderung_id).await?;
    Ok((StatusCode::CREATED, Json(n)))
}

/// Die Rechte des Verbleibs einer Übernahme (LLH-1383 D5, LLH-2296): ein Raum braucht Schreibrecht
/// und Freigabe im Modul Bereitstellungsräume, ein Abschnitt im Modul Einsatzabschnitte (LLH-2282,
/// ADR-0170: Querwege prüfen das Schreibrecht im Zielmodul); 403 vor jedem Lesen.
pub(crate) async fn fordere_verbleib(
    ctx: &crate::einsatz::kontext::EinsatzKontext,
    pool: &sqlx::SqlitePool,
    verbleib: aus_nachforderung::Verbleib,
) -> Result<(), AppError> {
    if verbleib.ist_raum() {
        ctx.fordere_zielmodul_schreiben::<Bereitstellungsraeume>(pool)
            .await?;
    }
    if matches!(verbleib, aus_nachforderung::Verbleib::Abschnitt(_)) {
        ctx.fordere_zielmodul_schreiben::<crate::einsatz::modul::Einsatzabschnitte>(pool)
            .await?;
    }
    Ok(())
}

/// Live nach dem Commit einer Übernahme aus einer Nachforderung (D12): ETB, Nachforderung,
/// Einheiten, zur Einheit gewordene Fahrzeuge und ihre Räume (LLH-1448), Personen, Ablösung und
/// die versorgten Personen einer Einheit, die einen Abschnitt bekam (LLH-2296).
pub(crate) async fn notify_aus_nachforderung(
    state: &AppState,
    einsatz_id: i64,
    ergebnis: &aus_nachforderung::Uebernommen,
) {
    state.live.publiziere(einsatz_id, ergebnis.etb_id);
    super::nachforderung::sse(state, einsatz_id);
    for id in &ergebnis.einheit_ids {
        sse_einheit(state, einsatz_id, *id);
    }
    for ef_id in &ergebnis.fahrzeug_ids {
        sse_fahrzeug(state, einsatz_id, *ef_id);
    }
    for br_id in &ergebnis.br_ids {
        super::einsatz_bereitstellungsraum::sse_br(state, einsatz_id, *br_id);
    }
    for ep_id in &ergebnis.personen {
        sse_personal(state, einsatz_id, *ep_id);
    }
    if !ergebnis.abschnitt_einheit_ids.is_empty() {
        super::einsatz_person::sse_versorgte_personen(
            state,
            einsatz_id,
            &ergebnis.abschnitt_einheit_ids,
        )
        .await;
    }
    super::abloesung::publish_kopplung(state, einsatz_id, &ergebnis.abloesung, &ergebnis.hinweise)
        .await;
}

/// POST /api/incidents/{id}/units/{eid}/annul-takeover — eine Fehlübernahme aus einer
/// Nachforderung rückgängig machen (LLH-1388, design.md D1–D5, Spec `nachforderung-einheit`): den
/// Verweis lösen, eine angelegte Einheit auflösen (samt Austritt aus dem Raum), eine verknüpfte
/// aus dem gebuchten Raum austreten lassen, ein ETB-Eintrag. Reihenfolge: Gate Einheiten → 403
/// ohne Freigabe Nachforderungen vor jedem Lesen → 403 ohne Schreibrecht der Bereitstellungsräume,
/// wenn der Storno aus einem Raum austrägt (LLH-2282) → in der Transaktion 404/409/422. Antwort
/// 200 mit der Nachforderung.
pub async fn uebernahme_stornieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid)): PfadParam<(i64, i64)>,
) -> Result<Json<crate::nachforderung::NachforderungAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Leseweg: die Herkunft ist eine Nachforderung, erst die Freigabe ihres Moduls (D5).
    ctx.fordere_zielmodul::<Nachforderungen>(&state.pool)
        .await?;
    // Bucht der Storno aus einem Raum aus, braucht er dessen Schreibrecht wie die Übernahme mit
    // Buchung (LLH-2282).
    if aus_nachforderung::storno_bucht_aus_raum(&state.pool, einsatz_id, eid).await? {
        ctx.fordere_zielmodul_schreiben::<Bereitstellungsraeume>(&state.pool)
            .await?;
    }
    let jetzt = crate::zeit::jetzt();
    let benutzer_id = ctx.benutzer.id;
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        aus_nachforderung::stornieren_tx(conn, einsatz_id, eid, benutzer_id, &jetzt).await
    })?;
    state.live.publiziere(einsatz_id, ergebnis.etb_id);
    super::nachforderung::sse(&state, einsatz_id);
    match &ergebnis.aufgeloest {
        Some(aufgeloest) => notify_aufgeloest(&state, einsatz_id, eid, aufgeloest).await,
        None => {
            sse_einheit(&state, einsatz_id, eid);
            if let Some(br_id) = ergebnis.br_id {
                super::einsatz_bereitstellungsraum::sse_br(&state, einsatz_id, br_id);
            }
        }
    }
    let n = crate::nachforderung::repo::load(&state.pool, ergebnis.nachforderung_id).await?;
    Ok(Json(n))
}

/// Ein gesperrtes Zielmodul ist für die Vorschau kein Fehler, sondern ein leerer Teil (D8).
fn is_gesperrt(pruefung: Result<(), AppError>) -> Result<bool, AppError> {
    match pruefung {
        Ok(()) => Ok(false),
        Err(AppError::Forbidden) => Ok(true),
        Err(e) => Err(e),
    }
}

/// GET /api/incidents/{id}/units/from-template/{vorlage_id} — Vorschau einer Einheiten-Vorlage
/// im Einsatz (LLH-1049, Spec `einheit-vorlagen`, „Vorschau im Einsatz“): Baum und Zustand jeder
/// Kraft. Fahrzeuge und Personen nur mit Freigabe ihres Moduls, sonst leer und als gesperrt
/// gemeldet. Fremde oder unbekannte Vorlage 404, deaktivierte oder zu große 422. Schreibt nichts.
pub async fn aus_vorlage_vorschau(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Einheiten>,
    PfadParam((_id, vorlage_id)): PfadParam<(i64, i64)>,
) -> Result<Json<aus_vorlage::VorlageVorschau>, AppError> {
    let gesperrt = aus_vorlage::Lesen {
        // Leseweg: die Vorschau schreibt nichts.
        fahrzeuge: is_gesperrt(ctx.fordere_zielmodul::<Fahrzeuge>(&state.pool).await)?,
        personal: is_gesperrt(ctx.fordere_zielmodul::<Personal>(&state.pool).await)?,
        material: is_gesperrt(ctx.fordere_zielmodul::<Material>(&state.pool).await)?,
    };
    let lesen = aus_vorlage::Lesen {
        fahrzeuge: !gesperrt.fahrzeuge,
        personal: !gesperrt.personal,
        material: !gesperrt.material,
    };
    let mut conn = state.pool.acquire().await?;
    let plan = aus_vorlage::plan_tx(
        &mut conn,
        ctx.einsatz.id,
        ctx.einsatz.org_id,
        vorlage_id,
        lesen,
    )
    .await?;
    Ok(Json(aus_vorlage::vorschau(&plan, gesperrt)))
}

/// Ein Fahrzeug der Vorlage im Body des Bildens.
#[derive(Debug, Deserialize)]
pub struct AusVorlageFahrzeug {
    /// Stamm-ID (`fahrzeug.id`).
    pub fahrzeug_id: i64,
    /// Ausdrücklich aus einer anderen Einheit umhängen (D3); ohne wird ein gebundenes abgelehnt.
    #[serde(default)]
    pub umhaengen: bool,
    /// Die Einheit, bei der es beim Wählen stand, `null` = bei keiner; steht es inzwischen woanders,
    /// 422 an der Zeile. Fehlt das Feld (alter Client), wird nicht verglichen.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub erwartet_einheit_id: Option<Option<i64>>,
}

/// Eine Person der Vorlage im Body des Bildens.
#[derive(Debug, Deserialize)]
pub struct AusVorlagePerson {
    /// Stamm-ID (`personal.id`).
    pub personal_id: i64,
    /// Ausdrücklich aus einer anderen Einheit oder von einem anderen Fahrzeug umhängen (D3).
    #[serde(default)]
    pub umhaengen: bool,
    /// Die Einheit, bei der sie beim Wählen stand, `null` = bei keiner; steht sie inzwischen woanders,
    /// 422 an der Zeile. Fehlt das Feld (alter Client), wird nicht verglichen.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub erwartet_einheit_id: Option<Option<i64>>,
    /// Ebenso das Fahrzeug (`einsatz_fahrzeug.id`), auf dem sie saß.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub erwartet_ef_id: Option<Option<i64>>,
}

/// Eine Material-Position der Vorlage im Body des Bildens (LLH-1261).
#[derive(Debug, Deserialize)]
pub struct AusVorlageMaterial {
    /// Die Position (`einheit_vorlage_material.id`).
    pub vorlage_material_id: i64,
}

/// Body von `POST …/units/from-template` (D3). Der Einheitenbaum kommt aus der Vorlage.
#[derive(Debug, Deserialize)]
pub struct AusVorlageBody {
    pub vorlage_id: i64,
    /// `stand` der Vorschau, nach der gewählt wurde. Hat jemand die Vorlage seither geändert, 409
    /// mit `grund: "veraltet"`; fehlt er, wird nicht verglichen.
    pub erwartet_stand: Option<String>,
    /// Name der obersten Einheit; fehlt er, gilt der Name der Vorlage.
    pub name: Option<String>,
    /// Abschnitt der obersten Einheit; Untereinheiten erben ihn.
    pub abschnitt_id: Option<i64>,
    /// Höchstens `kraefte_disposition::SAMMEL_MAX` vor dem Entdoppeln.
    #[serde(default)]
    pub fahrzeuge: Vec<AusVorlageFahrzeug>,
    /// Höchstens `kraefte_disposition::SAMMEL_MAX` vor dem Entdoppeln.
    #[serde(default)]
    pub personal: Vec<AusVorlagePerson>,
    /// Höchstens `kraefte_disposition::SAMMEL_MAX` vor dem Entdoppeln (LLH-1261).
    #[serde(default)]
    pub material: Vec<AusVorlageMaterial>,
}

/// Prüft eine Liste von außen gegen `SAMMEL_MAX` (vor dem Entdoppeln, 400) und entdoppelt je
/// Stamm-ID; die erste Zeile gewinnt (D7).
fn check_wahl(
    liste: Vec<aus_vorlage::Wahl>,
    art: &str,
) -> Result<Vec<aus_vorlage::Wahl>, AppError> {
    let max = crate::kraefte_disposition::SAMMEL_MAX;
    if liste.len() > max {
        return Err(AppError::Validation(format!(
            "Höchstens {max} {art} je Bildung"
        )));
    }
    Ok(crate::kraefte_disposition::dedupe(&liste, |w| w.id))
}

/// POST /api/incidents/{id}/units/from-template — Einheit samt Untereinheiten, Fahrzeugen und
/// gewählter Stammbesetzung aus einer Vorlage bilden (LLH-1049, Spec `kraefte-disposition`,
/// „Einheit aus Vorlage bilden“). Alles oder nichts in einer Transaktion: Gründe je Zeile 422,
/// mit Fahrzeugen das Recht am Modul Fahrzeuge, mit Personen das am Modul Personal, mit Material
/// das am Modul Material (LLH-1261; 403 vor jedem Schreiben). Genau ein ETB-Sammeleintrag in der Transaktion, Ereignisse nach dem Commit, auch an
/// Einheiten, aus denen umgehängt wurde.
pub async fn aus_vorlage_bilden(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    JsonBody(body): JsonBody<AusVorlageBody>,
) -> Result<(StatusCode, Json<aus_vorlage::AusVorlageErgebnis>), AppError> {
    // Listen und Name vor jeder Abfrage (`src/AGENTS.md`, „Eingabegrenzen“).
    let fahrzeuge = check_wahl(
        body.fahrzeuge
            .iter()
            .map(|f| aus_vorlage::Wahl {
                id: f.fahrzeug_id,
                umhaengen: f.umhaengen,
                erwartet_einheit_id: f.erwartet_einheit_id,
                ..Default::default()
            })
            .collect(),
        "Fahrzeuge",
    )?;
    let personal = check_wahl(
        body.personal
            .iter()
            .map(|p| aus_vorlage::Wahl {
                id: p.personal_id,
                umhaengen: p.umhaengen,
                erwartet_einheit_id: p.erwartet_einheit_id,
                erwartet_ef_id: p.erwartet_ef_id,
            })
            .collect(),
        "Personen",
    )?;
    // Material-Positionen haben kein „umhängen“; die Liste läuft durch dieselbe Prüfung.
    let material: Vec<i64> = check_wahl(
        body.material
            .iter()
            .map(|m| aus_vorlage::Wahl {
                id: m.vorlage_material_id,
                ..Default::default()
            })
            .collect(),
        "Material-Positionen",
    )?
    .into_iter()
    .map(|w| w.id)
    .collect();
    let name = body
        .name
        .as_deref()
        .map(|n| pflicht_max(n, "Name", crate::einheit::NAME_MAX))
        .transpose()?;
    if !fahrzeuge.is_empty() {
        ctx.fordere_zielmodul_schreiben::<Fahrzeuge>(&state.pool)
            .await?;
    }
    if !personal.is_empty() {
        ctx.fordere_zielmodul_schreiben::<Personal>(&state.pool)
            .await?;
    }
    if !material.is_empty() {
        ctx.fordere_zielmodul_schreiben::<Material>(&state.pool)
            .await?;
    }
    let einsatz_id = ctx.einsatz.id;
    let kontext = crate::kraefte_disposition::Kontext {
        einsatz_id,
        org_id: ctx.einsatz.org_id,
        benutzer_id: ctx.benutzer.id,
    };
    let lesen = aus_vorlage::Lesen {
        fahrzeuge: !fahrzeuge.is_empty(),
        personal: !personal.is_empty(),
        material: !material.is_empty(),
    };
    let anfrage = aus_vorlage::Anfrage {
        name: name.as_deref(),
        abschnitt_id: body.abschnitt_id,
        fahrzeuge: &fahrzeuge,
        personal: &personal,
        material: &material,
        erwartet_stand: body.erwartet_stand.as_deref(),
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (gebildet, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let plan =
            aus_vorlage::plan_tx(conn, einsatz_id, kontext.org_id, body.vorlage_id, lesen).await?;
        let gebildet = aus_vorlage::bilde_tx(conn, kontext, &plan, &anfrage).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &aus_vorlage::etb_text(&plan.knoten[0].name, &gebildet),
        )
        .await?;
        Ok((gebildet, etb_id))
    })?;
    // Das ETB-Ereignis gehört dazu: die Modul-Ereignisse frischen das Einsatztagebuch nicht auf.
    state.live.publiziere(einsatz_id, etb_id);
    for e in &gebildet.einheiten {
        sse_einheit(&state, einsatz_id, e.id);
    }
    for alt in &gebildet.alte_einheiten {
        sse_einheit(&state, einsatz_id, *alt);
    }
    // Ein umgehängtes Fahrzeug verlässt die Zeile seiner alten Einheit im Raum (LLH-1095, D7),
    // ein Fahrzeug ohne Einheit seinen Raum (LLH-1288).
    super::einsatz_bereitstellungsraum::sse_br_fuer(
        &state,
        einsatz_id,
        &gebildet.raeume,
        &gebildet.alte_einheiten,
    )
    .await;
    for f in &gebildet.fahrzeuge {
        sse_fahrzeug(&state, einsatz_id, f.id);
    }
    for alt in &gebildet.alte_fahrzeuge {
        sse_fahrzeug(&state, einsatz_id, *alt);
    }
    for p in &gebildet.personal {
        sse_personal(&state, einsatz_id, p.id);
    }
    for em in &gebildet.material {
        super::einsatz_material::sse_material(&state, einsatz_id, *em);
    }
    let einheit_ids: Vec<i64> = gebildet.einheiten.iter().map(|e| e.id).collect();
    Ok((
        StatusCode::CREATED,
        Json(aus_vorlage::AusVorlageErgebnis {
            einheit_id: einheit_ids[0],
            einheit_ids,
            fahrzeuge: gebildet.fahrzeuge.iter().map(|f| f.id).collect(),
            personal: gebildet.personal.iter().map(|p| p.id).collect(),
            material: gebildet.material.clone(),
        }),
    ))
}

/// PATCH-Body (LFH-306, Tri-State): jedes Feld optional, absent = unverändert,
/// `null` = leeren. Getrennt von [`EinheitBody`], damit der POST sein Pflicht-`name`
/// strukturell erzwingt.
///
/// **Kein `#[serde(default)]` an `sortier`** — das machte aus „nicht gesendet" ein
/// „auf 0 setzen". `sprechgruppe_ids` ist bereits als `Option<Vec<i64>>` tri-state
/// (absent = Zuordnung unverändert, `Some(vec)` ersetzt die Menge vollständig) und
/// war schon vor LFH-306 das Vorbild im Haus.
#[derive(Debug, Deserialize)]
pub struct EinheitPatchBody {
    pub name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub abschnitt_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub ueber_einheit_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub typ_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub fuehrer_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub soll_fuehrer: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub soll_unterfuehrer: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub soll_mannschaft: Option<Option<i64>>,
    /// Tri-State (LLH-1553): `null` oder `[]` = kein eigenes Qualifikationssoll, die Einheit
    /// erbt wieder das des Typs.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub quali_soll: Option<Option<Vec<QualiSollEingabe>>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub bemerkung: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub funkrufname: Option<Option<String>>,
    /// Ersetzt die Verbindungen vollständig (LLH-1134); fehlt = unverändert.
    pub verbindungen: Option<Vec<VerbindungBody>>,
    /// Abgelöst durch `verbindungen` (LLH-1134): im Body (auch `null`) → 400.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub kommunikationsmittel: Option<Option<IgnoredAny>>,
    /// Abgelöst durch `verbindungen` (LLH-1134): im Body (auch `null`) → 400.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub erreichbarkeit: Option<Option<IgnoredAny>>,
    pub sortier: Option<i64>,
    pub sprechgruppe_ids: Option<Vec<i64>>,
    /// Feld-CAS (LLH-1831, Spec `einheit-ansicht`, „Angabe der Einheit mit Altwert speichern“): je
    /// Feld der Wert beim Öffnen; fehlt = kein Vergleich, `null` = leer erwartet.
    pub erwartet: Option<EinheitErwartet>,
}

/// Altwerte der Einheit, dreiwertig wie [`EinheitPatchBody`]; die Soll-Stärke nur als Trio, die
/// Verbindungen als ganze Liste.
#[derive(Debug, Default, Deserialize)]
pub struct EinheitErwartet {
    pub name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub abschnitt_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub ueber_einheit_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub typ_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub fuehrer_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub soll_fuehrer: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub soll_unterfuehrer: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub soll_mannschaft: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub quali_soll: Option<Option<Vec<QualiSollEingabe>>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub bemerkung: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub funkrufname: Option<Option<String>>,
    pub verbindungen: Option<Vec<VerbindungBody>>,
}

/// Wirksame Werte für den Feld-CAS (LLH-1831): die eigene Spalte, sonst die des Typs. Feste
/// Ausdrücke aus dem Code, nie aus der Anfrage; das UPDATE liest sie am Stand vor dem Schreiben.
const WIRKSAM_SOLL_FUEHRER: &str = "COALESCE(soll_fuehrer, \
     (SELECT t.soll_fuehrer FROM einheit_typ t WHERE t.id = einsatz_einheit.typ_id))";
const WIRKSAM_SOLL_UNTERFUEHRER: &str = "COALESCE(soll_unterfuehrer, \
     (SELECT t.soll_unterfuehrer FROM einheit_typ t WHERE t.id = einsatz_einheit.typ_id))";
const WIRKSAM_SOLL_MANNSCHAFT: &str = "COALESCE(soll_mannschaft, \
     (SELECT t.soll_mannschaft FROM einheit_typ t WHERE t.id = einsatz_einheit.typ_id))";
const WIRKSAM_QUALI_SOLL: &str = "COALESCE(quali_soll, \
     (SELECT t.quali_soll FROM einheit_typ t WHERE t.id = einsatz_einheit.typ_id))";

/// PATCH /api/incidents/{id}/units/{eid} — echter Teil-Patch (LFH-306) inkl.
/// authoritativem `fuehrer_id`. Führer-Wechsel und Abschnitts-Zuordnungs-Änderung
/// schreiben je einen ETB-Eintrag.
pub async fn update(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<EinheitPatchBody>,
) -> Result<Json<EinheitAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Liste vor jedem Schreiben begrenzen (LFH-937, `src/AGENTS.md`, „Eingabegrenzen“).
    let sprechgruppe_ids = body
        .sprechgruppe_ids
        .map(crate::sprechgruppe::normalisiere_ids)
        .transpose()?;
    let name = body
        .name
        .as_deref()
        .map(|n| pflicht_max(n, "Name", crate::einheit::NAME_MAX))
        .transpose()?;
    // Freitexte vor `require_aktiv` (409) und den Soll-Prüfungen (LLH-1242, Spec `eingabegrenzen`).
    let bemerkung = optional_max_tri(body.bemerkung, "Bemerkung", BEMERKUNG_MAX)?;
    let funkrufname = optional_max_tri(body.funkrufname, "Funkrufname", FUNKRUFNAME_MAX)?;
    let quali_soll = quali_soll::form_tri(body.quali_soll)?;
    verbindungen::lehne_altfelder_ab(
        body.kommunikationsmittel.is_some(),
        body.erreichbarkeit.is_some(),
    )?;
    let neue_verbindungen = body
        .verbindungen
        .map(verbindungen::pruefe_liste)
        .transpose()?;

    // Feld-CAS (LLH-1831, design.md D1/D2): Altwert nur mit Änderung desselben Felds, das
    // Soll-Trio ganz oder gar nicht (422); Formen wie der Patch (getrimmt, gespeicherte Form).
    let erwartet = body.erwartet.unwrap_or_default();
    // Lage je Feld vor den Einzelprüfungen festhalten; die Kombination (422) prüft erst danach,
    // damit ein 400 je Feld vorgeht (`src/AGENTS.md`, Statuscode-Konvention).
    let erwartet_lage: &[crate::feld_cas::FeldLage] = &[
        ("name", erwartet.name.is_some(), name.is_some()),
        (
            "abschnitt_id",
            erwartet.abschnitt_id.is_some(),
            body.abschnitt_id.is_some(),
        ),
        (
            "ueber_einheit_id",
            erwartet.ueber_einheit_id.is_some(),
            body.ueber_einheit_id.is_some(),
        ),
        ("typ_id", erwartet.typ_id.is_some(), body.typ_id.is_some()),
        (
            "fuehrer_id",
            erwartet.fuehrer_id.is_some(),
            body.fuehrer_id.is_some(),
        ),
        (
            "soll_fuehrer",
            erwartet.soll_fuehrer.is_some(),
            body.soll_fuehrer.is_some(),
        ),
        (
            "soll_unterfuehrer",
            erwartet.soll_unterfuehrer.is_some(),
            body.soll_unterfuehrer.is_some(),
        ),
        (
            "soll_mannschaft",
            erwartet.soll_mannschaft.is_some(),
            body.soll_mannschaft.is_some(),
        ),
        (
            "quali_soll",
            erwartet.quali_soll.is_some(),
            quali_soll.is_some(),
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
            "verbindungen",
            erwartet.verbindungen.is_some(),
            neue_verbindungen.is_some(),
        ),
    ];
    let erwartet_name = erwartet.name.as_deref().map(str::trim);
    let erwartet_quali = quali_soll::form_tri(erwartet.quali_soll)?;
    let erwartet_bemerkung = optional_max_tri(erwartet.bemerkung, "Bemerkung", BEMERKUNG_MAX)?;
    let erwartet_funkrufname =
        optional_max_tri(erwartet.funkrufname, "Funkrufname", FUNKRUFNAME_MAX)?;
    let erwartet_verbindungen = erwartet
        .verbindungen
        .map(verbindungen::pruefe_liste)
        .transpose()?;
    crate::feld_cas::pruefe_felder(
        erwartet_lage,
        &[
            (
                "soll_fuehrer",
                "soll_unterfuehrer",
                "erwartet trägt die Soll-Stärke nur als Trio",
            ),
            (
                "soll_unterfuehrer",
                "soll_mannschaft",
                "erwartet trägt die Soll-Stärke nur als Trio",
            ),
        ],
    )?;
    let altwerte = {
        use crate::feld_cas::ExpectedValue::{Integer, Text};
        let mut w = crate::feld_cas::ExpectedValues::new();
        w.push("name", erwartet_name.map(|n| Text(Some(n))));
        w.push("abschnitt_id", erwartet.abschnitt_id.map(Integer));
        w.push("ueber_einheit_id", erwartet.ueber_einheit_id.map(Integer));
        w.push("typ_id", erwartet.typ_id.map(Integer));
        w.push("fuehrer_id", erwartet.fuehrer_id.map(Integer));
        // Soll-Stärke und Qualifikationssoll zeigt die Ansicht wirksam (eigener Wert, sonst der des
        // Typs); verglichen wird deshalb der wirksame Wert, sonst wäre ein geerbter stets ein
        // Konflikt (design.md D2).
        w.push(WIRKSAM_SOLL_FUEHRER, erwartet.soll_fuehrer.map(Integer));
        w.push(
            WIRKSAM_SOLL_UNTERFUEHRER,
            erwartet.soll_unterfuehrer.map(Integer),
        );
        w.push(
            WIRKSAM_SOLL_MANNSCHAFT,
            erwartet.soll_mannschaft.map(Integer),
        );
        w.push(
            WIRKSAM_QUALI_SOLL,
            erwartet_quali.as_ref().map(|v| Text(v.as_deref())),
        );
        w.push(
            "bemerkung",
            erwartet_bemerkung.as_ref().map(|v| Text(v.as_deref())),
        );
        w.push(
            "funkrufname",
            erwartet_funkrufname.as_ref().map(|v| Text(v.as_deref())),
        );
        w
    };

    require_aktiv(&state, einsatz_id, eid).await?;
    let vorher = einheit_repo::laden(&state.pool, einsatz_id, eid).await?;
    // Das Soll-Trio trägt die Mehrspalten-Invariante „alle drei oder keiner" und wird
    // deshalb gegen den EFFEKTIVZUSTAND geprüft (Patch gewinnt, sonst Bestand) — sonst
    // lehnte `{"soll_mannschaft":20}` auf eine Zeile mit vollem Trio als „halb geleert" ab.
    // Geschrieben wird trotzdem nur der Patch, nie das gemergte Trio.
    let bestand_soll = einheit_repo::soll_roh(&state.pool, einsatz_id, eid).await?;
    let effektiv = |patch: Option<Option<i64>>, gespeichert: Option<i64>| match patch {
        Some(v) => v,
        None => gespeichert,
    };
    Staerke::from_options(
        effektiv(body.soll_fuehrer, bestand_soll.0),
        effektiv(body.soll_unterfuehrer, bestand_soll.1),
        effektiv(body.soll_mannschaft, bestand_soll.2),
    )
    .map_err(AppError::Validation)?;

    // Führerwechsel heißt jetzt „Feld im Patch enthalten UND Wert verschieden". Ein Patch
    // OHNE `fuehrer_id` (so ruft die Einheiten-Seite an) darf keinen Führerwechsel auf
    // `None` samt ETB-Eintrag auslösen — unter dem alten Vollersatz tat er genau das.
    let fuehrer_neu = body.fuehrer_id;
    let fuehrer_wechsel = matches!(fuehrer_neu, Some(neu) if neu != vorher.fuehrer_id);
    // Führer-Gültigkeit VOR jeglichem Write prüfen, damit ein ungültiger Führer
    // (Nicht-Mitglied) kein Teil-Update der übrigen Felder hinterlässt.
    if fuehrer_wechsel {
        einheit_repo::check_fuehrer(&state.pool, einsatz_id, eid, fuehrer_neu.flatten()).await?;
    }
    // Ebenso die Sprechgruppen (LLH-1692): eine nicht zuordenbare ID (422) und das Paar mit
    // einer gleichnamigen Einsatz-Sprechgruppe (409, LLH-1645) scheitern, bevor `patche` etwas
    // speichert. Die Paarprüfung läuft in der Schreibtransaktion noch einmal (LLH-1650).
    if let Some(ids) = &sprechgruppe_ids {
        crate::sprechgruppe::repo::pruefe_zuordenbar(
            &state.pool,
            ctx.einsatz.org_id,
            einsatz_id,
            ids,
        )
        .await?;
        crate::sprechgruppe::repo::pruefe_kein_lokales_paar(
            &mut *state.pool.acquire().await?,
            einsatz_id,
            ids,
        )
        .await?;
    }
    let patch = EinheitPatch {
        name: name.as_deref(),
        fuehrer_id: if fuehrer_wechsel { fuehrer_neu } else { None },
        abschnitt_id: body.abschnitt_id,
        ueber_einheit_id: body.ueber_einheit_id,
        typ_id: body.typ_id,
        soll_fuehrer: body.soll_fuehrer,
        soll_unterfuehrer: body.soll_unterfuehrer,
        soll_mannschaft: body.soll_mannschaft,
        quali_soll: quali_soll.as_ref().map(|v| v.as_deref()),
        bemerkung: bemerkung.as_ref().map(|v| v.as_deref()),
        funkrufname: funkrufname.as_ref().map(|v| v.as_deref()),
        sortier: body.sortier,
    };
    einheit_repo::pruefe_patch(&state.pool, einsatz_id, ctx.einsatz.org_id, eid, &patch).await?;
    // Spaltenfelder samt Führer, Verbindungen und Vermerk in EINER Schreibtransaktion
    // (LLH-1831/LLH-1834, design.md D2/D3): ein veralteter Altwert schreibt nichts, auch keinen
    // ETB-Eintrag (der entsteht erst nach dem Commit).
    let von = ctx.benutzer.id;
    let bezug = verbindungen::Bezug::Einheit(eid);
    crate::write_retry!(&state.pool, |conn| {
        let werte_vorher = einheit_repo::werte_tx(conn, einsatz_id, eid).await?;
        let verbindungen_vorher = verbindungen::liste_tx(conn, einsatz_id, bezug).await?;
        if erwartet_verbindungen
            .as_ref()
            .is_some_and(|alt| *alt != verbindungen_vorher)
        {
            return Err(AppError::Veraltet);
        }
        einheit_repo::patche_tx(conn, einsatz_id, eid, &patch, &altwerte).await?;
        let mut felder = Vec::new();
        if let Some(liste) = &neue_verbindungen {
            verbindungen::ersetzen_tx(conn, einsatz_id, bezug, liste).await?;
            if *liste != verbindungen_vorher {
                felder.push("verbindungen");
            }
        }
        let werte_nachher = einheit_repo::werte_tx(conn, einsatz_id, eid).await?;
        felder.extend(werte_vorher.geaenderte_felder(&werte_nachher));
        crate::einsatz::feld_vermerk::setze_tx(
            conn,
            einsatz_id,
            crate::einsatz::feld_vermerk::Objekt::Einheit(eid),
            &felder,
            von,
        )
        .await?;
        Ok(())
    })?;
    let nachher = einheit_repo::laden(&state.pool, einsatz_id, eid).await?;
    // Die Personenzeile trägt Name und Abschnitt der versorgenden Einheit (LLH-1682). Gleich
    // nach dem Schreiben melden, was gespeichert ist.
    if vorher.name != nachher.name || vorher.abschnitt_id != nachher.abschnitt_id {
        super::einsatz_person::sse_versorgte_personen(&state, einsatz_id, &[eid]).await;
    }

    // Die Sprechgruppen schreiben danach für sich (idempotente Einzelwege, LLH-1692). Scheitert
    // das doch noch (ein Rennen mit der Prüfung oben oder 503), sind die übrigen Angaben schon
    // gespeichert: ETB und Live-Ereignis laufen trotzdem, der Fehler geht danach an den Client.
    let rest: Result<(), AppError> = async {
        if let Some(ids) = &sprechgruppe_ids {
            crate::sprechgruppe::repo::setze_einheit_sprechgruppen(
                &state.pool,
                ctx.einsatz.org_id,
                einsatz_id,
                eid,
                ids,
            )
            .await?;
        }
        Ok(())
    }
    .await;
    // Endgültige Anzeige (inkl. neu aufgelöstem Führer-Namen, Sprechgruppen und Verbindungen).
    let final_anzeige = einheit_repo::laden(&state.pool, einsatz_id, eid).await?;

    // Nur ein wirklich gespeicherter Führerwechsel kommt ins ETB.
    if fuehrer_wechsel && final_anzeige.fuehrer_id != vorher.fuehrer_id {
        let inhalt = match (&vorher.fuehrer_name, &final_anzeige.fuehrer_name) {
            (None, Some(neu)) => format!(
                "Einheit «{}»: Einheitsführer «{}» gesetzt",
                final_anzeige.name, neu
            ),
            (Some(alt), Some(neu)) => format!(
                "Einheit «{}»: Einheitsführer «{}» → «{}»",
                final_anzeige.name, alt, neu
            ),
            (Some(alt), None) => format!(
                "Einheit «{}»: Einheitsführer «{}» entfernt",
                final_anzeige.name, alt
            ),
            (None, None) => String::new(),
        };
        if !inhalt.is_empty() {
            super::etb_system_degradiert(&state, einsatz_id, ctx.benutzer.id, &inhalt).await;
        }
    }
    if vorher.abschnitt_id != nachher.abschnitt_id {
        let inhalt = match &nachher.abschnitt_name {
            Some(a) => format!("Einheit «{}»: Abschnitt «{}» zugeordnet", nachher.name, a),
            None => format!("Einheit «{}»: Abschnittszuordnung aufgehoben", nachher.name),
        };
        super::etb_system_degradiert(&state, einsatz_id, ctx.benutzer.id, &inhalt).await;
    }
    sse_einheit(&state, einsatz_id, eid);
    // Das Detail des Bereitstellungsraums nennt die Einheit beim Namen (LLH-1095, D7).
    if vorher.name != final_anzeige.name {
        super::einsatz_bereitstellungsraum::sse_br_der_einheit(&state, einsatz_id, eid).await;
    }
    rest?;
    Ok(Json(final_anzeige))
}

/// System-Eintrag zu einer wirksamen Sprechgruppen-Änderung an der Einheit (LLH-1265, Change
/// `pcrn0wn1-einheit-sprechgruppen-einzelwege`, design.md D3): „Einheit «…»: …“ über den
/// gemeinsamen, degradierten Helfer [`super::etb_sprechgruppe`].
async fn etb_sprechgruppe(
    state: &AppState,
    ctx: &EinsatzSchreibzugriff<Einheiten>,
    eid: i64,
    sg: i64,
    wirkung: &str,
) {
    let einsatz_id = ctx.einsatz.id;
    let name = sqlx::query_scalar::<_, String>(
        "SELECT name FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
    )
    .bind(eid)
    .bind(einsatz_id)
    .fetch_one(&state.pool)
    .await
    .map(|name| format!("Einheit «{name}»"))
    .map_err(AppError::from);
    let (org_id, benutzer_id) = (ctx.einsatz.org_id, ctx.benutzer.id);
    super::etb_sprechgruppe(state, einsatz_id, org_id, benutzer_id, name, sg, wirkung).await;
}

/// PUT /api/incidents/{id}/units/{eid}/talk-groups/{sg} — eine Sprechgruppe zuordnen
/// (LFH-893, design.md D5). Idempotent; dieselbe Prüfung, Zuordnung und Live-Wirkung wie der
/// PATCH mit `sprechgruppe_ids`. Anders als der PATCH schreibt eine wirksame Zuordnung einen
/// System-Eintrag ins ETB (LLH-1265, D3), eine wiederholte keinen.
pub async fn sprechgruppe_zuordnen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid, sg)): PfadParam<(i64, i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    require_aktiv(&state, einsatz_id, eid).await?;
    let ziel = crate::sprechgruppe::repo::Zuordnungsziel::Einheit(eid);
    if crate::sprechgruppe::repo::einzeln_zuordnen(
        &state.pool,
        ctx.einsatz.org_id,
        einsatz_id,
        ziel,
        sg,
    )
    .await?
    {
        sse_einheit(&state, einsatz_id, eid);
        etb_sprechgruppe(&state, &ctx, eid, sg, "zugeordnet").await;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// DELETE /api/incidents/{id}/units/{eid}/talk-groups/{sg} — Zuordnung lösen, idempotent;
/// eine wirksame Lösung schreibt einen System-Eintrag ins ETB (LLH-1265, D3).
pub async fn sprechgruppe_loesen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid, sg)): PfadParam<(i64, i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let ziel = crate::sprechgruppe::repo::Zuordnungsziel::Einheit(eid);
    if crate::sprechgruppe::repo::einzeln_loesen(&state.pool, einsatz_id, ziel, sg).await? {
        sse_einheit(&state, einsatz_id, eid);
        etb_sprechgruppe(&state, &ctx, eid, sg, "entfernt").await;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// DELETE /api/incidents/{id}/units/{eid} — auflösen (LLH-1079, Spec `kraefte-entlassung`):
/// Kräfte lösen, die Zeile bleibt als aufgelöst mit Zeitachse, abgelösten Schichten und
/// ETB-Verknüpfungen stehen; ohne jede Spur wird sie gelöscht. Aufgelöst → 409. ETB-Eintrag.
pub async fn aufloesen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    end_einheit(&state, &ctx, eid, einheit_repo::Aufloesung::Aufloesen).await
}

/// POST /api/incidents/{id}/units/{eid}/annul — Fehlanlage löschen (LLH-1079,
/// design.md D3): nur ohne jede Spur, sonst 422 mit dem Grund; aufgelöst → 409. ETB-Eintrag.
pub async fn stornieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    end_einheit(&state, &ctx, eid, einheit_repo::Aufloesung::Stornieren).await
}

/// Körper von `POST …/units/{eid}/take-over` (LLH-1075, design.md D10): beide optional.
#[derive(Debug, Default, Deserialize, utoipa::ToSchema)]
pub struct UebernahmeBody {
    #[serde(default)]
    pub abschnitt_id: Option<i64>,
    #[serde(default)]
    pub ueber_einheit_id: Option<i64>,
}

/// POST /api/incidents/{id}/units/{eid}/take-over — eine unangemeldete Einheit übernehmen
/// (LLH-1075, design.md D10, Spec `bereitstellungsraum-belegung`): Kennzeichen aufheben, gewählte
/// Unterstellung, Meldung des Eintreffens bestätigen, genau ein ETB. Bleibt im Raum.
pub async fn uebernehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<UebernahmeBody>,
) -> Result<Json<EinheitAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let org_id = ctx.einsatz.org_id;
    let u = einheit_repo::Uebernahme {
        abschnitt_id: body.abschnitt_id,
        ueber_einheit_id: body.ueber_einheit_id,
    };
    einheit_repo::check_uebernahme(&state.pool, einsatz_id, org_id, eid, &u).await?;
    let jetzt = crate::zeit::jetzt();
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let benutzer_id = ctx.benutzer.id;
    let (ergebnis, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let ergebnis =
            einheit_repo::uebernehmen_tx(conn, org_id, einsatz_id, eid, &u, benutzer_id, &jetzt)
                .await?;
        let text = crate::einheit::etb_text_uebernommen(
            &ergebnis.name,
            ergebnis.abschnitt.as_deref(),
            ergebnis.ueber.as_deref(),
        );
        let etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, benutzer_id, startwert, &text).await?;
        Ok((ergebnis, etb_id))
    })?;
    // D12: das Ereignis `einheit` frischt das Detail des Raums nicht auf, das Kennzeichen an der
    // Belegungszeile bliebe sonst stehen.
    state.live.publiziere(einsatz_id, etb_id);
    sse_einheit(&state, einsatz_id, eid);
    if let Some(br_id) = ergebnis.br_id {
        super::einsatz_bereitstellungsraum::sse_br(&state, einsatz_id, br_id);
    }
    if ergebnis.meldung_id.is_some() {
        crate::meldung::sse(&state, einsatz_id);
    }
    // Eine unangemeldete Einheit kann schon Personen versorgen; deren Zeilen tragen den
    // Abschnitt der Einheit per Join (LLH-1682).
    if u.abschnitt_id.is_some() {
        super::einsatz_person::sse_versorgte_personen(&state, einsatz_id, &[eid]).await;
    }
    Ok(Json(
        einheit_repo::laden(&state.pool, einsatz_id, eid).await?,
    ))
}

/// POST /api/incidents/{id}/units/{eid}/reject — eine unangemeldete Einheit abweisen
/// (LLH-1075, design.md D11): auflösen (Austritt, Zeitachsen-Entlassung), jedes ihrer Fahrzeuge
/// entlassen, Meldung bestätigen, genau ein ETB. Verlangt zusätzlich das Recht Fahrzeuge.
pub async fn abweisen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    ctx.fordere_zielmodul_schreiben::<Fahrzeuge>(&state.pool)
        .await?;
    let einsatz_id = ctx.einsatz.id;
    let org_id = ctx.einsatz.org_id;
    let jetzt = crate::zeit::jetzt();
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let benutzer_id = ctx.benutzer.id;
    let (ergebnis, etb_id, getrennt_ids) = crate::write_retry!(&state.pool, |conn| {
        let ergebnis =
            einheit_repo::abweisen_tx(conn, org_id, einsatz_id, eid, benutzer_id, &jetzt).await?;
        let fahrzeuge: Vec<String> = ergebnis
            .entlassen
            .iter()
            .map(|(_, funkrufname, _)| funkrufname.clone())
            .collect();
        let beladung = ergebnis
            .entlassen
            .iter()
            .map(|(_, _, e)| e.material.len())
            .sum();
        let text = crate::einheit::etb_text_abgewiesen(
            &ergebnis.name,
            ergebnis.br_bezeichnung.as_deref(),
            &fahrzeuge,
            beladung,
        );
        let etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, benutzer_id, startwert, &text).await?;
        // Die Ortung endet mit dem Fahrzeug (LLH-2091): je getrennter Kopplung ein Eintrag in
        // derselben Transaktion.
        let mut getrennt_ids = Vec::new();
        for (_, funkrufname, e) in &ergebnis.entlassen {
            if e.ortung.is_some() {
                getrennt_ids.push(
                    crate::etb::system_audit_tx(
                        conn,
                        einsatz_id,
                        benutzer_id,
                        startwert,
                        &crate::fahrzeug::etb_text_getrennt(funkrufname),
                    )
                    .await?,
                );
            }
        }
        Ok((ergebnis, etb_id, getrennt_ids))
    })?;
    state.live.publiziere(einsatz_id, etb_id);
    for id in getrennt_ids {
        state.live.publiziere(einsatz_id, id);
    }
    notify_aufgeloest(&state, einsatz_id, eid, &ergebnis.aufgeloest).await;
    let mut fuehrungsstelle = false;
    for (ef_id, _, e) in &ergebnis.entlassen {
        sse_fahrzeug(&state, einsatz_id, *ef_id);
        for ep_id in &e.besatzung {
            sse_personal(&state, einsatz_id, *ep_id);
        }
        for em_id in &e.material {
            sse_material(&state, einsatz_id, *em_id);
        }
        fuehrungsstelle |= e.trug_fuehrungsstelle;
    }
    if fuehrungsstelle {
        crate::routes::einsatz::kopf_geaendert(&state, einsatz_id).await;
    }
    if ergebnis.meldung_id.is_some() {
        crate::meldung::sse(&state, einsatz_id);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Auflösen und Stornieren teilen Ablauf und Meldeweg.
async fn end_einheit(
    state: &AppState,
    ctx: &EinsatzSchreibzugriff<Einheiten>,
    eid: i64,
    art: einheit_repo::Aufloesung,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let name = einheit_name(state, einsatz_id, eid).await?;
    let jetzt = crate::zeit::jetzt();
    // F06/LFH-244 Tier-A: Auflösung (Freigaben, Hochzug, Schicht, Belegung, Endzustand) und
    // System-ETB atomar in EINER Tx. SSE erst nach dem Commit.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (ergebnis, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let ergebnis =
            einheit_repo::aufloesen_tx(conn, einsatz_id, eid, ctx.benutzer.id, &jetzt, art).await?;
        let text = match art {
            // Das Entlassen der ganzen Einheit hat einen eigenen Weg und Text (`entlassen`).
            einheit_repo::Aufloesung::Aufloesen | einheit_repo::Aufloesung::Entlassen => {
                crate::einheit::etb_text_aufgeloest(&name)
            }
            einheit_repo::Aufloesung::Stornieren => crate::einheit::etb_text_storniert(&name),
        };
        let etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                .await?;
        // Der Eintrag der Auflösung nennt die stehen gebliebene Einheit (LLH-1266, design.md D4):
        // Filter „betrifft Einheit“ und Verweis auf ihre lesende Ansicht. Die Spurprüfung ist
        // gelaufen; eine gelöschte Einheit verknüpft nichts.
        if !ergebnis.geloescht {
            crate::etb::repo::link_einheit_tx(conn, etb_id, eid).await?;
        }
        Ok((ergebnis, etb_id))
    })?;
    super::etb_verteilen(state, einsatz_id, [etb_id]);
    notify_aufgeloest(state, einsatz_id, eid, &ergebnis).await;
    Ok(StatusCode::NO_CONTENT)
}

/// Nach dem Commit des Auflösens: die Einheit selbst (auch ihre Zeitachse), ihre Unter-Einheiten,
/// jede gelöste Kraft, die Ablösung samt entfallener Planungen (LLH-1131) und ein verlassener
/// Bereitstellungsraum (LLH-1189-Meldeweg, design.md „Schnittstellen“).
async fn notify_aufgeloest(
    state: &AppState,
    einsatz_id: i64,
    eid: i64,
    ergebnis: &einheit_repo::Aufgeloest,
) {
    sse_einheit(state, einsatz_id, eid);
    for kind in &ergebnis.kinder {
        sse_einheit(state, einsatz_id, *kind);
    }
    for ep_id in &ergebnis.personal {
        sse_personal(state, einsatz_id, *ep_id);
    }
    for ef_id in &ergebnis.fahrzeuge {
        sse_fahrzeug(state, einsatz_id, *ef_id);
    }
    for em_id in &ergebnis.material {
        sse_material(state, einsatz_id, *em_id);
    }
    // Mit ETB-Einträgen meldet `publish_kopplung` die Ablösung selbst.
    if ergebnis.abloesung && ergebnis.abloesung_wirkung.etb.is_empty() {
        state
            .live
            .publiziere_einsatz(einsatz_id, LiveEvent::Abloesung);
    }
    if let Some(br_id) = ergebnis.br {
        super::einsatz_bereitstellungsraum::sse_br(state, einsatz_id, br_id);
    }
    // Gekoppelte Handys der Einheit (LLH-1579) enden ohne Neuladen; ihr ETB-Eintrag erscheint live.
    for g in &ergebnis.geraete {
        state.live.melde_kopplung_ende(g.kopplung_id);
        state.live.publiziere(einsatz_id, g.etb_id);
        // Ein Helfer der Einheit: die Leitung sieht das Ende, die Lagekarte die Person ohne
        // Position (`helfer::ende`).
        super::helfer::melde_helfer_ende(state, einsatz_id, g.kopplung_id).await;
    }
    super::abloesung::publish_kopplung(
        state,
        einsatz_id,
        &ergebnis.abloesung_wirkung.etb,
        &ergebnis.abloesung_wirkung.anlaesse,
    )
    .await;
}

/// Die Schreibrechte, die das Entlassen einer ganzen Einheit je Art ihrer Kräfte braucht
/// (LLH-2541; `src/AGENTS.md`, „Querwege prüfen das Zielrecht“).
async fn entlassung_rechte(
    state: &AppState,
    ctx: &crate::einsatz::kontext::EinsatzKontext,
) -> Result<entlassung::EntlassungRechte, AppError> {
    Ok(entlassung::EntlassungRechte {
        einheiten: ctx
            .darf_zielmodul_schreiben::<Einheiten>(&state.pool)
            .await?,
        personal: ctx
            .darf_zielmodul_schreiben::<Personal>(&state.pool)
            .await?,
        fahrzeuge: ctx
            .darf_zielmodul_schreiben::<Fahrzeuge>(&state.pool)
            .await?,
        material: ctx
            .darf_zielmodul_schreiben::<Material>(&state.pool)
            .await?,
    })
}

/// GET /api/incidents/{id}/units/{eid}/stand-down — wer mit dem Entlassen der Einheit geht
/// (LLH-2541, Wahl E1): die Einheit samt Untereinheiten, ihre Personen, Fahrzeuge und
/// Materialposten. Fehlt ein Schreibrecht, steht der Grund in `gesperrt` statt eines 403;
/// aufgelöst → 409.
pub async fn entlassen_vorschau(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Einheiten>,
    PfadParam((_eid, eid)): PfadParam<(i64, i64)>,
) -> Result<Json<entlassung::EinheitEntlassungVorschau>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let umfang = {
        let mut conn = state.pool.acquire().await?;
        entlassung::lade_umfang_tx(&mut conn, einsatz_id, eid).await?
    };
    let rechte = entlassung_rechte(&state, &ctx).await?;
    Ok(Json(umfang.vorschau(entlassung::gesperrt(&umfang, rechte))))
}

/// POST /api/incidents/{id}/units/{eid}/stand-down — die Einheit samt Untereinheiten in einem
/// Schritt aus dem Einsatz entlassen (LLH-2541, Wahl E1; Ablauf an
/// [`entlassung::entlassen_tx`]): jede Kraft wie über ihre Einzelroute, dann jede Einheit weich
/// aufgelöst, ein ETB-Eintrag. Body optional; `expected` (Kennungen der Vorschau) weicht ab →
/// 409 `veraltet`. Fehlt das Schreibrecht für eine vorhandene Art Kraft → 403 mit Grund;
/// aufgelöst → 409. Rückgängig bis `ruecknahme_bis` über `…/stand-down/undo`.
pub async fn entlassen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid)): PfadParam<(i64, i64)>,
    body: Option<JsonBody<entlassung::EinheitEntlassungBody>>,
) -> Result<Json<entlassung::EinheitEntlassungAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let erwartet = body
        .and_then(|JsonBody(b)| b.expected)
        .map(entlassung::EinheitEntlassungErwartet::normalisiert)
        .transpose()?;
    let rechte = entlassung_rechte(&state, &ctx).await?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        entlassung::entlassen_tx(
            conn,
            einsatz_id,
            eid,
            ctx.benutzer.id,
            &jetzt,
            startwert,
            erwartet.as_ref(),
            rechte,
        )
        .await
    })?;
    super::etb_verteilen(&state, einsatz_id, ergebnis.etb_ids.iter().copied());
    for (ep_id, vorzustand) in &ergebnis.personal {
        super::einsatz_personal::melde_entlassen(&state, einsatz_id, *ep_id, vorzustand).await;
    }
    for (em_id, e) in &ergebnis.material {
        sse_material(&state, einsatz_id, *em_id);
        if let Some(o) = e.ort {
            super::einsatz_material::sse_ort(&state, einsatz_id, o);
        }
    }
    for (ef_id, e) in &ergebnis.fahrzeuge {
        super::einsatz_fahrzeug::melde_entlassen(&state, einsatz_id, *ef_id, e).await;
    }
    for (id, a) in &ergebnis.aufgeloest {
        notify_aufgeloest(&state, einsatz_id, *id, a).await;
    }
    let ruecknahme_bis =
        crate::zeit::plus_minuten(&jetzt, crate::entlassung::RUECKNAHME_FRIST_MINUTEN)
            .ok_or_else(|| AppError::Internal("Rücknahmefrist nicht berechenbar".into()))?;
    Ok(Json(entlassung::EinheitEntlassungAntwort {
        ruecknahme_bis,
    }))
}

/// POST /api/incidents/{id}/units/{eid}/stand-down/undo — „Rückgängig“ nach dem Entlassen der
/// ganzen Einheit (LLH-2541, Ablauf an [`entlassung::zuruecknehmen_tx`]). Kein Body: den
/// Vorzustand hält die Einheit. Nur die entlassende Person, höchstens
/// [`crate::entlassung::RUECKNAHME_FRIST_MINUTEN`] danach, nur einmal; sonst 409. Was inzwischen
/// anders gebunden ist oder wofür das Modulrecht fehlt, bleibt aus und steht in `ausgelassen`.
/// Ein ETB-Eintrag, Live-Meldungen wie bei den Rücknahmen der Einzelrouten.
pub async fn entlassung_zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid)): PfadParam<(i64, i64)>,
) -> Result<Json<entlassung::EinheitEntlassungRuecknahmeAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let rechte = entlassung::RuecknahmeRechte {
        personal: ctx
            .darf_zielmodul_schreiben::<Personal>(&state.pool)
            .await?,
        fahrzeuge: ctx
            .darf_zielmodul_schreiben::<Fahrzeuge>(&state.pool)
            .await?,
        material: ctx
            .darf_zielmodul_schreiben::<Material>(&state.pool)
            .await?,
        bereitstellungsraeume: ctx
            .darf_zielmodul_schreiben::<Bereitstellungsraeume>(&state.pool)
            .await?,
        unfallhilfsstellen: ctx
            .darf_zielmodul_schreiben::<Unfallhilfsstellen>(&state.pool)
            .await?,
        einsatzabschnitte: ctx
            .darf_zielmodul_schreiben::<Einsatzabschnitte>(&state.pool)
            .await?,
        // Wie das Gate der Führungsstelle (`EinsatzVerwaltungszugriff`), wie bei der Person.
        einsatzdaten: ctx
            .fordere_recht_oder_admin(crate::einsatz::recht::EinsatzRecht::Edit)
            .is_ok(),
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        entlassung::zuruecknehmen_tx(
            conn,
            einsatz_id,
            eid,
            ctx.benutzer.id,
            &jetzt,
            startwert,
            rechte,
        )
        .await
    })?;
    super::etb_verteilen(&state, einsatz_id, ergebnis.etb_ids.iter().copied());
    for id in &ergebnis.einheiten {
        sse_einheit(&state, einsatz_id, *id);
    }
    for (ef_id, r) in &ergebnis.fahrzeuge {
        super::einsatz_fahrzeug::melde_ruecknahme(&state, einsatz_id, *ef_id, r).await;
    }
    for (em_id, r) in &ergebnis.material {
        sse_material(&state, einsatz_id, *em_id);
        if let Some(o) = r.ort {
            super::einsatz_material::sse_ort(&state, einsatz_id, o);
        }
    }
    for (ep_id, r) in &ergebnis.personal {
        super::einsatz_personal::melde_ruecknahme(&state, einsatz_id, *ep_id, r).await;
    }
    Ok(Json(entlassung::EinheitEntlassungRuecknahmeAntwort {
        ausgelassen: ergebnis.ausgelassen,
    }))
}

/// Abfrage des Rückgängig nach „Aus Einheit lösen“ (LLH-1722, Spec `einheit-ansicht`):
/// `nur_wenn_frei=1` lehnt mit 409 ab, wenn der Datensatz inzwischen in einer anderen Einheit
/// steht; `als_fuehrer=1` setzt die Person wieder als Führer ein, 409, wenn die Einheit inzwischen
/// einen anderen hat.
#[derive(Debug, Default, Deserialize)]
pub struct ZuruecknahmeParams {
    nur_wenn_frei: Option<String>,
    als_fuehrer: Option<String>,
}

/// PUT .../units/{eid}/personnel/{ep_id} — Person zuordnen oder umhängen, aus der Einheit
/// wie aus Personalliste und Personenansicht (LLH-1060 D3). ETB-Eintrag, der beim Umhängen die
/// vorige Einheit und eine dabei endende Führung nennt; gemeldet werden die neue, die vorige und
/// jede Einheit, deren Führung endet, und die Person. Dieselbe Einheit noch einmal schreibt und
/// meldet nichts (LLH-1262, Gegenstück zu LLH-1073 D2 am Fahrzeug).
pub async fn personal_zuordnen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid, ep_id)): PfadParam<(i64, i64, i64)>,
    Query(params): Query<ZuruecknahmeParams>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let nur_wenn_frei = parse_flag(params.nur_wenn_frei.as_deref(), "nur_wenn_frei")?;
    let als_fuehrer = parse_flag(params.als_fuehrer.as_deref(), "als_fuehrer")?;
    let einheit = einheit_name(&state, einsatz_id, eid).await?;
    // F06/LFH-244 Tier-A: Zuordnung (inkl. Führer-Bereinigung) + System-ETB-Eintrag atomar in
    // EINER Tx. Name, vorige Einheit und endende Führung kommen aus dem Write. Das Rückgängig nach
    // „Aus Einheit lösen“ (LLH-1722) prüft vorher, dass die Person frei ist, und setzt die Führung
    // in derselben Tx wieder; scheitert die, bleibt nichts geschrieben.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (zuordnung, etb_id) = crate::write_retry!(&state.pool, |conn| {
        if nur_wenn_frei {
            mitglied_repo::require_personal_frei_tx(conn, einsatz_id, eid, ep_id).await?;
        }
        let z = mitglied_repo::zuordnen_personal_tx(
            conn,
            einsatz_id,
            eid,
            ep_id,
            Some(ctx.benutzer.id),
        )
        .await?;
        let fuehrer_gesetzt = als_fuehrer
            && mitglied_repo::set_fuehrer_wenn_frei_tx(conn, einsatz_id, eid, ep_id).await?;
        if fuehrer_gesetzt {
            crate::einsatz::feld_vermerk::setze_tx(
                conn,
                einsatz_id,
                crate::einsatz::feld_vermerk::Objekt::Einheit(eid),
                &["fuehrer_id"],
                ctx.benutzer.id,
            )
            .await?;
        }
        let mut etb_id = None;
        if z.is_changed {
            let fuehrung: Vec<&str> = z.fuehrung_endet.iter().map(|(_, n)| n.as_str()).collect();
            let text = crate::einheit::etb_text_personal_eingeteilt(
                &einheit,
                &z.name,
                z.vorher.as_ref().map(|(_, n)| n.as_str()),
                &fuehrung,
            );
            let text = if als_fuehrer {
                format!("{text}; wieder Einheitsführer")
            } else {
                text
            };
            etb_id = Some(
                crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                    .await?,
            );
        } else if fuehrer_gesetzt {
            // Die Person stand schon wieder in der Einheit; die Führung braucht ihren eigenen
            // Eintrag, wie beim Führerwechsel über PATCH.
            let text = format!("Einheit «{}»: Einheitsführer «{}» gesetzt", einheit, z.name);
            etb_id = Some(
                crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                    .await?,
            );
        }
        Ok((z, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, etb_id);
    if zuordnung.is_changed || als_fuehrer {
        let mut einheiten = vec![eid];
        einheiten.extend(zuordnung.vorher.iter().map(|(id, _)| *id));
        einheiten.extend(zuordnung.fuehrung_endet.iter().map(|(id, _)| *id));
        einheiten.sort_unstable();
        einheiten.dedup();
        for e in einheiten {
            sse_einheit(&state, einsatz_id, e);
        }
        sse_personal(&state, einsatz_id, ep_id);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// DELETE .../units/{eid}/personnel/{ep_id} — Person freigeben. ETB-Eintrag.
pub async fn personal_freigeben(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid, ep_id)): PfadParam<(i64, i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let einheit = einheit_name(&state, einsatz_id, eid).await?;
    // F06/LFH-244 Tier-A: Freigabe (inkl. Führer-Leerung) + System-ETB-Eintrag atomar.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        let person = mitglied_repo::freigeben_personal_tx(
            conn,
            einsatz_id,
            eid,
            ep_id,
            Some(ctx.benutzer.id),
        )
        .await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &format!("Einheit «{}»: «{}» freigegeben", einheit, person),
        )
        .await?;
        Ok(etb_id)
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_einheit(&state, einsatz_id, eid);
    sse_personal(&state, einsatz_id, ep_id);
    Ok(StatusCode::NO_CONTENT)
}

/// Abfrage beim Zuordnen eines Fahrzeugs: `nur_wenn_frei` wie [`ZuruecknahmeParams`];
/// `expected_unit_id` nennt die Einheit, der es weggenommen wird, wie sie dastand. Steht es
/// inzwischen woanders, 409 `veraltet`. Ohne sie wird nicht verglichen.
#[derive(Debug, Default, Deserialize)]
pub struct FahrzeugZuordnenParams {
    nur_wenn_frei: Option<String>,
    expected_unit_id: Option<i64>,
}

/// PUT .../units/{eid}/vehicles/{ef_id} — Fahrzeug zuordnen oder umhängen. ETB-Eintrag mit
/// dem aufgelösten Funkrufnamen, der beim Umhängen die vorige Einheit nennt; die Besatzung kommt
/// mit und steht im selben Eintrag (LLH-1238). Beide Einheiten, das Fahrzeug und die
/// mitgekommenen Personen werden gemeldet. Dieselbe Einheit noch einmal schreibt und meldet nichts
/// (LLH-1073, design.md D2, Muster LLH-1093 am Material).
pub async fn fahrzeug_zuordnen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid, ef_id)): PfadParam<(i64, i64, i64)>,
    Query(params): Query<FahrzeugZuordnenParams>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let nur_wenn_frei = parse_flag(params.nur_wenn_frei.as_deref(), "nur_wenn_frei")?;
    let einheit = einheit_name(&state, einsatz_id, eid).await?;
    // F06/LFH-244 Tier-A: Zuordnung + System-ETB-Eintrag atomar. Das Rückgängig nach „Aus Einheit
    // lösen“ (LLH-1722) nimmt das Fahrzeug keiner anderen Einheit still weg.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (zuordnung, etb_id) = crate::write_retry!(&state.pool, |conn| {
        if nur_wenn_frei {
            mitglied_repo::require_fahrzeug_frei_tx(conn, einsatz_id, eid, ef_id).await?;
        }
        if let Some(gesehen) = params.expected_unit_id {
            mitglied_repo::require_fahrzeug_in_einheit_tx(conn, einsatz_id, gesehen, ef_id).await?;
        }
        let z = mitglied_repo::zuordnen_fahrzeug_tx(conn, einsatz_id, eid, ef_id, ctx.benutzer.id)
            .await?;
        let etb_id = if z.is_changed {
            let text = match &z.vorher {
                Some((_, vorher)) => {
                    crate::einheit::etb_text_fahrzeug_umgehaengt(&einheit, &z.funkrufname, vorher)
                }
                None => crate::einheit::etb_text_fahrzeug_zugeordnet(&einheit, &z.funkrufname),
            };
            let namen: Vec<String> = z.besatzung.iter().map(|(_, n)| n.clone()).collect();
            let text = crate::einheit::etb_text_mit_besatzung(text, &namen);
            Some(
                crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                    .await?,
            )
        } else {
            None
        };
        Ok((z, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, etb_id);
    if zuordnung.is_changed {
        sse_einheit(&state, einsatz_id, eid);
        if let Some((alt, _)) = &zuordnung.vorher {
            sse_einheit(&state, einsatz_id, *alt);
        }
        sse_fahrzeug(&state, einsatz_id, ef_id);
        for (ep_id, _) in &zuordnung.besatzung {
            sse_personal(&state, einsatz_id, *ep_id);
        }
        // Das Detail eines Bereitstellungsraums zeigt die Fahrzeuge seiner Einheiten: der Raum
        // der neuen und der vorigen Einheit (LLH-1095, D7), dazu der Raum, aus dem das Fahrzeug
        // ausgetreten ist (LLH-1288).
        let mut einheiten = vec![eid];
        einheiten.extend(zuordnung.vorher.as_ref().map(|(alt, _)| *alt));
        super::einsatz_bereitstellungsraum::sse_br_fuer(
            &state,
            einsatz_id,
            zuordnung.br_verlassen.as_slice(),
            &einheiten,
        )
        .await;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// DELETE .../units/{eid}/vehicles/{ef_id} — Fahrzeug freigeben. ETB-Eintrag.
pub async fn fahrzeug_freigeben(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid, ef_id)): PfadParam<(i64, i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let einheit = einheit_name(&state, einsatz_id, eid).await?;
    // F06/LFH-244 Tier-A: Freigabe + System-ETB-Eintrag atomar.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        let fz = mitglied_repo::freigeben_fahrzeug_tx(conn, einsatz_id, eid, ef_id).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &format!("Einheit «{}»: Fahrzeug «{}» freigegeben", einheit, fz),
        )
        .await?;
        Ok(etb_id)
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_einheit(&state, einsatz_id, eid);
    sse_fahrzeug(&state, einsatz_id, ef_id);
    super::einsatz_bereitstellungsraum::sse_br_der_einheit(&state, einsatz_id, eid).await;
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

/// PATCH /api/incidents/{id}/units/{eid}/position — reine Lage-Pflege, KEIN ETB.
pub async fn position(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, einheit_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PositionBody>,
) -> Result<Json<EinheitAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let erwartet = body.erwartet.unwrap_or_default();
    let altwerte = erwartet.altwerte(&[
        ("lat", body.lat.is_some()),
        ("lon", body.lon.is_some()),
        ("tz_fachaufgabe", body.tz_fachaufgabe.is_some()),
        ("tz_organisation", body.tz_organisation.is_some()),
    ])?;
    require_aktiv(&state, einsatz_id, einheit_id).await?; // 404 falls fremd, 409 aufgelöst
    let vorher = einheit_repo::laden(&state.pool, einsatz_id, einheit_id).await?;
    let eff_lat = body.lat.unwrap_or(vorher.lat);
    let eff_lon = body.lon.unwrap_or(vorher.lon);
    pruefe_koordinate(eff_lat, eff_lon, "lat", "lon")?;

    let nachher = einheit_repo::aktualisiere_position(
        &state.pool,
        einsatz_id,
        einheit_id,
        einheit_repo::PositionPatch {
            lat: body.lat,
            lon: body.lon,
            tz_fachaufgabe: body.tz_fachaufgabe.as_ref().map(|o| o.as_deref()),
            tz_organisation: body.tz_organisation.as_ref().map(|o| o.as_deref()),
        },
        &altwerte,
    )
    .await?;
    sse_einheit(&state, einsatz_id, einheit_id);
    Ok(Json(nachher))
}

/// Body für den Handstatus (LFH-609). `status_id` ist Pflicht und nullable: `null`
/// löscht den Handstatus, ein FEHLENDES Feld ist ein Formfehler (400) — sonst wäre ein
/// leerer Body stillschweigend „löschen“.
#[derive(Debug, Deserialize)]
pub struct StatusBody {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub status_id: Option<Option<i64>>,
    /// Feld-CAS wie am Fahrzeug (`einsatz_fahrzeug::DispoErwartet`): der gesehene Status; fehlt =
    /// kein Vergleich, `null` = kein Status gesehen.
    pub erwartet: Option<StatusErwartet>,
}

/// Altwert zum [`StatusBody`]: hat den Status inzwischen jemand gewechselt, 409 `veraltet`.
#[derive(Debug, Default, Deserialize)]
pub struct StatusErwartet {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub status_id: Option<Option<i64>>,
}

/// PUT /api/incidents/{id}/units/{eid}/status — Handstatus einer Einheit OHNE
/// Fahrzeug (LFH-609). Mit Fahrzeugen wird der Status aus ihnen abgeleitet → Setzen ist
/// 422, Löschen (`null`) bleibt erlaubt.
/// Ein echter Wechsel schreibt einen System-ETB-Eintrag (atomar) und setzt „Seit“.
pub async fn status_setzen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<StatusBody>,
) -> Result<Json<EinheitStatusAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let status_id = body
        .status_id
        .ok_or_else(|| AppError::Validation("status_id fehlt".into()))?;
    // Ein Einheitengerät (LLH-1579) setzt nur den Status seiner eigenen Einheit (eine fremde ist
    // für es nicht vorhanden, 404) und löscht ihn nicht: „kein Status“ ist eine Entscheidung der
    // Führung.
    if let Some(b) = crate::geraet::abschnitt::bereich(&state.pool, ctx.geraet.as_ref()).await? {
        b.fordere_einheit(eid)?;
        if status_id.is_none() {
            return Err(AppError::Forbidden);
        }
    }
    require_aktiv(&state, einsatz_id, eid).await?;
    if let Some(sid) = status_id {
        if !crate::fahrzeug::status_repo::ist_in_org(&state.pool, ctx.einsatz.org_id, sid).await? {
            return Err(AppError::Validation("Unbekannter Status".into()));
        }
    }
    let mut erwartet = ExpectedValues::new();
    erwartet.push(
        "status_id",
        body.erwartet
            .and_then(|e| e.status_id)
            .map(ExpectedValue::Integer),
    );
    let beleg = handstatus_setzen(
        &state,
        einsatz_id,
        eid,
        status_id,
        &erwartet,
        ctx.benutzer.id,
    )
    .await?;
    Ok(Json(EinheitStatusAntwort {
        einheit: einheit_repo::laden(&state.pool, einsatz_id, eid).await?,
        status_ruecknahme: beleg,
    }))
}

/// Setzt den Handstatus einer Einheit ohne Fahrzeug (Prüfungen von Einsatz, Einheit und Katalog
/// beim Aufrufer): System-ETB, Zeitachse, Live-Meldungen und „wieder verfügbar“. Geteilt von
/// [`status_setzen`] und der Statusfolge der Helfer-App (LLH-2154, `helfer::status_folgt`).
/// `erwartet` prüft den gesehenen Status in derselben Transaktion; wer keinen sah, lässt es leer.
/// Liefert den Beleg für „Rückgängig“ bei einem echten Wechsel.
pub(crate) async fn handstatus_setzen(
    state: &AppState,
    einsatz_id: i64,
    eid: i64,
    status_id: Option<i64>,
    erwartet: &ExpectedValues<'_>,
    benutzer_id: i64,
) -> Result<Option<HandStatusRuecknahmeBeleg>, AppError> {
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let crate::einheit::handstatus::HandstatusGeschrieben {
        beruehrt,
        wieder_verfuegbar,
        etb_id,
        beleg,
    } = crate::write_retry!(&state.pool, |conn| {
        feld_cas::check_zeile_tx(conn, "einsatz_einheit", einsatz_id, eid, erwartet).await?;
        crate::einheit::handstatus::setzen_tx(
            conn,
            einsatz_id,
            eid,
            status_id,
            benutzer_id,
            startwert,
            &jetzt,
        )
        .await
    })?;
    super::etb_verteilen(state, einsatz_id, etb_id);
    sse_einheit(state, einsatz_id, eid);
    // Der Fan-out hat die Zeitachse dieser Personen geschrieben; ihre Leser mit nur
    // Personalrecht erreicht `einheit` nicht (LLH-1185).
    for ep_id in &beruehrt.personen {
        sse_personal(state, einsatz_id, *ep_id);
    }
    // Eintreffen oder Entlassung der Einheit hat ihre Schicht berührt (LLH-1128), Alarmierung
    // oder Eintreffen einer geplanten ablösenden Einheit ist ein Hinweis (LLH-1131).
    super::abloesung::publish_kopplung(state, einsatz_id, &beruehrt.abloesung, &beruehrt.hinweise)
        .await;
    // Nur der Handstatus meldet für die Einheit (design.md D11): ihr aus Fahrzeugen abgeleiteter
    // Status meldet nicht noch einmal, das tut schon das Fahrzeug.
    if wieder_verfuegbar {
        super::einsatz_fahrzeug::wieder_verfuegbar_melden(
            state,
            einsatz_id,
            Bezug::neu(BenachrichtigungBezugTyp::Einheit, eid),
            benutzer_id,
        )
        .await;
    }
    Ok(beleg)
}

/// POST /api/incidents/{id}/units/{eid}/status/undo — „Rückgängig“ nach einem
/// Wechsel des Handstatus, auch nach dem Löschen (LLH-1986, Regel
/// `frontend/src/kraefte/AGENTS.md`, „Quittung und Rücknahme eines Statuswechsels“). Body ist der
/// Beleg aus der Antwort des PUT. Ein Einheitengerät nimmt nur den Wechsel der eigenen Einheit
/// zurück (fremde 404); stellt das „kein Status“ her, ist das erlaubt, denn es macht den eigenen
/// Fehlgriff ungeschehen. Status inzwischen anders → 409 `veraltet`; andere Person, abgelaufene
/// Frist, inzwischen führende Fahrzeuge oder eine Zeitachse, die das Streichen nicht trägt → 409
/// mit Grund. Ein ETB-Eintrag, Live-Meldungen wie beim Setzen, keine Benachrichtigung.
pub async fn status_zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, eid)): PfadParam<(i64, i64)>,
    JsonBody(beleg): JsonBody<HandStatusRuecknahmeBeleg>,
) -> Result<Json<EinheitAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    if let Some(b) = crate::geraet::abschnitt::bereich(&state.pool, ctx.geraet.as_ref()).await? {
        b.fordere_einheit(eid)?;
    }
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let (beruehrt, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let (name, neu_label): (String, Option<String>) = sqlx::query_as(
            "SELECT e.name, s.label FROM einsatz_einheit e \
             LEFT JOIN fahrzeug_status s ON s.id = e.status_id \
             WHERE e.id = ? AND e.einsatz_id = ?",
        )
        .bind(eid)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(AppError::NotFound)?;
        let beruehrt = einheit_repo::status_zuruecknehmen_tx(
            conn,
            einsatz_id,
            eid,
            ctx.benutzer.id,
            &jetzt,
            &beleg,
        )
        .await?;
        let alt_label: Option<String> = sqlx::query_scalar(
            "SELECT s.label FROM einsatz_einheit e \
             LEFT JOIN fahrzeug_status s ON s.id = e.status_id \
             WHERE e.id = ? AND e.einsatz_id = ?",
        )
        .bind(eid)
        .bind(einsatz_id)
        .fetch_one(&mut *conn)
        .await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::einheit::etb_text_statuswechsel_zurueckgenommen(
                &name,
                alt_label.as_deref(),
                neu_label.as_deref(),
            ),
        )
        .await?;
        Ok((beruehrt, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_einheit(&state, einsatz_id, eid);
    for ep_id in &beruehrt.personen {
        sse_personal(&state, einsatz_id, *ep_id);
    }
    super::abloesung::publish_kopplung(&state, einsatz_id, &beruehrt.abloesung, &beruehrt.hinweise)
        .await;
    Ok(Json(
        einheit_repo::laden(&state.pool, einsatz_id, eid).await?,
    ))
}
