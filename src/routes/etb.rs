use crate::app::AppState;
use crate::einsatz::kontext::{
    EinsatzErfassungsfreigabe, EinsatzErfassungszugriff, EinsatzLesezugriff, EinsatzSchreibzugriff,
};
use crate::einsatz::modul::{Auftraege, Etb, Meldungen, ModulMarker};
use crate::error::AppError;
use crate::etb::lesemarke::{self, EtbLesemarkeAnzeige};
use crate::etb::zaehler::{
    EtbTimeline, EtbZaehlerAnzeige, TIMELINE_SPAN_MAX_SECONDS, TIMELINE_STEP_MINUTES,
};
use crate::etb::{
    fordere_etb_typ_beim_erfassen, normalisiere_zeit, repo, EtbEintragAnzeige, EtbTyp, MeldeWeg,
    SUCHE_MAX,
};
use crate::extract::pruefe_herkunft;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::live::LiveEvent;
use crate::routes::support::{
    anhang_antwort, hoechstens, optional_max, original_freigeben, parse_enum_opt, pflicht_max,
    Fassung, FassungParam,
};
use crate::zeit::jetzt;
use axum::extract::{Multipart, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use axum::Json;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct NeuerEintrag {
    pub typ: String,
    pub inhalt: String,
    /// Pflicht (LFH-894): fehlend oder leer ist 400. `Option` nur, damit das Fehlen die eigene
    /// Meldung bekommt.
    pub von: Option<String>,
    /// Pflicht wie `von`.
    pub an: Option<String>,
    pub meldeweg: Option<String>,
    pub veranlassung: Option<String>,
    /// ISO-8601/RFC3339 oder SQLite-Format; fehlt das Feld, setzt der Server „jetzt".
    pub ereigniszeit: Option<String>,
    pub erfasst_lokal_at: Option<String>,
    /// Pflicht bei `typ = "berichtigung"`, sonst muss es fehlen.
    pub berichtigt_eintrag_id: Option<i64>,
    /// Client-generierte Idempotenz-UUID der Offline-/Direkterfassung (F03/LFH-261).
    /// Ein erneutes Senden desselben Eintrags (Retry nach verlorener Antwort, Doppel-Flush
    /// aus zwei Tabs) dedupliziert idempotent gegen `UNIQUE(einsatz_id, client_id)`.
    pub client_id: Option<String>,
    /// Zuvor über `POST …/etb/attachments` hochgeladene, noch ungebundene Dateien (LFH-117).
    /// Fehlt das Feld (ältere Clients, Queue-Zeilen vor LFH-117), trägt der Eintrag keine.
    #[serde(default)]
    pub anhang_ids: Vec<i64>,
    /// Weg in den Meldungseingang (LLH-1037, Spec `meldungseingang`): `true` legt zum Eintrag in
    /// derselben Transaktion eine Meldung an, nur bei Typ `meldung`/`lage` (sonst 422) und nur
    /// mit Freigabe des Moduls Meldungen (sonst 403). Fehlt das Feld (ältere Clients,
    /// Warteschlangen-Zeilen vor LLH-1037) oder ist es `false`, wird nur protokolliert.
    #[serde(default)]
    pub in_meldungseingang: Option<bool>,
}

/// Höchstzahl verschiedener Anhänge je Eintrag (LFH-117, design.md D4; vom Auftraggeber am
/// 25.09.2026 als Annahme bestätigt). Darüber ist die Liste für sich unbrauchbar → 400.
pub const MAX_ANHAENGE_JE_EINTRAG: usize = 10;

/// Trimmt einen optionalen String und verwirft ihn, wenn er leer ist.
fn bereinige(feld: Option<String>) -> Option<String> {
    feld.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

/// POST /api/incidents/{id}/etb — neuen ETB-Eintrag erfassen.
/// Nur Erfassungsberechtigte (Einsatzleitung/Führungspersonal; die Mitarbeit nur Meldung, Lage
/// und eigene Berichtigungen, LLH-1817), nur bei aktivem Einsatz. Der Server vergibt `lfd_nr`
/// und `received_at` und broadcastet den fertigen Eintrag an alle SSE-Abonnenten.
pub async fn erfassen(
    State(state): State<AppState>,
    ctx: EinsatzErfassungsfreigabe<Etb>,
    headers: HeaderMap,
    JsonBody(req): JsonBody<NeuerEintrag>,
) -> Result<(StatusCode, Json<EtbEintragAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    crate::routes::support::fordere_offline_queue_benutzer(&headers, &ctx.benutzer)?;

    // Replay erst NACH Auth-/Schreib-/Modul-/Lese-Gates, aber VOR dem Aktiv-Gate erkennen:
    // ein bereits committeter Offline-Eintrag bleibt im abgeschlossenen Einsatz abrufbar,
    // solange der Einsatz für den Benutzer lesbar ist (LFH-769, `EinsatzSchreibfreigabe`).
    // Der Lookup ist durch `einsatz_id` gegen Cross-Einsatz-Treffer geschützt.
    let in_meldungseingang = req.in_meldungseingang.unwrap_or(false);
    let client_id = bereinige(req.client_id);
    if let Some(cid) = &client_id {
        if cid.chars().count() > 64 {
            return Err(AppError::Validation(
                "client_id zu lang (max. 64 Zeichen)".into(),
            ));
        }
        if let Some(anzeige) = repo::laden_nach_client_id(&state.pool, einsatz_id, cid).await? {
            // Nur DERSELBE Eintrag ist ein Replay (Review C1): zwei Tabs mit demselben Entwurf
            // senden sonst unter einer client_id verschiedenen Wortlaut, und der zweite bekäme
            // still den ersten als Erfolg zurück. Abweichung → 409, der Client behält den Text.
            // Dazu zählt die Kopplung an eine Meldung (LLH-1037, design.md D5).
            let gebunden: Vec<i64> = anzeige.anhaenge.iter().map(|a| a.id).collect();
            if !repo::ist_derselbe_eintrag(
                repo::EintragStand {
                    typ: anzeige.typ.as_str(),
                    inhalt: &anzeige.inhalt,
                    anhaenge: &gebunden,
                    mit_meldung: anzeige.meldung_id.is_some(),
                },
                repo::EintragStand {
                    typ: &req.typ,
                    inhalt: &req.inhalt,
                    anhaenge: &req.anhang_ids,
                    mit_meldung: in_meldungseingang,
                },
            ) {
                return Err(AppError::Conflict(repo::CLIENT_ID_KONFLIKT.into()));
            }
            // Ein Abbruch zwischen Commit und Publish wird hier nachgeholt, ohne Dublette
            // (Marker `live_published_at`, wie die Meldungsroute).
            if in_meldungseingang {
                meldung_publizieren(&state, &anzeige).await?;
            }
            return Ok((StatusCode::CREATED, Json(anzeige)));
        }
    }
    ctx.fordere_aktiv()?;

    // Anhänge (LFH-117): erst NACH der Replay-Erkennung — ein Replay prüft nicht, ob seine
    // Anhänge frei sind (sie sind ja gebunden), nur ob es dieselben sind. Doppelte IDs gelten
    // als eine (wie im Chat); ob sie existieren und frei sind, prüft das Repository in
    // derselben Transaktion wie den Insert.
    let mut anhang_ids = req.anhang_ids;
    anhang_ids.sort_unstable();
    anhang_ids.dedup();
    if anhang_ids.len() > MAX_ANHAENGE_JE_EINTRAG {
        return Err(AppError::Validation(format!(
            "Höchstens {MAX_ANHAENGE_JE_EINTRAG} Anhänge je Eintrag"
        )));
    }

    // Typ validieren; System ist nicht client-erfassbar.
    let typ = EtbTyp::parse(&req.typ)
        .ok_or_else(|| AppError::Validation("Ungültiger Eintragstyp".into()))?;
    if !typ.darf_client_erfassen() {
        return Err(AppError::Validation(
            "Eintragstyp 'system' kann nicht manuell erfasst werden".into(),
        ));
    }

    // Nur Erfassen im ETB (LLH-1817, design.md D3/D4; seit LLH-2282 `module:etb:record` ohne
    // `write`): Typ-Positivliste und Eigentum an den Anhängen, vor jedem Schreiben.
    let nur_erfassen = ctx.erfasst_nur(Etb::KEY);
    fordere_etb_typ_beim_erfassen(nur_erfassen, typ)?;
    if nur_erfassen {
        crate::etb::fordere_eigene_anhaenge(&state.pool, einsatz_id, &anhang_ids, ctx.benutzer.id)
            .await?;
    }
    // Der Weg in den Meldungseingang erfasst eine Meldung: dafür das Erfassungsrecht in den
    // Meldungen (LLH-2282), und eine Lage legt dort eine Lagemeldung an, die auf der Meldungsroute
    // nur mit Schreibrecht entsteht.
    if in_meldungseingang {
        ctx.fordere_modul_erfassen(Meldungen::KEY)?;
        if typ == EtbTyp::Lage && ctx.erfasst_nur(Meldungen::KEY) {
            return Err(AppError::Forbidden);
        }
    }

    // Grenzen nach dem Replay-Check (LFH-937, `src/AGENTS.md`, „Eingabegrenzen“).
    let inhalt = pflicht_max(&req.inhalt, "Inhalt", crate::etb::INHALT_MAX)?;
    // Von und An sind Pflicht (LFH-894, Spec `etb-absender-empfaenger`): fehlend oder leer ist
    // 400. Der DTO behält `Option`, damit ein fehlendes Feld diese Meldung bekommt und keinen
    // Deserialisierungsfehler.
    let von = pflicht_max(
        req.von.as_deref().unwrap_or(""),
        "Von",
        crate::etb::PARTEI_MAX,
    )?;
    let an = pflicht_max(
        req.an.as_deref().unwrap_or(""),
        "An",
        crate::etb::PARTEI_MAX,
    )?;

    // Meldeweg validieren (falls gesetzt).
    let meldeweg = bereinige(req.meldeweg);
    parse_enum_opt(MeldeWeg::parse, meldeweg.as_deref(), "Ungültiger Meldeweg")?;

    // Berichtigungs-Regeln (Spec §6: Korrekturen nur als verknüpfte Berichtigung).
    if typ.ist_berichtigung() {
        let ziel = req.berichtigt_eintrag_id.ok_or_else(|| {
            AppError::Validation("Berichtigung erfordert berichtigt_eintrag_id".into())
        })?;
        if nur_erfassen {
            crate::etb::fordere_eigenen_eintrag(&state.pool, einsatz_id, ziel, ctx.benutzer.id)
                .await?;
            crate::etb::fordere_eintrag_ausserhalb_der_lage(&state.pool, ziel).await?;
        }
        if !repo::gehoert_zu_einsatz(&state.pool, ziel, einsatz_id).await? {
            return Err(AppError::Validation(
                "Berichtigter Eintrag gehört nicht zu diesem Einsatz".into(),
            ));
        }
    } else if req.berichtigt_eintrag_id.is_some() {
        return Err(AppError::Validation(
            "berichtigt_eintrag_id ist nur bei typ='berichtigung' erlaubt".into(),
        ));
    }

    // Zeiten normalisieren (None = Server-Default in der DB).
    let ereigniszeit = match &req.ereigniszeit {
        Some(s) => Some(normalisiere_zeit(s)?),
        None => None,
    };
    let erfasst_lokal_at = match &req.erfasst_lokal_at {
        Some(s) => Some(normalisiere_zeit(s)?),
        None => None,
    };

    let veranlassung = optional_max(req.veranlassung, "Veranlassung", crate::etb::PARTEI_MAX)?;

    // Weg in den Meldungseingang (LLH-1037, design.md D1–D4): nach allen Feldprüfungen erst der
    // Zusammenhang (422), dann das Recht am Zielmodul (403). Nie still herunterstufen: ohne
    // Freigabe entsteht gar nichts, der Client behält den Text.
    let meldungsart = match (in_meldungseingang, typ) {
        (false, _) => None,
        (true, EtbTyp::Lage) => Some(crate::meldung::ART_LAGEMELDUNG),
        (true, EtbTyp::Meldung) => Some(crate::meldung::ART_SONSTIGE),
        (true, _) => {
            return Err(AppError::UnprocessableEntity(
                "In den Meldungseingang gehen nur Einträge vom Typ Meldung oder Lage".into(),
            ))
        }
    };
    if meldungsart.is_some() {
        ctx.fordere_zielmodul_erfassen::<Meldungen>(&state.pool)
            .await?;
    }
    // Eine Zeit für Eintrag und Meldung: ohne Angabe „jetzt“ nach der Serveruhr, sonst trüge nur
    // der Eintrag den Spaltenvorgabewert (design.md D4).
    let eingang = jetzt();
    let ereigniszeit = match (&meldungsart, ereigniszeit) {
        (Some(_), None) => Some(eingang.clone()),
        (_, zeit) => zeit,
    };
    let meldung = meldungsart.map(|art| crate::meldung::repo::MeldungDaten {
        absender: &von,
        empfaenger: Some(&an),
        empfaenger_funktion: None,
        meldeweg: meldeweg.as_deref().unwrap_or(MeldeWeg::Sonstige.as_str()),
        inhalt: &inhalt,
        meldungsart: art,
        prioritaet: crate::meldung::PRIO_NORMAL,
        richtung: crate::meldung::RICHTUNG_INTERN,
        ereigniszeit: ereigniszeit.as_deref().unwrap_or(&eingang),
        eingang_at: &eingang,
        bestaetigung_pflicht: false,
        bestaetigung_frist_at: None,
        einheit_id: None,
        abschnitt_id: None,
        geo: None,
        lage_ort: None,
    });

    let (anzeige, war_neu) = repo::anlegen_idempotent_mit_meldung(
        &state.pool,
        einsatz_id,
        ctx.benutzer.id,
        client_id.as_deref(),
        &anhang_ids,
        repo::EintragDaten {
            typ: typ.as_str(),
            inhalt: &inhalt,
            von: Some(&von),
            an: Some(&an),
            meldeweg: meldeweg.as_deref(),
            veranlassung: veranlassung.as_deref(),
            ereigniszeit: ereigniszeit.as_deref(),
            erfasst_lokal_at: erfasst_lokal_at.as_deref(),
            berichtigt_eintrag_id: req.berichtigt_eintrag_id,
        },
        meldung.as_ref(),
    )
    .await?;

    // Mit Meldung publiziert der Weg der Meldung den Eintrag mit (über `etb_meldung_id`), dazu
    // `meldung` und die Benachrichtigungen, genau einmal (design.md D6).
    if anzeige.meldung_id.is_some() {
        meldung_publizieren(&state, &anzeige).await?;
    } else if war_neu {
        // Live an alle SSE-Abonnenten dieses Einsatzes pushen — aber NUR bei einem echt neuen
        // Eintrag. Ein idempotenter Replay (war_neu=false) hat den Eintrag beim ersten Mal
        // bereits publiziert; ein zweites Signal würde eine Geister-Aktualisierung auslösen.
        // Seit F01/LFH-227 geht nur die ID über den Kanal — damit entfällt auch der frühere
        // Serialisierungs-Fehlerpfad (der Volltext wird gar nicht mehr gebaut).
        state.live.publiziere(einsatz_id, anzeige.id);
        // Eine Berichtigung des Eintrags einer Meldung ändert deren Marke „berichtigt“ an Karte
        // und Lagemeldung (LLH-1382, design.md D5): die Meldungen erfahren es live wie das ETB.
        if let Some(grund) = anzeige.berichtigt_eintrag_id {
            if crate::meldung::repo::is_etb_eintrag_einer_meldung(&state.pool, einsatz_id, grund)
                .await?
            {
                crate::meldung::sse(&state, einsatz_id);
            }
        }
    }

    Ok((StatusCode::CREATED, Json(anzeige)))
}

/// Live-Bündel und Benachrichtigungen der Meldung, die ein Eintrag im Meldungseingang angelegt
/// hat (LLH-1037, design.md D6): derselbe Weg wie bei einer im Formular erfassten Meldung
/// (`meldung::live_publikation_sicherstellen`), at-least-once und ohne Dublette. Er publiziert
/// auch den Eintrag selbst, denn der ist ihr ETB-Eintrag.
async fn meldung_publizieren(
    state: &AppState,
    anzeige: &EtbEintragAnzeige,
) -> Result<(), AppError> {
    let Some(meldung_id) = anzeige.meldung_id else {
        return Ok(());
    };
    let meldung = crate::meldung::repo::laden(&state.pool, meldung_id, &jetzt()).await?;
    crate::meldung::live_publikation_sicherstellen(state, &meldung).await
}

/// POST /api/incidents/{id}/etb/attachments — Datei für einen ETB-Eintrag hochladen (LFH-117).
///
/// Dieselben Gates wie [`erfassen`]: Erfassungsrecht, Modul „etb", aktiver Einsatz. Die Datei
/// ist danach ungebunden, bis ein Erfassen sie mit `anhang_ids` nennt; bleibt das aus, nimmt
/// sie der Aufräumlauf nach der Karenz. Allowlist ist die der Dokumentenablage (HEIC/HEIF für
/// iPhone-Fotos, TIFF für Scans) — der generische Upload bleibt bei der Chat-Liste. Schleife,
/// Größe und Virenscan teilt die Route mit ihm (`anhang::hochladen_multipart`). Der Client
/// schickt eine Datei je Anfrage; das Body-Limit (26 MiB) sitzt in `app.rs` an der Route.
pub async fn anhang_hochladen(
    State(state): State<AppState>,
    ctx: EinsatzErfassungszugriff<Etb>,
    mut multipart: Multipart,
) -> Result<(StatusCode, Json<Vec<crate::anhang::AnhangAnzeige>>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let angelegt = crate::anhang::hochladen_multipart(
        &state.pool,
        einsatz_id,
        ctx.benutzer.id,
        &mut multipart,
        crate::anhang::ERLAUBTE_MIME_DOKUMENT,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(angelegt)))
}

/// GET /api/incidents/{id}/etb/{eintrag_id}/attachments/{aid} — Anhang eines Eintrags laden
/// (LFH-117, design.md D6).
///
/// Gates wie die Leserouten (`EinsatzLesezugriff<Etb>`: Lesezugriff inklusive Beobachter, Modul
/// „etb"; ein abgeschlossener Einsatz bleibt lesbar). Die Bindung prüft EINE Abfrage
/// ([`repo::anhang_am_eintrag`]); kein Treffer ist 404. Die Eintrags-ID im Pfad bindet den
/// Link an genau einen Eintrag. Die Antwort (ETag/304, `Content-Disposition`) teilt die Route
/// mit dem generischen und dem Dokument-Download.
pub async fn anhang_herunterladen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Etb>,
    PfadParam((_eid, eintrag_id, anhang_id)): PfadParam<(i64, i64, i64)>,
    param: FassungParam,
    req_headers: HeaderMap,
) -> Result<Response, AppError> {
    let fassung = param.fassung()?;
    let einsatz_id = ctx.einsatz.id;
    if !repo::anhang_am_eintrag(&state.pool, einsatz_id, eintrag_id, anhang_id).await? {
        return Err(AppError::NotFound);
    }
    if fassung == Fassung::Original {
        // Herkunft vor dem Vermerk (LLH-2190, `src/AGENTS.md`, „Herkunftsprüfung“).
        pruefe_herkunft(&req_headers, true)?;
        let nr = repo::lfd_nr(&state.pool, einsatz_id, eintrag_id).await?;
        original_freigeben(&state, &ctx, anhang_id, &format!("ETB-Eintrag Nr. {nr}")).await?;
    }
    anhang_antwort(&state.pool, anhang_id, &req_headers, fassung).await
}

/// POST /api/incidents/{id}/etb/{eintrag_id}/task — aus einem ETB-Eintrag direkt einen
/// Auftrag/Befehl erteilen (ETB→Auftrag, LFH-112). Erzeugt einen formalen Auftrag (inkl.
/// eigener ETB-Anordnung, Pattern B) und setzt am erzeugten Auftrag den Quellbezug
/// `auftrag.quell_etb_eintrag_id` auf den auslösenden Eintrag. Die Auftragsfelder durchlaufen
/// dieselbe Validierung wie POST /auftraege (geteilt, kein zweiter Pfad). Schreibrecht + aktiv
/// + Cross-Einsatz-Schutz wie bei `erfassen`, dazu die Freigabe von `auftraege`. Antwortet mit
/// dem erzeugten Auftrag (201).
pub async fn auftrag_erteilen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Etb>,
    PfadParam((_eid, eintrag_id)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<crate::auftrag::NeuerAuftrag>,
) -> Result<(StatusCode, Json<crate::auftrag::AuftragDetail>), AppError> {
    // Der Weg schreibt in die Aufträge, also gilt deren Modulfreigabe wie beim Heraufstufen aus
    // dem Chat (Spec `modul-freigabe`, LFH-1051). 403 vor 404.
    ctx.fordere_zielmodul_schreiben::<Auftraege>(&state.pool)
        .await?;
    let einsatz_id = ctx.einsatz.id;
    // Cross-Einsatz-Schutz: der Quell-Eintrag muss zu diesem Einsatz gehören.
    if !repo::gehoert_zu_einsatz(&state.pool, eintrag_id, einsatz_id).await? {
        return Err(AppError::NotFound);
    }

    // Gleiche Validierung wie POST /auftraege (geteilt) → kein zweiter, ungeprüfter Pfad.
    let now = jetzt();
    let validiert =
        crate::auftrag::validate_neuer_auftrag(&state.pool, einsatz_id, &req, &now, None).await?;
    let auftrag_id = crate::auftrag::repo::erteile_aus_etb_tx(
        &state.pool,
        einsatz_id,
        eintrag_id,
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
    let mut detail = crate::auftrag::repo::laden(&state.pool, auftrag_id, &now).await?;
    crate::auftrag::anreichern_alle(
        &state.pool,
        einsatz_id,
        ctx.geraet.as_ref(),
        std::slice::from_mut(&mut detail),
    )
    .await?;
    // ETB-Anordnung entstand im selben Commit → ETB-Live-Event + Auftrag-Board-Event (SSE-Parität).
    if let Some(etb_id) = detail.auftrag.etb_anordnung_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    state
        .live
        .publiziere_einsatz(einsatz_id, LiveEvent::Auftrag);
    // Helfer-App Stufe 2 (ADR-0111): an die Helfer-Apps der Empfänger.
    crate::helfer::pager::deliver(&state.pool, &state.live, einsatz_id, auftrag_id).await;

    Ok((StatusCode::CREATED, Json(detail)))
}

#[derive(Debug, Deserialize)]
pub struct EtbAbfrageParams {
    /// Volltext-Suchbegriff.
    pub q: Option<String>,
    /// Eintragstyp-Filter.
    pub typ: Option<String>,
    /// Untere Grenze ereigniszeit (ISO-8601/SQLite-Format).
    pub von: Option<String>,
    /// Obere Grenze ereigniszeit.
    pub bis: Option<String>,
    /// Filter nach Erfasser.
    pub erfasser_id: Option<i64>,
    /// Filter „betrifft Einheit" (LFH-616, Semantik an `repo::EtbFilter::einheit_id`).
    pub einheit_id: Option<i64>,
    /// Ausschluss der Systemeinträge (LFH-958); `false` und fehlend sind gleich.
    pub ohne_system: Option<bool>,
    /// Cursor: nur Einträge mit lfd_nr < diesem Wert.
    pub before_lfd_nr: Option<i64>,
    /// Cursor nach oben (LFH-947): die Seite direkt über diesem Wert, absteigend geliefert.
    pub after_lfd_nr: Option<i64>,
    /// Ordnung der Liste (LLH-2289): `nr` (Vorgabe) oder `zeit` (Ereigniszeit, bei Gleichstand
    /// die laufende Nummer). Zählungen ignorieren sie.
    pub ordnung: Option<String>,
    /// Zeit-Cursor: Kennung eines Eintrags dieses Einsatzes; die ältere Seite, ohne ihn.
    /// Nur mit `ordnung=zeit`.
    pub before_eintrag: Option<i64>,
    /// Wie `before_eintrag`, aber der Cursor-Eintrag gehört zur Seite (`<=`).
    pub bis_eintrag: Option<i64>,
    /// Zeit-Cursor nach oben: die Seite direkt über dem Eintrag, ohne ihn.
    pub after_eintrag: Option<i64>,
    /// Wie `after_eintrag`, aber der Cursor-Eintrag gehört zur Seite (`>=`).
    pub ab_eintrag: Option<i64>,
    /// Seitengröße (Default STANDARD_LIMIT, max MAX_LIMIT).
    pub limit: Option<i64>,
}

/// GET /api/incidents/{id}/etb — ETB-Einträge eines Einsatzes (gefiltert,
/// volltextdurchsucht, paginiert). Nur für Mitglieder (auch Beobachter).
/// Sortierung (`ordnung`, LLH-2289), jede Seite neueste zuerst:
/// - `nr` (Vorgabe): lfd_nr DESC; Cursor über before_lfd_nr bzw. nach oben über after_lfd_nr
///   (beide zugleich: 422).
/// - `zeit`: ereigniszeit DESC, lfd_nr DESC; Cursor ist ein Eintrag desselben Einsatzes
///   (`before_eintrag`/`bis_eintrag` nach unten, `after_eintrag`/`ab_eintrag` nach oben, genau
///   einer; `bis`/`ab` schließen den Eintrag ein). Die `*_lfd_nr`-Cursor passen nicht dazu (422).
///   Ein Cursor ohne `ordnung=zeit` ist ebenfalls 422.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Etb>,
    Query(params): Query<EtbAbfrageParams>,
) -> Result<Json<Vec<EtbEintragAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Erst das Feld (400), dann die Kombination (422; `src/AGENTS.md`, Statuscode-Konvention):
    // `ordnung` vor `filter_merkmale`, das auch Kombinationen der Filter prüft.
    let ordnung = parse_enum_opt(
        repo::EtbOrdnung::parse,
        params.ordnung.as_deref(),
        "Ungültige Ordnung (erlaubt: nr, zeit)",
    )?
    .unwrap_or_default();
    let merkmale = filter_merkmale(&params)?;
    let zeit_cursor = zeit_cursor(&params, ordnung)?;
    if params.before_lfd_nr.is_some() && params.after_lfd_nr.is_some() {
        // Jeder Cursor ist für sich gültig, erst die Kombination nicht.
        return Err(AppError::UnprocessableEntity(
            "before_lfd_nr und after_lfd_nr schließen sich aus".into(),
        ));
    }
    let limit = params
        .limit
        .unwrap_or(repo::STANDARD_LIMIT)
        .clamp(1, repo::MAX_LIMIT);

    let filter = repo::EtbFilter {
        q: merkmale.q,
        typ: merkmale.typ,
        von_zeit: merkmale.von_zeit,
        bis_zeit: merkmale.bis_zeit,
        erfasser_id: merkmale.erfasser_id,
        einheit_id: merkmale.einheit_id,
        ohne_system: merkmale.ohne_system,
        before_lfd_nr: params.before_lfd_nr,
        after_lfd_nr: params.after_lfd_nr,
        ordnung,
        zeit_cursor,
        limit,
    };

    Ok(Json(repo::abfrage(&state.pool, einsatz_id, &filter).await?))
}

/// Der Zeit-Cursor aus den Parametern (LLH-2289). Zusammenhänge, alle 422: höchstens ein
/// Eintrags-Cursor; Eintrags-Cursor nur mit `ordnung=zeit`; mit `ordnung=zeit` keine
/// `*_lfd_nr`-Cursor.
fn zeit_cursor(
    params: &EtbAbfrageParams,
    ordnung: repo::EtbOrdnung,
) -> Result<Option<repo::ZeitCursor>, AppError> {
    let kandidaten = [
        params.before_eintrag.map(repo::ZeitCursor::Before),
        params.bis_eintrag.map(repo::ZeitCursor::Bis),
        params.after_eintrag.map(repo::ZeitCursor::After),
        params.ab_eintrag.map(repo::ZeitCursor::Ab),
    ];
    let mut gesetzt = kandidaten.into_iter().flatten();
    let cursor = gesetzt.next();
    if gesetzt.next().is_some() {
        return Err(AppError::UnprocessableEntity(
            "before_eintrag, bis_eintrag, after_eintrag und ab_eintrag schließen sich aus".into(),
        ));
    }
    match (ordnung, cursor) {
        (repo::EtbOrdnung::Nr, Some(_)) => Err(AppError::UnprocessableEntity(
            "before_eintrag, bis_eintrag, after_eintrag und ab_eintrag gelten nur mit ordnung=zeit"
                .into(),
        )),
        (repo::EtbOrdnung::Zeit, _)
            if params.before_lfd_nr.is_some() || params.after_lfd_nr.is_some() =>
        {
            Err(AppError::UnprocessableEntity(
                "before_lfd_nr und after_lfd_nr gelten nur mit ordnung=nr".into(),
            ))
        }
        _ => Ok(cursor),
    }
}

/// Trefferzahl eines ETB-Filters (`GET /api/incidents/{id}/etb/count`).
#[derive(Debug, serde::Serialize, utoipa::ToSchema)]
pub struct EtbAnzahlAnzeige {
    /// Zahl der Einträge, auf die der Filter passt — ohne Seitendeckel.
    pub anzahl: i64,
}

/// GET /api/incidents/{id}/etb/count — wie viele Einträge der Filter von [`liste`] trifft
/// (LFH-619, Sammeltreffer der Sprungpalette „ETB · Einträge zu … — 31 Treffer“).
///
/// DIESELBEN Gates und DIESELBEN Filtermerkmale wie die Liste (`EinsatzLesezugriff<Etb>`,
/// [`filter_merkmale`]): eine Zahl, die anders filtert als die Liste, auf die der Treffer
/// springt, wäre eine Behauptung ohne Beleg. `limit` und `before_lfd_nr` werden ignoriert —
/// [`repo::EtbZaehlFilter`] kann sie gar nicht tragen.
pub async fn anzahl(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Etb>,
    Query(params): Query<EtbAbfrageParams>,
) -> Result<Json<EtbAnzahlAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let merkmale = filter_merkmale(&params)?;
    let anzahl = repo::anzahl(&state.pool, einsatz_id, &merkmale).await?;
    Ok(Json(EtbAnzahlAnzeige { anzahl }))
}

/// GET /api/incidents/{id}/etb/counts — Zahl der Einträge gesamt und je Typ (LFH-612).
///
/// Nimmt dieselben Filter wie [`liste`] und zählt über dieselbe Bedingung; `before_lfd_nr`
/// und `limit` werden ignoriert (sie sind Seiten-, keine Filtermerkmale). Gates wie die
/// Liste: Lesezugriff (auch Beobachter) + Modul `etb`.
pub async fn zaehler(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Etb>,
    Query(params): Query<EtbAbfrageParams>,
) -> Result<Json<EtbZaehlerAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let merkmale = filter_merkmale(&params)?;
    let zeilen = repo::zaehle(&state.pool, einsatz_id, &merkmale).await?;
    Ok(Json(EtbZaehlerAnzeige::aus_zeilen(&zeilen)?))
}

#[derive(Debug, Deserialize)]
pub struct EtbTimelineParams {
    pub from: Option<String>,
    pub to: Option<String>,
}

/// GET /api/incidents/{id}/etb/timeline?from&to — Einträge je fünf Minuten nach
/// `ereigniszeit`, `from <= ereigniszeit < to`, höchstens 24 Stunden. Zählt, was die Liste
/// ohne Filter zeigt; Gates wie die Liste. Fehlende oder unlesbare Zeit ist 400, `to` nicht nach
/// `from` und eine längere Spanne (Sicherheitsgrenze der Antwortgröße) sind 422.
pub async fn timeline(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Etb>,
    Query(params): Query<EtbTimelineParams>,
) -> Result<Json<EtbTimeline>, AppError> {
    let zeitpunkt = |wert: Option<String>, name: &str| {
        let wert = wert.ok_or_else(|| AppError::Validation(format!("{name} fehlt")))?;
        let normal = normalisiere_zeit(&wert)?;
        let zeit = crate::zeit::parse(&normal)
            .ok_or_else(|| AppError::Validation(format!("{name}: ungültiger Zeitpunkt")))?;
        Ok::<_, AppError>((normal, zeit))
    };
    let (from, start) = zeitpunkt(params.from, "from")?;
    let (to, end) = zeitpunkt(params.to, "to")?;
    let span = (end - start).num_seconds();
    if span <= 0 {
        return Err(AppError::UnprocessableEntity(
            "to muss nach from liegen".into(),
        ));
    }
    if span > TIMELINE_SPAN_MAX_SECONDS {
        return Err(AppError::UnprocessableEntity(
            "Die Spanne darf höchstens 24 Stunden betragen".into(),
        ));
    }
    let step = TIMELINE_STEP_MINUTES * 60;
    // Aufgerundet: ein angebrochener letzter Abschnitt ist dabei.
    let mut counts = vec![0; ((span + step - 1) / step) as usize];
    for (bucket, anzahl) in repo::timeline(&state.pool, ctx.einsatz.id, &from, &to, step).await? {
        // Steht eine Zeit nicht als `zeit::FORMAT` in der Spalte, kann ihr Fach außerhalb liegen:
        // dann zählt sie nicht mit.
        if let Some(count) = usize::try_from(bucket).ok().and_then(|i| counts.get_mut(i)) {
            *count = anzahl;
        }
    }
    Ok(Json(EtbTimeline {
        from,
        step_minutes: TIMELINE_STEP_MINUTES,
        counts,
    }))
}

/// Prüft und normalisiert die Filtermerkmale einer ETB-Abfrage (unbekannter Typ und
/// unlesbare Zeit → 400, `typ=system` mit `ohne_system` → 422). Liste und beide Zählungen rufen DIESE Funktion (LFH-612): eine
/// zweite Kopie wäre die Stelle, an der „n Treffer" im Kopf und die Liste still
/// auseinanderliefen.
fn filter_merkmale(params: &EtbAbfrageParams) -> Result<repo::EtbZaehlFilter, AppError> {
    // Typ validieren, falls gesetzt.
    parse_enum_opt(
        EtbTyp::parse,
        params.typ.as_deref(),
        "Ungültiger Eintragstyp im Filter",
    )?;
    let von_zeit = params.von.as_deref().map(normalisiere_zeit).transpose()?;
    let bis_zeit = params.bis.as_deref().map(normalisiere_zeit).transpose()?;
    // Erst nach den Feldprüfungen (400): jedes Feld ist für sich gültig, erst die Kombination
    // nicht (`src/AGENTS.md`, Statuscode-Konvention).
    let ohne_system = params.ohne_system.unwrap_or(false);
    if ohne_system && params.typ.as_deref() == Some("system") {
        return Err(AppError::UnprocessableEntity(
            "typ=system und ohne_system schließen sich aus".into(),
        ));
    }
    // q nur als Filter nutzen, wenn nach Trim nicht leer; über `etb::SUCHE_MAX` 400
    // (LLH-2196, `src/AGENTS.md`, „Suche einer geblätterten Liste“).
    let q = params.q.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if let Some(q) = q {
        hoechstens(q, "q", SUCHE_MAX)?;
    }
    let q = q.map(str::to_string);
    Ok(repo::EtbZaehlFilter {
        q,
        typ: params.typ.clone(),
        von_zeit,
        bis_zeit,
        erfasser_id: params.erfasser_id,
        einheit_id: params.einheit_id,
        ohne_system,
    })
}

#[derive(Debug, Deserialize)]
pub struct LesemarkeSetzen {
    /// Bis zu dieser laufenden Nummer gilt das Tagebuch als gesichtet. Der Client schickt
    /// `hoechste_lfd_nr` aus der zuletzt gelesenen Lesemarke zurück (s. [`EtbLesemarkeAnzeige`]).
    pub bis_lfd_nr: i64,
}

/// Abfrage der Lesemarke: `ohne_system=true` zählt Systemeinträge nicht als neu (Review S4).
#[derive(Debug, Default, serde::Deserialize)]
pub struct LesemarkeParams {
    #[serde(default)]
    pub ohne_system: bool,
}

/// GET /api/incidents/{id}/etb/read-marker — der eigene Lesestand (LFH-611): Marke,
/// Zeitpunkt der letzten Sichtung und die Zahl fremder Einträge darüber; mit
/// `ohne_system=true` ohne Systemeinträge, wie die Vorgabe der Seite.
pub async fn lesemarke(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Etb>,
    Query(params): Query<LesemarkeParams>,
) -> Result<Json<EtbLesemarkeAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    Ok(Json(
        lesemarke::laden(&state.pool, einsatz_id, ctx.benutzer.id, params.ohne_system).await?,
    ))
}

/// POST /api/incidents/{id}/etb/read-marker — „alle als gesichtet markieren" (LFH-611).
/// Nur vorwärts; kein Live-Ereignis, die Marke gehört einer Person.
///
/// 400: `bis_lfd_nr` fehlt oder ist < 1 (das Feld für sich). 422: `bis_lfd_nr` liegt über
/// der höchsten vergebenen Nummer — erst der Zustand des Einsatzes verbietet das.
pub async fn lesemarke_setzen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Etb>,
    Query(params): Query<LesemarkeParams>,
    JsonBody(req): JsonBody<LesemarkeSetzen>,
) -> Result<Json<EtbLesemarkeAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    if req.bis_lfd_nr < 1 {
        return Err(AppError::Validation(
            "bis_lfd_nr muss mindestens 1 sein".into(),
        ));
    }
    let hoechste: Option<i64> =
        sqlx::query_scalar("SELECT MAX(lfd_nr) FROM etb_eintrag WHERE einsatz_id = ?")
            .bind(einsatz_id)
            .fetch_one(&state.pool)
            .await?;
    if req.bis_lfd_nr > hoechste.unwrap_or(0) {
        return Err(AppError::UnprocessableEntity(
            "bis_lfd_nr liegt über dem jüngsten Eintrag".into(),
        ));
    }
    lesemarke::setzen(&state.pool, einsatz_id, ctx.benutzer.id, req.bis_lfd_nr).await?;
    // Die Antwort zählt wie der Abruf, mit demselben `ohne_system`.
    Ok(Json(
        lesemarke::laden(&state.pool, einsatz_id, ctx.benutzer.id, params.ohne_system).await?,
    ))
}
