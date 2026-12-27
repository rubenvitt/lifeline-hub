//! Gemeinsames Fundament für die `einsatz_*`-/Modul-Routen (F33/LFH-256).
//!
//! Bündelt die zuvor 9–18-fach wörtlich kopierten Infrastruktur-Helfer an EINER Stelle,
//! damit ein Fix (z. B. an der Tri-State-PATCH-Semantik oder am lagged-Resync) alle
//! Routen zugleich erreicht, statt zwischen byte-identischen Kopien zu driften. Die Payload
//! der `sse_*`-Wrapper baut `LiveHub::publiziere_objekt` / `publiziere_einsatz`; jeder
//! Wrapper steht einmal, im Modul, dem das Ereignis gehört.

use crate::anhang;
use crate::app_zustand::AppState;
use crate::einsatz::kontext::EinsatzKontext;
use crate::error::AppError;
use crate::live::org::{OrgAbonnent, OrgNachricht};
use crate::live::{LiveEvent, LiveNachricht, Replay};
use axum::extract::Multipart;
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::response::sse::Event;
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use sqlx::SqlitePool;
use std::borrow::Cow;
use std::convert::Infallible;
use tokio::sync::broadcast::Receiver;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::{Stream, StreamExt};

/// `Cache-Control` für ausgelieferte BLOB-Assets (Anhänge, Karten-Hintergrundbilder,
/// LFH-258): auth-gated (→ `private`), inhaltsadressiert und je `id` unveränderlich
/// (→ `immutable` + langes `max-age`). Der ETag (sha256) erlaubt Revalidierung; ein
/// Byte-Wechsel bekäme ohnehin eine neue `id`. Geteilt, damit beide Asset-Download-Pfade
/// dieselbe Policy tragen.
pub const ASSET_CACHE_CONTROL: &str = "private, max-age=31536000, immutable";

/// Query einer Ausgabe nach außen mit wählbarer Schreibweise der Zeiten (LLH-2435): Excel-Mappe
/// des Schichtplans bzw. der Planung, Schäden-CSV, ZIP der Einsatzakte. `time_notation` fehlt oder
/// ist leer = Darstellung des Einsatzes (bzw. der Organisation), sonst `taktisch` |
/// `datum_uhrzeit`; Unbekanntes ist 400 ([`crate::zeitdarstellung::schreibweise_lesen`]).
#[derive(Debug, Default, Deserialize)]
pub struct SchreibweiseQuery {
    #[serde(default)]
    pub time_notation: Option<String>,
}

impl SchreibweiseQuery {
    /// Die gewählte Darstellung, `None` für die des Einsatzes; 400 bei unbekanntem Wert.
    pub fn darstellung(&self) -> Result<Option<crate::zeitdarstellung::Zeitdarstellung>, AppError> {
        crate::zeitdarstellung::schreibweise_lesen(self.time_notation.as_deref())
    }
}

/// Optionaler Besitz-Nachweis fuer einen Offline-Queue-Eintrag. Der Browser bindet damit
/// einen zuvor lokal gespeicherten Schreibvorgang an den Benutzer, unter dessen Session er
/// entstanden ist. Nach einem Benutzerwechsel darf derselbe Queue-Eintrag weder neu
/// geschrieben noch als idempotenter Replay ausgelesen werden.
pub const OFFLINE_QUEUE_BENUTZER_ID_HEADER: &str = "x-offline-queue-benutzer-id";

/// Prueft den optionalen Offline-Queue-Besitzer gegen den aktuell authentifizierten Benutzer.
///
/// Fehlender Header behaelt die Abwaertskompatibilitaet normaler Online-Requests. Ein
/// ungueltiger oder abweichender Wert wird absichtlich einheitlich als 412 behandelt: 401
/// bleibt echten Auth-Fehlern vorbehalten, damit ein stale Tab nicht den globalen Logout der
/// gueltigen aktuellen Session ausloest. Der Aufrufer muss diesen Guard vor jedem
/// Idempotenz-Lookup und vor jedem Write ausfuehren.
///
/// Seit LLH-2205 prüft er zusätzlich den Instanz-Kopf ([`OFFLINE_QUEUE_INSTANZ_HEADER`]), seit
/// LLH-2378 gegen die Speicherkennung **des Kontos** (ADR-0179), damit alle Aufrufer die Prüfung
/// ohne Änderung bekommen. Deshalb nimmt er das Konto, nicht nur seine ID.
pub fn fordere_offline_queue_benutzer(
    headers: &HeaderMap,
    benutzer: &crate::auth::Benutzer,
) -> Result<(), AppError> {
    let aktueller_benutzer_id = benutzer.id;
    pruefe_offline_queue_instanz(
        headers,
        crate::instanz::instanz_kennung_aktuell(),
        benutzer.konto_kennung.as_deref(),
    )?;
    let Some(erwartet) = headers.get(OFFLINE_QUEUE_BENUTZER_ID_HEADER) else {
        return Ok(());
    };
    let passt = erwartet
        .to_str()
        .ok()
        .and_then(|wert| wert.trim().parse::<i64>().ok())
        .is_some_and(|id| id == aktueller_benutzer_id);
    if passt {
        Ok(())
    } else {
        Err(AppError::OfflineQueueBenutzerMismatch)
    }
}

/// Speicherkennung der Instanz, aus deren Browserspeicher ein Offline-Queue-Eintrag stammt
/// (LLH-2205, ADR-0128). `benutzer.id` ist nur je Datenbank eindeutig (ADR-0018); zwei Instanzen
/// unter derselben Origin teilen sich den Browserspeicher.
pub const OFFLINE_QUEUE_INSTANZ_HEADER: &str = "x-offline-queue-instanz";

/// Optional, aber strikt: ohne Kopf wie bisher (ältere Clients), ein abweichender Wert ist 412
/// ([`AppError::OfflineQueueInstanzMismatch`]). Der Client wählt Zeilen fremder Kennung gar nicht
/// erst aus; die 412 ist der Riegel für ein Rennen (Instanzwechsel während des Sendens) und für
/// Zeilen eines gelöschten Kontos, dessen ID ein neues Konto bekommen hat (LLH-2378).
///
/// Passt die Speicherkennung des Kontos ([`identitaet::speicher_kennung_konto`]) oder, im
/// Übergang, die instanzweite von vor LLH-2378 ([`identitaet::speicher_kennung`]): Tabs mit
/// altem Bundle senden sie. Ohne bekannte Instanzkennung (`instanz = None`, Tests ohne `main`)
/// bleibt der Kopf ungeprüft; ohne Konto-Kennung zählt nur die instanzweite.
///
/// [`identitaet::speicher_kennung_konto`]: crate::instanz::identitaet::speicher_kennung_konto
/// [`identitaet::speicher_kennung`]: crate::instanz::identitaet::speicher_kennung
fn pruefe_offline_queue_instanz(
    headers: &HeaderMap,
    instanz: Option<&str>,
    konto: Option<&str>,
) -> Result<(), AppError> {
    let (Some(instanz), Some(erwartet)) = (instanz, headers.get(OFFLINE_QUEUE_INSTANZ_HEADER))
    else {
        return Ok(());
    };
    let Ok(wert) = erwartet.to_str().map(str::trim) else {
        return Err(AppError::OfflineQueueInstanzMismatch);
    };
    let passt_konto = konto
        .is_some_and(|k| wert == crate::instanz::identitaet::speicher_kennung_konto(instanz, k));
    if passt_konto || wert == crate::instanz::identitaet::speicher_kennung(instanz) {
        Ok(())
    } else {
        Err(AppError::OfflineQueueInstanzMismatch)
    }
}

/// Toleranz für Uhrenversatz zwischen Erfassungsgerät und Server (LFH-675, design.md D2). Ein
/// Zeitpunkt, der weiter in der Zukunft liegt, ist für sich unbrauchbar → 400. Gilt für jede
/// offline vormerkbare Erfassung mit Erfassungszeitpunkt (Betreuung, Eintreffen am
/// Bereitstellungsraum).
pub const ZUKUNFT_TOLERANZ_SEKUNDEN: i64 = 60;

/// Meldezeitpunkt: fehlt/leer → `jetzt`, sonst normalisiert (400 bei Unlesbarem) und höchstens
/// [`ZUKUNFT_TOLERANZ_SEKUNDEN`] nach `jetzt` (sonst 400). Gespeichert wird `min(zeitpunkt,
/// jetzt)` (LFH-680, design.md D2): die Toleranz fängt Uhrenversatz ab, übernimmt ihn aber
/// nicht — sonst wäre eine Meldung sofort „aktuell“ und fehlte bis zu 60 s in der Kopfzahl
/// „jetzt“. `jetzt` ist injiziert, damit die Grenze ohne Uhr prüfbar ist.
pub fn meldezeitpunkt(
    eingabe: Option<&str>,
    jetzt: chrono::DateTime<chrono::Utc>,
) -> Result<String, AppError> {
    let zeit = match eingabe.map(str::trim) {
        Some(s) if !s.is_empty() => crate::etb::normalisiere_zeit(s)?,
        _ => return Ok(crate::zeit::formatiere_utc(jetzt)),
    };
    let t = crate::zeit::parse(&zeit)
        .ok_or_else(|| AppError::Validation(format!("Ungültiger Zeitpunkt '{zeit}'")))?
        .and_utc();
    if (t - jetzt).num_seconds() > ZUKUNFT_TOLERANZ_SEKUNDEN {
        return Err(AppError::Validation(format!(
            "Zeitpunkt {zeit} liegt in der Zukunft (Toleranz {ZUKUNFT_TOLERANZ_SEKUNDEN} s)"
        )));
    }
    Ok(crate::zeit::formatiere_utc(t.min(jetzt)))
}

/// Erfassungszeitpunkt eines medizinischen Eintrags einer Person (Sichtung, Verbleib, Notiz;
/// Spec `personen-verlauf`, design.md D5): wie [`meldezeitpunkt`], zusätzlich nach unten
/// gekappt auf `untergrenze`, das Anlegen der Person (`einsatz_person.erfasst_at`). Eine
/// nachgehende Gerätuhr verliert so keine dokumentierte Sichtung; abgewiesen wird nur die
/// Zukunft. Ohne Angabe gilt `jetzt`.
pub fn erfassungszeitpunkt(
    eingabe: Option<&str>,
    jetzt: chrono::DateTime<chrono::Utc>,
    untergrenze: &str,
) -> Result<String, AppError> {
    let gekappt = meldezeitpunkt(eingabe, jetzt)?;
    match (
        crate::zeit::parse(&gekappt),
        crate::zeit::parse(untergrenze),
    ) {
        (Some(t), Some(grenze)) if t < grenze => Ok(crate::zeit::formatiere(grenze)),
        _ => Ok(gekappt),
    }
}

/// Durchführungszeit einer Maßnahme (Spec `personen-massnahmen`, Entscheidung zu Review D2): wie
/// [`meldezeitpunkt`] nach oben, aber ohne Kappung auf die Registrierung — ein Tourniquet am
/// Fundort liegt vor ihr. Bewusst **keine Untergrenze** (LLH-2423): Der Einsatz wird oft später
/// angelegt, als er begann, eine Zeit vor seinem Beginn ist also ungewöhnlich, nicht falsch
/// (`src/AGENTS.md`, „Plausibilität ist keine Validierung“). Die Rückfrage stellt das Paneel,
/// nicht der Server: die Maßnahme ist ohne Netz vormerkbar. Gilt nur für die Maßnahme; die
/// anderen Einträge kappen über [`erfassungszeitpunkt`].
pub fn durchfuehrungszeitpunkt(
    eingabe: Option<&str>,
    jetzt: chrono::DateTime<chrono::Utc>,
) -> Result<String, AppError> {
    meldezeitpunkt(eingabe, jetzt)
}

/// Höchstlänge einer `client_id` — wie bei Meldung und Person (`routes/meldung.rs`).
pub const CLIENT_ID_MAX: usize = 64;

/// Idempotenzschlüssel der Offline-Queue (LFH-675): getrimmt, leer heißt fehlend, zu lang ist
/// für sich unbrauchbar → 400.
pub fn parse_client_id(roh: Option<&str>) -> Result<Option<String>, AppError> {
    match roh.map(str::trim).filter(|s| !s.is_empty()) {
        Some(cid) if cid.len() > CLIENT_ID_MAX => Err(AppError::Validation(format!(
            "client_id zu lang (max. {CLIENT_ID_MAX} Zeichen)"
        ))),
        cid => Ok(cid.map(str::to_owned)),
    }
}

/// Starker ETag aus dem sha256-Hex (gequotet).
pub fn etag_von(sha256: &str) -> String {
    format!("\"{sha256}\"")
}

/// Ob der `If-None-Match`-Request-Header den ETag (oder `*`) enthält → 304-Kurzschluss.
/// Toleriert die kommaseparierte Mehrfach-Liste des Headers und vergleicht **schwach**, wie
/// RFC 9110 §13.1.2 es für `If-None-Match` vorschreibt: `W/"x"` trifft `"x"`. Ein
/// komprimierender Vorschaltserver schwächt den ETag ab, und der Browser schickt ihn so zurück
/// (LFH-594) — ein exakter Vergleich machte dort jeden bedingten Abruf zum 200.
pub fn if_none_match_matcht(headers: &HeaderMap, etag: &str) -> bool {
    let ohne_schwach = |t: &str| t.strip_prefix("W/").unwrap_or(t).to_owned();
    let etag = ohne_schwach(etag);
    headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| {
            v.split(',').any(|kandidat| {
                let kandidat = kandidat.trim();
                kandidat == "*" || ohne_schwach(kandidat) == etag
            })
        })
}

/// Welche Fassung eines Anhangs ausgeliefert wird (LFH-747, Spec `anhang-metadaten`; Vorschau
/// LFH-759, Spec `anhang-vorschau`). `Bereinigt` ist der Standard jeder Download-Route;
/// `Original` gibt es nur nach [`original_freigeben`]. `Vorschau`/`Grossansicht` sind neu
/// kodierte JPEGs ohne Metadaten, mit den Gates der Route und ohne Vermerk.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fassung {
    Bereinigt,
    Original,
    Vorschau,
    Grossansicht,
}

/// Query `?fassung=` der vier Anhang-Download-Routen, als eigener Extractor: jede Ablehnung
/// (unbekannter Wert, doppelte Angabe, kaputte Kodierung) kommt als 400 im `{error}`-Format an,
/// nie als Klartext-Rejection von axum (`src/AGENTS.md`, Extractor-Vertrag).
#[derive(Debug)]
pub struct FassungParam(Vec<String>);

impl<S: Send + Sync> axum::extract::FromRequestParts<S> for FassungParam {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut axum::http::request::Parts,
        state: &S,
    ) -> Result<Self, AppError> {
        let axum::extract::Query(paare) =
            axum::extract::Query::<Vec<(String, String)>>::from_request_parts(parts, state)
                .await
                .map_err(|e| AppError::Validation(format!("Ungültige Query: {e}")))?;
        Ok(FassungParam(
            paare
                .into_iter()
                .filter(|(k, _)| k == "fassung")
                .map(|(_, v)| v)
                .collect(),
        ))
    }
}

impl FassungParam {
    /// Fehlt oder `bereinigt` → [`Fassung::Bereinigt`], `original` → [`Fassung::Original`],
    /// `vorschau`/`grossansicht` → [`Fassung::Vorschau`]/[`Fassung::Grossansicht`], alles andere
    /// 400 (das Feld scheitert für sich), auch eine doppelte Angabe.
    pub fn fassung(&self) -> Result<Fassung, AppError> {
        match self.0.as_slice() {
            [] => Ok(Fassung::Bereinigt),
            [w] if w == "bereinigt" => Ok(Fassung::Bereinigt),
            [w] if w == "original" => Ok(Fassung::Original),
            [w] if w == "vorschau" => Ok(Fassung::Vorschau),
            [w] if w == "grossansicht" => Ok(Fassung::Grossansicht),
            [w] => Err(AppError::Validation(format!(
                "Unbekannte Fassung «{w}» (erlaubt: bereinigt, original, vorschau, grossansicht)"
            ))),
            _ => Err(AppError::Validation("Fassung mehrfach angegeben".into())),
        }
    }
}

/// `Cache-Control` der bereinigten Fassung (LFH-747): privat und vor jeder Nutzung revalidiert.
pub const BEREINIGT_CACHE_CONTROL: &str = "private, no-cache";

/// Meldung des 422, wenn sich ein Bild nicht bereinigen lässt (Spec `anhang-metadaten`).
pub const UNBEREINIGBAR_MELDUNG: &str = "Die Datei lässt sich nicht von Metadaten bereinigen. \
     Das Original kann die Einsatzverwaltung abrufen.";

/// Gate und Vermerk vor jedem Original-Abruf (LFH-747, design.md D7): nur mit `incident:sharing`
/// (LLH-2282, Entwurf §1; mitgeliefert nur die Einsatzleitung) oder als System-Admin der
/// Einsatz-Org, sonst 403. Danach ein System-Eintrag im ETB, der die
/// Ablage und die Anhang-id nennt, nie den Dateinamen. Scheitert der Vermerk, scheitert der
/// Abruf: ohne Vermerk kein Original. Die übrigen Gates der Route (Lesezugriff, Modul,
/// Bindung) macht der Handler VORHER.
pub async fn original_freigeben(
    state: &AppState,
    ctx: &EinsatzKontext,
    anhang_id: i64,
    ablage: &str,
) -> Result<(), AppError> {
    ctx.fordere_recht_oder_admin(crate::einsatz::recht::EinsatzRecht::Sharing)?;
    let inhalt = format!(
        "Originaldatei mit Metadaten (Standort, Gerät) abgerufen: {ablage}, Anhang #{anhang_id}"
    );
    let eintrag =
        crate::etb::system_audit(&state.pool, ctx.einsatz.id, ctx.benutzer.id, &inhalt).await?;
    state.live.publiziere(ctx.einsatz.id, eintrag.id);
    Ok(())
}

/// Liest genau eine Datei aus dem Multipart einer Erfassungs-Ablage (Schaden, Tier, UHS, Person):
/// `(dateiname, bytes)`. Die Datei steht im Feld `datei` (API-Vertrag, wie die
/// Dokumentenablage); eine Datei unter einem anderen Feldnamen ist 400, statt still einen
/// undokumentierten Vertrag anzunehmen (Code-Review C2). Ein zweites Datei-Feld ist 400 (eine
/// Datei je Ablage, LFH-21 design.md D5), keines ebenfalls; Felder ohne Dateinamen werden
/// ignoriert. Der Typ wird vor dem Lesen der Bytes geprüft (wie `anhang::hochladen_multipart`),
/// damit ein verbotener Typ nicht erst gelesen wird.
pub async fn genau_eine_datei(multipart: &mut Multipart) -> Result<(String, Vec<u8>), AppError> {
    let mut datei: Option<(String, Vec<u8>)> = None;
    while let Some(feld) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::Validation(format!("Multipart-Fehler: {e}")))?
    {
        let Some(dateiname) = feld.file_name().map(str::to_string) else {
            continue;
        };
        if feld.name() != Some("datei") {
            return Err(AppError::Validation(
                "Die Datei gehört in das Feld „datei“".into(),
            ));
        }
        if datei.is_some() {
            return Err(AppError::Validation("Genau eine Datei je Ablage".into()));
        }
        anhang::ermittle_mime_aus(&dateiname, anhang::ERLAUBTE_MIME_ERFASSUNG)?;
        let daten = feld
            .bytes()
            .await
            .map_err(|e| AppError::Validation(format!("Datei lesen fehlgeschlagen: {e}")))?;
        datei = Some((dateiname, daten.to_vec()));
    }
    datei.ok_or_else(|| AppError::Validation("Keine Datei im Upload".into()))
}

/// Meldung des 422, wenn es für einen Anhang kein Vorschaubild gibt (Spec `anhang-vorschau`).
pub const KEINE_VORSCHAU_MELDUNG: &str = "Für diese Datei gibt es keine Vorschau.";

/// CSP jeder Anhang-Antwort (LFH-759, Spec `anhang-vorschau`): wer eine Anhang-Adresse direkt
/// öffnet, bekommt ein Dokument, das nichts ausführt und nichts nachlädt. Für ein `<img>` gilt
/// die CSP der Bildantwort nicht, die Vorschau in der App wirkt also weiter. Den Rahmenschutz
/// trägt sie selbst (LLH-2191, ADR-0127): die Schicht in `app.rs` lässt eine eigene CSP stehen.
pub const ANHANG_CSP: &str = "default-src 'none'; sandbox; frame-ancestors 'none'";

/// Liefert einen `anhang`-BLOB als Download-Antwort (LFH-258/LFH-632, Fassungen LFH-747,
/// Vorschau LFH-759).
///
/// - [`Fassung::Bereinigt`]: ETag aus sha256 und Version der Bereinigung, `Cache-Control` nach
///   [`BEREINIGT_CACHE_CONTROL`], 304-Kurzschluss bei passendem `If-None-Match` OHNE den BLOB zu
///   lesen, sonst die Bytes nach [`anhang::metadaten::bereinigen`]. Lässt sich ein Bild nicht
///   bereinigen → 422, nie das Original.
/// - [`Fassung::Original`]: die gespeicherten Bytes, ohne ETag und mit `no-store`, damit jeder
///   Abruf neu über [`original_freigeben`] läuft und vermerkt wird.
/// - [`Fassung::Vorschau`]/[`Fassung::Grossansicht`]: ein JPEG aus [`anhang::vorschau`], ETag
///   aus sha256, [`anhang::vorschau::VORSCHAU_VERSION`] und Größe, 304 ohne BLOB und ohne
///   Dekodieren, `inline` mit `image/jpeg`; kein Vorschaubild möglich → 422.
///
/// Jede Antwort trägt `X-Content-Type-Options: nosniff` und [`ANHANG_CSP`].
///
/// Geteilt von allen Anhang-Downloads (Chat/generisch, Dokument, ETB, Schaden, Tier, UHS,
/// Person); **der einzige Aufrufer von `anhang::repo::laden_bytes`** (Guard in
/// `tests/anhang_metadaten.rs`).
/// Die **Zugriffsprüfung** (Einsatz-Zugehörigkeit, Linker-Sperre, Modul-Gate) macht der
/// Aufrufer VORHER — dieser Helfer prüft nichts. Der Karten-Hintergrundbild-Download bleibt
/// außen vor: er liest aus einer eigenen Tabelle, bereinigt aber mit derselben
/// `anhang::metadaten` (`karte_hintergrundbild::bereinigt`, LLH-1635). Regeln: `src/AGENTS.md`,
/// „Anhänge“.
pub async fn anhang_antwort(
    pool: &SqlitePool,
    anhang_id: i64,
    req_headers: &HeaderMap,
    fassung: Fassung,
) -> Result<Response, AppError> {
    // Am Spiegel kommt der Inhalt auf Abruf (LLH-1492, D8): fehlt er, 409 „wird geholt“.
    crate::instanz::spiegel::anhang::pruefe_vorhanden(pool, "anhang", &anhang_id.to_string())
        .await?;
    let (dateiname, mime, sha256) = anhang::repo::meta_fuer_download(pool, anhang_id).await?;

    let mut headers = HeaderMap::new();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(ANHANG_CSP),
    );
    let vorschau = match fassung {
        Fassung::Vorschau => Some(anhang::vorschau::Groesse::Klein),
        Fassung::Grossansicht => Some(anhang::vorschau::Groesse::Gross),
        Fassung::Bereinigt | Fassung::Original => None,
    };
    let etag = match (fassung, vorschau) {
        (Fassung::Original, _) => None,
        (_, Some(groesse)) => Some(format!(
            "{sha256}.v{}.{}",
            anhang::vorschau::VORSCHAU_VERSION,
            groesse.kuerzel()
        )),
        (_, None) => Some(format!(
            "{sha256}.b{}",
            anhang::metadaten::BEREINIGUNG_VERSION
        )),
    };
    match etag {
        Some(etag) => {
            let etag = etag_von(&etag);
            headers.insert(
                header::ETAG,
                HeaderValue::from_str(&etag)
                    .map_err(|e| AppError::Internal(format!("Ungültiger ETag: {e}")))?,
            );
            // Nicht `ASSET_CACHE_CONTROL` (immutable): bereinigte Fassung und Vorschau hängen an
            // ihrer Version, und ein Browser soll nach einer Korrektur nicht ein Jahr lang die
            // alte anbieten. Revalidieren kostet nur ein 304 ohne BLOB.
            headers.insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static(BEREINIGT_CACHE_CONTROL),
            );
            if if_none_match_matcht(req_headers, &etag) {
                return Ok((StatusCode::NOT_MODIFIED, headers).into_response());
            }
        }
        None => {
            headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        }
    }

    if let Some(groesse) = vorschau {
        // Fester Typ, nie der gespeicherte `mime`: ausgeliefert wird das eigene JPEG.
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("image/jpeg"));
        headers.insert(
            header::CONTENT_DISPOSITION,
            HeaderValue::from_str(&anhang::content_disposition_inline(
                &anhang::vorschau_dateiname(&dateiname),
            ))
            .map_err(|e| AppError::Internal(format!("Ungültiger Header: {e}")))?,
        );
        // Erst der Platz, dann der BLOB: wartende Abrufe halten keine Dateien im Speicher.
        let platz = anhang::vorschau::platz_holen().await;
        let (_, _, daten) = anhang::repo::laden_bytes(pool, anhang_id).await?;
        let jpeg = match anhang::vorschau::erzeugen_mit_platz(platz, daten, groesse).await {
            Ok(jpeg) => jpeg,
            Err(anhang::vorschau::KeineVorschau::Unmoeglich(grund)) => {
                tracing::info!(anhang_id, grund, "Kein Vorschaubild");
                return Err(AppError::UnprocessableEntity(KEINE_VORSCHAU_MELDUNG.into()));
            }
            Err(anhang::vorschau::KeineVorschau::Kontrollnetz) => {
                return Err(AppError::Internal(
                    "Kontrollnetz: Metadaten-Signatur im Vorschaubild".into(),
                ));
            }
        };
        return Ok((headers, jpeg).into_response());
    }

    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(&mime)
            .unwrap_or(HeaderValue::from_static("application/octet-stream")),
    );
    // Content-Disposition mit ASCII-Fallback + RFC-5987 filename* (Umlaute etc.);
    // geteilte Infrastruktur in `anhang::content_disposition` (LFH-238).
    // Das Original trägt einen eigenen Namen (`dach.original.jpg`), damit es neben der
    // bereinigten Fassung erkennbar bleibt.
    let name = match fassung {
        Fassung::Original => anhang::original_dateiname(&dateiname),
        _ => dateiname,
    };
    headers.insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_str(&anhang::content_disposition(&name))
            .map_err(|e| AppError::Internal(format!("Ungültiger Header: {e}")))?,
    );
    let (_, _, daten) = anhang::repo::laden_bytes(pool, anhang_id).await?;
    let daten = match fassung {
        Fassung::Original => daten,
        _ => match anhang::metadaten::bereinigen(&daten, &mime) {
            Ok(Cow::Owned(neu)) => neu,
            Ok(Cow::Borrowed(_)) => daten,
            Err(anhang::metadaten::Unbereinigbar(grund)) => {
                tracing::warn!(anhang_id, grund, "Anhang lässt sich nicht bereinigen");
                return Err(AppError::UnprocessableEntity(UNBEREINIGBAR_MELDUNG.into()));
            }
        },
    };
    Ok((headers, daten).into_response())
}

/// Bereinigte Bytes eines Anhangs zum Kopieren in einen UHS-Plan (LFH-999, design.md D4):
/// `(mime, bytes)`. Kein Auslieferungsweg, aber eine Lesestelle von `anhang::repo::laden_bytes`
/// und deshalb hier neben [`anhang_antwort`] (Guard in `tests/anhang_metadaten.rs`). Gibt nie
/// das Original heraus. Zugriffsprüfung und Lese-Audit macht der Aufrufer VORHER; lässt sich
/// das Bild nicht bereinigen → 422.
pub async fn anhang_bereinigt_kopieren(
    pool: &SqlitePool,
    anhang_id: i64,
) -> Result<(String, Vec<u8>), AppError> {
    let (_, mime, daten) = anhang::repo::laden_bytes(pool, anhang_id).await?;
    let daten = match anhang::metadaten::bereinigen(&daten, &mime) {
        Ok(Cow::Owned(neu)) => neu,
        Ok(Cow::Borrowed(_)) => daten,
        Err(anhang::metadaten::Unbereinigbar(grund)) => {
            tracing::warn!(anhang_id, grund, "Anhang lässt sich nicht bereinigen");
            return Err(AppError::UnprocessableEntity(UNBEREINIGBAR_MELDUNG.into()));
        }
    };
    Ok((mime, daten))
}

/// Was ein Anhang zum ZIP der Einsatzakte beiträgt (LLH-1835, design.md D6).
pub enum AkteInhalt {
    /// Die bereinigten Bytes, wie sie auch der Einzel-Download liefert.
    Datei(Vec<u8>),
    /// Kein Inhalt; der Grund steht im Inhaltsverzeichnis.
    NichtEnthalten(&'static str),
}

/// Bereinigte Bytes eines Anhangs für das ZIP der Einsatzakte. Wie
/// [`anhang_bereinigt_kopieren`] eine Lesestelle von `anhang::repo::laden_bytes` und deshalb
/// hier (Guard in `tests/anhang_metadaten.rs`); gibt nie das Original heraus. Statt eines
/// Fehlers, der das ganze ZIP kippte, meldet er „nicht enthalten“: unbereinigbar, am Spiegel
/// noch nicht geholt, inzwischen entfernt. Zugriffsprüfung und Protokoll macht der Aufrufer
/// VORHER.
pub async fn anhang_fuer_akte(pool: &SqlitePool, anhang_id: i64) -> Result<AkteInhalt, AppError> {
    match crate::instanz::spiegel::anhang::pruefe_vorhanden(pool, "anhang", &anhang_id.to_string())
        .await
    {
        Ok(()) => {}
        Err(AppError::Conflict(_)) => {
            return Ok(AkteInhalt::NichtEnthalten("Inhalt wird noch geholt"));
        }
        Err(e) => return Err(e),
    }
    let (_, mime, daten) = match anhang::repo::laden_bytes(pool, anhang_id).await {
        Ok(t) => t,
        Err(AppError::NotFound) => return Ok(AkteInhalt::NichtEnthalten("entfernt")),
        Err(e) => return Err(e),
    };
    Ok(match anhang::metadaten::bereinigen(&daten, &mime) {
        Ok(Cow::Owned(neu)) => AkteInhalt::Datei(neu),
        Ok(Cow::Borrowed(_)) => AkteInhalt::Datei(daten),
        Err(anhang::metadaten::Unbereinigbar(grund)) => {
            tracing::warn!(anhang_id, grund, "Anhang lässt sich nicht bereinigen");
            AkteInhalt::NichtEnthalten("lässt sich nicht bereinigen")
        }
    })
}

/// Schalter aus der Query (`?entlassene=1`): fehlt, leer, `0` oder `false` = aus, `1` oder
/// `true` = an, alles andere 400 mit dem Namen (LLH-1079).
pub fn parse_flag(wert: Option<&str>, name: &str) -> Result<bool, AppError> {
    match wert.map(str::trim) {
        None | Some("") | Some("0") | Some("false") => Ok(false),
        Some("1") | Some("true") => Ok(true),
        Some(w) => Err(AppError::Validation(format!(
            "{name}: unbekannter Wert '{w}' (erlaubt: 1, 0)"
        ))),
    }
}

/// Trimmt einen optionalen String und macht ihn bei leerem Ergebnis zu `None`
/// (leerer/Whitespace-only-Input zählt als „nicht gesetzt").
pub fn trimme(s: Option<String>) -> Option<String> {
    s.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

/// Getrimmtes Pflichtfeld; leer → 400 „{feld} darf nicht leer sein" (LFH-267: das Feld
/// scheitert für sich, nicht am Zusammenhang).
pub fn pflicht(wert: &str, feld: &str) -> Result<String, AppError> {
    let w = wert.trim();
    if w.is_empty() {
        return Err(AppError::Validation(format!("{feld} darf nicht leer sein")));
    }
    Ok(w.to_string())
}

/// [`pflicht`] für ein PATCH-Feld: ein absentes Feld ist kein Wunsch und bleibt `None`.
pub fn pflicht_tri(wert: Option<&str>, feld: &str) -> Result<Option<String>, AppError> {
    wert.map(|w| pflicht(w, feld)).transpose()
}

/// Grenze eines schon getrimmten Freitexts (LFH-937, `src/AGENTS.md`, „Eingabegrenzen“):
/// mehr als `max` Zeichen (Unicode-Skalarwerte, wie jede Grenze im Backend) → 400
/// „{feld} darf höchstens {max} Zeichen lang sein“. Die Grenze heißt `*_MAX` und steht im Modul,
/// das das Feld besitzt.
pub fn hoechstens(wert: &str, feld: &str, max: usize) -> Result<(), AppError> {
    if wert.chars().count() > max {
        return Err(AppError::Validation(format!(
            "{feld} darf höchstens {max} Zeichen lang sein"
        )));
    }
    Ok(())
}

/// [`pflicht`] mit Grenze: getrimmt, nicht leer, höchstens `max` Zeichen ([`hoechstens`]).
pub fn pflicht_max(wert: &str, feld: &str, max: usize) -> Result<String, AppError> {
    let w = pflicht(wert, feld)?;
    hoechstens(&w, feld, max)?;
    Ok(w)
}

/// [`pflicht_max`] für ein PATCH-Feld: ein absentes Feld bleibt `None`.
pub fn pflicht_max_tri(
    wert: Option<&str>,
    feld: &str,
    max: usize,
) -> Result<Option<String>, AppError> {
    wert.map(|w| pflicht_max(w, feld, max)).transpose()
}

/// [`trimme`] mit Grenze: leer bleibt `None`, sonst höchstens `max` Zeichen ([`hoechstens`]).
pub fn optional_max(
    wert: Option<String>,
    feld: &str,
    max: usize,
) -> Result<Option<String>, AppError> {
    let w = trimme(wert);
    if let Some(w) = &w {
        hoechstens(w, feld, max)?;
    }
    Ok(w)
}

/// [`optional_max`] für ein Tri-State-PATCH-Feld ([`trimme_tri`]): absent bleibt `None`, `null`
/// oder leer wird `Some(None)` (leeren), ein Wert hat höchstens `max` Zeichen ([`hoechstens`]).
pub fn optional_max_tri(
    wert: Option<Option<String>>,
    feld: &str,
    max: usize,
) -> Result<Option<Option<String>>, AppError> {
    let w = trimme_tri(wert);
    if let Some(Some(w)) = &w {
        hoechstens(w, feld, max)?;
    }
    Ok(w)
}

/// Liest einen Enum-Wert über dessen `parse`; unbekannt → 400 mit `meldung` (LFH-267).
pub fn parse_enum<T>(
    parse: impl FnOnce(&str) -> Option<T>,
    wert: &str,
    meldung: impl Into<String>,
) -> Result<T, AppError> {
    parse(wert).ok_or_else(|| AppError::Validation(meldung.into()))
}

/// [`parse_enum`] für einen optionalen Wert: `None` ist immer zulässig.
pub fn parse_enum_opt<T>(
    parse: impl FnOnce(&str) -> Option<T>,
    wert: Option<&str>,
    meldung: impl Into<String>,
) -> Result<Option<T>, AppError> {
    wert.map(|w| parse_enum(parse, w, meldung)).transpose()
}

/// Koordinate als Paar: beide gesetzt oder beide leer, Breite −90…90, Länge −180…180. Beides
/// ist ein Zusammenhang bzw. Wertebereich → 422. Die Feldnamen stehen im Wortlaut.
pub fn pruefe_koordinate(
    lat: Option<f64>,
    lon: Option<f64>,
    lat_feld: &str,
    lon_feld: &str,
) -> Result<(), AppError> {
    if lat.is_some() != lon.is_some() {
        return Err(AppError::UnprocessableEntity(format!(
            "{lat_feld} und {lon_feld} müssen gemeinsam gesetzt oder gemeinsam leer sein"
        )));
    }
    if lat.is_some_and(|la| !(-90.0..=90.0).contains(&la)) {
        return Err(AppError::UnprocessableEntity(format!(
            "{lat_feld} muss zwischen -90 und 90 liegen"
        )));
    }
    if lon.is_some_and(|lo| !(-180.0..=180.0).contains(&lo)) {
        return Err(AppError::UnprocessableEntity(format!(
            "{lon_feld} muss zwischen -180 und 180 liegen"
        )));
    }
    Ok(())
}

/// Altwerte eines Lagewegs (LLH-1945): Position und taktisches Zeichen von Einheit, Fahrzeug und
/// Person, Fläche und Zeichen des Abschnitts. Je Feld der Wert zu Beginn der Handlung (Platzieren,
/// Ziehen, Zeichen wählen); fehlt = kein Vergleich, `null` = leer erwartet. Die Spalten heißen wie
/// die Felder (`crate::feld_cas`).
#[derive(Debug, Default, Deserialize)]
pub struct LageErwartet {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lon: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub flaeche_geojson: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub tz_fachaufgabe: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub tz_organisation: Option<Option<String>>,
}

impl LageErwartet {
    /// Prüft die Altwerte gegen den Patch und liefert sie für den Feld-CAS: die Koordinate nur als
    /// Paar, jedes Feld mit Altwert muss im Patch stehen (`im_patch` nennt die Felder, die der Weg
    /// kennt und die der Patch ändert; ein Feld, das der Weg nicht kennt, ist nie im Patch). Beides
    /// ist 422 (`feld_cas::pruefe_felder`).
    pub fn altwerte(
        &self,
        im_patch: &[(&'static str, bool)],
    ) -> Result<crate::feld_cas::ExpectedValues<'_>, AppError> {
        use crate::feld_cas::ExpectedValue::{Real, Text};
        let patch = |feld: &str| im_patch.iter().any(|(f, ja)| *f == feld && *ja);
        let felder = [
            ("lat", self.lat.is_some(), patch("lat")),
            ("lon", self.lon.is_some(), patch("lon")),
            (
                "flaeche_geojson",
                self.flaeche_geojson.is_some(),
                patch("flaeche_geojson"),
            ),
            (
                "tz_fachaufgabe",
                self.tz_fachaufgabe.is_some(),
                patch("tz_fachaufgabe"),
            ),
            (
                "tz_organisation",
                self.tz_organisation.is_some(),
                patch("tz_organisation"),
            ),
        ];
        crate::feld_cas::pruefe_felder(
            &felder,
            &[("lat", "lon", "erwartet trägt die Koordinate nur als Paar")],
        )?;
        let mut w = crate::feld_cas::ExpectedValues::new();
        w.push("lat", self.lat.map(Real));
        w.push("lon", self.lon.map(Real));
        w.push(
            "flaeche_geojson",
            self.flaeche_geojson.as_ref().map(|v| Text(v.as_deref())),
        );
        w.push(
            "tz_fachaufgabe",
            self.tz_fachaufgabe.as_ref().map(|v| Text(v.as_deref())),
        );
        w.push(
            "tz_organisation",
            self.tz_organisation.as_ref().map(|v| Text(v.as_deref())),
        );
        Ok(w)
    }
}

/// Wie [`trimme`], aber für Tri-State-PATCH-Felder (LFH-266/F12).
///
/// Die äußere `Option` (Feld im Patch enthalten?) bleibt erhalten, nur der Wert wird
/// getrimmt. Ein vorhandenes, aber leeres/whitespace-only Feld wird zu `Some(None)` — also
/// zum Leerwunsch, nicht zum Leerstring in der Spalte. Damit akzeptiert der Server sowohl
/// `null` als auch `""` als „leeren", was die Formulare im Frontend erheblich vereinfacht.
pub fn trimme_tri(s: Option<Option<String>>) -> Option<Option<String>> {
    s.map(|opt| opt.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
}

/// Liest ein optional-nullable PATCH-Feld als Tri-State: JSON-`null` → `Some(None)`
/// (explizit auf NULL setzen), fehlendes Feld → `None` (unverändert lassen). Trägt die
/// PATCH-null-vs-absent-Vertragssemantik — genau EINMAL definiert statt 10-fach kopiert.
pub fn deserialize_optional_field<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

/// Ein Body trägt noch einen umbenannten Feldnamen (LLH-1419; Muster LLH-1134,
/// `einsatz::verbindungen::lehne_altfelder_ab`): 400 statt stillem Verwerfen, damit ein Tab mit
/// altem Stand die Eingabe nicht verliert. `vorhanden` ist, ob der Body den Schlüssel trug (auch
/// `null`, deshalb als [`deserialize_optional_field`] mit `serde::de::IgnoredAny` lesen).
pub fn lehne_alten_feldnamen_ab(vorhanden: bool, alt: &str, neu: &str) -> Result<(), AppError> {
    if vorhanden {
        return Err(AppError::Validation(format!(
            "Das Feld „{alt}“ heißt jetzt „{neu}“ (Seite neu laden)"
        )));
    }
    Ok(())
}

/// Query-Filter `?ansicht=<id>` der ansichtsgebundenen Karten-Objekt-Listen (LFH-320):
/// die drei entitätslosen Layer (freies Zeichen, Zone, Hintergrundbild) filtern auf die
/// Objekte der Ansicht PLUS die ansichtslosen. Ohne Parameter (`None`) bleibt es bei „alles"
/// — für andere Module/Export. Einmal definiert statt dreifach kopiert.
#[derive(Debug, Deserialize)]
pub struct AnsichtFilter {
    pub ansicht: Option<i64>,
}

/// Baut den SSE-Ausgabe-Stream aus einem Live-Kanal-Empfänger: jede `LiveNachricht` wird zu
/// einem benannten SSE-Event; ein übergelaufener (lagged) Empfänger erhält ein
/// `lagged`/`resync`-Signal statt eines Stream-Abbruchs — der Client resynct dann per GET.
///
/// `fuer` ist der per-Abonnent-Filter (F01/LFH-227, LLH-1207): er liefert die Nachricht, wie
/// diese Verbindung sie sieht, oder `None` (Modul-Gate, Empfängerliste,
/// [`LiveNachricht::fuer`]). Der LiveHub bleibt ein auth-freier Dumb-Transport, die
/// Berechtigung wirkt hier — pro Verbindung. Kontroll-Events (lagged/resync) passieren immer,
/// sonst hinge der Resync.
pub fn sse_event_stream(
    rx: Receiver<LiveNachricht>,
    fuer: impl Fn(LiveNachricht) -> Option<LiveNachricht>,
) -> impl Stream<Item = Result<Event, Infallible>> {
    BroadcastStream::new(rx).filter_map(move |res| match res {
        // Nicht erlaubtes Modul oder fremder Empfänger → die Nachricht verlässt den Server nicht.
        // `.id(...)` setzt die SSE-`id:`-Zeile → der Browser schickt sie beim
        // Auto-Reconnect als `Last-Event-ID` zurück (F14/LFH-263).
        Ok(n) => fuer(n).map(|n| {
            Ok(Event::default()
                .id(n.id)
                .event(n.event.as_str())
                .data(n.data))
        }),
        Err(_) => Some(Ok(Event::default()
            .event(LiveEvent::Lagged.as_str())
            .data("resync"))),
    })
}

/// Baut den SSE-Stromteil der Org-Ereignisse (LFH-734) für einen Abonnenten.
///
/// Gefiltert wird hier, pro Verbindung, gegen den Schnappschuss `abonnent`
/// ([`OrgAbonnent::sieht`]). Org-Ereignisse gehen **ohne** `id:` hinaus: so bleibt die
/// `Last-Event-ID` des Browsers die des letzten Einsatz-Ereignisses, und der Replay des
/// Einsatz-Kanals bleibt unberührt (LFH-734, design.md D4). Ein Überlauf wird wie im Einsatz-Kanal zu
/// `lagged`, der Client lädt dann alles nach.
pub fn sse_org_stream(
    rx: Receiver<OrgNachricht>,
    abonnent: OrgAbonnent,
) -> impl Stream<Item = Result<Event, Infallible>> {
    BroadcastStream::new(rx).filter_map(move |res| match res {
        Ok(n) if abonnent.sieht(&n) => {
            Some(Ok(Event::default().event(n.event.as_str()).data(n.daten())))
        }
        Ok(_) => None,
        Err(_) => Some(Ok(Event::default()
            .event(LiveEvent::Lagged.as_str())
            .data("resync"))),
    })
}

/// Präsenz eines Einsatzes für eine Verbindung (LLH-1946, Entwurf D2): ohne `id:` und ohne
/// Replay, am Ring vorbei. Zuerst der Stand beim Verbinden (`start`, nur wenn er für diese
/// Verbindung etwas zeigt: der Client leert seinen Stand bei jedem Öffnen selbst), danach jeder
/// geänderte Stand dieses Einsatzes, gefiltert je Eintrag
/// über das Bezugsereignis ([`crate::live::praesenz::PraesenzStand::fuer`]). Ein leerer Stand geht
/// nur hinaus, wenn der zuletzt gesendete nicht leer war; so erfährt die Verbindung von Änderungen,
/// die sie nicht sehen darf, nichts. Nach `Lagged` liest er den Stand über `aktuell` nach: der
/// Kanal ist einsatzübergreifend, eine verdrängte Änderung dieses Einsatzes käme sonst nie an.
pub fn sse_praesenz_stream(
    start: crate::live::praesenz::PraesenzStand,
    rx: Receiver<crate::live::praesenz::PraesenzStand>,
    erlaubt: std::collections::HashSet<&'static str>,
    aktuell: impl Fn() -> crate::live::praesenz::PraesenzStand,
) -> impl Stream<Item = Result<Event, Infallible>> {
    let einsatz_id = start.einsatz_id;
    let erster = start.fuer(&erlaubt);
    let mut zuletzt_leer = erster.eintraege.is_empty();
    let anfang: Option<Result<Event, Infallible>> =
        (!zuletzt_leer).then(|| Ok(praesenz_ereignis(&erster)));
    let rest = BroadcastStream::new(rx).filter_map(move |res| {
        let stand = match res {
            Ok(s) if s.einsatz_id == einsatz_id => s,
            Ok(_) => return None,
            Err(_) => aktuell(),
        };
        let sichtbar = stand.fuer(&erlaubt);
        let leer = sichtbar.eintraege.is_empty();
        if leer && zuletzt_leer {
            return None;
        }
        zuletzt_leer = leer;
        Some(Ok(praesenz_ereignis(&sichtbar)))
    });
    tokio_stream::iter(anfang).chain(rest)
}

fn praesenz_ereignis(stand: &crate::live::praesenz::PraesenzStand) -> Event {
    Event::default()
        .event(LiveEvent::Praesenz.as_str())
        .data(serde_json::to_string(stand).unwrap_or_else(|_| "{}".into()))
}

/// Liest den `Last-Event-ID`-Request-Header (roh) für den Replay-Resync (F14/LFH-263).
/// Der Browser sendet ihn beim EventSource-Auto-Reconnect automatisch mit.
pub fn last_event_id(headers: &HeaderMap) -> Option<String> {
    headers
        .get(HeaderName::from_static("last-event-id"))
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
}

/// Wire-Name des Kontroll-Ereignisses, das die Position eines Einsatz-Stroms trägt (LFH-922).
/// Kein [`LiveEvent`]: es gehört keinem Modul, läuft an jedem Filter vorbei und löst keinen
/// Abgleich aus; der Client hört es nur in `frontend/src/live/liveVerbindung.ts`.
pub const POSITION_EREIGNIS: &str = "position";

/// Wire-Name des Lebenszeichens jedes Live-Stroms (LLH-1935, Change `l39v43md-sse-herzschlag`,
/// design.md D2). Wie [`POSITION_EREIGNIS`] ein Kontroll-Ereignis, kein [`LiveEvent`]: ohne
/// `id:`, ohne Modul, ohne Abgleich. Takt und Strom: [`crate::live::strom::mit_heartbeat`]; der
/// Client hört es nur in `frontend/src/live/liveVerbindung.ts`.
pub const HEARTBEAT_EREIGNIS: &str = "heartbeat";

/// Baut den SSE-Ausgabe-Stream mit vorangestelltem Replay (F14/LFH-263): verpasste
/// Nachrichten (`Replay::Events`) werden VOR dem Live-Kanal ausgeliefert; eine `Luecke`
/// (Ring-Overflow / Neustart) sendet genau ein `lagged`/`resync`-Signal (Client resynct per
/// GET); ohne Replay (`Keine`) nur der Live-Kanal.
/// Der Filter `fuer` (Modul-Gate und Empfängerliste, [`LiveNachricht::fuer`]) greift
/// auf BEIDEN Wegen — Replay-Prefix und Live-Tail. Sonst wäre ein Reconnect mit `Last-Event-ID`
/// ein Bypass des Gates (F01/LFH-227) bzw. ein Weg zu fremden Benachrichtigungen (LLH-1207).
///
/// Nach dem Replay folgt die `position` des Abonnements als Kontroll-Ereignis
/// [`POSITION_EREIGNIS`] mit `id:` und Daten (LFH-922, design.md D4): erst ein Frame mit Daten
/// setzt die `Last-Event-ID` in jeder Engine (WebKit übernimmt die `id` eines Frames ohne Daten
/// nicht), und der Client erfährt so, dass der Server ab hier nachliefern kann. Die Position deckt
/// auch Nachrichten ab, die der Filter verschluckt hat.
pub fn sse_stream_mit_replay(
    replay: Replay,
    rx: Receiver<LiveNachricht>,
    position: String,
    fuer: impl Fn(LiveNachricht) -> Option<LiveNachricht>,
) -> impl Stream<Item = Result<Event, Infallible>> {
    let mut prefix: Vec<Result<Event, Infallible>> = match replay {
        Replay::Keine => Vec::new(),
        Replay::Events(nachrichten) => nachrichten
            .into_iter()
            .filter_map(&fuer)
            .map(|n| {
                Ok(Event::default()
                    .id(n.id)
                    .event(n.event.as_str())
                    .data(n.data))
            })
            .collect(),
        Replay::Luecke => vec![Ok(Event::default()
            .event(LiveEvent::Lagged.as_str())
            .data("resync"))],
    };
    prefix.push(Ok(Event::default()
        .id(position)
        .event(POSITION_EREIGNIS)
        .data("{}")));
    tokio_stream::iter(prefix).chain(sse_event_stream(rx, fuer))
}

/// Verteilt die ETB-Einträge einer Route nach dem Commit, je ID (LLH-1976, `src/AGENTS.md`,
/// „Backend — ETB live verteilen“). Die IDs kommen aus der `write_retry!`-Closure, nie aus
/// einem Vec außerhalb: die Closure läuft bei `SQLITE_BUSY` erneut.
pub fn etb_verteilen(state: &AppState, einsatz_id: i64, etb_ids: impl IntoIterator<Item = i64>) {
    for etb_id in etb_ids {
        state.live.publiziere(einsatz_id, etb_id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    fn meldung(e: AppError) -> String {
        match e {
            AppError::Validation(m) => m,
            andere => panic!("400 erwartet, war {andere:?}"),
        }
    }

    #[test]
    fn pflicht_max_nimmt_genau_max_und_lehnt_eins_mehr_ab() {
        assert_eq!(pflicht_max(&"x".repeat(5), "Inhalt", 5).unwrap(), "xxxxx");
        assert_eq!(
            meldung(pflicht_max(&"x".repeat(6), "Inhalt", 5).unwrap_err()),
            "Inhalt darf höchstens 5 Zeichen lang sein"
        );
    }

    #[test]
    fn grenze_zaehlt_zeichen_nach_dem_trimmen() {
        // Ein „ä“ ist ein Zeichen, auch wenn es zwei Bytes hat; Rand-Leerraum zählt nicht.
        assert_eq!(
            pflicht_max(&format!("  {}  ", "ä".repeat(3)), "Ort", 3).unwrap(),
            "äää"
        );
        assert!(pflicht_max("äääa", "Ort", 3).is_err());
    }

    #[test]
    fn pflicht_max_lehnt_leer_wie_pflicht_ab() {
        assert_eq!(
            meldung(pflicht_max("   ", "Von", 5).unwrap_err()),
            "Von darf nicht leer sein"
        );
    }

    #[test]
    fn optional_max_laesst_leer_als_none_und_prueft_sonst() {
        assert_eq!(optional_max(None, "Notiz", 3).unwrap(), None);
        assert_eq!(optional_max(Some("  ".into()), "Notiz", 3).unwrap(), None);
        assert_eq!(
            optional_max(Some(" abc ".into()), "Notiz", 3).unwrap(),
            Some("abc".into())
        );
        assert_eq!(
            meldung(optional_max(Some("abcd".into()), "Notiz", 3).unwrap_err()),
            "Notiz darf höchstens 3 Zeichen lang sein"
        );
    }

    #[test]
    fn optional_max_tri_unterscheidet_absent_leeren_und_setzen() {
        assert_eq!(optional_max_tri(None, "Notiz", 3).unwrap(), None);
        assert_eq!(
            optional_max_tri(Some(None), "Notiz", 3).unwrap(),
            Some(None)
        );
        assert_eq!(
            optional_max_tri(Some(Some("  ".into())), "Notiz", 3).unwrap(),
            Some(None)
        );
        assert_eq!(
            optional_max_tri(Some(Some(" äöü ".into())), "Notiz", 3).unwrap(),
            Some(Some("äöü".into()))
        );
        assert_eq!(
            meldung(optional_max_tri(Some(Some("abcd".into())), "Notiz", 3).unwrap_err()),
            "Notiz darf höchstens 3 Zeichen lang sein"
        );
    }

    #[test]
    fn pflicht_max_tri_laesst_absentes_feld_in_ruhe() {
        assert_eq!(pflicht_max_tri(None, "Ort", 3).unwrap(), None);
        assert_eq!(
            pflicht_max_tri(Some(" ab "), "Ort", 3).unwrap(),
            Some("ab".into())
        );
        assert!(pflicht_max_tri(Some("   "), "Ort", 3).is_err());
        assert!(pflicht_max_tri(Some("abcd"), "Ort", 3).is_err());
    }

    fn fassung_aus(werte: &[&str]) -> Result<Fassung, AppError> {
        FassungParam(werte.iter().map(|w| w.to_string()).collect()).fassung()
    }

    #[test]
    fn fassung_kennt_vorschau_und_grossansicht() {
        assert_eq!(fassung_aus(&[]).unwrap(), Fassung::Bereinigt);
        assert_eq!(fassung_aus(&["bereinigt"]).unwrap(), Fassung::Bereinigt);
        assert_eq!(fassung_aus(&["original"]).unwrap(), Fassung::Original);
        assert_eq!(fassung_aus(&["vorschau"]).unwrap(), Fassung::Vorschau);
        assert_eq!(
            fassung_aus(&["grossansicht"]).unwrap(),
            Fassung::Grossansicht
        );
    }

    #[test]
    fn unbekannte_oder_doppelte_fassung_ist_400_und_nennt_alle_werte() {
        let AppError::Validation(m) = fassung_aus(&["roh"]).unwrap_err() else {
            panic!("400 erwartet");
        };
        for wert in ["bereinigt", "original", "vorschau", "grossansicht"] {
            assert!(m.contains(wert), "{m}");
        }
        assert!(matches!(
            fassung_aus(&["vorschau", "grossansicht"]),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn trimme_macht_leer_und_whitespace_zu_none() {
        assert_eq!(trimme(None), None);
        assert_eq!(trimme(Some(String::new())), None);
        assert_eq!(trimme(Some("   ".to_string())), None);
        assert_eq!(
            trimme(Some("  Wert  ".to_string())),
            Some("Wert".to_string())
        );
    }

    #[test]
    fn offline_queue_benutzer_ist_optional_aber_strikt_gebunden() {
        let konto = crate::auth::Benutzer {
            id: 7,
            org_id: 1,
            anzeigename: "Test".into(),
            benutzername: "test".into(),
            passwort_hash: String::new(),
            system_rolle: crate::auth::SystemRolle::Keiner,
            org_rolle: crate::auth::OrgRolle::Keine,
            aktiv: true,
            erstellt_at: String::new(),
            neue_oberflaeche: false,
            konto_kennung: None,
        };
        let mut headers = HeaderMap::new();
        assert!(fordere_offline_queue_benutzer(&headers, &konto).is_ok());

        headers.insert(
            HeaderName::from_static(OFFLINE_QUEUE_BENUTZER_ID_HEADER),
            "7".parse().unwrap(),
        );
        assert!(fordere_offline_queue_benutzer(&headers, &konto).is_ok());

        headers.insert(
            HeaderName::from_static(OFFLINE_QUEUE_BENUTZER_ID_HEADER),
            "8".parse().unwrap(),
        );
        assert!(matches!(
            fordere_offline_queue_benutzer(&headers, &konto),
            Err(AppError::OfflineQueueBenutzerMismatch)
        ));

        headers.insert(
            HeaderName::from_static(OFFLINE_QUEUE_BENUTZER_ID_HEADER),
            "keine-id".parse().unwrap(),
        );
        assert!(matches!(
            fordere_offline_queue_benutzer(&headers, &konto),
            Err(AppError::OfflineQueueBenutzerMismatch)
        ));
    }

    /// LLH-2205: der Instanz-Kopf ist optional, aber strikt; ohne bekannte Instanzkennung (Tests
    /// ohne `main`) wird er nicht geprüft.
    #[test]
    fn offline_queue_instanz_ist_optional_aber_strikt_gebunden() {
        use crate::instanz::identitaet::speicher_kennung;
        let instanz = "00000000-0000-4000-8000-000000000000";
        let mut headers = HeaderMap::new();
        assert!(pruefe_offline_queue_instanz(&headers, Some(instanz), None).is_ok());

        headers.insert(
            HeaderName::from_static(OFFLINE_QUEUE_INSTANZ_HEADER),
            speicher_kennung(instanz).parse().unwrap(),
        );
        assert!(pruefe_offline_queue_instanz(&headers, Some(instanz), None).is_ok());
        assert!(pruefe_offline_queue_instanz(&headers, None, None).is_ok());

        headers.insert(
            HeaderName::from_static(OFFLINE_QUEUE_INSTANZ_HEADER),
            "fremd".parse().unwrap(),
        );
        assert!(matches!(
            pruefe_offline_queue_instanz(&headers, Some(instanz), Some("konto")),
            Err(AppError::OfflineQueueInstanzMismatch)
        ));
        assert!(pruefe_offline_queue_instanz(&headers, None, Some("konto")).is_ok());
    }

    /// LLH-2378: Eine Vormerkung des gelöschten Kontos trägt dessen Speicherkennung. Das neue
    /// Konto mit derselben ID schreibt sie nicht (412); seine eigene Kennung und, im Übergang,
    /// die instanzweite von vor LLH-2378 gehen durch.
    #[test]
    fn offline_queue_instanz_trennt_konten_gleicher_id() {
        use crate::instanz::identitaet::{speicher_kennung, speicher_kennung_konto};
        let instanz = "00000000-0000-4000-8000-000000000000";
        let geloescht = "11111111-1111-4111-8111-111111111111";
        let neu = "22222222-2222-4222-8222-222222222222";
        let mit = |kennung: String| {
            let mut h = HeaderMap::new();
            h.insert(
                HeaderName::from_static(OFFLINE_QUEUE_INSTANZ_HEADER),
                kennung.parse().unwrap(),
            );
            h
        };
        assert!(matches!(
            pruefe_offline_queue_instanz(
                &mit(speicher_kennung_konto(instanz, geloescht)),
                Some(instanz),
                Some(neu)
            ),
            Err(AppError::OfflineQueueInstanzMismatch)
        ));
        assert!(pruefe_offline_queue_instanz(
            &mit(speicher_kennung_konto(instanz, neu)),
            Some(instanz),
            Some(neu)
        )
        .is_ok());
        assert!(pruefe_offline_queue_instanz(
            &mit(speicher_kennung(instanz)),
            Some(instanz),
            Some(neu)
        )
        .is_ok());
        // Ohne Konto-Kennung (Abfrage ohne die Spalte) zählt nur die instanzweite.
        assert!(matches!(
            pruefe_offline_queue_instanz(
                &mit(speicher_kennung_konto(instanz, neu)),
                Some(instanz),
                None
            ),
            Err(AppError::OfflineQueueInstanzMismatch)
        ));
    }

    #[derive(Deserialize)]
    struct Patch {
        #[serde(default, deserialize_with = "deserialize_optional_field")]
        feld: Option<Option<i64>>,
    }

    #[test]
    fn deserialize_optional_field_unterscheidet_null_von_absent() {
        // Fehlendes Feld → None (PATCH lässt unverändert).
        let p: Patch = serde_json::from_str("{}").unwrap();
        assert_eq!(p.feld, None);
        // Explizites JSON-null → Some(None) (PATCH setzt auf NULL).
        let p: Patch = serde_json::from_str(r#"{"feld": null}"#).unwrap();
        assert_eq!(p.feld, Some(None));
        // Konkreter Wert → Some(Some(v)).
        let p: Patch = serde_json::from_str(r#"{"feld": 42}"#).unwrap();
        assert_eq!(p.feld, Some(Some(42)));
    }

    fn inm(wert: &str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(header::IF_NONE_MATCH, wert.parse().unwrap());
        h
    }

    #[test]
    fn if_none_match_matcht_exakt_stern_und_liste() {
        let etag = etag_von("a".repeat(64).as_str());
        // Exakter Treffer.
        assert!(if_none_match_matcht(&inm(&etag), &etag));
        // Wildcard.
        assert!(if_none_match_matcht(&inm("*"), &etag));
        // Kommaliste mit Treffer.
        assert!(if_none_match_matcht(
            &inm(&format!("\"other\", {etag}")),
            &etag
        ));
        // Kein Treffer.
        assert!(!if_none_match_matcht(&inm("\"deadbeef\""), &etag));
        // Fehlender Header.
        assert!(!if_none_match_matcht(&HeaderMap::new(), &etag));
    }

    /// `If-None-Match` vergleicht schwach (RFC 9110 §13.1.2, LFH-594): ein komprimierender
    /// Vorschaltserver schwächt den ETag ab, der Browser schickt `W/"…"` zurück.
    #[test]
    fn if_none_match_vergleicht_schwach() {
        let etag = etag_von("b".repeat(64).as_str());
        assert!(if_none_match_matcht(&inm(&format!("W/{etag}")), &etag));
        assert!(if_none_match_matcht(
            &inm(&format!("\"other\", W/{etag}")),
            &etag
        ));
        // Schwach heißt nicht beliebig: ein anderer Wert bleibt kein Treffer.
        assert!(!if_none_match_matcht(&inm("W/\"deadbeef\""), &etag));
    }

    #[test]
    fn last_event_id_liest_header_oder_none() {
        let mut h = HeaderMap::new();
        assert_eq!(last_event_id(&h), None);
        h.insert(
            HeaderName::from_static("last-event-id"),
            "42-7".parse().unwrap(),
        );
        assert_eq!(last_event_id(&h), Some("42-7".to_string()));
    }

    /// Sender fallen lassen → der Live-Kanal endet sofort, wir sehen nur das Prefix.
    fn leerer_rx() -> Receiver<LiveNachricht> {
        let (tx, rx) = tokio::sync::broadcast::channel::<LiveNachricht>(4);
        drop(tx);
        rx
    }

    fn nachricht(id: &str, event: LiveEvent) -> LiveNachricht {
        LiveNachricht {
            id: id.into(),
            event,
            data: "x".into(),
            empfaenger: None,
        }
    }

    /// Filter, der alles durchlässt (für die Tests der Replay-Mechanik).
    fn alles(n: LiveNachricht) -> Option<LiveNachricht> {
        Some(n)
    }

    /// Nach `Lagged` liest der Präsenz-Teilstrom den aktuellen Stand nach (Review 19.11.2026,
    /// Befund 2): der Kanal ist einsatzübergreifend, die verdrängte Änderung dieses Einsatzes kommt
    /// sonst nie an.
    #[tokio::test]
    async fn praesenz_stream_liest_nach_lagged_den_stand_nach() {
        use crate::live::praesenz::{PraesenzEintrag, PraesenzObjekt, PraesenzStand};
        let stand = |einsatz_id: i64, n: usize| PraesenzStand {
            einsatz_id,
            eintraege: (0..n)
                .map(|i| PraesenzEintrag {
                    objekt: PraesenzObjekt::Einsatz,
                    einheit_id: None,
                    felder: vec!["stichwort".into()],
                    benutzer_id: i as i64,
                    von: "A".into(),
                    fenster: "f".into(),
                })
                .collect(),
        };
        let (tx, rx) = tokio::sync::broadcast::channel(2);
        // Die Änderung an Einsatz 1 wird von Einsatz 2 verdrängt; danach schließt der Kanal.
        tx.send(stand(1, 1)).unwrap();
        for _ in 0..3 {
            tx.send(stand(2, 1)).unwrap();
        }
        drop(tx);
        let frames: Vec<_> = sse_praesenz_stream(
            stand(1, 0),
            rx,
            std::collections::HashSet::new(),
            move || stand(1, 1),
        )
        .collect()
        .await;
        assert_eq!(
            frames.len(),
            1,
            "leerer Stand beim Verbinden nicht, dann der nachgelesene Stand nach Lagged"
        );
    }

    #[tokio::test]
    async fn sse_stream_mit_replay_praefixt_nach_replay_art() {
        let n = |id: &str| nachricht(id, LiveEvent::Etb);

        let p = || "1-2".to_string();
        let keine: Vec<_> = sse_stream_mit_replay(Replay::Keine, leerer_rx(), p(), alles)
            .collect()
            .await;
        assert_eq!(keine.len(), 1, "Keine → nur die Position");

        let events: Vec<_> = sse_stream_mit_replay(
            Replay::Events(vec![n("1-1"), n("1-2")]),
            leerer_rx(),
            p(),
            alles,
        )
        .collect()
        .await;
        assert_eq!(
            events.len(),
            3,
            "Events → je verpasste Nachricht ein Event, dann die Position"
        );

        let luecke: Vec<_> = sse_stream_mit_replay(Replay::Luecke, leerer_rx(), p(), alles)
            .collect()
            .await;
        assert_eq!(
            luecke.len(),
            2,
            "Luecke → genau ein lagged/resync-Event, dann die Position"
        );
    }

    /// F01/LFH-227: der Modul-Filter muss den **Replay-Prefix** genauso greifen wie den
    /// Live-Tail — sonst wäre ein Reconnect mit `Last-Event-ID` der Bypass des Gates.
    #[tokio::test]
    async fn replay_prefix_wird_gefiltert() {
        let verpasst = vec![
            nachricht("1-1", LiveEvent::Etb),
            nachricht("1-2", LiveEvent::Chat),
            nachricht("1-3", LiveEvent::Etb),
        ];
        let nur_etb: Vec<_> =
            sse_stream_mit_replay(Replay::Events(verpasst), leerer_rx(), "1-3".into(), |n| {
                (n.event == LiveEvent::Etb).then_some(n)
            })
            .collect()
            .await;
        assert_eq!(
            nur_etb.len(),
            3,
            "nur die etb-Nachrichten dürfen im Replay ankommen (plus die Position)"
        );
    }

    /// Ein `Luecke`-Resync ist ein Kontroll-Event: es passiert auch einen Filter,
    /// der jedes Fach-Modul verbietet — sonst hinge der Client im Stale-Zustand.
    #[tokio::test]
    async fn lagged_kontroll_event_passiert_jeden_filter() {
        let luecke: Vec<_> =
            sse_stream_mit_replay(Replay::Luecke, leerer_rx(), "1-1".into(), |_| None)
                .collect()
                .await;
        assert_eq!(
            luecke.len(),
            2,
            "lagged/resync und die Position müssen immer durchgehen"
        );
    }

    /// Der Live-Tail filtert ebenfalls — hier über den echten Broadcast-Kanal.
    #[tokio::test]
    async fn live_tail_wird_gefiltert() {
        let (tx, rx) = tokio::sync::broadcast::channel::<LiveNachricht>(8);
        tx.send(nachricht("1-1", LiveEvent::Chat)).unwrap();
        tx.send(nachricht("1-2", LiveEvent::Etb)).unwrap();
        tx.send(nachricht("1-3", LiveEvent::Chat)).unwrap();
        drop(tx);

        let nur_chat: Vec<_> = sse_event_stream(rx, |n| (n.event == LiveEvent::Chat).then_some(n))
            .collect()
            .await;
        assert_eq!(nur_chat.len(), 2, "nur die chat-Nachrichten dürfen durch");
    }

    // ── Meldezeitpunkt und client_id (aus `routes/betreuung.rs` gehoben, LLH-1075) ──

    fn t(s: &str) -> chrono::DateTime<chrono::Utc> {
        crate::zeit::parse_utc(s).unwrap()
    }

    #[test]
    fn zukunft_bis_60_s_toleriert_und_auf_jetzt_geklemmt_ab_61_s_400() {
        let jetzt = t("2026-09-23 12:00:00");
        // LFH-680: toleriert heißt nicht übernommen. Gespeichert wird `jetzt`, sonst wäre die
        // Meldung sofort „aktuell“, fehlte aber bis zu 60 s in der Kopfzahl „jetzt“.
        assert_eq!(
            meldezeitpunkt(Some("2026-09-23 12:01:00"), jetzt).unwrap(),
            "2026-09-23 12:00:00"
        );
        assert_eq!(
            meldezeitpunkt(Some("2026-09-23 12:00:01"), jetzt).unwrap(),
            "2026-09-23 12:00:00"
        );
        assert_eq!(
            meldezeitpunkt(Some("2026-09-23 12:01:01"), jetzt)
                .unwrap_err()
                .status(),
            StatusCode::BAD_REQUEST
        );
        // Mit Zone: 14:01:01+02:00 ist 12:01:01 UTC, also 61 s voraus.
        assert_eq!(
            meldezeitpunkt(Some("2026-09-23T14:01:01+02:00"), jetzt)
                .unwrap_err()
                .status(),
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            meldezeitpunkt(Some("2026-09-23T14:00:00+02:00"), jetzt).unwrap(),
            "2026-09-23 12:00:00",
            "normalisiert auf UTC"
        );
    }

    #[test]
    fn fehlender_zeitpunkt_ist_jetzt_unlesbarer_400() {
        let jetzt = t("2026-09-23 12:00:00");
        assert_eq!(meldezeitpunkt(None, jetzt).unwrap(), "2026-09-23 12:00:00");
        assert_eq!(
            meldezeitpunkt(Some("  "), jetzt).unwrap(),
            "2026-09-23 12:00:00"
        );
        assert_eq!(
            meldezeitpunkt(Some("gestern"), jetzt).unwrap_err().status(),
            StatusCode::BAD_REQUEST
        );
        // Vergangenheit ist erlaubt (nachgetragene Meldung).
        assert_eq!(
            meldezeitpunkt(Some("2026-09-22 09:30:00"), jetzt).unwrap(),
            "2026-09-22 09:30:00"
        );
    }

    #[test]
    fn erfassungszeitpunkt_kappt_zukunft_und_anlegen() {
        let jetzt = t("2026-10-18 14:20:00");
        let angelegt = "2026-10-18 14:00:00";
        // Mehr als 60 s in der Zukunft: 400, nichts wird gespeichert.
        assert_eq!(
            erfassungszeitpunkt(Some("2026-10-18 14:21:01"), jetzt, angelegt)
                .unwrap_err()
                .status(),
            StatusCode::BAD_REQUEST
        );
        // Höchstens 60 s in der Zukunft: jetzt.
        assert_eq!(
            erfassungszeitpunkt(Some("2026-10-18 14:21:00"), jetzt, angelegt).unwrap(),
            "2026-10-18 14:20:00"
        );
        // Vor dem Anlegen der Person: auf das Anlegen gekappt.
        assert_eq!(
            erfassungszeitpunkt(Some("2026-10-18 13:50:00"), jetzt, angelegt).unwrap(),
            "2026-10-18 14:00:00"
        );
        // Dazwischen: übernommen (Nachsichtung von vor 10 Minuten).
        assert_eq!(
            erfassungszeitpunkt(Some("2026-10-18 14:10:00"), jetzt, angelegt).unwrap(),
            "2026-10-18 14:10:00"
        );
        // Ohne Angabe: jetzt.
        assert_eq!(
            erfassungszeitpunkt(None, jetzt, angelegt).unwrap(),
            "2026-10-18 14:20:00"
        );
        assert_eq!(
            erfassungszeitpunkt(Some(" "), jetzt, angelegt).unwrap(),
            "2026-10-18 14:20:00"
        );
    }

    #[test]
    fn durchfuehrungszeitpunkt_hat_keine_untergrenze_nur_die_zukunft_ist_400() {
        let jetzt = t("2026-10-18 14:20:00");
        // Tourniquet am Fundort, vor der Registrierung: übernommen.
        assert_eq!(
            durchfuehrungszeitpunkt(Some("2026-10-18 13:50:00"), jetzt).unwrap(),
            "2026-10-18 13:50:00"
        );
        // Vor dem Einsatzbeginn (13:30), auch Tage davor: ungewöhnlich, aber angenommen
        // (LLH-2423). Die Rückfrage stellt das Paneel.
        assert_eq!(
            durchfuehrungszeitpunkt(Some("2026-10-18 13:29:59"), jetzt).unwrap(),
            "2026-10-18 13:29:59"
        );
        assert_eq!(
            durchfuehrungszeitpunkt(Some("2026-10-15 08:00:00"), jetzt).unwrap(),
            "2026-10-15 08:00:00"
        );
        // Obere Grenze wie überall: mehr als 60 s Zukunft 400, sonst jetzt.
        assert_eq!(
            durchfuehrungszeitpunkt(Some("2026-10-18 14:21:01"), jetzt)
                .unwrap_err()
                .status(),
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            durchfuehrungszeitpunkt(Some("2026-10-18 14:21:00"), jetzt).unwrap(),
            "2026-10-18 14:20:00"
        );
        assert_eq!(
            durchfuehrungszeitpunkt(None, jetzt).unwrap(),
            "2026-10-18 14:20:00"
        );
    }

    #[test]
    fn client_id_getrimmt_leer_fehlt_ueber_64_400() {
        assert_eq!(parse_client_id(None).unwrap(), None);
        assert_eq!(parse_client_id(Some("  ")).unwrap(), None);
        assert_eq!(
            parse_client_id(Some(" a1 ")).unwrap().as_deref(),
            Some("a1")
        );
        assert!(parse_client_id(Some(&"x".repeat(64))).is_ok());
        assert_eq!(
            parse_client_id(Some(&"x".repeat(65))).unwrap_err().status(),
            StatusCode::BAD_REQUEST
        );
    }
}
