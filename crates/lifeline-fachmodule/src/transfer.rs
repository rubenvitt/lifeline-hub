//! Grenzen für große Transfers (LFH-938).
//!
//! Uploads und Voll-BLOB-Downloads stehen in [`crate::zulassung::OHNE_ZULASSUNGSGRENZE`]: das
//! 60-s-Budget kappte einen Upload über eine langsame Funkstrecke, und der 256er-Cap würde von
//! ihnen aufgezehrt. Damit sie nicht ungeschützt bleiben, tritt dieses Modul an deren Stelle:
//!
//! * **Upload-Grenze** — EINE Semaphore für alle Upload-Routen ([`MAX_GLEICHZEITIGE_UPLOADS`]
//!   Plätze). Ist kein Platz frei, kommt sofort 503 mit `Retry-After` (Lastabwurf wie in
//!   [`crate::zulassung`]). Jede hochgeladene Datei liegt im Handler mehrfach im Speicher; die
//!   Grenze deckelt diese Spitze unabhängig von der Zahl der Verbindungen.
//! * **Download-Grenze** — je Route [`MAX_GLEICHZEITIGE_DOWNLOADS`] Plätze, auf die gewartet
//!   wird. Der Platz reist im Response-Body ([`GebundenerBody`]) und wird erst frei, wenn der
//!   Body ganz gesendet oder verworfen ist. `tower`s `ConcurrencyLimit` gab ihn schon frei, sobald
//!   der Handler antwortete, also bevor der 25-MiB-Puffer geschrieben war.
//! * **Mindestdurchsatz** (LLH-2188, [`DURCHSATZ_FENSTER`], [`MINDEST_BYTES_JE_FENSTER`]) —
//!   ein Upload, der in einem Fenster weniger liefert, endet mit 408 (nicht mit dem 400 des
//!   Multipart-Extractors). Gezählt wird nur die Zeit, in der der Handler auf den Client wartet.
//!   Ein Upload über dem Mindestdurchsatz darf beliebig lange dauern; ein Tröpfeln von einem
//!   Byte je Minute hält keinen Platz mehr fest.
//! * **Leerlauf-Frist** ([`LEERLAUF_FRIST`]) — ein Download, dessen Client so lange nichts
//!   abnimmt, gibt Puffer und Platz frei.

use crate::error::AppError;
use axum::{
    body::{Body, Bytes},
    extract::{Request, State},
    http::{header, HeaderValue, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
};
use http_body::{Body as HttpBody, Frame, SizeHint};
use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::task::{Context, Poll};
use std::time::Duration;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::time::{Instant, Sleep};

/// Body-Grenze jeder Upload-Route: etwas über der Dateigrenze von 25 MiB, für den
/// Multipart-Rahmen. `tests/zulassung_guard.rs` verlangt für jede Route mit einer Grenze über
/// 4 MiB einen Eintrag in der Ausnahmeliste und die Upload-Grenze.
pub const UPLOAD_BODY_MAX: usize = 26 * 1024 * 1024;

/// Größter Archivblock, den die Verwaltung annimmt (LLH-1711, design.md D5); größere spielt der
/// Befehl `archiv einspielen` ein.
pub const ARCHIV_BLOCK_MAX: usize = 256 * 1024 * 1024;

/// Body-Grenze des Einspielens: der Block und Raum für Schlüssel, Passphrase und Multipart-Köpfe.
pub const ARCHIV_BLOCK_BODY_MAX: usize = 256 * 1024 * 1024 + 128 * 1024;

/// Plätze der gemeinsamen Upload-Grenze. Pi-tauglich: je Upload liegen bis zu vier Kopien der
/// Datei im Speicher (Multipart-Puffer, Prüfung, sqlx- und SQLite-Kopie beim Binden), bei vier
/// Plätzen also höchstens rund 400 MiB.
pub const MAX_GLEICHZEITIGE_UPLOADS: usize = 4;

/// Plätze eines Kontos in der Upload-Grenze (LLH-2188, DATEI-07): ein Konto mit zwei laufenden
/// Uploads belegt keinen weiteren gemeinsamen Platz, langsame Uploads einer Person sperren so
/// nicht die Uploads aller anderen. Zwei statt einem, damit ein zweiter Tab oder die
/// Offline-Nachsendung neben einer Erfassung durchgeht.
pub const MAX_UPLOADS_JE_KONTO: usize = 2;

/// Plätze je Download-Route. Ein Platz hält einen ganzen BLOB (bis 25 MiB) im Speicher, bis der
/// Client ihn abgenommen hat.
pub const MAX_GLEICHZEITIGE_DOWNLOADS: usize = 16;

/// So lange darf ein Download ohne Abnahme bleiben. Großzügig: auch eine überlastete
/// Funkzelle nimmt binnen einer Minute das nächste Stück ab.
pub const LEERLAUF_FRIST: Duration = Duration::from_secs(60);

/// Fenster des Upload-Durchsatzes (LLH-2188).
pub const DURCHSATZ_FENSTER: Duration = Duration::from_secs(60);

/// Mindestens so viele Bytes muss ein Upload je [`DURCHSATZ_FENSTER`] liefern: 64 KiB je Minute,
/// gut 1 KiB/s. Eine schwache Funkstrecke schafft das, ein Tröpfeln nicht (DATEI-07).
pub const MINDEST_BYTES_JE_FENSTER: usize = 64 * 1024;

/// Größe der Stücke, in denen ein Download geschrieben wird. Hyper fragt das nächste Stück erst
/// an, wenn sein Schreibpuffer Platz hat; so hält der Platz bis kurz vor dem Ende des Transfers.
const STUECK: usize = 64 * 1024;

/// Empfohlene Wartezeit nach einem abgewiesenen Upload.
const RETRY_AFTER_SEKUNDEN: u32 = 5;

/// Eigene Meldung, damit das Frontend nicht „Server überlastet“ sagt, wenn nur die Uploads voll
/// sind.
const UPLOADS_AUSGELASTET: &str =
    "Gerade laufen zu viele Uploads — bitte in einigen Sekunden erneut versuchen.";

/// Meldung zum 429, wenn das Konto seine Upload-Plätze schon belegt.
const KONTO_VOLL: &str = "Du lädst bereits zwei Dateien hoch – bitte warten, bis eine fertig ist.";

/// Meldung zum 408 unter dem Mindestdurchsatz.
const UPLOAD_ZU_LANGSAM: &str =
    "Upload abgebrochen: die Verbindung lieferte zu wenig Daten (unter 64 KiB pro Minute).";

/// Die gemeinsame Upload-Grenze. `Clone` teilt die Semaphore: `app.rs` baut sie einmal und
/// hängt Klone an jede Upload-Route.
#[derive(Clone)]
pub struct UploadGrenze {
    plaetze: Arc<Semaphore>,
    fenster: Duration,
    mindest_bytes: usize,
}

impl UploadGrenze {
    pub fn neu(max_gleichzeitig: usize, fenster: Duration, mindest_bytes: usize) -> Self {
        Self {
            plaetze: Arc::new(Semaphore::new(max_gleichzeitig)),
            fenster,
            mindest_bytes,
        }
    }
}

impl Default for UploadGrenze {
    fn default() -> Self {
        Self::neu(
            MAX_GLEICHZEITIGE_UPLOADS,
            DURCHSATZ_FENSTER,
            MINDEST_BYTES_JE_FENSTER,
        )
    }
}

/// Zustand der Konto-Schicht vor der Upload-Grenze (LLH-2188): die `AppState`, um das Konto zu
/// bestimmen, und die belegten Plätze je Konto. `Clone` teilt die Zähler.
#[derive(Clone)]
pub struct UploadWaechter {
    app: crate::app_zustand::AppState,
    je_konto: Arc<Mutex<HashMap<i64, usize>>>,
    max_je_konto: usize,
}

impl UploadWaechter {
    pub fn neu(app: crate::app_zustand::AppState) -> Self {
        Self {
            app,
            je_konto: Arc::default(),
            max_je_konto: MAX_UPLOADS_JE_KONTO,
        }
    }

    /// Belegt einen Platz des Kontos ohne zu warten; `None`, wenn alle belegt sind.
    fn platz_holen(&self, konto: i64) -> Option<KontoPlatz> {
        let mut belegt = self.je_konto.lock().unwrap_or_else(|e| e.into_inner());
        let zahl = belegt.entry(konto).or_insert(0);
        if *zahl >= self.max_je_konto {
            return None;
        }
        *zahl += 1;
        Some(KontoPlatz {
            je_konto: self.je_konto.clone(),
            konto,
        })
    }
}

/// Ein belegter Platz eines Kontos; `Drop` gibt ihn zurück, auch wenn die Anfrage abbricht,
/// und entfernt das Konto bei null, damit die Tabelle nicht wächst.
struct KontoPlatz {
    je_konto: Arc<Mutex<HashMap<i64, usize>>>,
    konto: i64,
}

impl Drop for KontoPlatz {
    fn drop(&mut self) {
        let mut belegt = self.je_konto.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(zahl) = belegt.get_mut(&self.konto) {
            *zahl = zahl.saturating_sub(1);
            if *zahl == 0 {
                belegt.remove(&self.konto);
            }
        }
    }
}

/// Konto-Schicht der Upload-Routen (LLH-2188), außen vor [`upload_grenze`]: bestimmt das Konto
/// über denselben Extractor wie die Handler (ohne Sitzung dessen 401, ohne einen Platz zu
/// belegen), prüft den Mindestplatz (`speicher::pruefe_platz`, 503) und belegt einen der
/// [`MAX_UPLOADS_JE_KONTO`] Plätze des Kontos, sonst sofort 429
/// mit `Retry-After`. Erst danach kommt der gemeinsame Platz, damit ein Konto am Limit keinen
/// gemeinsamen Platz belegt. Der Platz lebt bis zur Antwort.
pub async fn upload_konto(
    State(waechter): State<UploadWaechter>,
    req: Request,
    next: Next,
) -> Response {
    use axum::extract::FromRequestParts;
    let (mut parts, body) = req.into_parts();
    let benutzer = match crate::auth::session::CurrentUser::from_request_parts(
        &mut parts,
        &waechter.app,
    )
    .await
    {
        Ok(crate::auth::session::CurrentUser(b)) => b,
        Err(fehler) => return fehler.into_response(),
    };
    // Mindestplatz vor dem ersten gelesenen Byte (LLH-2188, `speicher`).
    if let Err(fehler) = crate::speicher::pruefe_platz(
        &waechter.app.speicher,
        crate::speicher::benoetigt(&parts.headers),
    ) {
        return fehler.into_response();
    }
    let Some(platz) = waechter.platz_holen(benutzer.id) else {
        tracing::info!(
            benutzer_id = benutzer.id,
            "Upload abgewiesen: das Konto lädt schon {} Dateien hoch (429)",
            waechter.max_je_konto
        );
        let mut antwort = AppError::TooManyRequests(KONTO_VOLL.to_string()).into_response();
        antwort
            .headers_mut()
            .insert(header::RETRY_AFTER, HeaderValue::from(RETRY_AFTER_SEKUNDEN));
        return antwort;
    };
    let einsatz_id = einsatz_im_pfad(&mut parts).await;
    let antwort = next.run(Request::from_parts(parts, body)).await;
    drop(platz);
    // Speicherhinweis je Einsatz (LLH-2188) nur, wenn wirklich etwas dazukam. Abgewartet, nicht
    // abgezweigt: die Antwort ist klein, und Tests sehen den Hinweis deterministisch.
    if antwort.status().is_success() {
        if let Some(einsatz_id) = einsatz_id {
            crate::speicher::hinweis_pruefen(&waechter.app, einsatz_id).await;
        }
    }
    antwort
}

/// Meldung zum 429, wenn über einen Code des Dokumenten-Eingangs schon zwei Dateien laufen.
const CODE_VOLL: &str =
    "Über diesen Code laufen schon zwei Uploads – bitte warten, bis einer fertig ist.";

/// Zustand der Code-Schicht vor der Upload-Grenze (LLH-2292, ADR-0173): wie [`UploadWaechter`],
/// nur zählen die Plätze je Code des Dokumenten-Eingangs statt je Konto, denn hinter dem Upload
/// eines Externen steht kein Konto, das er selbst angemeldet hat.
#[derive(Clone)]
pub struct CodeWaechter {
    app: crate::app_zustand::AppState,
    je_code: Arc<Mutex<HashMap<i64, usize>>>,
    max_je_code: usize,
}

impl CodeWaechter {
    pub fn neu(app: crate::app_zustand::AppState) -> Self {
        Self {
            app,
            je_code: Arc::default(),
            max_je_code: crate::dokument::eingang::UPLOADS_JE_CODE,
        }
    }

    fn platz_holen(&self, code_id: i64) -> Option<KontoPlatz> {
        let mut belegt = self.je_code.lock().unwrap_or_else(|e| e.into_inner());
        let zahl = belegt.entry(code_id).or_insert(0);
        if *zahl >= self.max_je_code {
            return None;
        }
        *zahl += 1;
        Some(KontoPlatz {
            je_konto: self.je_code.clone(),
            konto: code_id,
        })
    }
}

/// Code-Schicht der Upload-Route für Externe (LLH-2292), außen vor [`upload_grenze`]: bestimmt den
/// Code über denselben Extractor wie der Handler (`dokument::eingang::zugriff::EingangZugriff`;
/// ohne gültigen Code dessen 401, ohne einen Platz zu belegen), prüft den Mindestplatz (503) und
/// belegt einen der `UPLOADS_JE_CODE` Plätze des Codes, sonst sofort 429 mit `Retry-After`.
/// Sonst wie [`upload_konto`] (ADR-0119, präzisiert durch ADR-0173).
pub async fn upload_code(
    State(waechter): State<CodeWaechter>,
    req: Request,
    next: Next,
) -> Response {
    use axum::extract::FromRequestParts;
    let (mut parts, body) = req.into_parts();
    let zugriff = match crate::dokument::eingang::zugriff::EingangZugriff::from_request_parts(
        &mut parts,
        &waechter.app,
    )
    .await
    {
        Ok(z) => z,
        Err(fehler) => return fehler.into_response(),
    };
    if let Err(fehler) = crate::speicher::pruefe_platz(
        &waechter.app.speicher,
        crate::speicher::benoetigt(&parts.headers),
    ) {
        return fehler.into_response();
    }
    let Some(platz) = waechter.platz_holen(zugriff.code_id) else {
        tracing::info!(
            anzeige_id = zugriff.anzeige_id,
            "Upload abgewiesen: über den Code laufen schon {} Uploads (429)",
            waechter.max_je_code
        );
        let mut antwort = AppError::TooManyRequests(CODE_VOLL.to_string()).into_response();
        antwort
            .headers_mut()
            .insert(header::RETRY_AFTER, HeaderValue::from(RETRY_AFTER_SEKUNDEN));
        return antwort;
    };
    // Der Handler nimmt denselben Zugriff, ohne den Code ein zweites Mal zu prüfen: geprüft wird
    // zu Beginn der Anfrage.
    parts.extensions.insert(zugriff);
    let antwort = next.run(Request::from_parts(parts, body)).await;
    drop(platz);
    if antwort.status().is_success() {
        crate::speicher::hinweis_pruefen(&waechter.app, zugriff.einsatz_id).await;
    }
    antwort
}

/// Kennung des Einsatzes einer Route unter `/api/incidents/{id}/…`; sonst `None` (Archiv
/// einspielen hat keinen Einsatz im Pfad).
async fn einsatz_im_pfad(parts: &mut axum::http::request::Parts) -> Option<i64> {
    use axum::extract::{FromRequestParts, MatchedPath, Path};
    let unter_einsatz = parts
        .extensions
        .get::<MatchedPath>()
        .is_some_and(|p| p.as_str().starts_with("/api/incidents/{id}/"));
    if !unter_einsatz {
        return None;
    }
    let Path(params) = Path::<HashMap<String, String>>::from_request_parts(parts, &())
        .await
        .ok()?;
    params.get("id")?.parse().ok()
}

/// Middleware der Upload-Routen: holt einen Platz ohne zu warten und versieht den Request-Body
/// mit dem Mindestdurchsatz. Der Platz lebt, bis der Handler geantwortet hat; die Antwort eines
/// Uploads ist klein. Lag der Upload unter dem Mindestdurchsatz, ersetzt 408 die Antwort des
/// Handlers, der den Body-Fehler sonst als 400 „ungültiger Upload“ meldete.
pub async fn upload_grenze(
    State(grenze): State<UploadGrenze>,
    req: Request,
    next: Next,
) -> Response {
    let Ok(platz) = grenze.plaetze.clone().try_acquire_owned() else {
        tracing::warn!(
            "Upload-Grenze erreicht ({} gleichzeitige Uploads), Anfrage abgewiesen (503)",
            MAX_GLEICHZEITIGE_UPLOADS
        );
        let mut antwort =
            AppError::ServiceUnavailable(UPLOADS_AUSGELASTET.to_string()).into_response();
        antwort
            .headers_mut()
            .insert(header::RETRY_AFTER, HeaderValue::from(RETRY_AFTER_SEKUNDEN));
        return antwort;
    };
    let abgelaufen = Arc::new(AtomicBool::new(false));
    let req = req.map(|body| {
        Body::new(DurchsatzBody::neu(
            body,
            grenze.fenster,
            grenze.mindest_bytes,
            abgelaufen.clone(),
        ))
    });
    let antwort = next.run(req).await;
    drop(platz);
    if abgelaufen.load(Ordering::Relaxed) {
        return (
            StatusCode::REQUEST_TIMEOUT,
            axum::Json(serde_json::json!({ "error": UPLOAD_ZU_LANGSAM })),
        )
            .into_response();
    }
    antwort
}

/// Request-Body mit Mindestdurchsatz (LLH-2188). In jedem Fenster müssen mindestens
/// `mindest_bytes` ankommen. Gezählt wird nur Wartezeit auf den Client: Liest der Handler nach
/// einem gelieferten Stück eine Weile nicht (etwa während des Virenscans eines Felds), schiebt
/// der nächste Aufruf den Fensterbeginn um diese Pause nach hinten. Abgebrochen wird nur, während
/// der Body auf den Client wartet (`Pending`); ein Timer im `poll_frame` weckt den Handler, sobald
/// das Fenster abläuft.
struct DurchsatzBody {
    inner: Body,
    fenster: Duration,
    mindest_bytes: usize,
    fenster_start: Instant,
    bytes_im_fenster: usize,
    /// Wann zuletzt ein Stück an den Handler ging; bis zum nächsten Aufruf liest er nicht.
    zuletzt_ready: Option<Instant>,
    wecker: Pin<Box<Sleep>>,
    /// Meldet der Middleware, dass der Fehler aus dem Durchsatz stammt.
    abgelaufen: Arc<AtomicBool>,
}

impl DurchsatzBody {
    fn neu(
        inner: Body,
        fenster: Duration,
        mindest_bytes: usize,
        abgelaufen: Arc<AtomicBool>,
    ) -> Self {
        let jetzt = Instant::now();
        Self {
            inner,
            fenster,
            mindest_bytes,
            fenster_start: jetzt,
            bytes_im_fenster: 0,
            // Das erste Fenster beginnt mit dem ersten Lesen, nicht mit der Anfrage: was der
            // Handler davor prüft, zählt nicht gegen den Client.
            zuletzt_ready: Some(jetzt),
            wecker: Box::pin(tokio::time::sleep_until(jetzt + fenster)),
            abgelaufen,
        }
    }

    fn neues_fenster(&mut self, ab: Instant) {
        self.fenster_start = ab;
        self.bytes_im_fenster = 0;
        self.wecker.as_mut().reset(ab + self.fenster);
    }
}

impl HttpBody for DurchsatzBody {
    type Data = Bytes;
    type Error = axum::Error;

    fn poll_frame(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Bytes>, axum::Error>>> {
        let this = self.get_mut();
        let jetzt = Instant::now();
        // Die Pause des Handlers seit dem letzten Stück zählt nicht gegen den Client.
        if let Some(zuletzt) = this.zuletzt_ready.take() {
            this.fenster_start += jetzt.saturating_duration_since(zuletzt);
            let ende = this.fenster_start + this.fenster;
            this.wecker.as_mut().reset(ende);
        }
        match Pin::new(&mut this.inner).poll_frame(cx) {
            Poll::Ready(Some(Ok(frame))) => {
                if let Some(daten) = frame.data_ref() {
                    this.bytes_im_fenster += daten.len();
                }
                if jetzt >= this.fenster_start + this.fenster
                    && this.bytes_im_fenster >= this.mindest_bytes
                {
                    this.neues_fenster(jetzt);
                }
                this.zuletzt_ready = Some(jetzt);
                Poll::Ready(Some(Ok(frame)))
            }
            Poll::Ready(andere) => Poll::Ready(andere),
            Poll::Pending => {
                while this.wecker.as_mut().poll(cx).is_ready() {
                    if this.bytes_im_fenster >= this.mindest_bytes {
                        // Genug im abgelaufenen Fenster: das nächste beginnt jetzt, der neu
                        // gestellte Wecker registriert sich in der nächsten Runde.
                        this.neues_fenster(Instant::now());
                        continue;
                    }
                    tracing::warn!(
                        fenster_sekunden = this.fenster.as_secs(),
                        bytes = this.bytes_im_fenster,
                        "Upload abgebrochen: der Client liefert zu wenig Daten"
                    );
                    this.abgelaufen.store(true, Ordering::Relaxed);
                    return Poll::Ready(Some(Err(axum::Error::new(std::io::Error::new(
                        std::io::ErrorKind::TimedOut,
                        "Upload unter dem Mindestdurchsatz abgebrochen",
                    )))));
                }
                Poll::Pending
            }
        }
    }

    fn is_end_stream(&self) -> bool {
        self.inner.is_end_stream()
    }

    fn size_hint(&self) -> SizeHint {
        self.inner.size_hint()
    }
}

/// Die Download-Grenze einer Route. Jede Route bekommt ihre eigene (`app.rs`), wie zuvor mit
/// `ConcurrencyLimitLayer`.
#[derive(Clone)]
pub struct DownloadGrenze {
    plaetze: Arc<Semaphore>,
    frist: Duration,
}

impl DownloadGrenze {
    pub fn neu(max_gleichzeitig: usize, frist: Duration) -> Self {
        Self {
            plaetze: Arc::new(Semaphore::new(max_gleichzeitig)),
            frist,
        }
    }
}

impl Default for DownloadGrenze {
    fn default() -> Self {
        Self::neu(MAX_GLEICHZEITIGE_DOWNLOADS, LEERLAUF_FRIST)
    }
}

/// Middleware der Download-Routen: wartet auf einen Platz und bindet ihn an den Response-Body.
/// Eine leere Antwort (304, Fehler ohne Body) gibt den Platz sofort zurück.
pub async fn download_grenze(
    State(grenze): State<DownloadGrenze>,
    req: Request,
    next: Next,
) -> Response {
    // Gewartet wird wie zuvor bei `ConcurrencyLimit`: die wartende Anfrage hält keinen Puffer,
    // und jeder belegte Platz wird spätestens nach der Leerlauf-Frist frei.
    let Ok(platz) = grenze.plaetze.clone().acquire_owned().await else {
        return AppError::ServiceUnavailable("Download-Grenze geschlossen".into()).into_response();
    };
    let antwort = next.run(req).await;
    if antwort.body().is_end_stream() {
        return antwort;
    }
    let frist = grenze.frist;
    antwort.map(|body| Body::new(GebundenerBody::neu(body, platz, frist)))
}

/// Zustand eines laufenden Downloads, geteilt zwischen Body und Leerlauf-Wächter.
enum Lauf {
    Aktiv {
        inner: Body,
        /// Rest des gerade gelesenen Frames; wird in [`STUECK`]-Kopien ausgegeben.
        rest: Bytes,
        _platz: OwnedSemaphorePermit,
    },
    Fertig,
    Abgebrochen,
}

/// Response-Body, der den Platz der Download-Grenze bis zum letzten Stück hält.
///
/// Große Frames werden in [`STUECK`]-**Kopien** ausgegeben, nicht als Slices: ein Slice hielte
/// den ganzen BLOB am Leben, solange hyper es puffert. So gehört der BLOB allein dem [`Lauf`],
/// und der Leerlauf-Wächter kann ihn freigeben, auch wenn hyper den Body nie wieder abfragt
/// (ein Client, der nicht liest, macht den Socket nie wieder schreibbar).
struct GebundenerBody {
    lauf: Arc<Mutex<Lauf>>,
    zuletzt: Arc<Mutex<Instant>>,
    waechter: tokio::task::AbortHandle,
}

impl GebundenerBody {
    fn neu(inner: Body, platz: OwnedSemaphorePermit, frist: Duration) -> Self {
        let lauf = Arc::new(Mutex::new(Lauf::Aktiv {
            inner,
            rest: Bytes::new(),
            _platz: platz,
        }));
        let zuletzt = Arc::new(Mutex::new(Instant::now()));
        let waechter = tokio::spawn(leerlauf_waechter(
            Arc::downgrade(&lauf),
            zuletzt.clone(),
            frist,
        ))
        .abort_handle();
        Self {
            lauf,
            zuletzt,
            waechter,
        }
    }
}

impl Drop for GebundenerBody {
    fn drop(&mut self) {
        self.waechter.abort();
    }
}

/// Bricht den Download ab, wenn länger als `frist` kein Stück abgenommen wurde. Hält den Lauf
/// nur schwach und endet mit ihm.
async fn leerlauf_waechter(lauf: Weak<Mutex<Lauf>>, zuletzt: Arc<Mutex<Instant>>, frist: Duration) {
    let faellig = || *zuletzt.lock().unwrap_or_else(|e| e.into_inner()) + frist;
    loop {
        tokio::time::sleep_until(faellig()).await;
        let Some(lauf) = lauf.upgrade() else {
            return;
        };
        let mut lauf = lauf.lock().unwrap_or_else(|e| e.into_inner());
        if !matches!(*lauf, Lauf::Aktiv { .. }) {
            return;
        }
        if Instant::now() >= faellig() {
            *lauf = Lauf::Abgebrochen;
            tracing::warn!(
                frist_sekunden = frist.as_secs(),
                "Download abgebrochen: der Client nimmt keine Daten mehr ab"
            );
            return;
        }
    }
}

impl HttpBody for GebundenerBody {
    type Data = Bytes;
    type Error = axum::Error;

    fn poll_frame(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Bytes>, axum::Error>>> {
        let this = self.get_mut();
        let mut lauf = this.lauf.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            let (inner, rest) = match &mut *lauf {
                Lauf::Aktiv { inner, rest, .. } => (inner, rest),
                Lauf::Fertig => return Poll::Ready(None),
                Lauf::Abgebrochen => {
                    return Poll::Ready(Some(Err(axum::Error::new(std::io::Error::new(
                        std::io::ErrorKind::TimedOut,
                        "Download nach Leerlauf abgebrochen",
                    )))))
                }
            };
            if !rest.is_empty() {
                let n = rest.len().min(STUECK);
                let stueck = Bytes::copy_from_slice(&rest[..n]);
                *rest = rest.slice(n..);
                *this.zuletzt.lock().unwrap_or_else(|e| e.into_inner()) = Instant::now();
                return Poll::Ready(Some(Ok(Frame::data(stueck))));
            }
            match Pin::new(inner).poll_frame(cx) {
                Poll::Pending => return Poll::Pending,
                Poll::Ready(None) => {
                    // Fertig: Puffer und Platz sofort freigeben, nicht erst mit dem Body.
                    *lauf = Lauf::Fertig;
                    return Poll::Ready(None);
                }
                Poll::Ready(Some(Err(fehler))) => {
                    *lauf = Lauf::Fertig;
                    return Poll::Ready(Some(Err(fehler)));
                }
                Poll::Ready(Some(Ok(frame))) => match frame.into_data() {
                    Ok(daten) if daten.len() > STUECK => *rest = daten,
                    Ok(daten) => {
                        *this.zuletzt.lock().unwrap_or_else(|e| e.into_inner()) = Instant::now();
                        return Poll::Ready(Some(Ok(Frame::data(daten))));
                    }
                    // Trailer und andere Frames unverändert weiterreichen.
                    Err(frame) => return Poll::Ready(Some(Ok(frame))),
                },
            }
        }
    }

    fn is_end_stream(&self) -> bool {
        match &*self.lauf.lock().unwrap_or_else(|e| e.into_inner()) {
            Lauf::Aktiv { inner, rest, .. } => rest.is_empty() && inner.is_end_stream(),
            Lauf::Fertig => true,
            Lauf::Abgebrochen => false,
        }
    }

    /// Hyper setzt `Content-Length` aus diesem Hinweis, bevor das erste Stück gelesen ist.
    fn size_hint(&self) -> SizeHint {
        match &*self.lauf.lock().unwrap_or_else(|e| e.into_inner()) {
            Lauf::Aktiv { inner, rest, .. } => {
                let innen = inner.size_hint();
                let mut hinweis = SizeHint::new();
                hinweis.set_lower(innen.lower() + rest.len() as u64);
                if let Some(oben) = innen.upper() {
                    hinweis.set_upper(oben + rest.len() as u64);
                }
                hinweis
            }
            Lauf::Fertig => SizeHint::with_exact(0),
            Lauf::Abgebrochen => SizeHint::default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        http::StatusCode,
        routing::{get, post},
        Router,
    };
    use http_body_util::BodyExt;
    use tower::ServiceExt; // oneshot

    const KURZ: Duration = Duration::from_millis(150);

    fn anfrage(methode: &str, pfad: &str, body: Body) -> axum::http::Request<Body> {
        axum::http::Request::builder()
            .method(methode)
            .uri(pfad)
            .body(body)
            .unwrap()
    }

    /// Ein Body, der Stücke aus einem Kanal liefert und offen bleibt, solange der Sender lebt.
    fn kanal_body() -> (tokio::sync::mpsc::Sender<Bytes>, Body) {
        let (tx, rx) = tokio::sync::mpsc::channel::<Bytes>(8);
        let strom = futures::stream::unfold(rx, |mut rx| async move {
            rx.recv().await.map(|b| (Ok::<_, std::io::Error>(b), rx))
        });
        (tx, Body::from_stream(strom))
    }

    /// Liest den ganzen Body und meldet die Bytezahl oder den Fehler.
    async fn lesen(req: Request) -> Result<String, (StatusCode, String)> {
        req.into_body()
            .collect()
            .await
            .map(|b| b.to_bytes().len().to_string())
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))
    }

    fn upload_router(grenze: UploadGrenze) -> Router {
        Router::new()
            .route("/hoch", post(lesen))
            .layer(axum::middleware::from_fn_with_state(grenze, upload_grenze))
    }

    #[tokio::test(start_paused = true)]
    async fn upload_ueber_der_grenze_ist_sofort_503_mit_retry_after() {
        let router = upload_router(UploadGrenze::neu(1, Duration::from_secs(30), 1));
        let (_halten, body) = kanal_body();
        let erster = tokio::spawn(router.clone().oneshot(anfrage("POST", "/hoch", body)));
        tokio::time::sleep(Duration::from_millis(50)).await;

        let zweiter = router
            .clone()
            .oneshot(anfrage("POST", "/hoch", Body::from("x")))
            .await
            .unwrap();
        assert_eq!(zweiter.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(
            zweiter.headers().get(header::RETRY_AFTER).unwrap(),
            &RETRY_AFTER_SEKUNDEN.to_string()
        );
        erster.abort();
    }

    #[tokio::test(start_paused = true)]
    async fn upload_platz_wird_nach_dem_handler_frei() {
        let router = upload_router(UploadGrenze::neu(1, Duration::from_secs(30), 1));
        for durchgang in 1..=3 {
            let antwort = router
                .clone()
                .oneshot(anfrage("POST", "/hoch", Body::from("abc")))
                .await
                .unwrap();
            assert_eq!(antwort.status(), StatusCode::OK, "Durchgang {durchgang}");
        }
    }

    /// Ein Upload, der fortlaufend liefert, läuft weit über die Frist hinaus.
    #[tokio::test(start_paused = true)]
    async fn fliessender_upload_ueberlebt_die_frist() {
        let router = upload_router(UploadGrenze::neu(1, KURZ, 1));
        let (tx, body) = kanal_body();
        tokio::spawn(async move {
            for _ in 0..8 {
                tokio::time::sleep(KURZ / 3).await;
                tx.send(Bytes::from_static(b"0123456789")).await.unwrap();
            }
        });
        let antwort = router
            .oneshot(anfrage("POST", "/hoch", body))
            .await
            .unwrap();
        assert_eq!(antwort.status(), StatusCode::OK);
        let text = antwort.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(&text[..], b"80");
    }

    /// Bleibt der Upload stumm, endet er mit 408 (der Handler sah einen Body-Fehler), und der
    /// Platz wird frei.
    #[tokio::test(start_paused = true)]
    async fn stummer_upload_endet_nach_der_frist_mit_408_und_gibt_den_platz_frei() {
        let grenze = UploadGrenze::neu(1, KURZ, 1);
        let router = upload_router(grenze.clone());
        let (_halten, body) = kanal_body();

        let antwort = tokio::time::timeout(
            Duration::from_secs(5),
            router.clone().oneshot(anfrage("POST", "/hoch", body)),
        )
        .await
        .expect("der Leerlauf muss den Handler beenden")
        .unwrap();
        assert_eq!(antwort.status(), StatusCode::REQUEST_TIMEOUT);
        let json: serde_json::Value =
            serde_json::from_slice(&antwort.into_body().collect().await.unwrap().to_bytes())
                .unwrap();
        assert_eq!(json["error"], UPLOAD_ZU_LANGSAM, "{{error}}-Format");
        assert_eq!(grenze.plaetze.available_permits(), 1);
    }

    // ---------- Mindestdurchsatz (LLH-2188) ----------

    const MINUTE: Duration = Duration::from_secs(60);

    fn durchsatz_router() -> Router {
        upload_router(UploadGrenze::neu(
            1,
            DURCHSATZ_FENSTER,
            MINDEST_BYTES_JE_FENSTER,
        ))
    }

    /// Ein Byte knapp vor Ablauf jeder Minute hält die alte Leerlauf-Frist ewig offen; unter
    /// dem Mindestdurchsatz endet der Upload nach dem ersten Fenster mit 408.
    #[tokio::test(start_paused = true)]
    async fn troepfeln_unter_dem_mindestdurchsatz_bricht_ab() {
        let (tx, body) = kanal_body();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(59)).await;
                if tx.send(Bytes::from_static(b"x")).await.is_err() {
                    break;
                }
            }
        });
        let antwort = tokio::time::timeout(
            10 * MINUTE,
            durchsatz_router().oneshot(anfrage("POST", "/hoch", body)),
        )
        .await
        .expect("das Tröpfeln muss abbrechen")
        .unwrap();
        assert_eq!(antwort.status(), StatusCode::REQUEST_TIMEOUT);
    }

    /// 64 KiB je 50 s über fünf Fenster: langsam, aber über dem Mindestdurchsatz.
    #[tokio::test(start_paused = true)]
    async fn genug_daten_je_fenster_laeuft_weiter() {
        let (tx, body) = kanal_body();
        tokio::spawn(async move {
            for _ in 0..6 {
                tokio::time::sleep(Duration::from_secs(50)).await;
                tx.send(Bytes::from(vec![0u8; MINDEST_BYTES_JE_FENSTER]))
                    .await
                    .unwrap();
            }
        });
        let antwort = durchsatz_router()
            .oneshot(anfrage("POST", "/hoch", body))
            .await
            .unwrap();
        assert_eq!(antwort.status(), StatusCode::OK);
        let text = antwort.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(
            String::from_utf8_lossy(&text),
            (6 * MINDEST_BYTES_JE_FENSTER).to_string()
        );
    }

    /// Liest ein Stück, rechnet dann fünf Minuten, ohne den Body zu lesen (wie der Virenscan
    /// zwischen zwei Feldern), und liest danach den Rest.
    async fn lesen_mit_pause(req: Request) -> Result<String, (StatusCode, String)> {
        let mut body = req.into_body();
        let mut summe = 0;
        if let Some(frame) = body.frame().await {
            summe += frame
                .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?
                .into_data()
                .map(|d| d.len())
                .unwrap_or(0);
        }
        tokio::time::sleep(5 * MINUTE).await;
        let rest = body
            .collect()
            .await
            .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
        Ok((summe + rest.to_bytes().len()).to_string())
    }

    /// Die Zeit, in der der Handler nicht liest, zählt nicht gegen den Client.
    #[tokio::test(start_paused = true)]
    async fn pause_des_lesers_zaehlt_nicht() {
        let router = Router::new().route("/hoch", post(lesen_mit_pause)).layer(
            axum::middleware::from_fn_with_state(
                UploadGrenze::neu(1, DURCHSATZ_FENSTER, MINDEST_BYTES_JE_FENSTER),
                upload_grenze,
            ),
        );
        let (tx, body) = kanal_body();
        tokio::spawn(async move {
            tx.send(Bytes::from_static(b"kopf")).await.unwrap();
            tokio::time::sleep(5 * MINUTE + Duration::from_secs(30)).await;
            tx.send(Bytes::from(vec![0u8; MINDEST_BYTES_JE_FENSTER]))
                .await
                .unwrap();
        });
        let antwort = router
            .oneshot(anfrage("POST", "/hoch", body))
            .await
            .unwrap();
        assert_eq!(antwort.status(), StatusCode::OK);
    }

    fn download_router(grenze: DownloadGrenze, groesse: usize) -> Router {
        Router::new()
            .route("/runter", get(move || async move { vec![7u8; groesse] }))
            .route(
                "/leer",
                get(|| async { StatusCode::NOT_MODIFIED.into_response() }),
            )
            .layer(axum::middleware::from_fn_with_state(
                grenze,
                download_grenze,
            ))
    }

    async fn runter(router: &Router, pfad: &str) -> Response {
        router
            .clone()
            .oneshot(anfrage("GET", pfad, Body::empty()))
            .await
            .unwrap()
    }

    /// Der Body kommt byte-gleich an, mit `Content-Length`-fähigem Größenhinweis.
    #[tokio::test(start_paused = true)]
    async fn download_liefert_alle_bytes_in_stuecken() {
        let groesse = 3 * STUECK + 17;
        let router = download_router(DownloadGrenze::neu(2, Duration::from_secs(30)), groesse);
        let antwort = runter(&router, "/runter").await;
        assert_eq!(
            antwort.body().size_hint().exact(),
            Some(groesse as u64),
            "hyper braucht die genaue Größe für Content-Length"
        );
        let mut body = antwort.into_body();
        let mut stuecke = 0;
        let mut summe = Vec::new();
        while let Some(frame) = body.frame().await {
            let daten = frame.unwrap().into_data().unwrap();
            assert!(daten.len() <= STUECK);
            summe.extend_from_slice(&daten);
            stuecke += 1;
        }
        assert_eq!(summe, vec![7u8; groesse]);
        assert_eq!(stuecke, 4);
    }

    /// Kern von L23: der Platz bleibt belegt, solange der Body nicht abgenommen ist. Mit
    /// `ConcurrencyLimit` liefe die dritte Anfrage sofort durch.
    #[tokio::test(start_paused = true)]
    async fn download_platz_haelt_bis_der_body_verworfen_ist() {
        let grenze = DownloadGrenze::neu(2, Duration::from_secs(30));
        let router = download_router(grenze.clone(), 4 * STUECK);

        let erste = runter(&router, "/runter").await;
        let zweite = runter(&router, "/runter").await;
        assert_eq!(grenze.plaetze.available_permits(), 0);

        let dritte = tokio::spawn({
            let router = router.clone();
            async move { runter(&router, "/runter").await }
        });
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(
            !dritte.is_finished(),
            "die dritte muss auf einen Platz warten"
        );

        drop(erste);
        let dritte = tokio::time::timeout(Duration::from_secs(5), dritte)
            .await
            .expect("nach dem Verwerfen wird ein Platz frei")
            .unwrap();
        assert_eq!(dritte.status(), StatusCode::OK);
        drop((zweite, dritte));
        assert_eq!(grenze.plaetze.available_permits(), 2);
    }

    #[tokio::test(start_paused = true)]
    async fn vollstaendig_gelesener_download_gibt_den_platz_frei() {
        let grenze = DownloadGrenze::neu(1, Duration::from_secs(30));
        let router = download_router(grenze.clone(), 2 * STUECK);
        let antwort = runter(&router, "/runter").await;
        let mut body = antwort.into_body();
        while body.frame().await.is_some() {}
        assert_eq!(
            grenze.plaetze.available_permits(),
            1,
            "nach dem letzten Stück frei, nicht erst mit dem Body"
        );
    }

    #[tokio::test(start_paused = true)]
    async fn leere_antwort_haelt_keinen_platz() {
        let grenze = DownloadGrenze::neu(1, Duration::from_secs(30));
        let router = download_router(grenze.clone(), 0);
        let antwort = runter(&router, "/leer").await;
        assert_eq!(antwort.status(), StatusCode::NOT_MODIFIED);
        assert_eq!(grenze.plaetze.available_permits(), 1);
    }

    /// Ein Client, der nichts abnimmt, gibt Puffer und Platz nach der Frist frei, obwohl
    /// niemand den Body mehr abfragt.
    #[tokio::test(start_paused = true)]
    async fn stummer_download_gibt_nach_der_frist_den_platz_frei() {
        let grenze = DownloadGrenze::neu(1, KURZ);
        let router = download_router(grenze.clone(), 4 * STUECK);
        let antwort = runter(&router, "/runter").await;
        let mut body = antwort.into_body();
        // Ein Stück abnehmen, dann verstummen.
        body.frame().await.unwrap().unwrap();
        assert_eq!(grenze.plaetze.available_permits(), 0);

        tokio::time::sleep(KURZ * 4).await;
        assert_eq!(
            grenze.plaetze.available_permits(),
            1,
            "der Wächter muss den Platz ohne weitere Abfrage freigeben"
        );
        let fehler = body.frame().await.unwrap();
        assert!(fehler.is_err(), "danach endet der Body mit einem Fehler");
    }
}
