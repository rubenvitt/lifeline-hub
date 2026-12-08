//! Routen der Registrierstelle (LLH-1612, Change `hitr91ob-registrierstelle-betreuung`,
//! Spec `betreuung-registrierung`).
//!
//! - `POST …/care/positions/{sid}/registrations` — Haushalt registrieren (design.md D2).
//! - `GET  …/betreuung/stellen/{sid}/registrierungen` — Registrierliste der Stelle.
//! - `GET  …/betreuung/stellen/{sid}/registrierungen/druck` — dieselbe Liste für den Druck, je
//!   Person protokolliert (LLH-1616, Change `iw8hjb93-registrierliste-drucken`).
//! - `POST …/care/positions/{sid}/departures` — Personen oder Haushalt abmelden (D6).
//! - `PUT  …/betreuung/stellen/{sid}/haushalte/{hid}/bezugsperson` — Bezugsperson wechseln
//!   (LLH-1615, Change `lm62ud0b-haushalt-umbauen`, design.md D1).
//! - `PUT  …/betreuung/stellen/{sid}/personen/{pid}/haushalt` — Person in einen anderen oder
//!   neuen Haushalt umhängen (LLH-1615, D1). Beide ohne `client_id`: ohne Netz gesperrt (D5).
//! - `GET  …/betreuung/kostformen` — Kostformen der Registrierten ohne Personenbezug (D7).
//!
//! **Rechte:** Registrieren, Abmelden und die Liste verlangen die Module Betreuung UND Personen
//! (403, bevor etwas gelesen wird); wer registriert, abmeldet oder Haushalte ändert, braucht in
//! beiden das Schreibrecht (LLH-2282). Die Kostform-Zählung nur Betreuung. Das Gerät
//! „Betreuungsstelle“ handelt nur an seiner eigenen Stelle, eine andere ist 403.
//!
//! **Prüfkette** der Schreibwege: 403 → Replay über `client_id` (vor dem Aktiv-Gate, LFH-769) →
//! 400 (Feld für sich) → 404 (Stelle, Haushalt, Person) → 409 (Stelle storniert) → 422
//! (Zusammenhang: Nachname leer, keine oder zu viele Personen, Stelle geschlossen).
//!
//! **Live** nach dem Commit: ETB-Kurzruf je Eintrag, dann `LiveEvent::Betreuung` mit der Stelle
//! und `LiveEvent::Person` je Person.

use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::Deserialize;

use crate::app::AppState;
use crate::betreuung::registrierung::{
    self, AbmeldeEingabe, AbmeldungAnzeige, HaushaltAnzeige, HaushaltZiel, KostformZaehlung,
    RegistrierEingabe, RegistrierListe, RegistrierPerson, Registriert, ABMELDUNG_PERSONEN_MAX,
    ABMELDUNG_ZIEL_MAX, REGISTRIERUNG_PERSONEN_MAX,
};
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibfreigabe};
use crate::einsatz::modul::Betreuung;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam, SameOriginRequest};
use crate::geraet::stelle;
use crate::geraet::Bindungsart;
use crate::live::LiveEvent;
use crate::person::{
    Geschlecht, Kostform, PERSON_ANGABE_MAX, PERSON_NAME_MAX, PERSON_NOTIZ_MAX,
    PERSON_UNVERTRAEGLICHKEITEN_MAX,
};
use crate::routes::support::{self, optional_max};

/// Das Gerät „Betreuungsstelle“ nur an seiner eigenen Stelle (Spec „Rechte der Registrierung“).
fn fordere_eigene_stelle(
    geraet: Option<&crate::geraet::GeraetKontext>,
    sid: i64,
) -> Result<(), AppError> {
    if stelle::sicht(geraet, Bindungsart::Betreuungsstelle).sieht(sid) {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

fn publiziere(state: &AppState, einsatz_id: i64, stelle_id: i64, r: &Registriert) {
    if r.person_ids.is_empty() {
        return;
    }
    super::betreuung::publiziere(state, einsatz_id, &r.etb_ids, stelle_id);
    for pid in &r.person_ids {
        state
            .live
            .publiziere_objekt(einsatz_id, LiveEvent::Person, "person_id", *pid);
    }
}

// ── Registrieren ────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct PersonBody {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    vorname: Option<String>,
    #[serde(default)]
    geburtsdatum: Option<String>,
    #[serde(default)]
    geschlecht: Option<String>,
    #[serde(default)]
    herkunft_adresse: Option<String>,
    #[serde(default)]
    kontakt: Option<String>,
    /// Pflicht (Spec): einer der Werte von [`Kostform`].
    kostform: String,
    #[serde(default)]
    unvertraeglichkeiten: Option<String>,
    #[serde(default)]
    notiz: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct RegistrierBody {
    #[serde(default)]
    haushalt_id: Option<i64>,
    personen: Vec<PersonBody>,
    /// Erfassungszeit, offline vorgemerkt; fehlt = jetzt.
    #[serde(default)]
    zeitpunkt_at: Option<String>,
    /// Idempotenzschlüssel der Offline-Queue.
    #[serde(default)]
    client_id: Option<String>,
}

/// Die Felder einer Person für sich (400); der leere Nachname ist ein Zusammenhang (422) und
/// kommt danach.
fn person_lesen(p: PersonBody) -> Result<(Option<String>, RegistrierPerson), AppError> {
    let kostform =
        Kostform::try_from(p.kostform.trim().to_string()).map_err(AppError::Validation)?;
    let geschlecht = match support::trimme(p.geschlecht) {
        Some(g) => Some(
            Geschlecht::parse(&g)
                .ok_or_else(|| AppError::Validation("Unbekanntes Geschlecht".into()))?,
        ),
        None => None,
    };
    let name = optional_max(p.name, "Name", PERSON_NAME_MAX)?;
    let geburtsdatum = match support::trimme(p.geburtsdatum) {
        Some(roh) => Some(super::einsatz_person::pruefe_geburtsdatum(
            &roh,
            chrono::Utc::now().date_naive(),
        )?),
        None => None,
    };
    Ok((
        name,
        RegistrierPerson {
            name: String::new(),
            vorname: optional_max(p.vorname, "Vorname", PERSON_NAME_MAX)?,
            geburtsdatum,
            geschlecht,
            herkunft_adresse: optional_max(
                p.herkunft_adresse,
                "Herkunft / Adresse",
                PERSON_ANGABE_MAX,
            )?,
            kontakt: optional_max(p.kontakt, "Kontakt", PERSON_ANGABE_MAX)?,
            kostform,
            unvertraeglichkeiten: optional_max(
                p.unvertraeglichkeiten,
                "Unverträglichkeiten",
                PERSON_UNVERTRAEGLICHKEITEN_MAX,
            )?,
            notiz: optional_max(p.notiz, "Notiz", PERSON_NOTIZ_MAX)?,
        },
    ))
}

/// Antwort einer Registrierung: der Haushalt mit seinen hier registrierten Personen.
async fn haushalt_antwort(
    state: &AppState,
    einsatz_id: i64,
    stelle_id: i64,
    haushalt_id: Option<i64>,
    stellensicht: bool,
) -> Result<HaushaltAnzeige, AppError> {
    registrierung::haushalt(
        &state.pool,
        einsatz_id,
        stelle_id,
        haushalt_id.ok_or(AppError::NotFound)?,
        stellensicht,
    )
    .await
}

/// POST /api/incidents/{id}/care/positions/{sid}/registrations
pub async fn registrieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibfreigabe<Betreuung>,
    headers: HeaderMap,
    PfadParam((_eid, sid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<RegistrierBody>,
) -> Result<(StatusCode, Json<HaushaltAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    fordere_eigene_stelle(ctx.geraet.as_ref(), sid)?;
    // Legt Personen an oder ändert sie: Schreibrecht im Modul Personen (LLH-2282).
    ctx.fordere_schreibzugriff(&state.pool, "personen").await?;
    support::fordere_offline_queue_benutzer(&headers, ctx.benutzer.id)?;
    let client_id = support::parse_client_id(body.client_id.as_deref())?;
    if let Some(cid) = client_id.as_deref() {
        if let Some((haushalt_id, stelle_id)) =
            registrierung::registrierung_nach_client_id(&state.pool, einsatz_id, cid).await?
        {
            if stelle_id != sid {
                return Err(AppError::UnprocessableEntity(
                    "Die Registrierung gehört zu einer anderen Betreuungsstelle".into(),
                ));
            }
            return Ok((
                StatusCode::CREATED,
                Json(
                    haushalt_antwort(&state, einsatz_id, sid, haushalt_id, ctx.geraet.is_some())
                        .await?,
                ),
            ));
        }
    }
    ctx.fordere_aktiv()?;
    let zeitpunkt_at = support::erfassungszeitpunkt(
        body.zeitpunkt_at.as_deref(),
        chrono::Utc::now(),
        &ctx.einsatz.begonnen_at,
    )?;
    // Ohne Vorab-Reservierung aus der Länge des Bodys (CodeQL „Uncontrolled allocation size“);
    // die Grenze selbst prüft der Zusammenhang unten (422).
    let mut gelesen = Vec::new();
    for p in body.personen {
        gelesen.push(person_lesen(p)?);
    }
    // 404/409 der Stelle vor den 422 des Zusammenhangs (Statuscode-Konvention).
    registrierung::stelle_pruefen(&state.pool, einsatz_id, sid).await?;
    if gelesen.is_empty() {
        return Err(AppError::UnprocessableEntity(
            "Eine Registrierung braucht mindestens eine Person".into(),
        ));
    }
    if gelesen.len() > REGISTRIERUNG_PERSONEN_MAX {
        return Err(AppError::UnprocessableEntity(format!(
            "Höchstens {REGISTRIERUNG_PERSONEN_MAX} Personen je Registrierung"
        )));
    }
    let mut personen = Vec::new();
    for (n, (name, mut p)) in gelesen.into_iter().enumerate() {
        let Some(name) = name else {
            return Err(AppError::UnprocessableEntity(format!(
                "Person {}: Nachname fehlt",
                n + 1
            )));
        };
        p.name = name;
        personen.push(p);
    }
    let eingabe = RegistrierEingabe {
        haushalt_id: body.haushalt_id,
        personen,
        zeitpunkt_at,
        client_id,
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let benutzer_id = ctx.benutzer.id;
    let r = crate::write_retry!(&state.pool, |conn| {
        registrierung::registrieren_tx(conn, einsatz_id, sid, benutzer_id, startwert, &eingabe)
            .await
    })?;
    publiziere(&state, einsatz_id, sid, &r);
    Ok((
        StatusCode::CREATED,
        Json(haushalt_antwort(&state, einsatz_id, sid, r.haushalt_id, ctx.geraet.is_some()).await?),
    ))
}

/// GET /api/incidents/{id}/care/positions/{sid}/registrations
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Betreuung>,
    PfadParam((_eid, sid)): PfadParam<(i64, i64)>,
) -> Result<Json<RegistrierListe>, AppError> {
    fordere_eigene_stelle(ctx.geraet.as_ref(), sid)?;
    // Leseweg: Namen der Registrierten.
    ctx.fordere_modul_zugriff(&state.pool, "personen").await?;
    Ok(Json(
        registrierung::liste(&state.pool, ctx.einsatz.id, sid, ctx.geraet.is_some()).await?,
    ))
}

/// Query von `GET …/registrierungen/druck`: `unvertraeglichkeiten=1` (oder `true`) nimmt die
/// Gesundheitsangabe auf das Blatt (design.md D3); alles andere lässt sie weg.
#[derive(Debug, Default, Deserialize)]
pub struct DruckQuery {
    #[serde(default)]
    unvertraeglichkeiten: Option<String>,
}

/// GET /api/incidents/{id}/care/positions/{sid}/registrations/print — die Registrierliste
/// für die Druckansicht (LLH-1616, Spec `betreuung-registrierung`, „Druck der Registrierliste
/// wird je Person protokolliert“). Prüfkette wie [`liste`]: Gerät nur eigene Stelle (403) →
/// Modul Personen (403) → Stelle unbekannt oder fremd (404), dann lesen und je Person ein Eintrag
/// `registrierliste` in derselben Transaktion; erst danach die Daten.
pub async fn druck(
    State(state): State<AppState>,
    _herkunft: SameOriginRequest,
    ctx: EinsatzLesezugriff<Betreuung>,
    PfadParam((_eid, sid)): PfadParam<(i64, i64)>,
    Query(q): Query<DruckQuery>,
) -> Result<Json<RegistrierListe>, AppError> {
    fordere_eigene_stelle(ctx.geraet.as_ref(), sid)?;
    // Leseweg: Namen der Registrierten.
    ctx.fordere_modul_zugriff(&state.pool, "personen").await?;
    let has_unvertraeglichkeiten =
        matches!(q.unvertraeglichkeiten.as_deref(), Some("1") | Some("true"));
    Ok(Json(
        registrierung::liste_for_druck(
            &state.pool,
            ctx.einsatz.id,
            sid,
            ctx.geraet.is_some(),
            ctx.benutzer.id,
            has_unvertraeglichkeiten,
        )
        .await?,
    ))
}

// ── Abmelden ────────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct AbmeldeBody {
    #[serde(default)]
    haushalt_id: Option<i64>,
    #[serde(default)]
    person_ids: Option<Vec<i64>>,
    /// Wohin (Freitext), etwa „zu Verwandten“; nie im ETB.
    #[serde(default)]
    ziel: Option<String>,
    #[serde(default)]
    zeitpunkt_at: Option<String>,
    #[serde(default)]
    client_id: Option<String>,
}

/// POST /api/incidents/{id}/care/positions/{sid}/departures
pub async fn abmelden(
    State(state): State<AppState>,
    ctx: EinsatzSchreibfreigabe<Betreuung>,
    headers: HeaderMap,
    PfadParam((_eid, sid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<AbmeldeBody>,
) -> Result<Json<AbmeldungAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    fordere_eigene_stelle(ctx.geraet.as_ref(), sid)?;
    // Legt Personen an oder ändert sie: Schreibrecht im Modul Personen (LLH-2282).
    ctx.fordere_schreibzugriff(&state.pool, "personen").await?;
    support::fordere_offline_queue_benutzer(&headers, ctx.benutzer.id)?;
    let client_id = support::parse_client_id(body.client_id.as_deref())?;
    if let Some(cid) = client_id.as_deref() {
        let schon = registrierung::abmeldung_nach_client_id(&state.pool, einsatz_id, cid).await?;
        if !schon.is_empty() {
            return Ok(Json(AbmeldungAnzeige {
                stelle_id: sid,
                person_ids: schon,
            }));
        }
    }
    ctx.fordere_aktiv()?;
    let ziel = optional_max(body.ziel, "Ziel", ABMELDUNG_ZIEL_MAX)?;
    let zeitpunkt_at = support::erfassungszeitpunkt(
        body.zeitpunkt_at.as_deref(),
        chrono::Utc::now(),
        &ctx.einsatz.begonnen_at,
    )?;
    // Liste von außen: Grenze vor dem Entdoppeln, dann entdoppeln (src/AGENTS.md,
    // „Eingabegrenzen“); die Prüfung je Person in `abmelden_tx` bleibt so gedeckelt.
    let mut person_ids = body.person_ids.unwrap_or_default();
    if person_ids.len() > ABMELDUNG_PERSONEN_MAX {
        return Err(AppError::Validation(format!(
            "Höchstens {ABMELDUNG_PERSONEN_MAX} Personen je Abmeldung"
        )));
    }
    person_ids.sort_unstable();
    person_ids.dedup();
    match (body.haushalt_id.is_some(), person_ids.is_empty()) {
        (true, true) | (false, false) => {}
        _ => {
            return Err(AppError::UnprocessableEntity(
                "Abgemeldet wird entweder ein Haushalt oder einzelne Personen".into(),
            ))
        }
    }
    let eingabe = AbmeldeEingabe {
        haushalt_id: body.haushalt_id,
        person_ids,
        ziel,
        zeitpunkt_at,
        client_id,
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let benutzer_id = ctx.benutzer.id;
    let r = crate::write_retry!(&state.pool, |conn| {
        registrierung::abmelden_tx(conn, einsatz_id, sid, benutzer_id, startwert, &eingabe).await
    })?;
    publiziere(&state, einsatz_id, sid, &r);
    Ok(Json(AbmeldungAnzeige {
        stelle_id: sid,
        person_ids: r.person_ids,
    }))
}

// ── Haushalte umbauen (LLH-1615) ────────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct BezugspersonBody {
    person_id: i64,
}

/// PUT /api/incidents/{id}/care/positions/{sid}/households/{hid}/contact-person
pub async fn bezugsperson_setzen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibfreigabe<Betreuung>,
    PfadParam((_eid, sid, hid)): PfadParam<(i64, i64, i64)>,
    JsonBody(body): JsonBody<BezugspersonBody>,
) -> Result<Json<HaushaltAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    fordere_eigene_stelle(ctx.geraet.as_ref(), sid)?;
    // Legt Personen an oder ändert sie: Schreibrecht im Modul Personen (LLH-2282).
    ctx.fordere_schreibzugriff(&state.pool, "personen").await?;
    ctx.fordere_aktiv()?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let benutzer_id = ctx.benutzer.id;
    let jetzt = crate::zeit::jetzt();
    let r = crate::write_retry!(&state.pool, |conn| {
        registrierung::bezugsperson_setzen_tx(
            conn,
            einsatz_id,
            sid,
            benutzer_id,
            startwert,
            hid,
            body.person_id,
            &jetzt,
        )
        .await
    })?;
    publiziere(&state, einsatz_id, sid, &r);
    Ok(Json(
        haushalt_antwort(&state, einsatz_id, sid, r.haushalt_id, ctx.geraet.is_some()).await?,
    ))
}

/// Body von „Haushalt ändern“: genau eins von `haushalt_id` und `neuer_haushalt: true` (422).
#[derive(Debug, Deserialize)]
pub struct HaushaltBody {
    #[serde(default)]
    haushalt_id: Option<i64>,
    #[serde(default)]
    neuer_haushalt: bool,
}

/// PUT /api/incidents/{id}/care/positions/{sid}/persons/{pid}/household
pub async fn haushalt_aendern(
    State(state): State<AppState>,
    ctx: EinsatzSchreibfreigabe<Betreuung>,
    PfadParam((_eid, sid, pid)): PfadParam<(i64, i64, i64)>,
    JsonBody(body): JsonBody<HaushaltBody>,
) -> Result<Json<HaushaltAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    fordere_eigene_stelle(ctx.geraet.as_ref(), sid)?;
    // Legt Personen an oder ändert sie: Schreibrecht im Modul Personen (LLH-2282).
    ctx.fordere_schreibzugriff(&state.pool, "personen").await?;
    ctx.fordere_aktiv()?;
    // 404/409 der Stelle vor dem 422 des Bodys (Statuscode-Konvention).
    registrierung::stelle_pruefen(&state.pool, einsatz_id, sid).await?;
    let ziel = match (body.haushalt_id, body.neuer_haushalt) {
        (Some(h), false) => HaushaltZiel::Bestehend(h),
        (None, true) => HaushaltZiel::Neu,
        _ => {
            return Err(AppError::UnprocessableEntity(
                "Ziel ist entweder ein bestehender oder ein neuer Haushalt".into(),
            ))
        }
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let benutzer_id = ctx.benutzer.id;
    let jetzt = crate::zeit::jetzt();
    let r = crate::write_retry!(&state.pool, |conn| {
        registrierung::haushalt_aendern_tx(
            conn,
            einsatz_id,
            sid,
            benutzer_id,
            startwert,
            pid,
            ziel,
            &jetzt,
        )
        .await
    })?;
    publiziere(&state, einsatz_id, sid, &r);
    Ok(Json(
        haushalt_antwort(&state, einsatz_id, sid, r.haushalt_id, ctx.geraet.is_some()).await?,
    ))
}

// ── Kostformen ──────────────────────────────────────────────────────────────────────────────

/// GET /api/incidents/{id}/care/diets — ohne Personenbezug, nur Modul Betreuung.
pub async fn kostformen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Betreuung>,
) -> Result<Json<KostformZaehlung>, AppError> {
    Ok(Json(
        registrierung::kostformen(&state.pool, ctx.einsatz.id).await?,
    ))
}
