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
