use crate::app::AppState;
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibfreigabe, EinsatzSchreibzugriff};
use crate::einsatz::modul::Schaeden;
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::gefahr::Gefahrentyp;
use crate::live::LiveEvent;
use crate::person::repo as person_repo; // Org-Isolation der Geschädigt-FK (404 bei fremder Person)
use crate::routes::support;
use crate::routes::support::{
    deserialize_optional_field, hoechstens, optional_max, parse_enum, parse_enum_opt, pflicht,
    pflicht_max, pflicht_max_tri, pruefe_koordinate, trimme,
};
use crate::schaden::{
    darf_uebergehen, registrier_anzeige, repo as schaden_repo, AbschlussGrund, Ausmass,
    SchadenAnzeige, SchadenAuswahl, SchadenKennzahlen, SchadenMarker, SchadenStatus, SchadenTyp,
    Schadensgrad,
};
use crate::zeitdarstellung::Zeitstil;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;

// ---------- ETB-/SSE-Helfer ----------

/// Verteilt `LiveEvent::Schaden` mit `{einsatz_id, schaden_id}`.
pub(super) fn sse_schaden(state: &AppState, einsatz_id: i64, schaden_id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Schaden, "schaden_id", schaden_id);
}

/// Anhang abgelegt oder entfernt (LFH-931): `schaden` mit Kennzeichen `anhang`, damit andere
/// Sitzungen nur die Anhangliste dieses Schadens nachladen, nicht Liste und Marker. Davor `etb`
/// wie bei [`sse_lebenszyklus`].
pub(crate) fn sse_anhang(state: &AppState, einsatz_id: i64, schaden_id: i64, etb_id: i64) {
    state.live.publiziere(einsatz_id, etb_id);
    state.live.publiziere_objekt_mit(
        einsatz_id,
        LiveEvent::Schaden,
        "schaden_id",
        schaden_id,
        &["anhang"],
    );
}

/// Nach dem Commit eines Schreibwegs mit System-ETB-Eintrag: erst `etb` (ID-only), dann
/// `schaden`. Ohne `etb` sehen andere Sitzungen das Tagebuch erst nach dem Neuladen (LFH-760).
fn sse_lebenszyklus(state: &AppState, einsatz_id: i64, schaden_id: i64, etb_id: i64) {
    state.live.publiziere(einsatz_id, etb_id);
    sse_schaden(state, einsatz_id, schaden_id);
}

// ---------- GET /schaeden (Liste) ----------

#[derive(Debug, Deserialize)]
pub struct ListeParams {
    pub status: Option<String>,
    /// Kommagetrennt, einer muss zutreffen (LFH-1075).
    pub typ: Option<String>,
    /// Kommagetrennt, einer muss zutreffen (LFH-1075).
    pub ausmass: Option<String>,
    /// Gefahrenarten, kommagetrennt, eine muss zutreffen (LLH-1115).
    pub gefahrenart: Option<String>,
    /// `ja`, `nein` oder beides kommagetrennt (LFH-1075).
    pub verortet: Option<String>,
    pub geschaedigt_person_id: Option<i64>,
    #[serde(default)]
    pub inkl_storniert: bool,
    /// Suchbegriff (LFH-1075, D2).
    pub q: Option<String>,
    /// `<spalte>_<ab|auf>`, nur mit `limit` (LFH-1075, D3).
    pub sortierung: Option<String>,
    pub vor_wert: Option<String>,
    pub vor_nr: Option<i64>,
    /// Seitengröße; ohne `limit` vollständig wie bisher (LFH-1075, D1).
    pub limit: Option<i64>,
}

/// Höchstlänge des Suchbegriffs der Schadenliste.
const SUCHE_MAX: usize = 200;

/// Liest eine kommagetrennte Wertemenge; ein unbekannter Wert ist für sich unbrauchbar → 400
/// (LFH-305, `src/AGENTS.md` Statuscode-Konvention).
fn werte<T>(
    roh: Option<&str>,
    parse: impl Fn(&str) -> Option<T>,
    meldung: &str,
) -> Result<Vec<T>, AppError> {
    roh.into_iter()
        .flat_map(|r| r.split(','))
        .map(str::trim)
        .filter(|w| !w.is_empty())
        .map(|w| parse_enum(&parse, w, meldung))
        .collect()
}

/// Filter aus den Anfrage-Parametern; Liste und Kennzahlen teilen ihn.
#[allow(clippy::too_many_arguments)]
fn filter_aus(
    status: Option<&str>,
    typ: Option<&str>,
    ausmass: Option<&str>,
    gefahrenart: Option<&str>,
    verortet: Option<&str>,
    geschaedigt_person_id: Option<i64>,
    inkl_storniert: bool,
    q: Option<&str>,
) -> Result<schaden_repo::SchadenFilter, AppError> {
    // Unbekannter Enum-Wert im Query-Filter: das Feld ist für sich unbrauchbar → 400
    // (LFH-305). Ohne diese Prechecks gäbe es hier kein 422, sondern ein 200 mit leerer
    // Liste — der Filterwert landet nur in einer WHERE-Klausel, es gibt keinen DB-CHECK
    // dahinter.
    let status = parse_enum_opt(SchadenStatus::parse, status, "Unbekannter Status im Filter")?;
    let typen = werte(typ, SchadenTyp::parse, "Unbekannter Typ im Filter")?;
    let ausmasse = werte(ausmass, Ausmass::parse, "Unbekanntes Ausmaß im Filter")?;
    let gefahrenarten = werte(
        gefahrenart,
        Gefahrentyp::parse,
        "Unbekannte Gefahr im Filter",
    )?;
    let verortet_werte = werte(
        verortet,
        |w| match w {
            "ja" => Some(true),
            "nein" => Some(false),
            _ => None,
        },
        "Unbekannte Verortung im Filter",
    )?;
    let verortet = match (
        verortet_werte.contains(&true),
        verortet_werte.contains(&false),
    ) {
        (true, false) => Some(true),
        (false, true) => Some(false),
        _ => None,
    };
    let suche = q.map(str::trim).filter(|q| !q.is_empty());
    if let Some(q) = suche {
        hoechstens(q, "q", SUCHE_MAX)?;
    }
    Ok(schaden_repo::SchadenFilter {
        status,
        typen,
        ausmasse,
        gefahrenarten,
        verortet,
        geschaedigt_person_id,
        inkl_storniert,
        suche: suche.map(str::to_string),
    })
}

/// Seite aus den Anfrage-Parametern (LFH-1075, D1/D3). Ohne `limit` keine Seite; Sortierung
/// oder Cursor ohne `limit` und ein halber Cursor sind ein Zusammenhang → 422, ein
/// unbrauchbarer Einzelwert → 400.
fn seite_aus(p: &ListeParams) -> Result<Option<schaden_repo::SchadenSeite>, AppError> {
    use crate::kommunikation::SEITE_MAX;
    use schaden_repo::{CursorWert, SchadenCursor, SchadenSeite, SortSpalte};
    let sortierung = p
        .sortierung
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let vor_wert = p.vor_wert.as_deref();
    let Some(limit) = p.limit else {
        if sortierung.is_some() || vor_wert.is_some() || p.vor_nr.is_some() {
            return Err(AppError::UnprocessableEntity(
                "Sortierung und Cursor nur mit limit".into(),
            ));
        }
        return Ok(None);
    };
    let (spalte, absteigend) = match sortierung {
        None => (SortSpalte::Nr, true),
        Some(s) => {
            let (name, richtung) = s
                .rsplit_once('_')
                .ok_or_else(|| AppError::Validation("Unbekannte Sortierung".into()))?;
            let spalte = match name {
                "nr" => SortSpalte::Nr,
                "typ" => SortSpalte::Typ,
                "ausmass" => SortSpalte::Ausmass,
                "ort" => SortSpalte::Ort,
                "erfasst" => SortSpalte::Erfasst,
                "verortet" => SortSpalte::Verortet,
                _ => return Err(AppError::Validation("Unbekannte Sortierung".into())),
            };
            let absteigend = match richtung {
                "ab" => true,
                "auf" => false,
                _ => return Err(AppError::Validation("Unbekannte Sortierung".into())),
            };
            (spalte, absteigend)
        }
    };
    let vor = match (vor_wert, p.vor_nr) {
        (None, None) => None,
        (None, Some(nr)) if spalte == SortSpalte::Nr => Some(SchadenCursor { wert: None, nr }),
        (Some(w), Some(nr)) if spalte != SortSpalte::Nr => {
            let wert = if spalte.zahl() {
                CursorWert::Zahl(
                    w.trim()
                        .parse()
                        .map_err(|_| AppError::Validation("vor_wert ist keine Zahl".into()))?,
                )
            } else {
                CursorWert::Text(w.to_string())
            };
            Some(SchadenCursor {
                wert: Some(wert),
                nr,
            })
        }
        _ => {
            return Err(AppError::UnprocessableEntity(
                "vor_wert und vor_nr passen nicht zur Sortierung".into(),
            ))
        }
    };
    Ok(Some(SchadenSeite {
        spalte,
        absteigend,
        vor,
        limit: limit.clamp(1, SEITE_MAX),
    }))
}

pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Schaeden>,
    Query(params): Query<ListeParams>,
) -> Result<Json<Vec<SchadenAnzeige>>, AppError> {
    let filter = filter_aus(
        params.status.as_deref(),
        params.typ.as_deref(),
        params.ausmass.as_deref(),
        params.gefahrenart.as_deref(),
        params.verortet.as_deref(),
        params.geschaedigt_person_id,
        params.inkl_storniert,
        params.q.as_deref(),
    )?;
    let seite = seite_aus(&params)?;
    Ok(Json(
        schaden_repo::liste(&state.pool, ctx.einsatz.id, &filter, seite.as_ref()).await?,
    ))
}

// ---------- GET /schaeden/kennzahlen ----------

#[derive(Debug, Deserialize)]
pub struct KennzahlenParams {
    pub typ: Option<String>,
    pub ausmass: Option<String>,
    pub gefahrenart: Option<String>,
    pub verortet: Option<String>,
    pub q: Option<String>,
}

/// Zahl der Schäden gesamt und je Status zu denselben Filtern wie die Liste (LFH-1075, D4).
/// Gleiches Gate wie die Liste.
pub async fn kennzahlen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Schaeden>,
    Query(params): Query<KennzahlenParams>,
) -> Result<Json<SchadenKennzahlen>, AppError> {
    let filter = filter_aus(
        None,
        params.typ.as_deref(),
        params.ausmass.as_deref(),
        params.gefahrenart.as_deref(),
        params.verortet.as_deref(),
        None,
        false,
        params.q.as_deref(),
    )?;
    Ok(Json(
        schaden_repo::kennzahlen(&state.pool, ctx.einsatz.id, &filter).await?,
    ))
}

// ---------- GET /schaeden/auswahl ----------

/// Schadenauswahl für Auswahlfelder und Sprungpalette (LFH-1075, D5). Gleiches Gate wie die
/// Liste.
pub async fn auswahl(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Schaeden>,
) -> Result<Json<Vec<SchadenAuswahl>>, AppError> {
    Ok(Json(
        schaden_repo::auswahl(&state.pool, ctx.einsatz.id).await?,
    ))
}

// ---------- GET /schaeden/marker ----------

/// Schadenmarker für Lagekarte und Lage-Dashboard (LFH-931): Kennung, Nummer, Typ, Ausmaß,
/// Status und Lage, ohne Stornierte. Gleiches Gate wie die Liste.
pub async fn marker(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Schaeden>,
) -> Result<Json<Vec<SchadenMarker>>, AppError> {
    Ok(Json(
        schaden_repo::marker(&state.pool, ctx.einsatz.id).await?,
    ))
}

// ---------- GET /schaeden/export (CSV) ----------

/// Einfaches CSV-Feld-Quoting (RFC 4180 + Formel-Injektions-Schutz), wie in
/// `routes::einsatz_tier::csv_feld`.
fn csv_feld(s: &str) -> String {
    let s = if s.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{s}")
    } else {
        s.to_string()
    };
    format!("\"{}\"", s.replace('"', "\"\""))
}

/// CSV der Schäden wie `GET …/damages/export`, in der übergebenen Reihenfolge; geteilt mit
/// dem ZIP der Einsatzakte (`openspec/changes/archive/2026-11-18-hsdhm2ki-einsatzakte/design.md` D6).
/// `erfasst_at` steht in Zone und Schreibweise von `stil` (LLH-2435), nicht im Drahtformat.
pub fn schaeden_csv(schaeden: &[SchadenAnzeige], stil: &Zeitstil) -> String {
    let mut csv = String::from(
        "registrier_nr;status;typ;ausmass;gefahr;schadensgrad;ort;lat;lon;beschreibung;erfasst_at\n",
    );
    for s in schaeden {
        let status = match s.status {
            SchadenStatus::Offen => "offen",
            SchadenStatus::Uebergeben => "übergeben",
            SchadenStatus::Abgeschlossen => "abgeschlossen",
        };
        csv.push_str(&format!(
            "{};{};{};{};{};{};{};{};{};{};{}\n",
            registrier_anzeige(s.registrier_nr),
            csv_feld(status),
            csv_feld(s.typ.etb_label()),
            csv_feld(s.ausmass.etb_label()),
            csv_feld(s.gefahrenart.map(|g| g.label()).unwrap_or("")),
            csv_feld(s.schadensgrad.map(|g| g.etb_label()).unwrap_or("")),
            csv_feld(&s.ort),
            s.lat.map(|v| v.to_string()).unwrap_or_default(),
            s.lon.map(|v| v.to_string()).unwrap_or_default(),
            csv_feld(&s.beschreibung),
            csv_feld(&stil.zeitpunkt_text(&s.erfasst_at)),
        ));
    }
    csv
}

/// GET /api/incidents/{id}/damages/export?time_notation — CSV aller nicht stornierten Schäden,
/// älteste Nummer zuerst (LLH-1115). Aufzählungen in Worten wie die Oberfläche; Gefahr und
/// Schadensgrad leer, wenn nicht angegeben. Ohne Geschädigte: die Liste ist eine Lageübersicht,
/// kein Register betroffener Personen. Gleiches Gate wie die Liste, nicht auditiert. Zeiten in der
/// gewählten Schreibweise, ohne Wahl der des Einsatzes (LLH-2435).
pub async fn export(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Schaeden>,
    Query(q): Query<crate::routes::support::SchreibweiseQuery>,
) -> Result<Response, AppError> {
    let stil = crate::zeitdarstellung::zeitstil_laden(&state.pool, ctx.einsatz.id)
        .await?
        .mit_schreibweise(q.darstellung()?);
    let mut schaeden = schaden_repo::liste(
        &state.pool,
        ctx.einsatz.id,
        &schaden_repo::SchadenFilter::default(),
        None,
    )
    .await?;
    schaeden.reverse();
    let csv = schaeden_csv(&schaeden, &stil);
    Ok((
        [(axum::http::header::CONTENT_TYPE, "text/csv; charset=utf-8")],
        csv,
    )
        .into_response())
}

// ---------- POST /schaeden (Anlegen) ----------

#[derive(Debug, Deserialize)]
pub struct AnlegenBody {
    pub status: Option<String>,
    pub typ: Option<String>,
    pub ausmass: Option<String>,
    /// Optional; fehlt, `null` oder leer = keine Angabe (LLH-1115).
    pub gefahrenart: Option<String>,
    pub schadensgrad: Option<String>,
    pub ort: Option<String>,
    pub beschreibung: Option<String>,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    pub geschaedigt_person_id: Option<i64>,
    pub geschaedigt_kontakt: Option<String>,
    pub geschaedigt_personal_id: Option<i64>,
    pub geschaedigt_organisation_id: Option<i64>,
    /// Idempotenzschlüssel der Offline-Warteschlange (LLH-2495): dieselbe `client_id` liefert den
    /// schon angelegten Schaden.
    pub client_id: Option<String>,
    /// Erfassungszeitpunkt eines vorgemerkten Schadens (Serveruhr des Clients); fehlt = jetzt.
    pub zeitpunkt_at: Option<String>,
}

/// POST /api/incidents/{id}/damages — Schaden anlegen, auch vorgemerkt nachgereicht (LLH-2495,
/// Muster Eintreffen LLH-1075). `EinsatzSchreibfreigabe`, weil ein Replay auch nach dem Abschluss
/// des Einsatzes antworten muss; `fordere_aktiv` folgt erst nach dem Replay.
pub async fn anlegen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibfreigabe<Schaeden>,
    headers: HeaderMap,
    JsonBody(body): JsonBody<AnlegenBody>,
) -> Result<(StatusCode, Json<SchadenAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let client_id = support::parse_client_id(body.client_id.as_deref())?;
    let zeitpunkt = support::meldezeitpunkt(body.zeitpunkt_at.as_deref(), chrono::Utc::now())?;
    if let Some(s) = &body.status {
        if s != "offen" {
            return Err(AppError::UnprocessableEntity(
                "Schaden kann nur als 'offen' angelegt werden".into(),
            ));
        }
    }
    // Pflichtfeld-Prechecks (LFH-305): jeder Fall bewertet das Feld ISOLIERT → 400.
    // Bewusst je zwei Zweige statt einer verschmolzenen Meldung — „Feld fehlt" und „Feld ist
    // da, aber unbrauchbar" sind für den Client zwei verschiedene Korrekturen. Die Felder
    // bleiben `Option<String>`: ein Wechsel auf `String` würde „fehlt" in den Extractor
    // verschieben und damit die Meldung für bestehende API-Konsumenten ändern.
    let Some(typ_roh) = body.typ.as_deref() else {
        return Err(AppError::Validation("Typ ist Pflicht".into()));
    };
    let Some(typ) = SchadenTyp::parse(typ_roh) else {
        return Err(AppError::Validation("Unbekannter Typ".into()));
    };
    let Some(ausmass_roh) = body.ausmass.as_deref() else {
        return Err(AppError::Validation("Ausmaß ist Pflicht".into()));
    };
    let Some(ausmass) = Ausmass::parse(ausmass_roh) else {
        return Err(AppError::Validation("Unbekanntes Ausmaß".into()));
    };
    // Optionale Katalogwerte: unbekannt ist für sich unbrauchbar → 400 (LLH-1115).
    let gefahrenart = optionaler_wert(
        body.gefahrenart.as_deref(),
        Gefahrentyp::parse,
        "Unbekannte Gefahr",
    )?;
    let schadensgrad = optionaler_wert(
        body.schadensgrad.as_deref(),
        Schadensgrad::parse,
        "Unbekannter Schadensgrad",
    )?;
    // Gleiches Muster wie im PATCH derselben Datei: fehlend ≠ vorhanden-aber-leer.
    let Some(ort_roh) = body.ort.clone() else {
        return Err(AppError::Validation("Ort ist Pflicht".into()));
    };
    // Grenzen vor dem Zusammenhang (400 vor 422; LFH-937, design.md D6).
    let ort = pflicht_max(&ort_roh, "Ort", crate::schaden::ORT_MAX)?;
    let kontakt = optional_max(
        body.geschaedigt_kontakt.clone(),
        "Geschädigt-Kontakt",
        crate::schaden::ORT_MAX,
    )?;
    let beschreibung = optional_max(
        body.beschreibung.clone(),
        "Beschreibung",
        crate::schaden::BESCHREIBUNG_MAX,
    )?;
    pruefe_koordinate(body.lat, body.lon, "lat", "lon")?;
    support::fordere_offline_queue_benutzer(&headers, &ctx.benutzer)?;
    // Replay vor dem Aktiv-Gate und vor jeder Zustandsprüfung (Muster Eintreffen, LLH-1075 D8).
    if let Some(cid) = client_id.as_deref() {
        if let Some(schaden) = schaden_repo::mit_client_id(&state.pool, einsatz_id, cid).await? {
            return Ok((StatusCode::CREATED, Json(schaden)));
        }
    }
    ctx.fordere_aktiv()?;

    // Eigene Organisation: id wird IMMER serverseitig aus ctx.einsatz.org_id abgeleitet,
    // der vom Client gesendete Wert wird ignoriert (nie vertrauen).
    let org_gesetzt = body.geschaedigt_organisation_id.is_some();
    let geschaedigt_org_id = if org_gesetzt {
        Some(ctx.einsatz.org_id)
    } else {
        None
    };

    // 4‑Wege-Exklusivität: höchstens eine Geschädigt-Quelle.
    let anzahl_quellen = body.geschaedigt_person_id.is_some() as u8
        + body.geschaedigt_personal_id.is_some() as u8
        + org_gesetzt as u8
        + kontakt.is_some() as u8;
    if anzahl_quellen > 1 {
        return Err(AppError::UnprocessableEntity(
            "Höchstens eine Geschädigt-Quelle erlaubt".into(),
        ));
    }

    // Org-Isolation der FKs (404 bei fremder/unbekannter Person bzw. Einsatzkraft).
    if let Some(pid) = body.geschaedigt_person_id {
        person_repo::laden(&state.pool, einsatz_id, pid).await?;
    }
    if let Some(ep_id) = body.geschaedigt_personal_id {
        if !schaden_repo::personal_im_einsatz(&state.pool, einsatz_id, ep_id).await? {
            return Err(AppError::NotFound);
        }
        // Eine entlassene oder stornierte Kraft wird nicht neu als geschädigt eingetragen (409,
        // LLH-1079); ein bestehender Eintrag bleibt Historie.
        crate::personal::disposition_repo::require_nicht_beendet(&state.pool, einsatz_id, ep_id)
            .await?;
    }

    // F06/LFH-244 Tier-A: Domänen-Write + System-ETB-Eintrag atomar in EINER Tx
    // (BEGIN IMMEDIATE + Retry). Der In-Tx-Reload liefert die frische Anzeige für ETB-Text
    // (Reg.-Nr.) UND Response. SSE erst nach dem Commit.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let angelegt = crate::write_retry!(&state.pool, |conn| {
        let (id, _reg) = schaden_repo::anlegen_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            schaden_repo::NeueDaten {
                typ: typ.as_str(),
                ausmass: ausmass.as_str(),
                gefahrenart: gefahrenart.map(|g| g.as_str()),
                schadensgrad: schadensgrad.map(|g| g.as_str()),
                ort: &ort,
                beschreibung: beschreibung.as_deref(),
                lat: body.lat,
                lon: body.lon,
                geschaedigt_person_id: body.geschaedigt_person_id,
                geschaedigt_kontakt: kontakt.as_deref(),
                geschaedigt_personal_id: body.geschaedigt_personal_id,
                geschaedigt_organisation_id: geschaedigt_org_id,
                client_id: client_id.as_deref(),
                erfasst_at: Some(&zeitpunkt),
            },
        )
        .await?;
        let schaden = schaden_repo::laden_tx(conn, einsatz_id, id).await?;
        // Ohne Ort: er ist Scrub der Schadenszeile und bliebe sonst über die Schwärzung hinaus
        // im ETB stehen (LFH-752, Spec `aufbewahrung`).
        let text = crate::schaden::etb_text_angelegt(
            schaden.registrier_nr,
            typ,
            ausmass,
            gefahrenart,
            schadensgrad,
        );
        // Ereigniszeit = Erfassung: ein nachgereichter Schaden steht im ETB, wann er erfasst wurde.
        let etb_id = crate::etb::system_audit_zu_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &text,
            &zeitpunkt,
        )
        .await?;
        Ok((schaden, etb_id))
    });
    let (schaden, etb_id) = match angelegt {
        Ok(a) => a,
        Err(fehler) => {
            // Rennen zweier Tabs: der Unique-Index rollt die Anlage zurück; danach den Gewinner
            // lesen (Muster `eintreffen`).
            if let Some(cid) = client_id.as_deref() {
                if let Some(s) = schaden_repo::mit_client_id(&state.pool, einsatz_id, cid).await? {
                    return Ok((StatusCode::CREATED, Json(s)));
                }
            }
            return Err(fehler);
        }
    };
    sse_lebenszyklus(&state, einsatz_id, schaden.id, etb_id);
    Ok((StatusCode::CREATED, Json(schaden)))
}

/// Ein optionaler Katalogwert: fehlt, `null` oder leer = keine Angabe; unbekannt → 400.
fn optionaler_wert<T>(
    roh: Option<&str>,
    parse: impl Fn(&str) -> Option<T>,
    meldung: &str,
) -> Result<Option<T>, AppError> {
    match roh.map(str::trim).filter(|w| !w.is_empty()) {
        None => Ok(None),
        Some(w) => parse_enum(&parse, w, meldung).map(Some),
    }
}

// ---------- GET /schaeden/{sid} (Detail) ----------

pub async fn detail(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Schaeden>,
    PfadParam((_eid, schaden_id)): PfadParam<(i64, i64)>,
) -> Result<Json<SchadenAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    Ok(Json(
        schaden_repo::laden(&state.pool, einsatz_id, schaden_id).await?,
    ))
}

// ---------- PATCH /schaeden/{sid} (Stammfelder) ----------

#[derive(Debug, Deserialize)]
pub struct PatchBody {
    pub typ: Option<String>,
    pub ausmass: Option<String>,
    /// Dreiwertig (LLH-1115): fehlt = unverändert, `null` = leeren, Wert = setzen.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub gefahrenart: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub schadensgrad: Option<Option<String>>,
    pub ort: Option<String>,
    pub beschreibung: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub geschaedigt_person_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub geschaedigt_kontakt: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub geschaedigt_personal_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub geschaedigt_organisation_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub uebergeben_an: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub abschluss_grund: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lon: Option<Option<f64>>,
    /// Optimistisches Lock (LFH-300/F10): der beim Laden gelesene `geaendert_at`-Stand.
    /// Stimmt er nicht mehr → 409 statt stillem Overwrite. Fehlt er (Overwrite aus dem
    /// Konfliktdialog, Lagekarten-Drag, Geschädigt-Zuordnung aus der Personen-Detailseite),
    /// wird bewusst blind geschrieben.
    pub basis_geaendert_at: Option<String>,
    /// Altwert des Orts (LLH-2745, Feld-CAS): der Kartenweg vergleicht nur die Koordinate.
    #[serde(default)]
    pub erwartet: Option<super::OrtErwartet>,
}

pub async fn aktualisieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Schaeden>,
    PfadParam((_eid, schaden_id)): PfadParam<(i64, i64)>,
    JsonBody(mut body): JsonBody<PatchBody>,
) -> Result<Json<SchadenAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let erwartet = body.erwartet.take().unwrap_or_default();
    let ort_altwert = super::ort_altwerte(
        (erwartet.lat, erwartet.lon),
        (body.lat.is_some(), body.lon.is_some()),
        ("lat", "lon"),
    )?;
    let vorher = schaden_repo::laden(&state.pool, einsatz_id, schaden_id).await?; // 404
    if vorher.storniert_at.is_some() {
        return Err(AppError::Conflict(
            "Stornierter Schaden kann nicht geändert werden".into(),
        ));
    }

    // Enum-Prechecks: Feld isoliert unbrauchbar → 400 (LFH-305). Diese drei sind zugleich
    // der einzige Schutz vor einem stillen Durchfall auf die DB — schaden/repo.rs bindet
    // typ/ausmass/abschluss_grund per COALESCE bzw. CASE als ROHEN String, und die CHECKs
    // aus migrations/0033 würden über das LFH-245-Sicherheitsnetz wieder als 422
    // herauskommen. Wer einen dieser Zweige entfernt, bekommt also kein 500, sondern
    // lautlos den alten Statuscode zurück.
    parse_enum_opt(SchadenTyp::parse, body.typ.as_deref(), "Ungültiger Typ")?;
    parse_enum_opt(Ausmass::parse, body.ausmass.as_deref(), "Ungültiges Ausmaß")?;
    // Dreiwertig: `Some(None)` und leer leeren, ein unbekannter Wert ist 400 (LLH-1115).
    let gefahrenart_norm: Option<Option<Gefahrentyp>> = body
        .gefahrenart
        .as_ref()
        .map(|o| optionaler_wert(o.as_deref(), Gefahrentyp::parse, "Unbekannte Gefahr"))
        .transpose()?;
    let schadensgrad_norm: Option<Option<Schadensgrad>> = body
        .schadensgrad
        .as_ref()
        .map(|o| {
            optionaler_wert(
                o.as_deref(),
                Schadensgrad::parse,
                "Unbekannter Schadensgrad",
            )
        })
        .transpose()?;
    if let Some(Some(g)) = &body.abschluss_grund {
        parse_enum(AbschlussGrund::parse, g.trim(), "Ungültiger Abschlussgrund")?;
    }
    // Vorhanden, aber leer: scheitert am Feld selbst → 400. Der Guard trennt „Feld fehlt"
    // (dann bleibt der Ort unverändert) sauber von „Feld ist da, aber leer".
    let ort_norm = pflicht_max_tri(body.ort.as_deref(), "Ort", crate::schaden::ORT_MAX)?;

    // Normalisierte Bindungen (müssen den `aktualisiere`-Aufruf überleben → eigene `let`s).
    let beschreibung_norm = optional_max(
        body.beschreibung.clone(),
        "Beschreibung",
        crate::schaden::BESCHREIBUNG_MAX,
    )?;
    let kontakt_norm: Option<Option<String>> = body
        .geschaedigt_kontakt
        .map(|o| o.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    if let Some(Some(k)) = &kontakt_norm {
        hoechstens(k, "Geschädigt-Kontakt", crate::schaden::ORT_MAX)?;
    }

    // lat/lon als Paar: Effektivzustand nach dem Patch prüfen (422 statt 500), nach allen
    // Feldfehlern (`src/AGENTS.md`, Statuscode-Konvention).
    let eff_lat = body.lat.unwrap_or(vorher.lat);
    let eff_lon = body.lon.unwrap_or(vorher.lon);
    pruefe_koordinate(eff_lat, eff_lon, "lat", "lon")?;
    let uebergeben_an_norm: Option<Option<String>> = body
        .uebergeben_an
        .map(|o| o.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    let abschluss_grund_norm: Option<Option<String>> = body
        .abschluss_grund
        .map(|o| o.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));

    // Eigene Organisation: der vom Client gesendete id-Wert wird ignoriert. Die Tri-State
    // wird auf die ABGELEITETE Org-id gemappt: Some(Some(_)) → Some(Some(ctx.einsatz.org_id)),
    // Some(None) → Some(None) (löschen), None → None (unverändert).
    let org_delta: Option<Option<i64>> = body
        .geschaedigt_organisation_id
        .map(|opt| opt.map(|_| ctx.einsatz.org_id));

    // Effektivzustand NACH dem Patch für ALLE VIER Quellen (4‑Wege-CHECK) → 422 statt 500.
    let eff_person: Option<i64> = match body.geschaedigt_person_id {
        Some(opt) => opt,
        None => vorher.geschaedigt_person_id,
    };
    let eff_personal: Option<i64> = match body.geschaedigt_personal_id {
        Some(opt) => opt,
        None => vorher.geschaedigt_personal_id,
    };
    let eff_org: Option<i64> = match org_delta {
        Some(opt) => opt,
        None => vorher.geschaedigt_organisation_id,
    };
    let eff_kontakt: Option<String> = match &kontakt_norm {
        Some(opt) => opt.clone(),
        None => vorher.geschaedigt_kontakt.clone(),
    };
    let anzahl_quellen = eff_person.is_some() as u8
        + eff_personal.is_some() as u8
        + eff_org.is_some() as u8
        + eff_kontakt.is_some() as u8;
    if anzahl_quellen > 1 {
        return Err(AppError::UnprocessableEntity(
            "Höchstens eine Geschädigt-Quelle erlaubt".into(),
        ));
    }
    let eff_uebergeben_an: Option<String> = match &uebergeben_an_norm {
        Some(opt) => opt.clone(),
        None => vorher.uebergeben_an.clone(),
    };
    let eff_abschluss_grund: Option<String> = match &abschluss_grund_norm {
        Some(opt) => opt.clone(),
        None => vorher.abschluss_grund.map(|g| g.as_str().to_string()),
    };
    if vorher.status == SchadenStatus::Uebergeben && eff_uebergeben_an.is_none() {
        return Err(AppError::UnprocessableEntity(
            "Übergebener Schaden braucht einen Übergabe-Adressaten".into(),
        ));
    }
    if vorher.status == SchadenStatus::Abgeschlossen && eff_abschluss_grund.is_none() {
        return Err(AppError::UnprocessableEntity(
            "Abgeschlossener Schaden braucht einen Abschlussgrund".into(),
        ));
    }

    if let Some(Some(pid)) = body.geschaedigt_person_id {
        person_repo::laden(&state.pool, einsatz_id, pid).await?; // Org-Isolation → 404
    }
    if let Some(Some(ep_id)) = body.geschaedigt_personal_id {
        if !schaden_repo::personal_im_einsatz(&state.pool, einsatz_id, ep_id).await? {
            return Err(AppError::NotFound); // Org-Isolation der Einsatzkraft → 404
        }
        // Nur ein NEU eingetragener Geschädigter muss aktiv sein (409, LLH-1079): der bestehende
        // Bezug auf eine inzwischen entlassene Kraft ist Historie und hält das Bearbeiten nicht auf.
        let bisher: Option<i64> = sqlx::query_scalar(
            "SELECT geschaedigt_personal_id FROM einsatz_schaden WHERE id = ? AND einsatz_id = ?",
        )
        .bind(schaden_id)
        .bind(einsatz_id)
        .fetch_optional(&state.pool)
        .await?
        .flatten();
        if bisher != Some(ep_id) {
            crate::personal::disposition_repo::require_nicht_beendet(
                &state.pool,
                einsatz_id,
                ep_id,
            )
            .await?;
        }
    }

    let schaden = schaden_repo::aktualisiere(
        &state.pool,
        einsatz_id,
        schaden_id,
        ctx.benutzer.id,
        body.basis_geaendert_at.as_deref(),
        &ort_altwert,
        schaden_repo::PatchDaten {
            typ: body.typ.as_deref(),
            ausmass: body.ausmass.as_deref(),
            gefahrenart: gefahrenart_norm.map(|o| o.map(|g| g.as_str())),
            schadensgrad: schadensgrad_norm.map(|o| o.map(|g| g.as_str())),
            ort: ort_norm.as_deref(),
            beschreibung: beschreibung_norm.as_deref(),
            geschaedigt_person_id: body.geschaedigt_person_id,
            geschaedigt_kontakt: kontakt_norm.as_ref().map(|o| o.as_deref()),
            geschaedigt_personal_id: body.geschaedigt_personal_id,
            geschaedigt_organisation_id: org_delta,
            uebergeben_an: uebergeben_an_norm.as_ref().map(|o| o.as_deref()),
            abschluss_grund: abschluss_grund_norm.as_ref().map(|o| o.as_deref()),
            lat: body.lat,
            lon: body.lon,
        },
    )
    .await?;

    sse_schaden(&state, einsatz_id, schaden_id); // KEIN ETB bei Stammfeld-PATCH
    Ok(Json(schaden))
}

// ---------- POST /schaeden/{sid}/uebergeben ----------

#[derive(Debug, Deserialize)]
pub struct UebergebenBody {
    pub uebergeben_an: Option<String>,
}

pub async fn uebergeben(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Schaeden>,
    PfadParam((_eid, schaden_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<UebergebenBody>,
) -> Result<Json<SchadenAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // LFH-305: DEDIZIERTER Aktions-Endpunkt — wer hierher POSTet, will übergeben, der
    // Adressat ist also unbedingt Pflicht. Damit scheitert das Feld ISOLIERT → 400, in zwei
    // Zweigen (fehlt / vorhanden aber leer).
    // Abgrenzung zu `src/routes/einsatz_tier.rs`: dort ist `/status` der GENERISCHE
    // Status-Endpunkt, an dem das Begleitfeld (Abschlussgrund) nur bei EINEM Zielstatus
    // Pflicht ist — das bewertet den Zusammenhang und bleibt dort 422. Die beiden Stellen
    // sehen ähnlich aus, sind es aber nicht: wer sie „harmonisiert", bricht einen gepinnten
    // Test. Siehe auch `abschliessen` weiter unten.
    let Some(adressat_roh) = body.uebergeben_an.clone() else {
        return Err(AppError::Validation("Übergabe-Adressat ist Pflicht".into()));
    };
    let adressat = pflicht(&adressat_roh, "Übergabe-Adressat")?;
    let vorher = schaden_repo::laden(&state.pool, einsatz_id, schaden_id).await?; // 404
    if vorher.storniert_at.is_some() {
        return Err(AppError::Conflict(
            "Stornierter Schaden kann nicht übergeben werden".into(),
        ));
    }
    if !darf_uebergehen(vorher.status.as_str(), "uebergeben") {
        // Ungültiger Status-Übergang → 422, nicht 409 (Konvention in src/AGENTS.md; 409 ist für
        // Nebenläufigkeit/CAS und Storno reserviert — die vier Storno-Zweige hier bleiben 409).
        return Err(AppError::UnprocessableEntity(format!(
            "Schaden im Status '{}' kann nicht übergeben werden",
            vorher.status.as_str()
        )));
    }

    // Ohne Adressat: Scrub der Schadenszeile (LFH-752); er steht im Schaden selbst.
    let text = crate::schaden::etb_text_uebergeben(vorher.registrier_nr);
    // F06/LFH-244 Tier-A: Status-UPDATE + System-ETB-Eintrag atomar in EINER Tx. Der ETB-Text
    // ist aus `vorher` VOR der Tx berechenbar (kein In-Tx-Reload nötig). SSE +
    // Response-Reload erst nach dem Commit.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        schaden_repo::uebergebe_tx(conn, einsatz_id, schaden_id, &adressat, ctx.benutzer.id)
            .await?;
        crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text).await
    })?;
    sse_lebenszyklus(&state, einsatz_id, schaden_id, etb_id);
    Ok(Json(
        schaden_repo::laden(&state.pool, einsatz_id, schaden_id).await?,
    ))
}

// ---------- POST /schaeden/{sid}/abschliessen ----------

#[derive(Debug, Deserialize)]
pub struct AbschliessenBody {
    pub abschluss_grund: Option<String>,
    pub notiz: Option<String>,
}

pub async fn abschliessen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Schaeden>,
    PfadParam((_eid, schaden_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<AbschliessenBody>,
) -> Result<Json<SchadenAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // LFH-305: DEDIZIERTER Aktions-Endpunkt — wer hierher POSTet, will abschließen, der
    // Abschlussgrund ist also unbedingt Pflicht. Damit scheitert das Feld ISOLIERT → 400, in
    // drei Zweigen (fehlt / vorhanden aber leer / vorhanden aber unbekannt).
    // Abgrenzung zu `src/routes/einsatz_tier.rs`: dort ist `/status` der GENERISCHE
    // Status-Endpunkt, und der Grund ist nur bei Zielstatus "abgeschlossen" Pflicht — das
    // bewertet den Zusammenhang und bleibt dort 422. Die beiden Stellen sehen ähnlich aus,
    // sind es aber nicht: wer sie „harmonisiert", bricht einen gepinnten Test.
    //
    // Die Konvertierung nach `AbschlussGrund` bleibt bewusst VOR dem Repo-Aufruf
    // (`schliesse_ab_tx` nimmt `&str` aus dem Enum) — ein unbekannter Wert kann die DB damit
    // gar nicht erreichen.
    let Some(grund_roh) = body.abschluss_grund.clone() else {
        return Err(AppError::Validation("Abschlussgrund ist Pflicht".into()));
    };
    let grund_norm = pflicht(&grund_roh, "Abschlussgrund")?;
    let Some(grund) = AbschlussGrund::parse(&grund_norm) else {
        return Err(AppError::Validation("Unbekannter Abschlussgrund".into()));
    };
    let notiz = trimme(body.notiz.clone());
    let vorher = schaden_repo::laden(&state.pool, einsatz_id, schaden_id).await?; // 404
    if vorher.storniert_at.is_some() {
        return Err(AppError::Conflict(
            "Stornierter Schaden kann nicht abgeschlossen werden".into(),
        ));
    }
    if !darf_uebergehen(vorher.status.as_str(), "abgeschlossen") {
        // Ungültiger Status-Übergang → 422, siehe oben.
        return Err(AppError::UnprocessableEntity(format!(
            "Schaden im Status '{}' kann nicht abgeschlossen werden",
            vorher.status.as_str()
        )));
    }

    let text = format!(
        "Schaden {} abgeschlossen ({})",
        registrier_anzeige(vorher.registrier_nr),
        grund.etb_label()
    );
    // F06/LFH-244 Tier-A: Abschluss-UPDATE + System-ETB-Eintrag atomar in EINER Tx. Der ETB-Text
    // ist aus `vorher` + `grund` VOR der Tx berechenbar. SSE + Response-Reload erst nach Commit.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        schaden_repo::schliesse_ab_tx(
            conn,
            einsatz_id,
            schaden_id,
            grund.as_str(),
            notiz.as_deref(),
            ctx.benutzer.id,
        )
        .await?;
        crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text).await
    })?;
    sse_lebenszyklus(&state, einsatz_id, schaden_id, etb_id);
    Ok(Json(
        schaden_repo::laden(&state.pool, einsatz_id, schaden_id).await?,
    ))
}

// ---------- DELETE /schaeden/{sid} (Stornieren) ----------

pub async fn stornieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Schaeden>,
    PfadParam((_eid, schaden_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let vorher = schaden_repo::laden(&state.pool, einsatz_id, schaden_id).await?; // 404
                                                                                  // F06/LFH-244 Tier-A: Storno-UPDATE + System-ETB-Eintrag atomar in EINER Tx. Der ETB-Text
                                                                                  // ist aus `vorher` VOR der Tx berechenbar. SSE erst nach dem Commit.
    let text = format!(
        "Schaden {} storniert",
        registrier_anzeige(vorher.registrier_nr)
    );
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        schaden_repo::storniere_tx(conn, einsatz_id, schaden_id, ctx.benutzer.id).await?;
        crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text).await
    })?;
    sse_lebenszyklus(&state, einsatz_id, schaden_id, etb_id);
    Ok(StatusCode::NO_CONTENT)
}

// ---------- GET /schaeden/stream (SSE) ----------
