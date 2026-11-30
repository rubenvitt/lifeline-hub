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
    if is_api && !resp.headers().contains_key(axum::http::header::CACHE_CONTROL) {
        resp.headers_mut().insert(
            axum::http::header::CACHE_CONTROL,
            axum::http::HeaderValue::from_static("no-store"),
        );
    }
    resp
}
