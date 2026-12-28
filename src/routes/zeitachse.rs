//! Routen der Kräfte-Zeitachse (LFH-552): Perioden je Einheit/Person (Listen fürs Meldebild und
//! die Personal-Seite), Zeitachse einer Kraft, Nachtrag, Streichung und Berichtigung des
//! Zeitpunkts (LLH-1455).
//!
//! Alle Pfade liegen unter den Präfixen der Module Einheiten bzw. Personal und erben deren
//! Gate strukturell (`EinsatzLesezugriff`/`EinsatzSchreibzugriff`, design.md D6). Zeiten werden
//! hier normalisiert (`etb::normalisiere_zeit`, 400 bei Unparsbarem), nie im Repo.
//!
//! Statuscodes (LFH-267): Art fehlt/unbekannt/`abloesung`, Zeitpunkt fehlt, leerer Grund → 400;
//! Zukunft, Perioden-Verstoß, doppelte Streichung, Streichen oder Berichtigen eines
//! Ablösungsereignisses, unveränderter Zeitpunkt einer Berichtigung, offene Periode an einer
//! entlassenen Person → 422; stornierte Person, aufgelöste Einheit → 409; fremde Kraft oder
//! fremdes Ereignis → 404.
//!
//! „Periode nachtragen“ (LLH-1538, Spec `kraefte-zeitachse` „Periode nachtragen“) schreibt
//! Alarmierung und/oder Eintreffen und die Entlassung in einer Transaktion; geprüft wird nur das
//! Ergebnis, und die Ereignisse müssen eine eigene Periode bilden
//! (`zeitachse::repo::trage_periode_nach_tx`). Beginn oder Entlassung fehlt → 400; Reihenfolge
//! verkehrt oder Überschneidung → 422.
//!
//! Die Berichtigung (LLH-1455, Spec `kraefte-zeitachse` „Zeitpunkt berichtigen“) streicht das
//! Ereignis und schreibt es zum neuen Zeitpunkt neu, in einer Transaktion; geprüft wird nur das
//! Ergebnis (`zeitachse::repo::berichtige_tx`).
//!
//! An einer entlassenen Person sind Nachtrag und Streichung erlaubt (LLH-1263, Spec
//! `kraefte-entlassung`, „Zeitachse einer entlassenen Person berichtigen“): danach bleibt keine
//! Periode offen, und das ETB vermerkt „berichtigt nach Entlassung“.

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::Deserialize;

use crate::abloesung::schichtplan::repo as schichtplan_repo;
use crate::abloesung::schichtplan::SchichtplanGrenzwerte;
use crate::app::AppState;
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::{Einheiten, Personal};
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::live::LiveEvent;
use crate::routes::support::{hoechstens, optional_max};
use crate::zeitachse::perioden::NeuePeriode;
use crate::zeitachse::repo::{self, Beruehrt, Kraft, Neu, Schreibergebnis};
use crate::zeitachse::{
    EinheitPerioden, PersonPerioden, ZeitachseAnzeige, ZeitachseArt, ZeitachseQuelle,
};

/// Ein Nachtrag darf so weit vor der Serveruhr liegen, ohne als „Zukunft" zu gelten: die Uhr
/// des Geräts im Fahrzeug geht selten sekundengenau.
pub(crate) const UHRENTOLERANZ_MINUTEN: i64 = 2;

#[derive(Debug, Deserialize)]
pub struct NachtragBody {
    art: String,
    zeitpunkt_at: String,
    #[serde(default)]
    notiz: Option<String>,
}

/// Body von „Periode nachtragen“ (LLH-1538): Alarmierung und/oder Eintreffen, Entlassung Pflicht.
#[derive(Debug, Deserialize)]
pub struct PeriodeBody {
    #[serde(default)]
    alarmierung_at: Option<String>,
    #[serde(default)]
    eintreffen_at: Option<String>,
    #[serde(default)]
    entlassung_at: Option<String>,
    #[serde(default)]
    notiz: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct StreichenBody {
    grund: String,
}

#[derive(Debug, Deserialize)]
pub struct BerichtigenBody {
    zeitpunkt_at: String,
    grund: String,
}

/// Pflichtgrund von Streichung und Berichtigung: leer 400 „Grund fehlt“, zu lang 400 (vor jedem
/// 422 des Zusammenhangs).
fn pflichtgrund(roh: &str) -> Result<String, AppError> {
    let grund = roh.trim().to_string();
    if grund.is_empty() {
        return Err(AppError::Validation("Grund fehlt".into()));
    }
    hoechstens(&grund, "Grund", crate::zeitachse::GRUND_MAX)?;
    Ok(grund)
}

/// Art eines Nachtrags: Pflicht, bekannt, nie `abloesung` (die entsteht nur aus dem Vollzug).
fn nachtrag_art(roh: &str) -> Result<ZeitachseArt, AppError> {
    match ZeitachseArt::parse(roh.trim()) {
        Some(ZeitachseArt::Abloesung) => Err(AppError::Validation(
            "Eine Ablösung entsteht nur aus dem Vollzug im Modul Ablösung".into(),
        )),
        Some(a) => Ok(a),
        None => Err(AppError::Validation(format!(
            "Unbekannte Art '{roh}' (erlaubt: alarmierung, eintreffen, entlassung)"
        ))),
    }
}

fn nachtrag_zeit(roh: &str, jetzt: &str) -> Result<String, AppError> {
    let roh = roh.trim();
    if roh.is_empty() {
        return Err(AppError::Validation("zeitpunkt_at fehlt".into()));
    }
    let zeit = crate::etb::normalisiere_zeit(roh)?;
    let grenze = crate::zeit::plus_minuten(jetzt, UHRENTOLERANZ_MINUTEN)
        .unwrap_or_else(|| jetzt.to_string());
    if zeit > grenze {
        return Err(AppError::UnprocessableEntity(
            "Der Zeitpunkt liegt in der Zukunft".into(),
        ));
    }
    Ok(zeit)
}

/// Ein optionaler Zeitpunkt: leer wie fehlend, sonst wie [`nachtrag_zeit`].
fn optionale_zeit(roh: Option<&str>) -> Result<Option<String>, AppError> {
    match roh.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(s) => crate::etb::normalisiere_zeit(s).map(Some),
    }
}

/// Feldprüfung von „Periode nachtragen“ (LLH-1538, design.md D1): erst alle 400 (Beginn fehlt,
/// Entlassung fehlt, unlesbar), dann die 422 (Zukunft, Reihenfolge).
fn neue_periode(body: &PeriodeBody, jetzt: &str) -> Result<NeuePeriode, AppError> {
    let alarmierung_at = optionale_zeit(body.alarmierung_at.as_deref())?;
    let eintreffen_at = optionale_zeit(body.eintreffen_at.as_deref())?;
    if alarmierung_at.is_none() && eintreffen_at.is_none() {
        return Err(AppError::Validation(
            "Alarmierung oder Eintreffen fehlt".into(),
        ));
    }
    let Some(entlassung_at) = optionale_zeit(body.entlassung_at.as_deref())? else {
        return Err(AppError::Validation("entlassung_at fehlt".into()));
    };
    for z in [
        &alarmierung_at,
        &eintreffen_at,
        &Some(entlassung_at.clone()),
    ]
    .into_iter()
    .flatten()
    {
        nachtrag_zeit(z, jetzt)?;
    }
    if let (Some(a), Some(e)) = (&alarmierung_at, &eintreffen_at) {
        if a > e {
            return Err(AppError::UnprocessableEntity(
                "Die Alarmierung liegt nach dem Eintreffen".into(),
            ));
        }
    }
    let letzter_beginn = eintreffen_at.as_ref().or(alarmierung_at.as_ref());
    if letzter_beginn.is_some_and(|b| *b >= entlassung_at) {
        return Err(AppError::UnprocessableEntity(
            "Die Entlassung liegt nicht nach dem Beginn der Periode".into(),
        ));
    }
    Ok(NeuePeriode {
        alarmierung_at,
        eintreffen_at,
        entlassung_at,
    })
}

/// Getrimmte Notiz, leer wie keine; zu lang → 400 (vor jeder Zeitprüfung mit 422).
fn notiz(roh: Option<String>) -> Result<Option<String>, AppError> {
    optional_max(roh, "Notiz", crate::zeitachse::NOTIZ_MAX)
}

/// Nach dem Commit: ETB-Kurzruf, die Kraft selbst und jede per Fan-out berührte Person, dazu die
/// Kopplung an die Ablösung samt Hinweisen zur ablösenden Einheit.
async fn publiziere(
    state: &AppState,
    einsatz_id: i64,
    etb_id: i64,
    kraft: Kraft,
    beruehrt: &Beruehrt,
) {
    state.live.publiziere(einsatz_id, etb_id);
    match kraft {
        Kraft::Einheit(id) => {
            state
                .live
                .publiziere_objekt(einsatz_id, LiveEvent::Einheit, "einheit_id", id)
        }
        Kraft::Person(id) => {
            super::einsatz_personal::sse_personal(&state.live, einsatz_id, id);
        }
    }
    for p in &beruehrt.personen {
        super::einsatz_personal::sse_personal(&state.live, einsatz_id, *p);
    }
    super::abloesung::publish_kopplung(
        &state.pool,
        &state.live,
        einsatz_id,
        &beruehrt.abloesung,
        &beruehrt.hinweise,
    )
    .await;
}

/// Nachtrag und Streichung sind Schreibwege an der Kraft: an einer stornierten Person und an
/// einer aufgelösten Einheit 409 (LLH-1079, Spec `kraefte-entlassung`), fremd 404. Eine
/// entlassene Person lässt sich berichtigen (LLH-1263, design.md D1/D2): dann `true`.
async fn require_berichtigbar_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    kraft: Kraft,
) -> Result<bool, AppError> {
    use crate::entlassung::BeendetAls;
    use crate::personal::disposition_repo;
    match kraft {
        Kraft::Person(id) => {
            match disposition_repo::lebenszustand_tx(conn, einsatz_id, id).await? {
                None => Ok(false),
                Some(BeendetAls::Entlassen) => Ok(true),
                Some(als) => Err(disposition_repo::beendet_conflict(als.as_str())),
            }
        }
        Kraft::Einheit(id) => crate::einheit::repo::require_aktiv_tx(conn, einsatz_id, id)
            .await
            .map(|()| false),
    }
}

/// Nach dem Schreiben an einer entlassenen Person: eine offene Periode entsteht nur über das
/// erneute Disponieren (design.md D3). Der Fehler rollt die Transaktion zurück, samt ETB.
///
/// `offen_vorher`: Bestand aus der Zeit vor LLH-1459, in dem eine Streichung an der Einheit die
/// Periode einer schon entlassenen Person geöffnet hat. Dort hat nicht die Berichtigung die
/// Periode geöffnet, und der Weg heraus ist der Nachtrag einer Entlassung, nicht das erneute
/// Disponieren; die 422 sagt das.
async fn require_keine_offene_periode_tx(
    conn: &mut sqlx::SqliteConnection,
    kraft: Kraft,
    offen_vorher: bool,
) -> Result<(), AppError> {
    if !repo::has_offene_periode_kraft_tx(conn, kraft).await? {
        return Ok(());
    }
    Err(AppError::UnprocessableEntity(if offen_vorher {
        "Die Person ist entlassen, ihre Einsatzperiode aber noch offen; zuerst die Entlassung nachtragen"
            .into()
    } else {
        "Die Person ist entlassen; eine offene Einsatzperiode entsteht nur über „Erneut disponieren“"
            .into()
    }))
}

async fn nachtragen(
    state: &AppState,
    einsatz_id: i64,
    benutzer_id: i64,
    kraft: Kraft,
    body: NachtragBody,
) -> Result<ZeitachseAnzeige, AppError> {
    let jetzt = crate::zeit::jetzt();
    let notiz = notiz(body.notiz)?;
    let art = nachtrag_art(&body.art)?;
    let zeitpunkt = nachtrag_zeit(&body.zeitpunkt_at, &jetzt)?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let stil = crate::zeitdarstellung::zeitstil_laden(&state.pool, einsatz_id).await?;
    let (etb_id, beruehrt) = crate::write_retry!(&state.pool, |conn| {
        let is_berichtigung = require_berichtigbar_tx(conn, einsatz_id, kraft).await?;
        let offen_vorher =
            is_berichtigung && repo::has_offene_periode_kraft_tx(conn, kraft).await?;
        let name = repo::kraft_name_tx(conn, einsatz_id, kraft).await?;
        let (ergebnis, beruehrt) = repo::schreibe_tx(
            conn,
            einsatz_id,
            benutzer_id,
            kraft,
            Neu {
                art,
                zeitpunkt_at: &zeitpunkt,
                quelle: ZeitachseQuelle::Nachtrag,
                notiz: notiz.as_deref(),
            },
        )
        .await?;
        if let Schreibergebnis::Ausgelassen(v) = ergebnis {
            return Err(AppError::UnprocessableEntity(v.text(&stil)));
        }
        if is_berichtigung {
            require_keine_offene_periode_tx(conn, kraft, offen_vorher).await?;
        }
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            benutzer_id,
            startwert,
            &repo::etb_text_nachtrag(
                kraft,
                &name,
                art,
                &zeitpunkt,
                stil.mit_stellen(),
                is_berichtigung,
            ),
        )
        .await?;
        Ok((etb_id, beruehrt))
    })?;
    publiziere(state, einsatz_id, etb_id, kraft, &beruehrt).await;
    repo::laden(&state.pool, einsatz_id, kraft).await
}

async fn periode_nachtragen(
    state: &AppState,
    einsatz_id: i64,
    benutzer_id: i64,
    kraft: Kraft,
    mut body: PeriodeBody,
) -> Result<ZeitachseAnzeige, AppError> {
    let notiz = notiz(body.notiz.take())?;
    let neu = neue_periode(&body, &crate::zeit::jetzt())?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let stil = crate::zeitdarstellung::zeitstil_laden(&state.pool, einsatz_id).await?;
    let (etb_id, beruehrt) = crate::write_retry!(&state.pool, |conn| {
        let is_berichtigung = require_berichtigbar_tx(conn, einsatz_id, kraft).await?;
        let offen_vorher =
            is_berichtigung && repo::has_offene_periode_kraft_tx(conn, kraft).await?;
        let name = repo::kraft_name_tx(conn, einsatz_id, kraft).await?;
        let p = repo::trage_periode_nach_tx(
            conn,
            einsatz_id,
            benutzer_id,
            kraft,
            &neu,
            notiz.as_deref(),
        )
        .await?;
        if is_berichtigung {
            require_keine_offene_periode_tx(conn, kraft, offen_vorher).await?;
        }
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            benutzer_id,
            startwert,
            &repo::etb_text_periode(kraft, &name, &neu, stil.mit_stellen(), is_berichtigung),
        )
        .await?;
        Ok((etb_id, p.beruehrt))
    })?;
    publiziere(state, einsatz_id, etb_id, kraft, &beruehrt).await;
    repo::laden(&state.pool, einsatz_id, kraft).await
}

async fn streichen(
    state: &AppState,
    einsatz_id: i64,
    benutzer_id: i64,
    kraft: Kraft,
    zid: i64,
    body: StreichenBody,
) -> Result<ZeitachseAnzeige, AppError> {
    let grund = pflichtgrund(&body.grund)?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let stil = crate::zeitdarstellung::zeitstil_laden(&state.pool, einsatz_id).await?;
    let (etb_id, beruehrt) = crate::write_retry!(&state.pool, |conn| {
        let is_berichtigung = require_berichtigbar_tx(conn, einsatz_id, kraft).await?;
        let offen_vorher =
            is_berichtigung && repo::has_offene_periode_kraft_tx(conn, kraft).await?;
        let name = repo::kraft_name_tx(conn, einsatz_id, kraft).await?;
        let g = repo::streiche_tx(conn, einsatz_id, benutzer_id, kraft, zid, &grund, false).await?;
        if is_berichtigung {
            require_keine_offene_periode_tx(conn, kraft, offen_vorher).await?;
        }
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            benutzer_id,
            startwert,
            &repo::etb_text_streichung(
                kraft,
                &name,
                g.art,
                &g.zeitpunkt_at,
                &grund,
                stil.mit_stellen(),
                is_berichtigung,
            ),
        )
        .await?;
        Ok((etb_id, g.beruehrt))
    })?;
    publiziere(state, einsatz_id, etb_id, kraft, &beruehrt).await;
    repo::laden(&state.pool, einsatz_id, kraft).await
}

async fn berichtigen(
    state: &AppState,
    einsatz_id: i64,
    benutzer_id: i64,
    kraft: Kraft,
    zid: i64,
    body: BerichtigenBody,
) -> Result<ZeitachseAnzeige, AppError> {
    let grund = pflichtgrund(&body.grund)?;
    let zeitpunkt = nachtrag_zeit(&body.zeitpunkt_at, &crate::zeit::jetzt())?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let stil = crate::zeitdarstellung::zeitstil_laden(&state.pool, einsatz_id).await?;
    let (etb_id, beruehrt) = crate::write_retry!(&state.pool, |conn| {
        let is_berichtigung = require_berichtigbar_tx(conn, einsatz_id, kraft).await?;
        let offen_vorher =
            is_berichtigung && repo::has_offene_periode_kraft_tx(conn, kraft).await?;
        let name = repo::kraft_name_tx(conn, einsatz_id, kraft).await?;
        let b = repo::berichtige_tx(
            conn,
            einsatz_id,
            benutzer_id,
            kraft,
            zid,
            &zeitpunkt,
            &grund,
        )
        .await?;
        if is_berichtigung {
            require_keine_offene_periode_tx(conn, kraft, offen_vorher).await?;
        }
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            benutzer_id,
            startwert,
            &repo::etb_text_berichtigung(
                kraft,
                &name,
                b.art,
                &b.alt_at,
                &zeitpunkt,
                &grund,
                stil.mit_stellen(),
                is_berichtigung,
            ),
        )
        .await?;
        Ok((etb_id, b.beruehrt))
    })?;
    publiziere(state, einsatz_id, etb_id, kraft, &beruehrt).await;
    repo::laden(&state.pool, einsatz_id, kraft).await
}

// ── Einheiten ───────────────────────────────────────────────────────────────────────────────

/// GET /api/incidents/{id}/units/timeline — Perioden je Einheit (Meldebild).
pub async fn einheiten_perioden(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Einheiten>,
) -> Result<Json<Vec<EinheitPerioden>>, AppError> {
    Ok(Json(
        repo::perioden_einheiten(&state.pool, ctx.einsatz.id).await?,
    ))
}

/// GET /api/incidents/{id}/units/timeline/limits — wirksame Grenzwerte des
/// Schichtplans für die Einstufung im Meldebild (LLH-730); ohne das Modul Ablösung.
pub async fn einheiten_grenzwerte(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Einheiten>,
) -> Result<Json<SchichtplanGrenzwerte>, AppError> {
    Ok(Json(
        schichtplan_repo::grenzwerte(&state.pool, ctx.einsatz.id).await?,
    ))
}

/// GET /api/incidents/{id}/units/{eid}/timeline
pub async fn einheit_laden(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Einheiten>,
    PfadParam((_id, eid)): PfadParam<(i64, i64)>,
) -> Result<Json<ZeitachseAnzeige>, AppError> {
    Ok(Json(
        repo::laden(&state.pool, ctx.einsatz.id, Kraft::Einheit(eid)).await?,
    ))
}

/// POST /api/incidents/{id}/units/{eid}/timeline — Nachtrag (mit Fan-out).
pub async fn einheit_nachtragen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_id, eid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<NachtragBody>,
) -> Result<(StatusCode, Json<ZeitachseAnzeige>), AppError> {
    let z = nachtragen(
        &state,
        ctx.einsatz.id,
        ctx.benutzer.id,
        Kraft::Einheit(eid),
        body,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(z)))
}

/// POST /api/incidents/{id}/units/{eid}/timeline/period — Periode nachtragen (LLH-1538).
pub async fn einheit_periode_nachtragen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_id, eid)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PeriodeBody>,
) -> Result<(StatusCode, Json<ZeitachseAnzeige>), AppError> {
    let z = periode_nachtragen(
        &state,
        ctx.einsatz.id,
        ctx.benutzer.id,
        Kraft::Einheit(eid),
        body,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(z)))
}

/// POST /api/incidents/{id}/units/{eid}/timeline/{zid}/strike
pub async fn einheit_streichen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_id, eid, zid)): PfadParam<(i64, i64, i64)>,
    JsonBody(body): JsonBody<StreichenBody>,
) -> Result<Json<ZeitachseAnzeige>, AppError> {
    Ok(Json(
        streichen(
            &state,
            ctx.einsatz.id,
            ctx.benutzer.id,
            Kraft::Einheit(eid),
            zid,
            body,
        )
        .await?,
    ))
}

/// POST /api/incidents/{id}/units/{eid}/timeline/{zid}/correct (LLH-1455)
pub async fn einheit_berichtigen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_id, eid, zid)): PfadParam<(i64, i64, i64)>,
    JsonBody(body): JsonBody<BerichtigenBody>,
) -> Result<Json<ZeitachseAnzeige>, AppError> {
    Ok(Json(
        berichtigen(
            &state,
            ctx.einsatz.id,
            ctx.benutzer.id,
            Kraft::Einheit(eid),
            zid,
            body,
        )
        .await?,
    ))
}

// ── Personal ────────────────────────────────────────────────────────────────────────────────

/// GET /api/incidents/{id}/personnel/timeline — Perioden je Person (Personal-Seite).
pub async fn personal_perioden(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Personal>,
) -> Result<Json<Vec<PersonPerioden>>, AppError> {
    Ok(Json(
        repo::perioden_personal(&state.pool, ctx.einsatz.id).await?,
    ))
}

/// GET /api/incidents/{id}/personnel/timeline/limits — wirksame Grenzwerte des
/// Schichtplans für die Einstufung auf der Personal-Seite (LLH-730); ohne das Modul Ablösung.
pub async fn personal_grenzwerte(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Personal>,
) -> Result<Json<SchichtplanGrenzwerte>, AppError> {
    Ok(Json(
        schichtplan_repo::grenzwerte(&state.pool, ctx.einsatz.id).await?,
    ))
}

/// GET /api/incidents/{id}/personnel/{ep_id}/timeline
pub async fn person_laden(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Personal>,
    PfadParam((_id, ep_id)): PfadParam<(i64, i64)>,
) -> Result<Json<ZeitachseAnzeige>, AppError> {
    Ok(Json(
        repo::laden(&state.pool, ctx.einsatz.id, Kraft::Person(ep_id)).await?,
    ))
}

/// POST /api/incidents/{id}/personnel/{ep_id}/timeline — Nachtrag.
pub async fn person_nachtragen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    PfadParam((_id, ep_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<NachtragBody>,
) -> Result<(StatusCode, Json<ZeitachseAnzeige>), AppError> {
    let z = nachtragen(
        &state,
        ctx.einsatz.id,
        ctx.benutzer.id,
        Kraft::Person(ep_id),
        body,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(z)))
}

/// POST /api/incidents/{id}/personnel/{ep_id}/timeline/period — Periode nachtragen (LLH-1538).
pub async fn person_periode_nachtragen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    PfadParam((_id, ep_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PeriodeBody>,
) -> Result<(StatusCode, Json<ZeitachseAnzeige>), AppError> {
    let z = periode_nachtragen(
        &state,
        ctx.einsatz.id,
        ctx.benutzer.id,
        Kraft::Person(ep_id),
        body,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(z)))
}

/// POST /api/incidents/{id}/personnel/{ep_id}/timeline/{zid}/strike
pub async fn person_streichen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    PfadParam((_id, ep_id, zid)): PfadParam<(i64, i64, i64)>,
    JsonBody(body): JsonBody<StreichenBody>,
) -> Result<Json<ZeitachseAnzeige>, AppError> {
    Ok(Json(
        streichen(
            &state,
            ctx.einsatz.id,
            ctx.benutzer.id,
            Kraft::Person(ep_id),
            zid,
            body,
        )
        .await?,
    ))
}

/// POST /api/incidents/{id}/personnel/{ep_id}/timeline/{zid}/correct (LLH-1455)
pub async fn person_berichtigen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    PfadParam((_id, ep_id, zid)): PfadParam<(i64, i64, i64)>,
    JsonBody(body): JsonBody<BerichtigenBody>,
) -> Result<Json<ZeitachseAnzeige>, AppError> {
    Ok(Json(
        berichtigen(
            &state,
            ctx.einsatz.id,
            ctx.benutzer.id,
            Kraft::Person(ep_id),
            zid,
            body,
        )
        .await?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nachtrag_art_regeln() {
        assert_eq!(
            nachtrag_art("eintreffen").unwrap(),
            ZeitachseArt::Eintreffen
        );
        assert!(matches!(
            nachtrag_art("abloesung"),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(nachtrag_art(""), Err(AppError::Validation(_))));
        assert!(matches!(
            nachtrag_art("pause"),
            Err(AppError::Validation(_))
        ));
    }

    fn body(a: Option<&str>, e: Option<&str>, ende: Option<&str>) -> PeriodeBody {
        PeriodeBody {
            alarmierung_at: a.map(str::to_string),
            eintreffen_at: e.map(str::to_string),
            entlassung_at: ende.map(str::to_string),
            notiz: None,
        }
    }

    #[test]
    fn neue_periode_regeln() {
        let jetzt = "2026-09-30 20:00:00";
        let p = neue_periode(
            &body(
                Some("2026-09-30 06:10:00"),
                Some(" "),
                Some("2026-09-30 14:00:00"),
            ),
            jetzt,
        )
        .unwrap();
        assert_eq!(p.alarmierung_at.as_deref(), Some("2026-09-30 06:10:00"));
        assert_eq!(p.eintreffen_at, None, "leer wie fehlend");
        // 400: kein Beginn, kein Ende, unlesbar.
        assert!(matches!(
            neue_periode(&body(None, None, Some("2026-09-30 14:00:00")), jetzt),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            neue_periode(&body(Some("2026-09-30 06:10:00"), None, None), jetzt),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            neue_periode(
                &body(Some("gestern"), None, Some("2026-09-30 14:00:00")),
                jetzt
            ),
            Err(AppError::Validation(_))
        ));
        // 422: Zukunft, Alarmierung nach Eintreffen, Ende nicht nach dem Beginn.
        assert!(matches!(
            neue_periode(
                &body(
                    Some("2026-09-30 06:10:00"),
                    None,
                    Some("2026-09-30 21:00:00")
                ),
                jetzt
            ),
            Err(AppError::UnprocessableEntity(_))
        ));
        assert!(matches!(
            neue_periode(
                &body(
                    Some("2026-09-30 07:00:00"),
                    Some("2026-09-30 06:40:00"),
                    Some("2026-09-30 14:00:00")
                ),
                jetzt
            ),
            Err(AppError::UnprocessableEntity(_))
        ));
        assert!(matches!(
            neue_periode(
                &body(
                    None,
                    Some("2026-09-30 14:00:00"),
                    Some("2026-09-30 14:00:00")
                ),
                jetzt
            ),
            Err(AppError::UnprocessableEntity(_))
        ));
        assert!(matches!(
            neue_periode(
                &body(
                    Some("2026-09-30 06:10:00"),
                    Some("2026-09-30 15:00:00"),
                    Some("2026-09-30 14:00:00")
                ),
                jetzt
            ),
            Err(AppError::UnprocessableEntity(_))
        ));
    }

    #[test]
    fn nachtrag_zeit_regeln() {
        let jetzt = "2026-09-30 09:00:00";
        assert_eq!(
            nachtrag_zeit("2026-09-30 06:40:00", jetzt).unwrap(),
            "2026-09-30 06:40:00"
        );
        assert!(
            nachtrag_zeit("2026-09-30 09:01:00", jetzt).is_ok(),
            "Uhrentoleranz"
        );
        assert!(matches!(
            nachtrag_zeit("2026-09-30 10:00:00", jetzt),
            Err(AppError::UnprocessableEntity(_))
        ));
        assert!(matches!(
            nachtrag_zeit("", jetzt),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            nachtrag_zeit("gestern", jetzt),
            Err(AppError::Validation(_))
        ));
    }
}
