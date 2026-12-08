//! Routen der Ablösung (LFH-635): Schichten von Einheiten, Rhythmus-Vorgabe je Abschnitt,
//! Vollzug mit Folgeschicht und Rücknahme.
//!
//! Gates strukturell über `EinsatzLesezugriff<Abloesung>` (alle Einsatzmitglieder inkl.
//! Beobachter) bzw. `EinsatzSchreibzugriff<Abloesung>` (Schreibrecht, aktiver Einsatz, Modul).
//! Zeiten werden hier normalisiert (`etb::normalisiere_zeit`, 400 bei Unparsbarem), nie im
//! Repo — dieselbe Arbeitsteilung wie im Bestand.

use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::Json;
use serde::Deserialize;

use crate::abloesung::repo::{
    self, AenderungEingabe, BeginnEingabe, EinsatzVorgabeInput, PlanUebernahme, UebernahmeQuelle,
    VollzugEingabe, VollzugWirkung,
};
use crate::abloesung::{
    AbloesungAnzeige, AbloesungArt, AbloesungEinsatzVorgabeAnzeige, AbloesungPlanVorlage,
    AbloesungStatus, AbloesungVerbleib, AbloesungVollzugAnzeige, AbloesungVorgabeAnzeige,
    BesatzungZiel, ABLOESER_MAX, BESATZUNG_MAX, RHYTHMUS_MAX_MINUTEN,
};
use crate::app::AppState;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::{Abloesung, Bereitstellungsraeume, Einheiten, Personal};
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::live::LiveEvent;
use crate::routes::support;
use crate::schichtmodell::WerteBody;
use crate::zeit::jetzt;

/// Listen-Refresh für Ablösungs-Leser. Ohne `art` — nur der Scheduler setzt `art` und löst
/// damit den Hinweis in der AlarmZentrale aus (Muster wie `erinnerung`).
pub(super) fn sse(state: &AppState, einsatz_id: i64) {
    state
        .live
        .publiziere_einsatz(einsatz_id, LiveEvent::Abloesung);
}

/// Nach einem wirksamen Schreibvorgang: ETB-Kurzruf (der Eintrag entstand im selben Commit)
/// und Listen-Refresh.
fn publiziere(state: &AppState, einsatz_id: i64, etb_id: Option<i64>) {
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    sse(state, einsatz_id);
}

/// Nach einem Schreibweg der Kräfte-Zeitachse, dessen Kopplung die Ablösung geändert hat
/// (LLH-1128: Schicht mit dem Eintreffen begonnen, mit der Entlassung beendet, nach gestrichener
/// Entlassung wieder laufend; LLH-1131: Planung der ablösenden Einheit entfallen): Kurzruf je
/// ETB-Eintrag und Listen-Refresh, wie beim Beginnen von Hand. Danach die Hinweise zur
/// ablösenden Einheit (`abloesung::hinweis`) über `benachrichtigung::melden`; ein Fehler dort
/// lässt den Schreibweg nicht scheitern. Ohne beides nichts.
pub(crate) async fn publish_kopplung(
    state: &AppState,
    einsatz_id: i64,
    etb_ids: &[i64],
    hinweise: &[crate::benachrichtigung::Anlass],
) {
    if !etb_ids.is_empty() {
        for etb_id in etb_ids {
            state.live.publiziere(einsatz_id, *etb_id);
        }
        sse(state, einsatz_id);
    }
    for anlass in hinweise {
        crate::benachrichtigung::melden(&state.pool, &state.live, anlass.clone()).await;
    }
}

/// Vollzug und Rücknahme ändern die Zeitachse der Einheit, ihrer erbenden Untereinheiten und per
/// Fan-out die ihrer Personen, mit der Abschnittsübergabe auch Einheiten, mit dem
/// Besatzungswechsel Personen und ihre Einheiten (LLH-1150); deren Leser mit nur Einheiten- oder
/// Personalrecht erreicht `abloesung` nicht (LLH-1189). Je Einheit und je Person ein Ereignis.
/// Dazu je berührtem Bereitstellungsraum `bereitstellungsraum` (LLH-1308) und die Wirkung der
/// Kopplung (eine entfallene Planung der entlassenen Einheit).
async fn publish_zeitachse(state: &AppState, einsatz_id: i64, wirkung: VollzugWirkung) {
    for br_id in crate::kraefte_disposition::dedupe(&wirkung.raeume, |id| *id) {
        super::einsatz_bereitstellungsraum::sse_br(state, einsatz_id, br_id);
    }
    publish_kopplung(
        state,
        einsatz_id,
        &wirkung.kopplung.etb,
        &wirkung.kopplung.anlaesse,
    )
    .await;
    let mut gemeldet: Vec<i64> = Vec::new();
    let mut personen = wirkung.personen;
    for (einheit_id, beruehrt) in wirkung.zeitachse {
        super::einsatz_einheit::sse_einheit(state, einsatz_id, einheit_id);
        gemeldet.push(einheit_id);
        personen.extend(beruehrt.personen);
    }
    for einheit_id in crate::kraefte_disposition::dedupe(&wirkung.einheiten, |id| *id) {
        if !gemeldet.contains(&einheit_id) {
            super::einsatz_einheit::sse_einheit(state, einsatz_id, einheit_id);
        }
    }
    for ep_id in crate::kraefte_disposition::dedupe(&personen, |id| *id) {
        super::einsatz_personal::sse_personal(state, einsatz_id, ep_id);
    }
    // Betroffene Personen, deren versorgende Einheit den Abschnitt gewechselt hat (LLH-1682).
    let gewechselt = crate::kraefte_disposition::dedupe(&wirkung.abschnitt_gewechselt, |id| *id);
    super::einsatz_person::sse_versorgte_personen(state, einsatz_id, &gewechselt).await;
}

/// Eine Liste von Ablösern von außen (LLH-1132, `src/AGENTS.md`, „Eingabegrenzen“): mehr als
/// [`ABLOESER_MAX`], gezählt vor dem Entdoppeln → 400; liefert sie entdoppelt in ihrer
/// Reihenfolge. Leer ist erlaubt (ohne ablösende Einheit bzw. Planung aufheben).
fn check_abloeser(ids: &[i64]) -> Result<Vec<i64>, AppError> {
    if ids.len() > ABLOESER_MAX {
        return Err(AppError::Validation(format!(
            "abloeser_ids: höchstens {ABLOESER_MAX} Einheiten"
        )));
    }
    Ok(crate::kraefte_disposition::dedupe(ids, |id| *id))
}

/// Ablöser aus der Liste oder der Einzelangabe (Bestand). Beide zugleich → 422 (Feld-
/// Kombination).
fn abloeser_aus(
    liste: Option<Vec<i64>>,
    einzeln: Option<Option<i64>>,
) -> Result<Option<Vec<i64>>, AppError> {
    match (liste, einzeln) {
        (Some(_), Some(_)) => Err(AppError::UnprocessableEntity(
            "Entweder abloeser_ids oder abloesende_einheit_id, nicht beides".into(),
        )),
        (Some(l), None) => Ok(Some(check_abloeser(&l)?)),
        (None, Some(e)) => Ok(Some(e.into_iter().collect())),
        (None, None) => Ok(None),
    }
}

/// Eine neue Besatzung von außen (LLH-1150, LLH-1319): mehr als [`BESATZUNG_MAX`] Personen,
/// gezählt vor dem Entdoppeln → 400 (`feld` nennt das Feld); liefert sie nach Person entdoppelt in
/// ihrer Reihenfolge (der erste Eintrag einer Person gilt).
fn check_besatzung(ziele: &[BesatzungZiel], feld: &str) -> Result<Vec<BesatzungZiel>, AppError> {
    if ziele.len() > BESATZUNG_MAX {
        return Err(AppError::Validation(format!(
            "{feld}: höchstens {BESATZUNG_MAX} Personen"
        )));
    }
    Ok(crate::kraefte_disposition::dedupe(ziele, |z| z.personal_id))
}

/// Die neue Besatzung eines Vollzugs aus dem Bestand `besatzung_ids` (alle in die Einheit, ohne
/// Fahrzeug) oder `besatzung` mit Ziel je Person (LLH-1319). Beide zugleich → 422.
fn besatzung_aus(
    ids: Option<Vec<i64>>,
    ziele: Option<Vec<BesatzungZiel>>,
) -> Result<Option<Vec<BesatzungZiel>>, AppError> {
    match (ids, ziele) {
        (Some(_), Some(_)) => Err(AppError::UnprocessableEntity(
            "Entweder besatzung_ids oder besatzung, nicht beides".into(),
        )),
        (Some(ids), None) => Ok(Some(
            ids.into_iter()
                .map(|personal_id| BesatzungZiel {
                    personal_id,
                    einheit_id: None,
                    fahrzeug_id: None,
                })
                .collect(),
        )),
        (None, z) => Ok(z),
    }
}

/// Ein Rhythmus außerhalb von 1..=7 Tagen scheitert am Feld isoliert → 400 (LFH-267).
fn pruefe_rhythmus(minuten: i64) -> Result<i64, AppError> {
    if minuten <= 0 || minuten > RHYTHMUS_MAX_MINUTEN {
        return Err(AppError::Validation(format!(
            "rhythmus_minuten muss zwischen 1 und {RHYTHMUS_MAX_MINUTEN} liegen"
        )));
    }
    Ok(minuten)
}

/// Optionale Zeitangabe: fehlt/leer → `None`, sonst normalisiert; 400 bei Unparsbarem und bei
/// einem Jahr außerhalb von [`crate::zeit::JAHRE`] (LFH-1060: Beginn und Vollzug werden zur
/// Fälligkeit, ein Jahr am Rand ließ deren Minutenrechnung panicken, ein Tippfehler alarmierte
/// sofort).
fn zeit(eingabe: Option<String>, was: &str) -> Result<Option<String>, AppError> {
    match eingabe.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => Ok(Some(crate::zeit::im_jahresbereich(
            crate::etb::normalisiere_zeit(s)?,
            was,
        )?)),
        _ => Ok(None),
    }
}

#[derive(Debug, Deserialize)]
pub struct ListeParams {
    /// `laufend` | `abgeloest` | `beendet`; fehlt = alle. Als `String`, damit ein unbekannter
    /// Wert eine benannte 400 liefert.
    #[serde(default)]
    status: Option<String>,
}

/// GET /api/incidents/{id}/reliefs
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Abloesung>,
    Query(params): Query<ListeParams>,
) -> Result<Json<Vec<AbloesungAnzeige>>, AppError> {
    let status = match params.status.as_deref() {
        None | Some("") => None,
        Some(s) => Some(AbloesungStatus::parse(s).ok_or_else(|| {
            AppError::Validation(format!(
                "Unbekannter Status '{s}' (erlaubt: laufend, abgeloest, beendet)"
            ))
        })?),
    };
    Ok(Json(
        repo::liste(&state.pool, ctx.einsatz.id, status, &jetzt()).await?,
    ))
}

#[derive(Debug, Deserialize)]
pub struct Beginnen {
    einheit_id: i64,
    #[serde(default)]
    beginn_at: Option<String>,
    #[serde(default)]
    rhythmus_minuten: Option<i64>,
}

/// POST /api/incidents/{id}/reliefs — Schicht beginnen.
pub async fn beginnen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Abloesung>,
    JsonBody(req): JsonBody<Beginnen>,
) -> Result<(StatusCode, Json<AbloesungAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let jetzt = jetzt();
    let rhythmus_minuten = req.rhythmus_minuten.map(pruefe_rhythmus).transpose()?;
    // Ohne Beginn: das Eintreffen der offenen Einsatzperiode, sonst jetzt (Repo, LFH-552).
    let beginn_at = zeit(req.beginn_at, "Beginn")?;
    let (anzeige, etb_id) = repo::beginnen(
        &state.pool,
        einsatz_id,
        ctx.benutzer.id,
        &BeginnEingabe {
            einheit_id: req.einheit_id,
            beginn_at,
            rhythmus_minuten,
        },
        &jetzt,
    )
    .await?;
    publiziere(&state, einsatz_id, Some(etb_id));
    Ok((StatusCode::CREATED, Json(anzeige)))
}

#[derive(Debug, Deserialize)]
pub struct Aendern {
    #[serde(default)]
    beginn_at: Option<String>,
    /// Tri-State: fehlt = unverändert, `null` = zurück zur Abschnittsvorgabe.
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    rhythmus_minuten: Option<Option<i64>>,
    /// Tri-State: fehlt = unverändert, `null` = Planung aufheben. Bestand neben
    /// `abloeser_ids`: plant genau einen Ablöser.
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    abloesende_einheit_id: Option<Option<i64>>,
    /// Die geplanten Ablöser in ihrer Reihenfolge (LLH-1132); fehlt = unverändert, `[]` =
    /// Planung aufheben.
    #[serde(default)]
    abloeser_ids: Option<Vec<i64>>,
    /// Der geplante Besatzungswechsel (LLH-1319): je Person ein Ziel, höchstens
    /// [`BESATZUNG_MAX`]; fehlt = unverändert, `[]` = Planung aufheben. Ablöser und
    /// Besatzungswechsel zugleich geplant → 422.
    #[serde(default)]
    besatzung_plan: Option<Vec<BesatzungZiel>>,
}

/// PATCH /api/incidents/{id}/reliefs/{aid}
pub async fn aendern(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Abloesung>,
    PfadParam((_eid, aid)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<Aendern>,
) -> Result<Json<AbloesungAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let rhythmus_minuten = match req.rhythmus_minuten {
        Some(Some(r)) => Some(Some(pruefe_rhythmus(r)?)),
        andere => andere,
    };
    let abloeser = abloeser_aus(req.abloeser_ids, req.abloesende_einheit_id)?;
    let besatzung_plan = req
        .besatzung_plan
        .map(|p| check_besatzung(&p, "besatzung_plan"))
        .transpose()?;
    let eingabe = AenderungEingabe {
        beginn_at: zeit(req.beginn_at, "Beginn")?,
        rhythmus_minuten,
        abloeser,
        besatzung_plan,
    };
    let (anzeige, etb_id) = repo::aendern(
        &state.pool,
        einsatz_id,
        aid,
        ctx.benutzer.id,
        &eingabe,
        &jetzt(),
    )
    .await?;
    if etb_id.is_some() {
        publiziere(&state, einsatz_id, etb_id);
    }
    Ok(Json(anzeige))
}

#[derive(Debug, Deserialize)]
pub struct Vollziehen {
    #[serde(default)]
    vollzogen_at: Option<String>,
    /// Bestand neben `abloeser_ids`: genau ein Ablöser.
    #[serde(default)]
    abloesende_einheit_id: Option<i64>,
    /// Die Ablöser in ihrer Reihenfolge (LLH-1132, höchstens [`ABLOESER_MAX`]); fehlen beide
    /// Angaben, wird ohne ablösende Einheit vollzogen.
    #[serde(default)]
    abloeser_ids: Option<Vec<i64>>,
    /// Den Abschnitt der abgelösten Einheit an die Ablöser übergeben (LLH-1132). Verlangt die
    /// Freigabe des Moduls Einheiten, das die Unterstellung sonst schreibt, aber nur, wenn die
    /// Übergabe etwas übergibt: Abschnitt da und mindestens ein Ablöser (LLH-1512). Sonst wird
    /// das Flag übergangen.
    #[serde(default)]
    abschnitt_uebergeben: bool,
    /// `einheit` (Vorgabe) oder `besatzung` (LLH-1150). Als `String`, damit ein unbekannter Wert
    /// eine benannte 400 liefert.
    #[serde(default)]
    art: Option<String>,
    /// Beim Besatzungswechsel die neue Besatzung (`einsatz_personal.id`, höchstens
    /// [`BESATZUNG_MAX`]), alle in die Einheit; Bestand neben `besatzung`.
    #[serde(default)]
    besatzung_ids: Option<Vec<i64>>,
    /// Beim Besatzungswechsel die neue Besatzung mit Ziel je Person (LLH-1319): Einheit (die der
    /// Schicht oder eine erbende Untereinheit) und Fahrzeug dieser Einheiten. Eine der beiden
    /// Angaben ist dort Pflicht, sonst sind beide verboten.
    #[serde(default)]
    besatzung: Option<Vec<BesatzungZiel>>,
    /// Was danach mit der abgelösten Einheit geschieht (LLH-1308): `ruhe` (Vorgabe),
    /// `bereitstellungsraum` oder `entlassen`. Als `String` für die benannte 400.
    #[serde(default)]
    verbleib: Option<String>,
    /// Der Raum genau beim Verbleib `bereitstellungsraum`.
    #[serde(default)]
    verbleib_br_id: Option<i64>,
    /// Beim Besatzungswechsel Personen aus dem Schichtplan, die erst noch in den Einsatz kommen
    /// (LLH-1555): Stamm-Personal oder Helfer des Plans, je mit Ziel wie `besatzung`.
    #[serde(default)]
    uebernahme: Option<Vec<UebernahmeBody>>,
    /// Beim Besatzungswechsel, wer aus der bisherigen Besatzung bleibt (`einsatz_personal.id`,
    /// höchstens [`BESATZUNG_MAX`], LLH-1555).
    #[serde(default)]
    bleiben: Option<Vec<i64>>,
    /// Der Folgeblock des Plans, in den der Besatzungswechsel wechselt (LLH-1555); die
    /// Folgeschicht ankert darin.
    #[serde(default)]
    plan_block_id: Option<i64>,
}

/// Eine Person aus dem Schichtplan, die beim Vollzug in den Einsatz kommt: genau eins von
/// `stamm_personal_id` (`personal.id`) und `plan_helfer_id`.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UebernahmeBody {
    #[serde(default)]
    stamm_personal_id: Option<i64>,
    #[serde(default)]
    plan_helfer_id: Option<i64>,
    #[serde(default)]
    einheit_id: Option<i64>,
    #[serde(default)]
    fahrzeug_id: Option<i64>,
}

/// Die Übernahme eines Vollzugs (LLH-1555): je Eintrag genau eine Quelle (400 sonst), nach Quelle
/// entdoppelt in ihrer Reihenfolge.
fn uebernahme_aus(liste: Vec<UebernahmeBody>) -> Result<Vec<PlanUebernahme>, AppError> {
    if liste.len() > BESATZUNG_MAX {
        return Err(AppError::Validation(format!(
            "uebernahme: höchstens {BESATZUNG_MAX} Personen"
        )));
    }
    let mut aus: Vec<PlanUebernahme> = Vec::new();
    for u in liste {
        let quelle =
            match (u.stamm_personal_id, u.plan_helfer_id) {
                (Some(p), None) => UebernahmeQuelle::Stamm(p),
                (None, Some(h)) => UebernahmeQuelle::Helfer(h),
                _ => return Err(AppError::Validation(
                    "uebernahme: je Eintrag genau eins von stamm_personal_id und plan_helfer_id"
                        .into(),
                )),
            };
        if !aus.iter().any(|a| a.quelle == quelle) {
            aus.push(PlanUebernahme {
                quelle,
                einheit_id: u.einheit_id,
                fahrzeug_id: u.fahrzeug_id,
            });
        }
    }
    Ok(aus)
}

/// Die Bleibenden eines Vollzugs (LLH-1555): höchstens [`BESATZUNG_MAX`] (400), entdoppelt.
fn bleiben_aus(ids: Vec<i64>) -> Result<Vec<i64>, AppError> {
    if ids.len() > BESATZUNG_MAX {
        return Err(AppError::Validation(format!(
            "bleiben: höchstens {BESATZUNG_MAX} Personen"
        )));
    }
    Ok(crate::kraefte_disposition::dedupe(&ids, |i| *i))
}

/// Verbleib der abgelösten Einheit (LLH-1308, design.md D1): unbekannter Wert → 400; Raum ohne
/// Verbleib im Raum, Verbleib im Raum ohne Raum und ein anderer Verbleib als `ruhe` beim
/// Besatzungswechsel → 422.
fn vollzug_verbleib(
    verbleib: Option<&str>,
    br_id: Option<i64>,
    art: AbloesungArt,
) -> Result<(AbloesungVerbleib, Option<i64>), AppError> {
    let verbleib = match verbleib.map(str::trim) {
        None | Some("") => AbloesungVerbleib::Ruhe,
        Some(s) => AbloesungVerbleib::parse(s).ok_or_else(|| {
            AppError::Validation(format!(
                "Unbekannter Verbleib '{s}' (erlaubt: ruhe, bereitstellungsraum, entlassen)"
            ))
        })?,
    };
    if art == AbloesungArt::Besatzung && verbleib != AbloesungVerbleib::Ruhe {
        return Err(AppError::UnprocessableEntity(
            "Beim Besatzungswechsel bleibt die Einheit im Einsatz; einen Verbleib gibt es nicht"
                .into(),
        ));
    }
    match (verbleib, br_id) {
        (AbloesungVerbleib::Bereitstellungsraum, None) => Err(AppError::UnprocessableEntity(
            "verbleib_br_id fehlt: welcher Bereitstellungsraum?".into(),
        )),
        (AbloesungVerbleib::Bereitstellungsraum, Some(id)) => Ok((verbleib, Some(id))),
        (_, Some(_)) => Err(AppError::UnprocessableEntity(
            "verbleib_br_id gilt nur beim Verbleib bereitstellungsraum".into(),
        )),
        (v, None) => Ok((v, None)),
    }
}

/// Art und neue Besatzung eines Vollzugs (LLH-1150), erst die Felder für sich (400), dann der
/// Zusammenhang (422): unbekannte Art und mehr als [`BESATZUNG_MAX`] Personen (gezählt vor dem
/// Entdoppeln) → 400, ein Besatzungswechsel ohne neue Besatzung → 400 (außer `aus_plan`:
/// Übernahme oder Bleibende mit Folgeblock, LLH-1555); beim Besatzungswechsel ablösende Einheiten
/// oder „Abschnitt übergeben“ → 422, `besatzung_ids` ohne Besatzungswechsel → 422. Liefert die Art
/// und die neue Besatzung entdoppelt in ihrer Reihenfolge.
fn vollzug_art(
    art: Option<&str>,
    besatzung: Option<&[BesatzungZiel]>,
    aus_plan: bool,
    abloeser: &[i64],
    abschnitt_uebergeben: bool,
) -> Result<(AbloesungArt, Vec<BesatzungZiel>), AppError> {
    let art = match art.map(str::trim) {
        None | Some("") => AbloesungArt::Einheit,
        Some(s) => AbloesungArt::parse(s).ok_or_else(|| {
            AppError::Validation(format!(
                "Unbekannte Art '{s}' (erlaubt: einheit, besatzung)"
            ))
        })?,
    };
    let ids = check_besatzung(besatzung.unwrap_or_default(), "besatzung")?;
    match art {
        AbloesungArt::Besatzung => {
            if ids.is_empty() && !aus_plan {
                return Err(AppError::Validation(
                    "besatzung fehlt: ein Besatzungswechsel braucht die neue Besatzung".into(),
                ));
            }
            if !abloeser.is_empty() {
                return Err(AppError::UnprocessableEntity(
                    "Beim Besatzungswechsel bleibt die Einheit; ablösende Einheiten gibt es nicht"
                        .into(),
                ));
            }
            if abschnitt_uebergeben {
                return Err(AppError::UnprocessableEntity(
                    "Beim Besatzungswechsel bleibt der Abschnitt bei der Einheit".into(),
                ));
            }
            Ok((art, ids))
        }
        AbloesungArt::Einheit => {
            if besatzung.is_some() {
                return Err(AppError::UnprocessableEntity(
                    "besatzung gilt nur beim Besatzungswechsel (art: besatzung)".into(),
                ));
            }
            Ok((art, Vec::new()))
        }
    }
}

/// POST /api/incidents/{id}/reliefs/{aid}/execution
pub async fn vollziehen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Abloesung>,
    PfadParam((_eid, aid)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<Vollziehen>,
) -> Result<Json<AbloesungVollzugAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let jetzt = jetzt();
    let vollzogen_at = zeit(req.vollzogen_at, "Vollzug")?.unwrap_or_else(|| jetzt.clone());
    let abloeser =
        abloeser_aus(req.abloeser_ids, req.abloesende_einheit_id.map(Some))?.unwrap_or_default();
    let besatzung = besatzung_aus(req.besatzung_ids, req.besatzung)?;
    let uebernahme = uebernahme_aus(req.uebernahme.unwrap_or_default())?;
    let bleiben = bleiben_aus(req.bleiben.unwrap_or_default())?;
    if besatzung.as_deref().map_or(0, <[_]>::len) + uebernahme.len() > BESATZUNG_MAX {
        return Err(AppError::Validation(format!(
            "besatzung und uebernahme: höchstens {BESATZUNG_MAX} Personen"
        )));
    }
    let (art, besatzung) = vollzug_art(
        req.art.as_deref(),
        besatzung.as_deref(),
        // Aus dem Plan darf die neue Besatzung leer sein, wenn die Übernahme sie stellt oder alle
        // bleiben, die im Folgeblock stehen (LLH-1555).
        !uebernahme.is_empty() || (req.plan_block_id.is_some() && !bleiben.is_empty()),
        &abloeser,
        req.abschnitt_uebergeben,
    )?;
    if art == AbloesungArt::Einheit
        && (!uebernahme.is_empty() || !bleiben.is_empty() || req.plan_block_id.is_some())
    {
        return Err(AppError::UnprocessableEntity(
            "uebernahme, bleiben und plan_block_id gelten nur beim Besatzungswechsel".into(),
        ));
    }
    let (verbleib, verbleib_br_id) =
        vollzug_verbleib(req.verbleib.as_deref(), req.verbleib_br_id, art)?;
    // Besatzungswechsel und Abschnittsübergabe schreiben, was sonst das Modul Einheiten schreibt
    // (Personalzuordnung, Unterstellung).
    if art == AbloesungArt::Besatzung {
        ctx.fordere_zielmodul_schreiben::<Einheiten>(&state.pool)
            .await?;
    }
    // Die Übernahme aus dem Plan disponiert, was sonst das Modul Personal disponiert (LLH-1555).
    if !uebernahme.is_empty() {
        ctx.fordere_zielmodul_schreiben::<Personal>(&state.pool)
            .await?;
    }
    // Die Übergabe nur, wenn sie wirkt (LLH-1512): Ob die Einheit einen Abschnitt hat und ein
    // Ablöser übernimmt, entscheidet die Transaktion; sie weist eine wirksame Übergabe ohne
    // Freigabe vor dem Schreiben ab, eine ohne Wirkung übergeht sie wie sonst.
    let ohne_freigabe_einheiten = req.abschnitt_uebergeben
        && match ctx
            .fordere_zielmodul_schreiben::<Einheiten>(&state.pool)
            .await
        {
            Ok(()) => false,
            Err(AppError::Forbidden) => true,
            Err(e) => return Err(e),
        };
    // Der Eintritt in einen Raum schreibt, was sonst das Modul Bereitstellungsräume schreibt
    // (LLH-1308). Der Abruf eines Ablösers aus dem Raum ist Folge des Vollzugs und verlangt
    // nichts (design.md D5).
    if verbleib == AbloesungVerbleib::Bereitstellungsraum {
        ctx.fordere_zielmodul_schreiben::<Bereitstellungsraeume>(&state.pool)
            .await?;
    }
    let (anzeige, etb_id, wirkung) = repo::vollziehen(
        &state.pool,
        einsatz_id,
        aid,
        ctx.benutzer.id,
        &VollzugEingabe {
            vollzogen_at,
            abloeser,
            abschnitt_uebergeben: req.abschnitt_uebergeben,
            ohne_freigabe_einheiten,
            art,
            besatzung,
            uebernahme,
            bleiben,
            plan_block_id: req.plan_block_id,
            verbleib,
            verbleib_br_id,
        },
        &jetzt,
    )
    .await?;
    publiziere(&state, einsatz_id, Some(etb_id));
    publish_zeitachse(&state, einsatz_id, wirkung).await;
    Ok(Json(anzeige))
}

/// GET /api/incidents/{id}/reliefs/{aid}/plan-template — der Besatzungswechsel aus dem
/// Schichtplan zum Vorbelegen des Vollzugs (LLH-1555). Nennt Personen, also verlangt es die
/// Freigabe Personal (403); eine Schicht ohne Plan ist 422.
pub async fn plan_vorlage(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Abloesung>,
    PfadParam((_eid, aid)): PfadParam<(i64, i64)>,
) -> Result<Json<AbloesungPlanVorlage>, AppError> {
    // Leseweg: die Vorlage nennt Personen.
    ctx.fordere_zielmodul::<Personal>(&state.pool).await?;
    Ok(Json(
        repo::plan_vorlage(&state.pool, ctx.einsatz.id, aid).await?,
    ))
}

/// POST /api/incidents/{id}/reliefs/{aid}/execution/undo
pub async fn zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Abloesung>,
    PfadParam((_eid, aid)): PfadParam<(i64, i64)>,
) -> Result<Json<AbloesungAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let (anzeige, etb_id, wirkung) =
        repo::zuruecknehmen(&state.pool, einsatz_id, aid, ctx.benutzer.id, &jetzt()).await?;
    publiziere(&state, einsatz_id, Some(etb_id));
    publish_zeitachse(&state, einsatz_id, wirkung).await;
    Ok(Json(anzeige))
}

/// GET /api/incidents/{id}/reliefs/defaults
pub async fn vorgaben(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Abloesung>,
) -> Result<Json<Vec<AbloesungVorgabeAnzeige>>, AppError> {
    Ok(Json(repo::vorgaben(&state.pool, ctx.einsatz.id).await?))
}

#[derive(Debug, Deserialize)]
pub struct VorgabeSetzen {
    /// `null` = Vorgabe entfernen. Das Feld ist Pflicht (fehlt → 400), damit ein leerer Body
    /// nicht still als „entfernen" gelesen wird — serde nähme ein fehlendes `Option` sonst
    /// als `None`, deshalb der Tri-State.
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    rhythmus_minuten: Option<Option<i64>>,
}

/// PUT /api/incidents/{id}/reliefs/defaults/{abschnitt_id}
pub async fn vorgabe_setzen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Abloesung>,
    PfadParam((_eid, abschnitt_id)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<VorgabeSetzen>,
) -> Result<Json<Vec<AbloesungVorgabeAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let rhythmus = req
        .rhythmus_minuten
        .ok_or_else(|| AppError::Validation("rhythmus_minuten fehlt (null = entfernen)".into()))?
        .map(pruefe_rhythmus)
        .transpose()?;
    let etb_id = repo::vorgabe_setzen(
        &state.pool,
        einsatz_id,
        abschnitt_id,
        ctx.benutzer.id,
        rhythmus,
        &jetzt(),
    )
    .await?;
    if etb_id.is_some() {
        publiziere(&state, einsatz_id, etb_id);
    }
    Ok(Json(repo::vorgaben(&state.pool, einsatz_id).await?))
}

/// GET /api/incidents/{id}/reliefs/shift-model — Vorgabe des Einsatzes (LLH-1122).
pub async fn read_einsatz_vorgabe(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Abloesung>,
) -> Result<Json<AbloesungEinsatzVorgabeAnzeige>, AppError> {
    Ok(Json(
        repo::load_einsatz_vorgabe(&state.pool, ctx.einsatz.id).await?,
    ))
}

#[derive(Debug, Deserialize)]
pub struct SetEinsatzVorgabe {
    /// Kopie dieses Schichtmodells der Organisation.
    #[serde(default)]
    schichtmodell_id: Option<i64>,
    /// Eigene Werte; `null` = Vorgabe entfernen. Tri-State, damit ein leerer Body nicht still
    /// als „entfernen“ gelesen wird.
    #[serde(default, deserialize_with = "support::deserialize_optional_field")]
    schichtmodell: Option<Option<WerteBody>>,
}

impl SetEinsatzVorgabe {
    /// Genau eine der beiden Angaben: keine → 400 (fehlender Pflichtwert), beide → 422
    /// (Feld-Kombination). Die Werte prüft `WerteBody::check` (400/422).
    fn into_input(self) -> Result<EinsatzVorgabeInput, AppError> {
        // Erst die Werte für sich (400), dann der Zusammenhang (422).
        let werte = match self.schichtmodell {
            Some(Some(w)) => Some(Some(w.check()?)),
            Some(None) => Some(None),
            None => None,
        };
        match (self.schichtmodell_id, werte) {
            (None, None) => Err(AppError::Validation(
                "schichtmodell_id oder schichtmodell fehlt (schichtmodell: null = entfernen)"
                    .into(),
            )),
            (Some(_), Some(_)) => Err(AppError::UnprocessableEntity(
                "Entweder ein Schichtmodell der Organisation (schichtmodell_id) oder eigene Werte \
                 (schichtmodell), nicht beides"
                    .into(),
            )),
            (Some(id), None) => Ok(EinsatzVorgabeInput::FromStammdaten(id)),
            (None, Some(None)) => Ok(EinsatzVorgabeInput::Remove),
            (None, Some(Some(w))) => Ok(EinsatzVorgabeInput::Werte(w)),
        }
    }
}

/// PUT /api/incidents/{id}/reliefs/shift-model — Vorgabe des Einsatzes setzen, aus den
/// Stammdaten kopieren oder entfernen; Rechte wie die Abschnittsvorgabe. Laufende Schichten mit
/// Quelle `einsatz` wandern mit (Repo).
pub async fn set_einsatz_vorgabe(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Abloesung>,
    JsonBody(req): JsonBody<SetEinsatzVorgabe>,
) -> Result<Json<AbloesungEinsatzVorgabeAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let eingabe = req.into_input()?;
    let etb_id =
        repo::set_einsatz_vorgabe(&state.pool, einsatz_id, ctx.benutzer.id, &eingabe, &jetzt())
            .await?;
    if etb_id.is_some() {
        publiziere(&state, einsatz_id, etb_id);
    }
    Ok(Json(
        repo::load_einsatz_vorgabe(&state.pool, einsatz_id).await?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rhythmus_ausserhalb_ist_400() {
        for r in [0, -5, RHYTHMUS_MAX_MINUTEN + 1] {
            assert_eq!(
                pruefe_rhythmus(r).unwrap_err().status(),
                StatusCode::BAD_REQUEST
            );
        }
        assert_eq!(pruefe_rhythmus(1).unwrap(), 1);
        assert_eq!(
            pruefe_rhythmus(RHYTHMUS_MAX_MINUTEN).unwrap(),
            RHYTHMUS_MAX_MINUTEN
        );
    }

    #[test]
    fn abloeser_liste_begrenzt_und_entdoppelt() {
        let neun: Vec<i64> = (1..=9).collect();
        assert_eq!(
            check_abloeser(&neun).unwrap_err().status(),
            StatusCode::BAD_REQUEST
        );
        // Gezählt vor dem Entdoppeln: acht Einträge mit Dubletten sind erlaubt.
        assert_eq!(
            check_abloeser(&[3, 1, 3, 2, 1, 4, 5, 6]).unwrap(),
            vec![3, 1, 2, 4, 5, 6]
        );
        assert_eq!(check_abloeser(&[]).unwrap(), Vec::<i64>::new());
        assert_eq!(
            abloeser_aus(Some(vec![1]), Some(Some(2)))
                .unwrap_err()
                .status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
        assert_eq!(abloeser_aus(None, Some(None)).unwrap(), Some(vec![]));
        assert_eq!(abloeser_aus(None, Some(Some(7))).unwrap(), Some(vec![7]));
        assert_eq!(abloeser_aus(None, None).unwrap(), None);
    }

    fn ziele(ids: &[i64]) -> Vec<BesatzungZiel> {
        ids.iter()
            .map(|&personal_id| BesatzungZiel {
                personal_id,
                einheit_id: None,
                fahrzeug_id: None,
            })
            .collect()
    }

    fn personen(r: (AbloesungArt, Vec<BesatzungZiel>)) -> (AbloesungArt, Vec<i64>) {
        (r.0, r.1.iter().map(|z| z.personal_id).collect())
    }

    /// LLH-1150: erst das Feld (400), dann der Zusammenhang (422).
    #[test]
    fn vollzug_art_prueft_feld_vor_zusammenhang() {
        let code =
            |r: Result<(AbloesungArt, Vec<BesatzungZiel>), AppError>| r.unwrap_err().status();
        assert_eq!(
            personen(vollzug_art(None, None, false, &[3], true).unwrap()),
            (AbloesungArt::Einheit, vec![]),
            "ohne Art die ganze Einheit"
        );
        assert_eq!(
            code(vollzug_art(Some("fahrzeug"), None, false, &[], false)),
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            code(vollzug_art(
                Some("besatzung"),
                Some(&ziele(&[])),
                false,
                &[],
                false
            )),
            StatusCode::BAD_REQUEST,
            "leere neue Besatzung"
        );
        assert_eq!(
            code(vollzug_art(Some("besatzung"), None, false, &[], false)),
            StatusCode::BAD_REQUEST,
            "fehlende neue Besatzung"
        );
        let viele = ziele(&(1..=BESATZUNG_MAX as i64 + 1).collect::<Vec<_>>());
        assert_eq!(
            code(vollzug_art(
                Some("besatzung"),
                Some(&viele),
                false,
                &[7],
                false
            )),
            StatusCode::BAD_REQUEST,
            "Grenze vor dem Zusammenhang"
        );
        let genau = ziele(&(1..=BESATZUNG_MAX as i64).collect::<Vec<_>>());
        assert_eq!(
            vollzug_art(Some("besatzung"), Some(&genau), false, &[], false)
                .unwrap()
                .1
                .len(),
            BESATZUNG_MAX
        );
        assert_eq!(
            code(vollzug_art(
                Some("besatzung"),
                Some(&ziele(&[1])),
                false,
                &[7],
                false
            )),
            StatusCode::UNPROCESSABLE_ENTITY,
            "mit ablösender Einheit"
        );
        assert_eq!(
            code(vollzug_art(
                Some("besatzung"),
                Some(&ziele(&[1])),
                false,
                &[],
                true
            )),
            StatusCode::UNPROCESSABLE_ENTITY,
            "mit Abschnittsübergabe"
        );
        assert_eq!(
            code(vollzug_art(
                Some("einheit"),
                Some(&ziele(&[1])),
                false,
                &[],
                false
            )),
            StatusCode::UNPROCESSABLE_ENTITY,
            "neue Besatzung ohne Besatzungswechsel"
        );
        assert_eq!(
            personen(
                vollzug_art(
                    Some("besatzung"),
                    Some(&ziele(&[4, 2, 4])),
                    false,
                    &[],
                    false
                )
                .unwrap()
            ),
            (AbloesungArt::Besatzung, vec![4, 2]),
            "entdoppelt in der Reihenfolge"
        );
    }

    /// LLH-1319: Bestand und Liste mit Ziel schließen sich aus; der Bestand geht ohne Ziel in die
    /// Einheit.
    #[test]
    fn besatzung_aus_bestand_oder_mit_ziel() {
        assert_eq!(
            besatzung_aus(Some(vec![1]), Some(ziele(&[2])))
                .unwrap_err()
                .status(),
            StatusCode::UNPROCESSABLE_ENTITY
        );
        assert_eq!(
            besatzung_aus(Some(vec![1, 2]), None).unwrap(),
            Some(ziele(&[1, 2]))
        );
        let mit_ziel = vec![BesatzungZiel {
            personal_id: 3,
            einheit_id: Some(9),
            fahrzeug_id: Some(4),
        }];
        assert_eq!(
            besatzung_aus(None, Some(mit_ziel.clone())).unwrap(),
            Some(mit_ziel)
        );
        assert_eq!(besatzung_aus(None, None).unwrap(), None);
        // Je Person gilt der erste Eintrag.
        let doppelt = vec![
            BesatzungZiel {
                personal_id: 3,
                einheit_id: Some(9),
                fahrzeug_id: None,
            },
            BesatzungZiel {
                personal_id: 3,
                einheit_id: None,
                fahrzeug_id: Some(4),
            },
        ];
        assert_eq!(
            check_besatzung(&doppelt, "besatzung_plan").unwrap(),
            vec![doppelt[0]]
        );
    }

    #[test]
    fn unparsbare_zeit_ist_400() {
        assert_eq!(
            zeit(Some("gestern".into()), "Beginn").unwrap_err().status(),
            StatusCode::BAD_REQUEST
        );
        assert_eq!(zeit(Some("  ".into()), "Beginn").unwrap(), None);
        assert_eq!(zeit(None, "Beginn").unwrap(), None);
    }

    #[test]
    fn zeit_ausserhalb_des_jahresbereichs_ist_400() {
        for roh in ["0226-09-22 09:30:00", "+262142-12-31 23:30:00"] {
            let err = zeit(Some(roh.into()), "Beginn").unwrap_err();
            assert_eq!(err.status(), StatusCode::BAD_REQUEST, "{roh}");
        }
        assert_eq!(
            zeit(Some("2026-09-22T09:30:00Z".into()), "Beginn").unwrap(),
            Some("2026-09-22 09:30:00".into())
        );
    }
}
