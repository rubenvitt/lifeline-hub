use crate::app::AppState;
use crate::einsatz::kontext::{
    EinsatzErfassungsfreigabe, EinsatzKontext, EinsatzLesezugriff, EinsatzSchreibzugriff,
};
use crate::einsatz::modul::{Auftraege, Lagemeldungen, Meldungen, ModulMarker};
use crate::einsatz::repo as einsatz_repo;
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::fuehrung::Fuehrungsfunktion;
use crate::live::LiveEvent;
use crate::meldung::{
    meldung_bestaetigung_frist_min_ableiten, repo, AutoFristHerkunft, MeldungAnzeige,
    ART_LAGEMELDUNG, ART_SOFORTMELDUNG, ART_SONSTIGE, BESTAETIGUNG_FRIST_DEFAULT_MIN, PRIO_NORMAL,
    PRIO_SOFORT, RICHTUNG_INTERN,
};
use crate::routes::support::{hoechstens, parse_enum, pflicht_max};
use crate::zeit::jetzt;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

fn trimme(o: &Option<String>) -> Option<&str> {
    o.as_deref().map(str::trim).filter(|s| !s.is_empty())
}

#[derive(Debug, Deserialize)]
pub struct ListeParams {
    pub status: Option<String>,
    pub richtung: Option<String>,
    /// `offen` | `abgeschlossen` (LFH-940); ohne: alle Meldungen wie bisher.
    pub phase: Option<String>,
    /// Cursor nur mit `phase=abgeschlossen`: Ordnungszeitpunkt und id des letzten Eintrags.
    pub vor_zeit: Option<String>,
    pub vor_id: Option<i64>,
    /// Seitengröße nur mit `phase=abgeschlossen` (Vorgabe 100, geklemmt auf 1…500).
    pub limit: Option<i64>,
    /// `true`: nur Meldungen, deren Bestätigung überfällig ist, gezählt wie der Modulzähler
    /// (LLH-2428). Mit `phase`, `richtung` und dem Blättern kombinierbar.
    pub bestaetigung_ueberfaellig: Option<bool>,
}

/// Status- und Richtungsfilter prüfen (400 bei unbekanntem Wert).
fn status_und_richtung(status: Option<&str>, richtung: Option<&str>) -> Result<(), AppError> {
    if let Some(s) = status {
        if !crate::meldung::status_gueltig(s) {
            return Err(AppError::Validation("Ungültiger Status-Filter".into()));
        }
    }
    if let Some(r) = richtung {
        if !crate::meldung::richtung_gueltig(r) {
            return Err(AppError::Validation("Ungültiger Richtungs-Filter".into()));
        }
    }
    Ok(())
}

/// GET /api/incidents/{id}/reports — Posteingang listen (Lesezugriff, auch Beobachter).
/// Mit `phase=abgeschlossen` seitenweise (LFH-940, Spec `meldungen-blaettern`).
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Meldungen>,
    Query(params): Query<ListeParams>,
) -> Result<Json<Vec<MeldungAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let status = trimme(&params.status);
    let richtung = trimme(&params.richtung);
    status_und_richtung(status, richtung)?;
    let (phase, seite) = crate::kommunikation::phase_und_seite(
        params.phase.as_deref(),
        params.vor_zeit.as_deref(),
        params.vor_id,
        params.limit,
    )?;
    let filter = repo::MeldungFilter {
        status,
        richtung,
        // Ein Gerät (UHS-Laptop, LFH-892) liest nur seine eigenen Meldungen.
        erfasst_von: ctx.geraet.is_some().then_some(ctx.benutzer.id),
        phase,
        seite,
        bestaetigung_ueberfaellig: params.bestaetigung_ueberfaellig.unwrap_or(false),
    };
    let mut liste = repo::liste(&state.pool, einsatz_id, &filter, &jetzt()).await?;
    for m in &mut liste {
        ohne_namen_fuer_geraet(ctx.geraet.as_ref(), m);
    }
    Ok(Json(liste))
}

/// Eine Ansicht ohne Personenbezug (Verpflegung, LFH-1044) erhält die Meldung ohne die Namen von
/// Bearbeiter und Bestätiger; die Kennungen und der Quittungsstand bleiben.
fn ohne_namen_fuer_geraet(geraet: Option<&crate::geraet::GeraetKontext>, m: &mut MeldungAnzeige) {
    if geraet.is_some_and(|g| g.ansicht.ohne_personenbezug()) {
        m.bearbeiter_name = None;
        m.bestaetigt_von_name = None;
    }
}

#[derive(Debug, Deserialize)]
pub struct KennzahlenParams {
    pub richtung: Option<String>,
}

/// GET /api/incidents/{id}/reports/metrics — Zahlen der Meldungsseite (LFH-940, D3).
pub async fn kennzahlen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Meldungen>,
    Query(params): Query<KennzahlenParams>,
) -> Result<Json<crate::meldung::MeldungKennzahlen>, AppError> {
    let richtung = trimme(&params.richtung);
    status_und_richtung(None, richtung)?;
    let filter = repo::MeldungFilter {
        richtung,
        erfasst_von: ctx.geraet.is_some().then_some(ctx.benutzer.id),
        ..Default::default()
    };
    Ok(Json(
        repo::kennzahlen(&state.pool, ctx.einsatz.id, &filter, &jetzt()).await?,
    ))
}

/// GET /api/incidents/{id}/reports/{mid} — eine Meldung des Einsatzes (LFH-940, Deeplink auf
/// eine nicht geladene Seite). Einsatzfremd → 404.
pub async fn detail(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Meldungen>,
    PfadParam((_, mid)): PfadParam<(i64, i64)>,
) -> Result<Json<MeldungAnzeige>, AppError> {
    Ok(Json(
        repo::laden_im_einsatz(
            &state.pool,
            ctx.einsatz.id,
            mid,
            ctx.geraet.is_some().then_some(ctx.benutzer.id),
            &jetzt(),
        )
        .await?,
    ))
}

#[derive(Debug, Deserialize)]
pub struct NeueMeldung {
    pub absender: String,
    pub empfaenger: Option<String>,
    /// Empfängerfunktion aus dem Katalog (LLH-1214): nur Leitung und Sachgebiete, S7 nur mit
    /// Org-Schalter ([`empfaenger_funktion_pruefen`]). Leer = keine.
    pub empfaenger_funktion: Option<String>,
    pub meldeweg: String,
    pub inhalt: String,
    pub meldungsart: Option<String>,
    pub prioritaet: Option<String>,
    /// Richtung intern/extern (LFH-87); Default 'intern'.
    pub richtung: Option<String>,
    /// Ereigniszeit (UTC, ISO-8601 oder SQLite-Format). Pflicht (Funk-Realität: ≠ Erfassung).
    pub ereigniszeit: String,
    /// Sofortmeldung & Eskalation (LFH-97): Bestätigungspflicht erzwingen. `None` → aus
    /// Sofort-Klassifikation abgeleitet (Sofortmeldung/Priorität sofort impliziert Pflicht).
    pub bestaetigung_pflicht: Option<bool>,
    /// Optionales Override der Default-Bestätigungsfrist (Minuten ab Eingang).
    pub bestaetigung_frist_min: Option<i64>,
    /// Stabiler, client-generierter Idempotenzschlüssel für Offline-Queue und
    /// Timeout-Replay. Fehlend/leer behält das Verhalten älterer Clients.
    pub client_id: Option<String>,
    /// Strukturierter Absender (LFH-610): Einheit dieses Einsatzes. Schließt `abschnitt_id` aus.
    pub einheit_id: Option<i64>,
    /// Strukturierter Absender (LFH-610): Einsatzabschnitt dieses Einsatzes.
    pub abschnitt_id: Option<i64>,
    /// Verortung einer Lagemeldung (LLH-1031): nur gemeinsam und nur bei Art `lagemeldung`
    /// (sonst 422); andere Arten werden mit Ort in die Lage übernommen (`…/lagerelevant`).
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    /// Ortstext der Verortung (LLH-2307): Adresse oder Freitext aus dem Ortsfeld, wie `lat`/`lon`
    /// nur bei Art `lagemeldung`. Leer gilt als fehlend.
    pub lage_ort: Option<String>,
}

/// Löst den strukturierten Absender auf (LFH-610). Beide gesetzt ist ein
/// Zusammenhangsfehler (422): jede id ist für sich eine gültige Zahl, erst die Kombination
/// verbietet die Anlage.
///
/// Eine id, die (nicht mehr) zu diesem Einsatz gehört, wird dagegen zu „ungebunden"
/// herabgestuft, nicht abgelehnt. Der Bezug ist eine Zusatzangabe, der Absender steht als
/// Freitext ohnehin in der Meldung — und der typische Fall ist kein Fehler des Erfassers:
/// eine offline erfasste Meldung, deren Einheit bis zum Sync aufgelöst wurde, oder ein über
/// „Werte behalten" gemerkter Bezug. Eine 422 schöbe dort eine beweissichernde Meldung samt
/// ETB-Eintrag in die abgelehnten Aktionen. Dasselbe tut `ON DELETE SET NULL` für die
/// Bestandsmeldungen. Eine fremde id verrät dabei nichts: gespeichert wird NULL.
async fn absender_bezug_aufloesen(
    state: &AppState,
    einsatz_id: i64,
    einheit_id: Option<i64>,
    abschnitt_id: Option<i64>,
) -> Result<(Option<i64>, Option<i64>), AppError> {
    if einheit_id.is_some() && abschnitt_id.is_some() {
        return Err(AppError::UnprocessableEntity(
            "Eine Meldung kommt entweder von einer Einheit oder von einem Abschnitt".into(),
        ));
    }
    let einheit_id = match einheit_id {
        Some(id) => {
            sqlx::query_scalar("SELECT id FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?")
                .bind(id)
                .bind(einsatz_id)
                .fetch_optional(&state.pool)
                .await?
        }
        None => None,
    };
    let abschnitt_id = match abschnitt_id {
        Some(id) => {
            sqlx::query_scalar("SELECT id FROM einsatzabschnitt WHERE id = ? AND einsatz_id = ?")
                .bind(id)
                .bind(einsatz_id)
                .fetch_optional(&state.pool)
                .await?
        }
        None => None,
    };
    Ok((einheit_id, abschnitt_id))
}

/// Prüft die Empfängerfunktion einer Meldung (Statuscode-Konvention, `src/AGENTS.md`): ein Code
/// außerhalb des Katalogs ist ein unbekannter Enum-Wert (400). Führungshilfspersonal und
/// Fachberater brauchen eine Bezeichnung, die die Meldung nicht trägt, und S7 gilt nur mit
/// Org-Schalter: beides ist ein Fehler des Zusammenhangs (422). Leer = keine Funktion.
pub(crate) async fn empfaenger_funktion_pruefen(
    state: &AppState,
    org_id: i64,
    code: Option<&str>,
) -> Result<Option<Fuehrungsfunktion>, AppError> {
    let Some(code) = code.map(str::trim).filter(|c| !c.is_empty()) else {
        return Ok(None);
    };
    let funktion = parse_enum(
        Fuehrungsfunktion::parse,
        code,
        "Unbekannte Empfängerfunktion",
    )?;
    if funktion.bezeichnung_pflicht() {
        return Err(AppError::UnprocessableEntity(format!(
            "{} kann nicht Empfänger einer Meldung sein",
            funktion.standard_label()
        )));
    }
    let s7_aktiv = {
        let mut conn = state.pool.acquire().await?;
        crate::fuehrung::repo::labelkarte(&mut conn, org_id)
            .await?
            .s7_aktiv
    };
    Ok(crate::fuehrung::pruefe_funktion(Some(code), None, s7_aktiv)?.funktion)
}

/// Der getrimmte Idempotenzschlüssel einer neuen Meldung; leer ist keiner, länger als 64 Zeichen
/// ist 400.
pub(crate) fn client_id_aus(req: &NeueMeldung) -> Result<Option<&str>, AppError> {
    let client_id = req
        .client_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if client_id.is_some_and(|cid| cid.len() > 64) {
        return Err(AppError::Validation(
            "client_id zu lang (max. 64 Zeichen)".into(),
        ));
    }
    Ok(client_id)
}

/// Eine bereits committete Offline-Aktion (LFH-769): die Meldung mit dieser `client_id` im
/// Einsatz, mit nachgestelltem Live-Bündel und Auto-Frist-Erinnerung. Der Lookup bleibt durch die
/// Einsatz-ID mandantenfest; eine fremde Meldung gibt die Wiederholung einem Gerät nicht heraus
/// (LFH-892, 409).
pub(crate) async fn bestehende_meldung(
    state: &AppState,
    ctx: &EinsatzKontext,
    client_id: &str,
) -> Result<Option<MeldungAnzeige>, AppError> {
    let aktuell = jetzt();
    let Some(mut meldung) =
        repo::laden_nach_client_id(&state.pool, ctx.einsatz.id, client_id, &aktuell).await?
    else {
        return Ok(None);
    };
    if ctx.geraet.is_some() && meldung.erfasst_von_id != ctx.benutzer.id {
        return Err(AppError::Conflict("client_id bereits vergeben".into()));
    }
    crate::meldung::live_publikation_sicherstellen(state, &meldung).await?;
    crate::meldung::auto_frist_erinnerung_sicherstellen(
        state,
        &meldung,
        AutoFristHerkunft::Meldung,
    )
    .await?;
    ohne_namen_fuer_geraet(ctx.geraet.as_ref(), &mut meldung);
    Ok(Some(meldung))
}

/// Die geprüften Werte einer neuen Meldung ([`pruefe_neue_meldung`]), getrimmt und normalisiert.
#[derive(Debug)]
pub(crate) struct GepruefteMeldung {
    absender: String,
    empfaenger: Option<String>,
    empfaenger_funktion: Option<Fuehrungsfunktion>,
    meldeweg: String,
    inhalt: String,
    meldungsart: String,
    prioritaet: String,
    richtung: String,
    ereigniszeit: String,
    eingang: String,
    bestaetigung_pflicht: bool,
    bestaetigung_frist_at: Option<String>,
    einheit_id: Option<i64>,
    abschnitt_id: Option<i64>,
    geo: Option<(f64, f64)>,
    lage_ort: Option<String>,
}

impl GepruefteMeldung {
    pub(crate) fn daten(&self) -> repo::MeldungDaten<'_> {
        repo::MeldungDaten {
            absender: &self.absender,
            empfaenger: self.empfaenger.as_deref(),
            empfaenger_funktion: self.empfaenger_funktion,
            meldeweg: &self.meldeweg,
            inhalt: &self.inhalt,
            meldungsart: &self.meldungsart,
            prioritaet: &self.prioritaet,
            richtung: &self.richtung,
            ereigniszeit: &self.ereigniszeit,
            eingang_at: &self.eingang,
            bestaetigung_pflicht: self.bestaetigung_pflicht,
            bestaetigung_frist_at: self.bestaetigung_frist_at.as_deref(),
            einheit_id: self.einheit_id,
            abschnitt_id: self.abschnitt_id,
            geo: self.geo,
            lage_ort: self.lage_ort.as_deref(),
        }
    }
}

/// Alle Prüfungen einer neuen Meldung vor dem Schreiben: Pflichtfelder und Grenzen, Vokabular,
/// Art für die Rolle, Verortung, Empfängerfunktion, Absenderbezug, Ereigniszeit und
/// Bestätigungsfrist. Gemeinsam für das Erfassen und die Übernahme eines Vorschlags (LLH-2112),
/// damit beide denselben Weg gehen. Der Aufrufer hat Gate und Aktiv-Prüfung schon hinter sich;
/// gelesen werden nur Einsatz, Rolle und Gerät des Kontexts.
pub(crate) async fn pruefe_neue_meldung(
    state: &AppState,
    ctx: &EinsatzKontext,
    req: &NeueMeldung,
) -> Result<GepruefteMeldung, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Mindestfelder: Absender, Inhalt, Meldeweg.
    // Absender, Empfänger und Inhalt landen unverändert im ETB: dessen Grenzen (LFH-937, D2).
    let absender = pflicht_max(&req.absender, "Absender", crate::etb::PARTEI_MAX)?;
    let inhalt = pflicht_max(&req.inhalt, "Inhalt", crate::etb::INHALT_MAX)?;
    if let Some(e) = trimme(&req.empfaenger) {
        hoechstens(e, "Empfänger", crate::etb::PARTEI_MAX)?;
    }
    parse_enum(
        crate::meldung::MeldeWeg::parse,
        req.meldeweg.trim(),
        "Ungültiger Meldeweg",
    )?;
    let meldungsart = req
        .meldungsart
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(ART_SONSTIGE);
    if !crate::meldung::meldungsart_gueltig(meldungsart) {
        return Err(AppError::Validation("Ungültige Meldungsart".into()));
    }
    crate::meldung::fordere_meldungsart_beim_erfassen(
        ctx.erfasst_nur(Meldungen::KEY),
        meldungsart,
    )?;
    let prioritaet = req
        .prioritaet
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(PRIO_NORMAL);
    if !crate::meldung::prioritaet_gueltig(prioritaet) {
        return Err(AppError::Validation("Ungültige Priorität".into()));
    }
    let richtung = req
        .richtung
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(RICHTUNG_INTERN);
    if !crate::meldung::richtung_gueltig(richtung) {
        return Err(AppError::Validation("Ungültige Richtung".into()));
    }
    crate::routes::support::pruefe_koordinate(req.lat, req.lon, "lat", "lon")?;
    let geo = req.lat.zip(req.lon);
    // Ein Einheitengerät (LLH-1579, Konzept LLH-1571 F9) hängt seinen Standort auf Knopfdruck an
    // jede Meldung: der Ort wird Teil der Meldung, nicht der Lage (erst eine Übernahme verortet
    // sie dort, `als_lagerelevant` behält ihn).
    let ort_an_jeder_meldung = ctx
        .geraet
        .as_ref()
        .is_some_and(|g| g.ansicht == crate::geraet::Funktionsansicht::Einheit);
    if geo.is_some() && meldungsart != ART_LAGEMELDUNG && !ort_an_jeder_meldung {
        return Err(AppError::UnprocessableEntity(
            "Verortet wird beim Erfassen nur eine Lagemeldung".into(),
        ));
    }
    let lage_ort = trimme(&req.lage_ort);
    if let Some(o) = lage_ort {
        hoechstens(o, "Ort", crate::meldung::LAGE_ORT_MAX)?;
        if meldungsart != ART_LAGEMELDUNG {
            return Err(AppError::UnprocessableEntity(
                "Verortet wird beim Erfassen nur eine Lagemeldung".into(),
            ));
        }
    }
    // Der Request-Wert hat dieselben Grenzen wie die Default-Fristen der Einstellungen
    // (LFH-1060: ein riesiger Wert ließ die Fristrechnung panicken → 500 statt 400).
    if let Some(v) = req.bestaetigung_frist_min {
        if !crate::einsatz::einstellungen::ist_gueltige_frist_min(v) {
            return Err(AppError::Validation(
                "Bestätigungsfrist muss zwischen 1 und 10080 Minuten liegen".into(),
            ));
        }
    }
    let empfaenger_funktion = empfaenger_funktion_pruefen(
        state,
        ctx.einsatz.org_id,
        req.empfaenger_funktion.as_deref(),
    )
    .await?;
    // Ein Abschnittsgerät (LFH-1043) meldet als sein Abschnitt, ein Einheitengerät (LLH-1579) als
    // seine Einheit; ein fremder Absender ist 403.
    let (einheit_id, abschnitt_id) =
        match crate::geraet::abschnitt::bereich(&state.pool, ctx.geraet.as_ref()).await? {
            Some(b) => b.meldungs_absender(req.einheit_id, req.abschnitt_id)?,
            None => {
                absender_bezug_aufloesen(state, einsatz_id, req.einheit_id, req.abschnitt_id)
                    .await?
            }
        };
    // Ereigniszeit normalisieren (ISO-8601/SQLite → SQLite-Format), wie ETB.
    let ereigniszeit = crate::etb::normalisiere_zeit(req.ereigniszeit.trim())?;
    let eingang = jetzt();

    // Sofortmeldung & Eskalation (LFH-97): Sofort impliziert Bestätigungspflicht; explizites
    // Flag überstimmt. Frist = Eingang + (Override||Default) Minuten, nur bei Pflicht.
    let ist_sofort = meldungsart == ART_SOFORTMELDUNG || prioritaet == PRIO_SOFORT;
    let pflicht = req.bestaetigung_pflicht.unwrap_or(ist_sofort);
    // Bestätigungsfrist-Default (Task 8/LFH-133): Fallback-Kette:
    // Request-Override ?? effektive_meldung_frist_min(Einsatz ?? Org) ?? Konstante.
    let einst = crate::einsatz::einstellungen::laden_oder_default(&state.pool, einsatz_id).await?;
    let org_einst =
        crate::org::einstellungen::laden_oder_default(&state.pool, ctx.einsatz.org_id).await?;
    let frist_min = meldung_bestaetigung_frist_min_ableiten(
        &einst,
        &org_einst,
        req.bestaetigung_frist_min,
        BESTAETIGUNG_FRIST_DEFAULT_MIN,
    );
    if pflicht && frist_min <= 0 {
        return Err(AppError::Validation(
            "Bestätigungsfrist muss positiv sein".into(),
        ));
    }
    let frist_at: Option<String> = if pflicht {
        // `eingang` ist im DB-Format; bei (theoretisch unmöglichem) Parse-Fehler defensiv keine
        // Frist statt 500 (vgl. patch-xor: 422/None statt Panik).
        crate::zeit::plus_minuten(&eingang, frist_min)
    } else {
        None
    };

    Ok(GepruefteMeldung {
        absender,
        empfaenger: trimme(&req.empfaenger).map(str::to_owned),
        empfaenger_funktion,
        meldeweg: req.meldeweg.trim().to_owned(),
        inhalt,
        meldungsart: meldungsart.to_owned(),
        prioritaet: prioritaet.to_owned(),
        richtung: richtung.to_owned(),
        ereigniszeit,
        eingang,
        bestaetigung_pflicht: pflicht,
        bestaetigung_frist_at: frist_at,
        einheit_id,
        abschnitt_id,
        geo,
        lage_ort: lage_ort.map(str::to_owned),
    })
}

/// POST /api/incidents/{id}/reports — Meldung erfassen (Erfassungsrecht + aktiv; die Mitarbeit
/// meldet keine Lagemeldung, LLH-1817).
pub async fn anlegen(
    State(state): State<AppState>,
    ctx: EinsatzErfassungsfreigabe<Meldungen>,
    headers: HeaderMap,
    JsonBody(req): JsonBody<NeueMeldung>,
) -> Result<(StatusCode, Json<MeldungAnzeige>), AppError> {
    crate::routes::support::fordere_offline_queue_benutzer(&headers, &ctx.benutzer)?;

    // Bereits committete Offline-Aktion nach Auth-/Schreib-/Modul-/Lese-Gates (LFH-769), aber
    // vor dem Aktiv-Gate erkennen.
    let client_id = client_id_aus(&req)?;
    if let Some(cid) = client_id {
        if let Some(meldung) = bestehende_meldung(&state, &ctx, cid).await? {
            return Ok((StatusCode::CREATED, Json(meldung)));
        }
    }
    ctx.fordere_aktiv()?;
    let geprueft = pruefe_neue_meldung(&state, &ctx, &req).await?;

    let (m, _war_neu) = repo::anlegen_idempotent(
        &state.pool,
        ctx.einsatz.id,
        ctx.benutzer.id,
        client_id,
        geprueft.daten(),
    )
    .await?;

    // Erst das persistente At-least-once-Live-Buendel, dann den reparierbaren Reminder.
    // Schlaegt die nachgelagerte Reminder-Anlage fehl, hat der Sofortalarm den Client bereits
    // erreicht; der idempotente Queue-Replay stellt nur den Reminder nach, ohne Doppelalarm.
    crate::meldung::live_publikation_sicherstellen(&state, &m).await?;
    crate::meldung::auto_frist_erinnerung_sicherstellen(&state, &m, AutoFristHerkunft::Meldung)
        .await?;
    Ok((StatusCode::CREATED, Json(m)))
}

/// Cross-Einsatz-Schutz für Meldungs-Aktionen: die Meldung muss zu DIESEM Einsatz
/// gehören (fremde → 404). Gibt `org_id` für die `kommunikation_status`-Schreibpfade
/// zurück. Die Gates schreibrecht/modul/aktiv erzwingt jetzt der
/// `EinsatzSchreibzugriff<Meldungen>`-Typ in der Handler-Signatur.
async fn gehoert_pruefen(
    state: &AppState,
    ctx: &EinsatzKontext,
    meldung_id: i64,
) -> Result<i64, AppError> {
    if !repo::gehoert_zu_einsatz(&state.pool, meldung_id, ctx.einsatz.id).await? {
        return Err(AppError::NotFound);
    }
    Ok(ctx.einsatz.org_id)
}

#[derive(Debug, Deserialize)]
pub struct StatusReq {
    pub status: String,
}

/// POST /api/incidents/{id}/reports/{mid}/status — NUR den Triage-Status setzen.
/// Die Bearbeiter-Zuweisung läuft über `zuweisen` (getrennte Achse).
pub async fn status(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Meldungen>,
    PfadParam((einsatz_id, meldung_id)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<StatusReq>,
) -> Result<Json<MeldungAnzeige>, AppError> {
    gehoert_pruefen(&state, &ctx, meldung_id).await?;
    let status = req.status.trim();
    if !crate::meldung::status_gueltig(status) {
        return Err(AppError::Validation("Ungültiger Status".into()));
    }
    let jetzt = jetzt();
    repo::setze_status(&state.pool, meldung_id, status, &jetzt).await?;
    let m = repo::laden(&state.pool, meldung_id, &jetzt).await?;
    crate::meldung::sse(&state, einsatz_id);
    crate::meldung::benachrichtigung::status_geaendert(&state.pool, &state.live, &m).await;
    Ok(Json(m))
}

/// POST /api/incidents/{id}/reports/{mid}/confirm — Sofortmeldung aktiv bestätigen
/// (LFH-97). Setzt die Quittungs-Achse (Zeitstempel + Person) und schließt die Nachfass-
/// Erinnerung; der Triage-Status bleibt unberührt. Doppel-Bestätigung → 422.
pub async fn bestaetigen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Meldungen>,
    PfadParam((einsatz_id, meldung_id)): PfadParam<(i64, i64)>,
) -> Result<Json<MeldungAnzeige>, AppError> {
    let org_id = gehoert_pruefen(&state, &ctx, meldung_id).await?;
    let now = jetzt();
    // Atomar einmalig (kein read-then-write/TOCTOU): nur die Erst-Bestätigung gewinnt.
    if !repo::bestaetige(
        &state.pool,
        org_id,
        einsatz_id,
        meldung_id,
        ctx.benutzer.id,
        &now,
    )
    .await?
    {
        return Err(AppError::UnprocessableEntity(
            "Meldung ist bereits bestätigt".into(),
        ));
    }
    let m = repo::laden(&state.pool, meldung_id, &now).await?;
    crate::meldung::sse(&state, einsatz_id);
    // Bestätigen sichtet (LLH-1052): damit ist auch ein Eingang erledigt (LLH-1062).
    crate::meldung::benachrichtigung::status_geaendert(&state.pool, &state.live, &m).await;
    Ok(Json(m))
}

#[derive(Debug, Deserialize)]
pub struct ZuweisenReq {
    /// `Some(id)` weist zu, `null`/None gibt frei.
    pub bearbeiter_id: Option<i64>,
}

/// POST /api/incidents/{id}/reports/{mid}/assign — Bearbeiter zuweisen/freigeben (LFH-94).
pub async fn zuweisen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Meldungen>,
    PfadParam((einsatz_id, meldung_id)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<ZuweisenReq>,
) -> Result<Json<MeldungAnzeige>, AppError> {
    gehoert_pruefen(&state, &ctx, meldung_id).await?;
    // Bearbeiter (falls gesetzt) muss Einsatz-Mitglied sein (Cross-Einsatz-Schutz).
    if let Some(bid) = req.bearbeiter_id {
        if einsatz_repo::mitgliedschaft_von(&state.pool, einsatz_id, bid)
            .await?
            .is_none()
        {
            return Err(AppError::Validation(
                "Bearbeiter ist kein Einsatz-Mitglied".into(),
            ));
        }
    }
    repo::weise_bearbeiter(&state.pool, meldung_id, req.bearbeiter_id).await?;
    let m = repo::laden(&state.pool, meldung_id, &jetzt()).await?;
    crate::meldung::sse(&state, einsatz_id);
    Ok(Json(m))
}

#[derive(Debug, Deserialize)]
pub struct LagerelevantReq {
    pub text: Option<String>,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    /// Ortstext der Verortung (LLH-2307); wie die Koordinate nur, solange keiner besteht.
    pub ort: Option<String>,
}

/// POST /api/incidents/{id}/reports/{mid}/situation-relevant — in die Lage übernehmen (LFH-95). Für
/// eine Lagemeldung, die schon ab Anlage in der Lage steht (LLH-1031), ändert sie nur Lage-Text
/// und eine noch fehlende Verortung.
pub async fn lagerelevant(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Meldungen>,
    PfadParam((einsatz_id, meldung_id)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<LagerelevantReq>,
) -> Result<Json<MeldungAnzeige>, AppError> {
    gehoert_pruefen(&state, &ctx, meldung_id).await?;
    // Default-Text = Meldungsinhalt, falls kein eigener Lage-Text gegeben.
    let aktuell = repo::laden(&state.pool, meldung_id, &jetzt()).await?;
    let text = req
        .text
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| aktuell.inhalt.clone());
    let geo = match (req.lat, req.lon) {
        (Some(a), Some(o)) => Some((a, o)),
        (None, None) => None,
        _ => return Err(AppError::Validation("lat und lon nur gemeinsam".into())),
    };
    let ort = trimme(&req.ort);
    if let Some(o) = ort {
        hoechstens(o, "Ort", crate::meldung::LAGE_ORT_MAX)?;
    }
    let uebergabe = repo::als_lagerelevant(
        &state.pool,
        einsatz_id,
        meldung_id,
        ctx.benutzer.id,
        &text,
        geo,
        ort,
    )
    .await?;
    let m = repo::laden(&state.pool, meldung_id, &jetzt()).await?;
    // Die erste Übergabe steht im ETB (LLH-1104 D8): ihren Eintrag in den Live-Feed.
    if let Some(etb_id) = uebergabe.etb_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    crate::meldung::sse(&state, einsatz_id);
    // Die erste Übernahme einer anderen Art meldet S2 und der Einsatzleitung (LLH-1062).
    crate::meldung::benachrichtigung::uebernommen(
        &state.pool,
        &state.live,
        &aktuell,
        ctx.benutzer.id,
    )
    .await;
    Ok(Json(m))
}

/// POST /api/incidents/{id}/reports/{mid}/task — aus einer eingegangenen Meldung direkt
/// einen Auftrag/Befehl erteilen (Meldung→Auftrag, LFH-113). Erzeugt einen formalen Auftrag
/// (inkl. ETB-Anordnung, Pattern B) und setzt den Rückbezug `meldung.auftrag_id` first-write-wins.
/// Auftragsfelder durchlaufen dieselbe Validierung wie POST /auftraege (geteilt, kein zweiter Pfad).
/// Schreibrecht + aktiv über `EinsatzSchreibzugriff<Meldungen>`, dazu die Freigabe von
/// `auftraege`; Cross-Einsatz-Schutz über `gehoert_pruefen` (wie die anderen Mutationen).
pub async fn auftrag_erteilen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Meldungen>,
    PfadParam((einsatz_id, meldung_id)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<crate::auftrag::NeuerAuftrag>,
) -> Result<(StatusCode, Json<MeldungAnzeige>), AppError> {
    // Der Weg schreibt in die Aufträge, also gilt deren Modulfreigabe wie beim Heraufstufen aus
    // dem Chat (Spec `modul-freigabe`, LFH-1051). 403 vor 404.
    ctx.fordere_zielmodul_schreiben::<Auftraege>(&state.pool)
        .await?;
    gehoert_pruefen(&state, &ctx, meldung_id).await?;

    // Gleiche Validierung wie POST /auftraege (geteilt) → kein zweiter, ungeprüfter Pfad.
    let now = jetzt();
    let validiert =
        crate::auftrag::validate_neuer_auftrag(&state.pool, einsatz_id, &req, &now, None).await?;
    let auftrag_id = repo::erteile_auftrag_tx(
        &state.pool,
        einsatz_id,
        meldung_id,
        ctx.benutzer.id,
        validiert.daten(),
    )
    .await?;
    crate::auftrag::benachrichtigung::erteilt(
        &state.pool,
        &state.live,
        einsatz_id,
        auftrag_id,
        ctx.benutzer.id,
    )
    .await;

    // ETB-Anordnung entstand im selben Commit → ETB-Live-Event + Auftrag-Board + meldung-Tag (SSE-Parität).
    if let Ok(detail) = crate::auftrag::repo::laden(&state.pool, auftrag_id, &now).await {
        if let Some(etb_id) = detail.auftrag.etb_anordnung_id {
            state.live.publiziere(einsatz_id, etb_id);
        }
    }
    state
        .live
        .publiziere_einsatz(einsatz_id, LiveEvent::Auftrag);
    // Helfer-App Stufe 2 (ADR-0111): an die Helfer-Apps der Empfänger.
    crate::helfer::pager::deliver(&state.pool, &state.live, einsatz_id, auftrag_id).await;
    crate::meldung::sse(&state, einsatz_id);

    let m = repo::laden(&state.pool, meldung_id, &now).await?;
    Ok((StatusCode::CREATED, Json(m)))
}

/// Body von `PUT …/reports/{mid}/task` (LLH-2411): der bestehende Auftrag, mit dem die Meldung
/// verknüpft wird. Neuer Typ, also englisches Wire-Feld (ADR-0097).
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct AuftragVerknuepfung {
    pub task_id: i64,
}

/// PUT /api/incidents/{id}/reports/{mid}/task — Meldung nachträglich mit einem bestehenden
/// Auftrag verknüpfen (LLH-2411). Rechte wie [`auftrag_erteilen`]. Überschreibt nie eine geltende
/// Verknüpfung (409), ein aufgehobener Auftrag wird nicht verknüpft (422). Kein ETB-Eintrag: ein
/// Verweis ist kein Fachvorgang.
pub async fn auftrag_verknuepfen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Meldungen>,
    PfadParam((einsatz_id, meldung_id)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<AuftragVerknuepfung>,
) -> Result<Json<MeldungAnzeige>, AppError> {
    // Leseweg: Verweis an der Meldung, kein Fachvorgang im Auftrag.
    ctx.fordere_zielmodul::<Auftraege>(&state.pool).await?;
    gehoert_pruefen(&state, &ctx, meldung_id).await?;
    repo::verknuepfe_auftrag_tx(&state.pool, einsatz_id, meldung_id, req.task_id).await?;
    verknuepfung_verteilen(&state, einsatz_id);
    Ok(Json(repo::laden(&state.pool, meldung_id, &jetzt()).await?))
}

/// DELETE /api/incidents/{id}/reports/{mid}/task — nachträgliche Verknüpfung lösen
/// (LLH-2411); der Auftrag bleibt. Ein aus der Meldung erteilter Auftrag bleibt verbunden (422).
pub async fn auftrag_loesen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Meldungen>,
    PfadParam((einsatz_id, meldung_id)): PfadParam<(i64, i64)>,
) -> Result<Json<MeldungAnzeige>, AppError> {
    // Leseweg: Verweis an der Meldung, kein Fachvorgang im Auftrag.
    ctx.fordere_zielmodul::<Auftraege>(&state.pool).await?;
    gehoert_pruefen(&state, &ctx, meldung_id).await?;
    repo::loese_auftrag_tx(&state.pool, meldung_id).await?;
    verknuepfung_verteilen(&state, einsatz_id);
    Ok(Json(repo::laden(&state.pool, meldung_id, &jetzt()).await?))
}

/// Die Auftragsseite zeigt die Herkunft (`meldung_id`), die Meldung ihren Auftrag: beide laden neu.
fn verknuepfung_verteilen(state: &AppState, einsatz_id: i64) {
    state
        .live
        .publiziere_einsatz(einsatz_id, LiveEvent::Auftrag);
    crate::meldung::sse(state, einsatz_id);
}

/// GET /api/incidents/{id}/reports/check-ins — letzte Rückmeldung je Einheit und je
/// direkt gebundenem Abschnitt samt Fälligkeit (LFH-610). Lesezugriff Meldungen: die
/// Antwort trägt den Wortlaut der Meldung, sie ist also genauso vertraulich wie die Liste.
pub async fn rueckmeldungen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Meldungen>,
) -> Result<Json<crate::meldung::RueckmeldungenAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Dieselbe Frist und Fälligkeit wie der Hinweis „Rückmeldung überfällig“ (LLH-1425).
    let frist_min =
        crate::meldung::rueckmeldung::frist_min(&state.pool, einsatz_id, ctx.einsatz.org_id)
            .await?;
    let mit_faelligkeit = |mut liste: Vec<crate::meldung::LetzteRueckmeldung>| {
        for r in &mut liste {
            r.faellig_at = crate::meldung::rueckmeldung::faellig_at(&r.ereigniszeit, frist_min);
        }
        liste
    };
    let mut conn = state.pool.acquire().await?;
    let lage = crate::meldung::rueckmeldung::Periodenlage::load(&mut conn, einsatz_id).await?;
    // Ruhende Einheiten tragen `ruht`, neu eingetroffene die Frist ab dem Eintreffen (LLH-2512).
    let mut einheiten = repo::letzte_je_einheit(&mut *conn, einsatz_id).await?;
    for r in &mut einheiten {
        let anker = lage.anker(r).map(|a| a.zeit().to_string());
        r.ruht = anker.is_none();
        r.faellig_at = crate::meldung::rueckmeldung::faellig_at(
            anker.as_deref().unwrap_or(&r.ereigniszeit),
            frist_min,
        );
    }
    // Ohne jede Rückmeldung läuft die Frist ab dem Eintreffen (LLH-2277).
    let seit_eintreffen =
        crate::meldung::rueckmeldung::seit_eintreffen(&mut conn, einsatz_id, &lage)
            .await?
            .into_iter()
            .map(
                |(einheit_id, eintreffen_at)| crate::meldung::RueckmeldungSeitEintreffen {
                    einheit_id,
                    faellig_at: crate::meldung::rueckmeldung::faellig_at(&eintreffen_at, frist_min),
                    eintreffen_at,
                },
            )
            .collect();
    Ok(Json(crate::meldung::RueckmeldungenAnzeige {
        frist_min,
        einheiten,
        abschnitte: mit_faelligkeit(repo::letzte_je_abschnitt(&mut *conn, einsatz_id).await?),
        seit_eintreffen,
    }))
}

/// GET /api/incidents/{id}/situation/reports — die Lagemeldungen: alle lagerelevanten Meldungen
/// (LFH-95, LLH-1031, Spec `meldungseingang`).
pub async fn lage_liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lagemeldungen>,
) -> Result<Json<Vec<crate::meldung::LageMeldungAnzeige>>, AppError> {
    Ok(Json(
        repo::liste_lage_meldungen(&state.pool, ctx.einsatz.id).await?,
    ))
}

/// POST /api/incidents/{id}/reports/{mid}/situation-seen — eine Lagemeldung als gesehen
/// kennzeichnen (LLH-1206, Spec `lagemeldung-kenntnisnahme`). `{mid}` ist die Kennung der Meldung
/// (LLH-1031: der frühere Pfad mit der Kennung des Lageobjekts entfällt, ein altes Bundle träfe
/// sonst eine fremde Meldung). Für alle gleich; die erste Kenntnisnahme gewinnt, eine zweite
/// antwortet 200 mit dem unveränderten Stand. Fremd oder nicht in der Lage → 404.
pub async fn lage_gesehen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lagemeldungen>,
    PfadParam((einsatz_id, meldung_id)): PfadParam<(i64, i64)>,
) -> Result<Json<crate::meldung::LageMeldungAnzeige>, AppError> {
    let l = repo::mark_lage_gesehen(
        &state.pool,
        einsatz_id,
        meldung_id,
        ctx.benutzer.id,
        &jetzt(),
    )
    .await?
    .ok_or(AppError::NotFound)?;
    crate::meldung::sse(&state, einsatz_id);
    crate::meldung::benachrichtigung::lage_gesehen(
        &state.pool,
        &state.live,
        einsatz_id,
        &[meldung_id],
    )
    .await;
    Ok(Json(l))
}

/// Höchstzahl der Kennungen in einem Sammelweg der Kenntnisnahme (Eingabegrenze, LFH-937).
pub const LAGE_GESEHEN_MAX: usize = 500;

#[derive(Debug, Deserialize)]
pub struct LageGesehenReq {
    /// Die angezeigten neuen Lagemeldungen (Kennungen der Meldungen, höchstens 500). Eine, die
    /// währenddessen in die Lage kommt, steht nicht darin und bleibt neu.
    pub meldung_ids: Vec<i64>,
}

/// Antwort von `POST …/situation/seen`: wie viele dabei gesehen wurden.
#[derive(Debug, Serialize, ToSchema)]
pub struct LageGesehenAnzeige {
    pub gesehen: u64,
}

/// POST /api/incidents/{id}/situation/seen — die angezeigten neuen Lagemeldungen als gesehen
/// kennzeichnen (LLH-1206, LLH-1031). Kennungen, die keine lagerelevante Meldung des Einsatzes
/// sind, bleiben unberührt.
pub async fn lage_angezeigte_gesehen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lagemeldungen>,
    JsonBody(req): JsonBody<LageGesehenReq>,
) -> Result<Json<LageGesehenAnzeige>, AppError> {
    if req.meldung_ids.len() > LAGE_GESEHEN_MAX {
        return Err(AppError::Validation(format!(
            "Höchstens {LAGE_GESEHEN_MAX} Lagemeldungen auf einmal"
        )));
    }
    let einsatz_id = ctx.einsatz.id;
    let gesehen = repo::mark_lage_angezeigte_gesehen(
        &state.pool,
        einsatz_id,
        &req.meldung_ids,
        ctx.benutzer.id,
        &jetzt(),
    )
    .await?;
    if gesehen > 0 {
        crate::meldung::sse(&state, einsatz_id);
        crate::meldung::benachrichtigung::lage_gesehen(
            &state.pool,
            &state.live,
            einsatz_id,
            &req.meldung_ids,
        )
        .await;
    }
    Ok(Json(LageGesehenAnzeige { gesehen }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::einsatz::einstellungen::EinsatzEinstellungen;
    use crate::meldung::BESTAETIGUNG_FRIST_DEFAULT_MIN;
    use crate::org::einstellungen::OrgEinstellungen;

    fn e() -> EinsatzEinstellungen {
        EinsatzEinstellungen::leer(1)
    }

    fn o() -> OrgEinstellungen {
        OrgEinstellungen::leer(1)
    }

    /// Kein Request-Override, Einsatz-Frist NULL, Org-Frist=30 → 30 (Org-Default greift).
    #[test]
    fn frist_aus_org_wenn_einsatz_null() {
        let o = OrgEinstellungen {
            meldung_bestaetigung_frist_min: Some(30),
            ..o()
        };
        assert_eq!(
            meldung_bestaetigung_frist_min_ableiten(&e(), &o, None, BESTAETIGUNG_FRIST_DEFAULT_MIN),
            30
        );
    }

    /// Kein Override, beide NULL → Konstante.
    #[test]
    fn frist_aus_konstante_wenn_org_null() {
        assert_eq!(
            meldung_bestaetigung_frist_min_ableiten(
                &e(),
                &o(),
                None,
                BESTAETIGUNG_FRIST_DEFAULT_MIN
            ),
            BESTAETIGUNG_FRIST_DEFAULT_MIN
        );
    }

    /// Request-Override schlägt Org-Frist.
    #[test]
    fn request_override_schlaegt_org_und_konstante() {
        let o = OrgEinstellungen {
            meldung_bestaetigung_frist_min: Some(30),
            ..o()
        };
        assert_eq!(
            meldung_bestaetigung_frist_min_ableiten(
                &e(),
                &o,
                Some(5),
                BESTAETIGUNG_FRIST_DEFAULT_MIN
            ),
            5
        );
    }

    /// Einsatz-Override schlägt Org-Frist.
    #[test]
    fn einsatz_schlaegt_org() {
        let e = EinsatzEinstellungen {
            meldung_bestaetigung_frist_min: Some(10),
            ..e()
        };
        let o = OrgEinstellungen {
            meldung_bestaetigung_frist_min: Some(30),
            ..o()
        };
        assert_eq!(
            meldung_bestaetigung_frist_min_ableiten(&e, &o, None, BESTAETIGUNG_FRIST_DEFAULT_MIN),
            10
        );
    }
}
