//! Schutzköpfe der HTTP-Antworten (LFH-797, LLH-2191; Regeln: `src/AGENTS.md`, „Backend —
//! Schutzköpfe“, und ADR-0125).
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

/// Mindest-CSP des eingebetteten Frontends: was LLH-2191 scharf schaltete. Gilt seit LLH-2234 nur
/// noch im Notausgang (`--csp-nur-bericht`, [`CspMode::ReportOnly`]), neben der vollen Policy als
/// Bericht. Kein Rahmen, kein `<object>`/`<embed>`, kein `<base>`, Formulare nur an den eigenen
/// Server.
pub const FRONTEND_CSP_MINDEST: &str =
    "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'";

/// Pfad des Bericht-Endpunkts (`routes::csp_reports`, LLH-2234). Relativ in der Policy, damit er
/// auch hinter einem Proxy auf den eigenen Server zeigt.
pub const CSP_REPORTS_PFAD: &str = "/api/csp-reports";

/// `Reporting-Endpoints` neben der Policy: Chromium meldet über `report-to csp` hierhin, Firefox
/// nur über `report-uri`. Deshalb nennt die Policy beides.
pub const REPORTING_ENDPOINTS: &str = "csp=\"/api/csp-reports\"";

/// Volle App-CSP des eingebetteten Frontends, scharf seit LLH-2234 (ADR-0125). Geprüft gegen den
/// Prod-Bundle von `frontend/e2e/csp-prod-bundle.spec.ts`; wer eine neue Quelle braucht, ergänzt
/// sie hier mit Begründung und einen Schritt dort.
///
/// - `'wasm-unsafe-eval'`: HEIC-Decoder (libheif, `frontend/src/heic/`). Der mitgelieferte Glue
///   erzeugt keinen Code (`-sDYNAMIC_EXECUTION=0`), `'unsafe-eval'` braucht es nicht.
/// - `style-src 'unsafe-inline'`: antd (CSS-in-JS) und der `<style>` der iOS-/Android-Hülle.
/// - `img-src`/`connect-src https:`: direkte Kartenquellen (`proxy=false`, deren Style-JSON
///   weitere Hosts nennt) und Webcam-Standbilder; `blob:` für Anhang-Vorschau, Kartenbilder,
///   UHS-Plan, Skizze und maplibre-Bildquellen.
/// - `ipc: http://ipc.localhost`: die Tauri-IPC der Desktop-Hülle.
/// - `worker-src 'self'`: maplibre (`setWorkerUrl`), HEIC-Decoder und Service Worker sind Dateien
///   vom eigenen Server; hls.js kommt als ESM ohne eingebetteten Worker und legt keinen `blob:`-
///   Worker an (gemessen im Prüflauf, LLH-2234).
/// - `media-src blob:`: MSE des Drohnen-Livebilds (hls.js hängt die Segmente als `blob:` ein).
/// - `report-uri`/`report-to`: Verstöße gedrosselt ins Server-Log (`routes::csp_reports`).
pub const FRONTEND_CSP: &str = concat!(
    "default-src 'self'; ",
    "script-src 'self' 'wasm-unsafe-eval'; ",
    "style-src 'self' 'unsafe-inline'; ",
    "img-src 'self' data: blob: https:; ",
    "connect-src 'self' blob: https: ipc: http://ipc.localhost; ",
    "font-src 'self'; ",
    "worker-src 'self'; ",
    "media-src 'self' blob:; ",
    "manifest-src 'self'; ",
    "object-src 'none'; ",
    "base-uri 'none'; ",
    "form-action 'self'; ",
    "frame-ancestors 'none'; ",
    "report-uri /api/csp-reports; ",
    "report-to csp"
);

/// Wie das eingebettete Frontend die volle App-CSP trägt (LLH-2234, ADR-0125).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CspMode {
    /// Vorgabe: [`FRONTEND_CSP`] scharf.
    #[default]
    Enforce,
    /// Notausgang `--csp-nur-bericht`: [`FRONTEND_CSP_MINDEST`] scharf, [`FRONTEND_CSP`] nur als
    /// `Content-Security-Policy-Report-Only`.
    ReportOnly,
}

/// Setzt die CSP-Köpfe einer Antwort des eingebetteten Frontends je Modus und ersetzt vorhandene.
pub fn set_frontend_csp(headers: &mut axum::http::HeaderMap, mode: CspMode) {
    use axum::http::{header, HeaderName, HeaderValue};
    let (scharf, bericht) = match mode {
        CspMode::Enforce => (FRONTEND_CSP, None),
        CspMode::ReportOnly => (FRONTEND_CSP_MINDEST, Some(FRONTEND_CSP)),
    };
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(scharf),
    );
    match bericht {
        Some(b) => {
            headers.insert(
                header::CONTENT_SECURITY_POLICY_REPORT_ONLY,
                HeaderValue::from_static(b),
            );
        }
        None => {
            headers.remove(header::CONTENT_SECURITY_POLICY_REPORT_ONLY);
        }
    }
    headers.insert(
        HeaderName::from_static("reporting-endpoints"),
        HeaderValue::from_static(REPORTING_ENDPOINTS),
    );
}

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

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::{header, HeaderMap};

    fn werte(h: &HeaderMap, name: impl axum::http::header::AsHeaderName) -> Vec<String> {
        h.get_all(name)
            .iter()
            .map(|v| v.to_str().unwrap().to_string())
            .collect()
    }

    /// Vorgabe (LLH-2234, ADR-0125): die volle App-CSP scharf, kein Report-Only-Kopf.
    #[test]
    fn enforce_setzt_volle_policy_scharf() {
        let mut h = HeaderMap::new();
        h.insert(
            header::CONTENT_SECURITY_POLICY,
            "frame-ancestors 'none'".parse().unwrap(),
        );
        set_frontend_csp(&mut h, CspMode::Enforce);
        assert_eq!(werte(&h, header::CONTENT_SECURITY_POLICY), [FRONTEND_CSP]);
        assert!(werte(&h, header::CONTENT_SECURITY_POLICY_REPORT_ONLY).is_empty());
        assert_eq!(werte(&h, "reporting-endpoints"), [REPORTING_ENDPOINTS]);
    }

    /// Notausgang `--csp-nur-bericht`: Mindest-CSP scharf, die volle nur als Bericht.
    #[test]
    fn report_only_setzt_mindest_scharf_und_volle_als_bericht() {
        let mut h = HeaderMap::new();
        set_frontend_csp(&mut h, CspMode::ReportOnly);
        assert_eq!(
            werte(&h, header::CONTENT_SECURITY_POLICY),
            [FRONTEND_CSP_MINDEST]
        );
        assert_eq!(
            werte(&h, header::CONTENT_SECURITY_POLICY_REPORT_ONLY),
            [FRONTEND_CSP]
        );
        assert_eq!(werte(&h, "reporting-endpoints"), [REPORTING_ENDPOINTS]);
    }

    /// Die volle Policy erlaubt, was die App braucht, meldet an den eigenen Endpunkt und kennt
    /// kein allgemeines `'unsafe-eval'`.
    #[test]
    fn volle_policy_ist_vollstaendig() {
        let p = FRONTEND_CSP;
        for teil in [
            "script-src 'self' 'wasm-unsafe-eval'",
            "img-src 'self' data: blob: https:",
            "connect-src 'self' blob: https: ipc: http://ipc.localhost",
            "worker-src 'self';",
            "media-src 'self' blob:",
            "frame-ancestors 'none'",
            "report-uri /api/csp-reports",
            "report-to csp",
        ] {
            assert!(p.contains(teil), "fehlt: {teil}");
        }
        assert!(!p
            .replace("'wasm-unsafe-eval'", "")
            .contains("'unsafe-eval'"));
        assert!(!p.contains('\n'));
        assert_eq!(CSP_REPORTS_PFAD, "/api/csp-reports");
        assert!(REPORTING_ENDPOINTS.contains(CSP_REPORTS_PFAD));
    }
}
