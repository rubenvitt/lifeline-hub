//! Schutzköpfe der HTTP-Antworten (LFH-797, LLH-2191; Regeln: `src/AGENTS.md`, „Backend —
//! Schutzköpfe“, und ADR-0116).
//!
//! Die Werte stehen hier an einer Stelle, damit die Schichten in `app.rs`, `static_files` und
//! die Tests dieselben benutzen.

/// CSP an jeder Antwort, die keine eigene setzt: die App lässt sich in keine fremde Seite
/// einrahmen (Clickjacking). Eine Route mit eigener CSP nimmt `frame-ancestors 'none'` selbst
/// auf (etwa `ANHANG_CSP`), weil die Schicht ihren Kopf dann stehen lässt.
pub const FRAME_ANCESTORS_CSP: &str = "frame-ancestors 'none'";

/// `Referrer-Policy` an jeder Antwort. Fremde Hosts (direkte Kartenquellen, Webcam-Bilder)
/// bekommen nur die Origin, nie Pfad oder Einsatz-ID; OSM-Kacheln verlangen einen Referer und
/// bekommen ihn (deshalb nicht `same-origin`).
pub const REFERRER_POLICY: &str = "strict-origin-when-cross-origin";

/// Scharfe CSP des eingebetteten Frontends (`static_files`): was heute nichts bricht. Kein
/// Rahmen, kein `<object>`/`<embed>`, kein `<base>`, Formulare nur an den eigenen Server.
pub const FRONTEND_CSP: &str =
    "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'";

/// Volle App-CSP des eingebetteten Frontends, vorerst nur als `Content-Security-Policy-Report-Only`
/// (LLH-2191, ADR-0116): Verstöße erscheinen in der Konsole, nichts bricht. Scharf schaltet sie
/// eine Folgeaufgabe nach einem Prüflauf gegen den Prod-Build auf allen Hüllen.
///
/// - `'wasm-unsafe-eval'`: HEIC-Decoder (libheif, `frontend/src/heic/`).
/// - `style-src 'unsafe-inline'`: antd (CSS-in-JS) und der `<style>` der iOS-/Android-Hülle.
/// - `img-src`/`connect-src https:`: direkte Kartenquellen (`proxy=false`, deren Style-JSON
///   weitere Hosts nennt) und Webcam-Standbilder; `blob:` für Anhang-Vorschau, Kartenbilder,
///   UHS-Plan, Skizze und maplibre-Bildquellen.
/// - `ipc: http://ipc.localhost`: die Tauri-IPC der Desktop-Hülle.
/// - `worker-src`/`media-src blob:`: hls.js (Drohnen-Livebild über MSE).
pub const FRONTEND_CSP_REPORT_ONLY: &str = concat!(
    "default-src 'self'; ",
    "script-src 'self' 'wasm-unsafe-eval'; ",
    "style-src 'self' 'unsafe-inline'; ",
    "img-src 'self' data: blob: https:; ",
    "connect-src 'self' blob: https: ipc: http://ipc.localhost; ",
    "font-src 'self'; ",
    "worker-src 'self' blob:; ",
    "media-src 'self' blob:; ",
    "manifest-src 'self'; ",
    "object-src 'none'; ",
    "base-uri 'none'; ",
    "form-action 'self'; ",
    "frame-ancestors 'none'"
);

/// `Strict-Transport-Security`, nur mit `--hsts` unter `--tls` (`Config::hsts_aktiv`). Ein Jahr,
/// ohne `includeSubDomains` und `preload`: der Server kennt seine Nachbarn nicht.
pub const HSTS: &str = "max-age=31536000";

/// `Cache-Control: no-store` für jede Antwort unter `/api/`, die keinen eigenen Cache-Kopf setzt
/// (LLH-2191): JSON und CSV-Exporte mit Personendaten sollen nicht im Plattencache geteilter
/// Geräte liegen. Eine Route mit eigenem Kopf (Kacheln, Logo, Anhänge) behält ihn.
///
/// Liegt in `app.rs` **außerhalb** der Antwortkompression: deren Prädikat lässt Antworten mit
/// `Cache-Control` ungepackt.
pub async fn api_no_store(
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    let is_api = req.uri().path().starts_with("/api/");
    let mut resp = next.run(req).await;
    if is_api
        && !resp
            .headers()
            .contains_key(axum::http::header::CACHE_CONTROL)
    {
        resp.headers_mut().insert(
            axum::http::header::CACHE_CONTROL,
            axum::http::HeaderValue::from_static("no-store"),
        );
    }
    resp
}
