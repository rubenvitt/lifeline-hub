use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::body::Body;
use axum::http::{header, HeaderMap, HeaderValue, StatusCode, Uri};
use axum::response::Response;
use rust_embed::Embed;
use sha2::{Digest, Sha256};

use crate::schutzkoepfe::{set_frontend_csp, CspMode};

/// Eingebettetes Frontend. Release-Build bettet `frontend/dist` ein,
/// Debug-Build liest zur Laufzeit vom Dateisystem.
#[derive(Embed)]
#[folder = "frontend/dist"]
struct Asset;

/// Präfix der gehashten Vite-Assets.
const ASSETS_PRAEFIX: &str = "assets/";
/// Bilder der Anwenderdoku: auch der Precache des Service Workers lässt sie aus
/// (`globIgnores` in `frontend/vite.config.ts`), sonst lüde jedes Release sie vor.
const DOKU_BILDER_PRAEFIX: &str = "assets/doku/";

/// Die Assets, die die Oberfläche ohne Server braucht (LLH-1980): alles unter `assets/` außer
/// den Doku-Bildern, sortiert. Die iOS-Hülle wärmt sie nach jedem Online-Laden vor
/// (`GET /api/shell`, Feld `assets`).
fn filter_offline_assets(pfade: impl IntoIterator<Item = impl AsRef<str>>) -> Vec<String> {
    let mut liste: Vec<String> = pfade
        .into_iter()
        .filter(|p| {
            let p = p.as_ref();
            p.starts_with(ASSETS_PRAEFIX) && !p.starts_with(DOKU_BILDER_PRAEFIX)
        })
        .map(|p| p.as_ref().to_string())
        .collect();
    liste.sort();
    liste
}

/// [`filter_offline_assets`] über das eingebettete Frontend; ohne Frontend die leere Liste.
pub fn offline_assets() -> Vec<String> {
    filter_offline_assets(Asset::iter())
}

/// MIME-Typ anhand der Dateiendung; ein kleiner fester Satz statt zusätzlicher Dependency.
fn content_type(pfad: &str) -> &'static str {
    match pfad.rsplit('.').next() {
        Some("html") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("ico") => "image/x-icon",
        Some("json") | Some("map") => "application/json",
        Some("webmanifest") => "application/manifest+json",
        Some("woff2") => "font/woff2",
        // HEIC-Decoder (LFH-759): `instantiateStreaming` verlangt genau diesen Typ.
        Some("wasm") => "application/wasm",
        Some("txt") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

/// True, wenn das letzte Pfadsegment eine Dateiendung hat (enthält einen Punkt).
fn hat_dateiendung(pfad: &str) -> bool {
    pfad.rsplit('/').next().is_some_and(|seg| seg.contains('.'))
}

/// Baut die HTTP-Antwort für einen statischen Pfad.
///
/// - Vorhandenes Asset → 200 mit Content-Type und Cache-Header.
/// - Fehlendes Asset **ohne** Dateiendung → SPA-Fallback auf `index.html` (200).
/// - Fehlendes Asset **mit** Dateiendung → 404 (sonst käme index.html etwa als Bild).
/// - Auch `index.html` fehlt → 404.
///
/// `assets/` trägt hash-suffixierte Namen (Vite) → `immutable`. Alles andere (index.html,
/// Service Worker, Manifest) → `no-cache`, damit nach einem Update kein altes Frontend hängt.
fn statische_antwort(pfad: &str, get: impl Fn(&str) -> Option<Vec<u8>>, csp: CspMode) -> Response {
    let pfad = pfad.trim_start_matches('/');
    let pfad = if pfad.is_empty() { "index.html" } else { pfad };

    if let Some(daten) = get(pfad) {
        let daten = if pfad == "sw.js" {
            sw_fuer_modus(daten, csp)
        } else {
            daten
        };
        return baue_antwort(pfad, daten, csp);
    }

    if hat_dateiendung(pfad) {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Body::from("Not Found"))
            .unwrap();
    }

    // SPA-Fallback.
    match get("index.html") {
        Some(daten) => baue_antwort("index.html", daten, csp),
        None => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Body::from("Frontend nicht eingebettet"))
            .unwrap(),
    }
}

/// Marke an der Revision von `index.html` im Precache-Manifest, solange `--csp-nur-bericht` gilt.
const SW_BERICHT_MARKE: &str = "-csp-bericht";

/// `sw.js` je CSP-Modus (LLH-2234, Spec D2). Der Service Worker liefert `index.html` aus seinem
/// Precache mit den Köpfen vom Zeitpunkt des Speicherns. Damit der Notausgang auch installierte
/// Worker erreicht, hängt der Modus `ReportOnly` eine Marke an die Revision von `index.html`
/// (`{url:"index.html",revision:"…"}`, Format von `generateSW`): der Browser sieht einen neuen
/// Worker, `onNeedRefresh` meldet die Aktualisierung, und der neue holt die Seite neu. Scharf
/// bleibt die Datei byte-gleich. Findet sich die Revision nicht, bleibt sie ebenfalls
/// unverändert; `sw_revision_steht_im_gebauten_manifest` hält das Format fest.
fn sw_fuer_modus(daten: Vec<u8>, mode: CspMode) -> Vec<u8> {
    const ANFANG: &[u8] = br#"url:"index.html",revision:""#;
    if mode == CspMode::Enforce {
        return daten;
    }
    let Some(start) = daten.windows(ANFANG.len()).position(|w| w == ANFANG) else {
        return daten;
    };
    let wert = start + ANFANG.len();
    let Some(laenge) = daten[wert..].iter().position(|&b| b == b'"') else {
        return daten;
    };
    let ende = wert + laenge;
    let mut neu = Vec::with_capacity(daten.len() + SW_BERICHT_MARKE.len());
    neu.extend_from_slice(&daten[..ende]);
    neu.extend_from_slice(SW_BERICHT_MARKE.as_bytes());
    neu.extend_from_slice(&daten[ende..]);
    neu
}

fn baue_antwort(pfad: &str, daten: Vec<u8>, csp: CspMode) -> Response {
    let cache = if pfad.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    let mut antwort = Response::builder()
        .status(StatusCode::OK)
        .header(
            header::CONTENT_TYPE,
            HeaderValue::from_static(content_type(pfad)),
        )
        .header(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    if let Some(h) = antwort.headers_mut() {
        set_frontend_csp(h, csp);
    }
    antwort.body(Body::from(daten)).unwrap()
}

/// Ort des HEIC-Decoders (LFH-1000): Glue und WASM von libheif (LGPL 3.0), unverändert und
/// getrennt vom App-Code. Der Vite-Build legt sie hier ab (`frontend/vite.config.ts`), der
/// Worker lädt sie zur Laufzeit (`LIBHEIF_PFAD` in `frontend/src/heic/heicDekodieren.ts`).
const LIBHEIF_PFAD: &str = "bibliotheken/libheif/";
/// Nur diese Namen nimmt das Austauschverzeichnis an; nie ein Pfad aus der Anfrage.
const LIBHEIF_DATEIEN: [&str; 2] = ["libheif.js", "libheif.wasm"];

/// Der Dateiname, wenn `pfad` eine Datei des HEIC-Decoders meint.
fn libheif_datei(pfad: &str) -> Option<&'static str> {
    let name = pfad.trim_start_matches('/').strip_prefix(LIBHEIF_PFAD)?;
    LIBHEIF_DATEIEN.into_iter().find(|d| *d == name)
}

/// Eine Datei des Decoders: aus dem Austauschverzeichnis, wenn der Betreiber sie dort ersetzt
/// hat, sonst die eingebettete. Damit lässt sich die LGPL-Bibliothek tauschen, ohne das Binary
/// neu zu bauen (`frontend/src/heic/LIESMICH.md`).
async fn libheif_lesen(
    datei: &str,
    verzeichnis: Option<&Path>,
    eingebettet: impl Fn(&str) -> Option<Vec<u8>>,
) -> Option<Vec<u8>> {
    if let Some(verzeichnis) = verzeichnis {
        match tokio::fs::read(verzeichnis.join(datei)).await {
            Ok(daten) => return Some(daten),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => tracing::warn!("HEIC-Decoder {datei} aus dem Austauschverzeichnis: {e}"),
        }
    }
    eingebettet(&format!("{LIBHEIF_PFAD}{datei}"))
}

/// Antwort für eine Datei des Decoders. Ohne Hash im Namen: `no-cache` mit ETag, damit ein
/// Austausch beim nächsten Laden ankommt und sonst ein 304 genügt.
fn libheif_antwort(
    datei: &str,
    daten: Option<Vec<u8>>,
    kopf: &HeaderMap,
    csp: CspMode,
) -> Response {
    let Some(daten) = daten else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Body::from("Not Found"))
            .unwrap();
    };
    let hash = Sha256::digest(&daten);
    let etag = format!("\"{}\"", hex_kurz(&hash));
    let etag_wert = HeaderValue::from_str(&etag).expect("Hex ist ein gültiger Header");
    let gleich = kopf
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(',').any(|t| t.trim() == etag));
    let mut antwort = Response::builder()
        .header(header::ETAG, etag_wert)
        .header(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    if let Some(h) = antwort.headers_mut() {
        set_frontend_csp(h, csp);
    }
    if gleich {
        return antwort
            .status(StatusCode::NOT_MODIFIED)
            .body(Body::empty())
            .unwrap();
    }
    antwort
        .status(StatusCode::OK)
        .header(
            header::CONTENT_TYPE,
            HeaderValue::from_static(content_type(datei)),
        )
        .body(Body::from(daten))
        .unwrap()
}

/// Die ersten 16 Bytes als Hex: genug für ein ETag.
fn hex_kurz(bytes: &[u8]) -> String {
    bytes[..16].iter().map(|b| format!("{b:02x}")).collect()
}

/// Axum-Fallback-Handler für die eingebetteten Frontend-Dateien. `Uri` statt `Path`, weil ein
/// Fallback kein gematchtes Routenmuster hat. `heic_decoder` ist das Austauschverzeichnis des
/// HEIC-Decoders (`--heic-decoder-verzeichnis`), `csp` der Modus der App-CSP (`--csp-nur-bericht`).
pub async fn serve(
    uri: Uri,
    kopf: HeaderMap,
    heic_decoder: Option<Arc<PathBuf>>,
    csp: CspMode,
) -> Response {
    // Unbekannte API-Routen fallen nicht auf index.html zurück — Clients erwarten dort JSON/404.
    if uri.path().starts_with("/api/") {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(
                header::CONTENT_TYPE,
                HeaderValue::from_static("application/json"),
            )
            .body(Body::from(r#"{"error":"Nicht gefunden"}"#))
            .unwrap();
    }
    let eingebettet = |p: &str| Asset::get(p).map(|f| f.data.into_owned());
    if let Some(datei) = libheif_datei(uri.path()) {
        let daten = libheif_lesen(
            datei,
            heic_decoder.as_deref().map(PathBuf::as_path),
            eingebettet,
        )
        .await;
        return libheif_antwort(datei, daten, &kopf, csp);
    }
    statische_antwort(uri.path(), eingebettet, csp)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn getter(eintraege: Vec<(&'static str, &'static [u8])>) -> impl Fn(&str) -> Option<Vec<u8>> {
        let map: HashMap<&str, &[u8]> = eintraege.into_iter().collect();
        move |p: &str| map.get(p).map(|b| b.to_vec())
    }

    /// LLH-1980: die iOS-Hülle wärmt genau diese Liste vor. Sie folgt dem Precache des Service
    /// Workers: keine Doku-Bilder, kein HEIC-Decoder, nichts außerhalb von `assets/`.
    #[test]
    fn offline_assets_nimmt_nur_assets_ohne_doku_und_sortiert() {
        let pfade = [
            "index.html",
            "assets/index-b.js",
            "assets/doku/bild.png",
            "assets/a.css",
            "bibliotheken/libheif/libheif.js",
            "sw.js",
        ];
        assert_eq!(
            filter_offline_assets(pfade),
            vec!["assets/a.css".to_string(), "assets/index-b.js".to_string()]
        );
    }

    #[test]
    fn liefert_vorhandenes_asset_mit_content_type_und_cache() {
        let get = getter(vec![("assets/index-abc123.js", b"console.log(1)")]);
        let resp = statische_antwort("/assets/index-abc123.js", get, CspMode::Enforce);
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers().get(header::CONTENT_TYPE).unwrap(),
            "text/javascript; charset=utf-8"
        );
        assert_eq!(
            resp.headers().get(header::CACHE_CONTROL).unwrap(),
            "public, max-age=31536000, immutable"
        );
    }

    /// LFH-759: der HEIC-Decoder lädt `libheif.wasm`; ohne `application/wasm` scheitert
    /// `WebAssembly.instantiateStreaming`, und Emscripten fällt auf den langsamen Weg zurück.
    #[test]
    fn webassembly_hat_seinen_typ() {
        let get = getter(vec![("assets/libheif-abc123.wasm", b"\0asm")]);
        let resp = statische_antwort("/assets/libheif-abc123.wasm", get, CspMode::Enforce);
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers().get(header::CONTENT_TYPE).unwrap(),
            "application/wasm"
        );
    }

    #[test]
    fn leerer_pfad_liefert_index_html_mit_no_cache() {
        let get = getter(vec![("index.html", b"<!doctype html>")]);
        let resp = statische_antwort("/", get, CspMode::Enforce);
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers().get(header::CONTENT_TYPE).unwrap(),
            "text/html; charset=utf-8"
        );
        assert_eq!(
            resp.headers().get(header::CACHE_CONTROL).unwrap(),
            "no-cache"
        );
    }

    #[test]
    fn root_level_sw_js_bekommt_no_cache() {
        let get = getter(vec![("sw.js", b"self.skipWaiting()")]);
        let resp = statische_antwort("/sw.js", get, CspMode::Enforce);
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers().get(header::CONTENT_TYPE).unwrap(),
            "text/javascript; charset=utf-8"
        );
        assert_eq!(
            resp.headers().get(header::CACHE_CONTROL).unwrap(),
            "no-cache"
        );
    }

    #[test]
    fn unbekannte_route_ohne_endung_faellt_auf_index_zurueck() {
        let get = getter(vec![("index.html", b"<!doctype html>")]);
        let resp = statische_antwort("/einsaetze/42", get, CspMode::Enforce);
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers().get(header::CONTENT_TYPE).unwrap(),
            "text/html; charset=utf-8"
        );
    }

    #[test]
    fn fehlendes_asset_mit_endung_ist_404() {
        let get = getter(vec![("index.html", b"<!doctype html>")]);
        let resp = statische_antwort("/assets/fehlt.js", get, CspMode::Enforce);
        assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    }

    #[test]
    fn ohne_eingebettetes_index_html_ist_404() {
        let get = getter(vec![]);
        let resp = statische_antwort("/", get, CspMode::Enforce);
        assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    }

    /// LFH-1000: nur genau die zwei Dateien des Decoders, kein Unterpfad, kein Durchgriff.
    #[test]
    fn libheif_nimmt_nur_die_zwei_namen() {
        assert_eq!(
            libheif_datei("/bibliotheken/libheif/libheif.js"),
            Some("libheif.js")
        );
        assert_eq!(
            libheif_datei("/bibliotheken/libheif/libheif.wasm"),
            Some("libheif.wasm")
        );
        for pfad in [
            "/bibliotheken/libheif/",
            "/bibliotheken/libheif/LIESMICH.md",
            "/bibliotheken/libheif/../../etc/passwd",
            "/bibliotheken/libheif/x/libheif.js",
            "/assets/libheif.js",
        ] {
            assert_eq!(libheif_datei(pfad), None, "{pfad}");
        }
    }

    /// LFH-1000: das Austauschverzeichnis schlägt die eingebettete Datei; was dort fehlt, bleibt
    /// eingebettet. Ohne Verzeichnis gilt immer die eingebettete.
    #[tokio::test]
    async fn libheif_aus_dem_austauschverzeichnis() {
        let verzeichnis = tempfile::tempdir().unwrap();
        std::fs::write(verzeichnis.path().join("libheif.wasm"), b"ersetzt").unwrap();
        let eingebettet = |p: &str| Some(format!("eingebettet:{p}").into_bytes());

        let wasm = libheif_lesen("libheif.wasm", Some(verzeichnis.path()), eingebettet).await;
        assert_eq!(wasm.as_deref(), Some(&b"ersetzt"[..]));
        let glue = libheif_lesen("libheif.js", Some(verzeichnis.path()), eingebettet).await;
        assert_eq!(
            glue.as_deref(),
            Some(&b"eingebettet:bibliotheken/libheif/libheif.js"[..])
        );
        let ohne = libheif_lesen("libheif.wasm", None, eingebettet).await;
        assert_eq!(
            ohne.as_deref(),
            Some(&b"eingebettet:bibliotheken/libheif/libheif.wasm"[..])
        );
    }

    /// Die CSP-Köpfe des Frontends je Modus (LLH-2234, ADR-0125), je genau einmal.
    fn hat_frontend_csp(resp: &Response, mode: CspMode) {
        use crate::schutzkoepfe::{FRONTEND_CSP, FRONTEND_CSP_MINDEST, REPORTING_ENDPOINTS};
        let werte = |n: header::HeaderName| -> Vec<_> {
            resp.headers().get_all(n).iter().cloned().collect()
        };
        let (scharf, bericht): (&str, &[&str]) = match mode {
            CspMode::Enforce => (FRONTEND_CSP, &[]),
            CspMode::ReportOnly => (FRONTEND_CSP_MINDEST, &[FRONTEND_CSP]),
        };
        assert_eq!(werte(header::CONTENT_SECURITY_POLICY), [scharf]);
        assert_eq!(werte(header::CONTENT_SECURITY_POLICY_REPORT_ONLY), bericht);
        assert_eq!(
            werte(header::HeaderName::from_static("reporting-endpoints")),
            [REPORTING_ENDPOINTS]
        );
    }

    /// HTML und Assets tragen die scharfe Mindest-CSP und die volle als Report-Only; Assets auch,
    /// weil ein Worker die CSP seiner eigenen Antwort erbt.
    #[test]
    fn baue_antwort_traegt_frontend_csp() {
        for m in [CspMode::Enforce, CspMode::ReportOnly] {
            hat_frontend_csp(
                &baue_antwort("index.html", b"<!doctype html>".to_vec(), m),
                m,
            );
            hat_frontend_csp(&baue_antwort("assets/x.js", b"1".to_vec(), m), m);
        }
    }

    /// Der HEIC-Decoder hat einen eigenen Weg mit ETag; 200 und 304 tragen dieselben Köpfe.
    #[test]
    fn libheif_antwort_traegt_frontend_csp() {
        for m in [CspMode::Enforce, CspMode::ReportOnly] {
            let wasm = || Some(b"\0asm".to_vec());
            let resp = libheif_antwort("libheif.wasm", wasm(), &HeaderMap::new(), m);
            hat_frontend_csp(&resp, m);
            let mut kopf = HeaderMap::new();
            kopf.insert(header::IF_NONE_MATCH, resp.headers()[header::ETAG].clone());
            let resp = libheif_antwort("libheif.wasm", wasm(), &kopf, m);
            assert_eq!(resp.status(), StatusCode::NOT_MODIFIED);
            hat_frontend_csp(&resp, m);
        }
    }

    /// Der Modus reist vom Aufruf bis in die Antwort, auch über den SPA-Fallback (LLH-2234).
    #[test]
    fn statische_antwort_traegt_den_modus() {
        let get = |p: &str| (p == "index.html").then(|| b"<!doctype html>".to_vec());
        for m in [CspMode::Enforce, CspMode::ReportOnly] {
            hat_frontend_csp(&statische_antwort("/", get, m), m);
            hat_frontend_csp(&statische_antwort("/einsaetze/42", get, m), m);
        }
    }

    #[test]
    fn libheif_antwort_mit_etag_und_304() {
        let resp = libheif_antwort(
            "libheif.wasm",
            Some(b"\0asm".to_vec()),
            &HeaderMap::new(),
            CspMode::Enforce,
        );
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers().get(header::CONTENT_TYPE).unwrap(),
            "application/wasm"
        );
        assert_eq!(
            resp.headers().get(header::CACHE_CONTROL).unwrap(),
            "no-cache"
        );
        let etag = resp.headers().get(header::ETAG).unwrap().clone();

        let mut kopf = HeaderMap::new();
        kopf.insert(header::IF_NONE_MATCH, etag.clone());
        let resp = libheif_antwort(
            "libheif.wasm",
            Some(b"\0asm".to_vec()),
            &kopf,
            CspMode::Enforce,
        );
        assert_eq!(resp.status(), StatusCode::NOT_MODIFIED);

        let resp = libheif_antwort(
            "libheif.wasm",
            Some(b"\0asm-neu".to_vec()),
            &kopf,
            CspMode::Enforce,
        );
        assert_eq!(resp.status(), StatusCode::OK);
        assert_ne!(resp.headers().get(header::ETAG).unwrap(), &etag);

        let resp = libheif_antwort("libheif.js", None, &HeaderMap::new(), CspMode::Enforce);
        assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    }

    /// LFH-1000: der Fallback-Handler liefert den ersetzten Decoder aus.
    #[tokio::test]
    async fn serve_liefert_den_ersetzten_decoder() {
        use axum::body::to_bytes;
        let verzeichnis = tempfile::tempdir().unwrap();
        std::fs::write(verzeichnis.path().join("libheif.js"), b"var libheif;").unwrap();
        let uri: Uri = "/bibliotheken/libheif/libheif.js".parse().unwrap();
        let resp = serve(
            uri,
            HeaderMap::new(),
            Some(Arc::new(verzeichnis.path().to_path_buf())),
            CspMode::Enforce,
        )
        .await;
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers().get(header::CONTENT_TYPE).unwrap(),
            "text/javascript; charset=utf-8"
        );
        let body = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        assert_eq!(&body[..], b"var libheif;");
    }

    #[tokio::test]
    async fn unbekannte_api_route_faellt_nicht_auf_html_zurueck() {
        use axum::http::Uri;
        let uri: Uri = "/api/gibtsnicht".parse().unwrap();
        let resp = serve(uri, HeaderMap::new(), None, CspMode::Enforce).await;
        assert_eq!(resp.status(), StatusCode::NOT_FOUND);
        assert_eq!(
            resp.headers().get(header::CONTENT_TYPE).unwrap(),
            "application/json"
        );
    }

    /// Ein Ausschnitt im Format, das `vite-plugin-pwa` (`generateSW`) in `sw.js` schreibt.
    const SW_BEISPIEL: &[u8] = br#"s.precacheAndRoute([{url:"index.html",revision:"f5b19c0f399178fa1aad88a876fe77d6"},{url:"alarm-sw.js",revision:"1"}],{})"#;

    /// Scharf (Vorgabe) bleibt `sw.js` unverändert (LLH-2234).
    #[test]
    fn sw_scharf_bleibt_bytegleich() {
        assert_eq!(
            sw_fuer_modus(SW_BEISPIEL.to_vec(), CspMode::Enforce),
            SW_BEISPIEL
        );
    }

    /// Im Notausgang ändert sich nur die Revision von `index.html`: der Browser sieht einen neuen
    /// Service Worker, der die Seite mit den Report-Only-Köpfen neu holt (Spec D2).
    #[test]
    fn sw_bericht_aendert_nur_index_revision() {
        let neu =
            String::from_utf8(sw_fuer_modus(SW_BEISPIEL.to_vec(), CspMode::ReportOnly)).unwrap();
        assert!(neu.contains(
            r#"{url:"index.html",revision:"f5b19c0f399178fa1aad88a876fe77d6-csp-bericht"}"#
        ));
        assert!(neu.contains(r#"{url:"alarm-sw.js",revision:"1"}"#));
        assert_eq!(neu.len(), SW_BEISPIEL.len() + "-csp-bericht".len());
    }

    /// Der gebaute Service Worker trägt das erwartete Format; ändert ein Workbox-Update es, wird
    /// dieser Test rot statt dass der Notausgang still nichts tut. Ohne `frontend/dist` prüft er
    /// nichts und sagt das.
    #[test]
    fn sw_revision_steht_im_gebauten_manifest() {
        let pfad = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("frontend/dist/sw.js");
        let Ok(daten) = std::fs::read(&pfad) else {
            eprintln!("frontend/dist/sw.js fehlt: Manifest-Format nicht geprüft");
            return;
        };
        assert_ne!(sw_fuer_modus(daten.clone(), CspMode::ReportOnly), daten);
    }

    /// Der Fallback wendet die Umschreibung auf `sw.js` an, sonst auf nichts.
    #[test]
    fn statische_antwort_schreibt_nur_sw_um() {
        use axum::body::to_bytes;
        let get = |_: &str| Some(SW_BEISPIEL.to_vec());
        let rt = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        let koerper = |pfad: &str| {
            let resp = statische_antwort(pfad, get, CspMode::ReportOnly);
            rt.block_on(to_bytes(resp.into_body(), usize::MAX)).unwrap()
        };
        assert!(String::from_utf8_lossy(&koerper("/sw.js")).contains("-csp-bericht"));
        assert_eq!(&koerper("/assets/x.js")[..], SW_BEISPIEL);
    }
}
