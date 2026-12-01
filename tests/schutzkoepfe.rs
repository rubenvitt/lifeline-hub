//! Schutzköpfe an jeder Antwort (LFH-797, Spec `http-schutzkoepfe`; LLH-2191, ADR-0117).
//!
//! Die Schichten in `app.rs` setzen `X-Content-Type-Options: nosniff`, die Rahmenschutz-CSP
//! `frame-ancestors 'none'` und `Referrer-Policy`, wo die Route sie nicht schon setzt. Geprüft wird an Antworten, die heute keine Route selbst versieht (JSON, 401, 404 unter
//! `/api/`, 405, Frontend-Fallback), und an einem Anhang-Download, dessen Route den Kopf selbst
//! setzt: dort steht er genau einmal. Der Download des Karten-Hintergrundbilds steht in
//! `tests/karte_hintergrundbild.rs` (eigener Upload-Harness).

use axum::body::Body;
use axum::http::{header, HeaderMap, Request, StatusCode};
use tower::ServiceExt;

use crate::common;
use common::{
    einsatz_anlegen, login_cookie, person_anlegen, schaden_anhang, setup, setup_mit_optionen,
    setup_mit_pool,
};
use lifeline_hub::app::RouterOptionen;

async fn kopf(app: &axum::Router, uri: &str, cookie: Option<&str>) -> (StatusCode, HeaderMap) {
    let mut req = Request::builder().method("GET").uri(uri);
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    let resp = app
        .clone()
        .oneshot(req.body(Body::empty()).unwrap())
        .await
        .unwrap();
    (resp.status(), resp.headers().clone())
}

/// Genau ein `X-Content-Type-Options`, und zwar `nosniff`.
fn nosniff_genau_einmal(headers: &HeaderMap) {
    let werte: Vec<_> = headers
        .get_all(header::X_CONTENT_TYPE_OPTIONS)
        .iter()
        .collect();
    assert_eq!(werte, ["nosniff"], "X-Content-Type-Options: {werte:?}");
}

/// Genau eine `Content-Security-Policy`, und sie verbietet jeden Rahmen.
fn rahmenschutz_genau_einmal(headers: &HeaderMap) -> String {
    let werte: Vec<_> = headers
        .get_all(header::CONTENT_SECURITY_POLICY)
        .iter()
        .map(|v| v.to_str().unwrap().to_string())
        .collect();
    assert_eq!(werte.len(), 1, "Content-Security-Policy: {werte:?}");
    assert!(
        werte[0].contains("frame-ancestors 'none'"),
        "kein Rahmenschutz: {werte:?}"
    );
    werte[0].clone()
}

/// Genau eine `Referrer-Policy`, und zwar `strict-origin-when-cross-origin`.
fn referrer_genau_einmal(headers: &HeaderMap) {
    let werte: Vec<_> = headers.get_all(header::REFERRER_POLICY).iter().collect();
    assert_eq!(
        werte,
        ["strict-origin-when-cross-origin"],
        "Referrer-Policy: {werte:?}"
    );
}

/// Alle Köpfe, die jede Antwort trägt.
fn schutzkoepfe(headers: &HeaderMap) {
    nosniff_genau_einmal(headers);
    rahmenschutz_genau_einmal(headers);
    referrer_genau_einmal(headers);
}

#[tokio::test]
async fn json_antwort_traegt_schutzkoepfe() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, h) = kopf(&app, "/api/auth/me", Some(&admin)).await;
    assert_eq!(s, StatusCode::OK);
    schutzkoepfe(&h);
}

#[tokio::test]
async fn fehlerantwort_ohne_anmeldung_traegt_schutzkoepfe() {
    let app = setup().await;
    let (s, h) = kopf(&app, "/api/auth/me", None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    schutzkoepfe(&h);
}

#[tokio::test]
async fn unbekannte_api_route_traegt_schutzkoepfe() {
    let app = setup().await;
    let (s, h) = kopf(&app, "/api/gibt-es-nicht", None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    schutzkoepfe(&h);
}

/// Der Frontend-Fallback (`static_files::serve`). Im Test ist `frontend/dist` leer, die Antwort
/// ist also seine 404 — der Kopf hängt an jeder Antwort des Fallbacks. Den passenden
/// Content-Type je Endung sichern die Unit-Tests in `src/static_files.rs`.
#[tokio::test]
async fn frontend_fallback_traegt_schutzkoepfe() {
    let app = setup().await;
    let (_, h) = kopf(&app, "/", None).await;
    schutzkoepfe(&h);
}

/// Der 405-Fallback (`methode_nicht_erlaubt`) liegt innerhalb der Schicht.
#[tokio::test]
async fn methode_nicht_erlaubt_traegt_schutzkoepfe() {
    let app = setup().await;
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("DELETE")
                .uri("/api/auth/me")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::METHOD_NOT_ALLOWED);
    schutzkoepfe(resp.headers());
}

/// Lädt einen Schadens-Anhang (`text/plain`, bereinigte Fassung) und liefert Status und Köpfe.
async fn anhang_download() -> (StatusCode, HeaderMap) {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = schaden_anhang(&pool, einsatz).await;
    // Kein Bild: die bereinigte Fassung reicht die Bytes unverändert durch (sonst 422 für die
    // drei Bytes des Fixture-„JPEG“).
    sqlx::query("UPDATE anhang SET mime = 'text/plain' WHERE id = ?")
        .bind(aid)
        .execute(&pool)
        .await
        .unwrap();
    let sid: i64 =
        sqlx::query_scalar("SELECT schaden_id FROM einsatz_schaden_anhang WHERE anhang_id = ?")
            .bind(aid)
            .fetch_one(&pool)
            .await
            .unwrap();

    kopf(
        &app,
        &format!("/api/incidents/{einsatz}/damages/{sid}/attachments/{aid}/file"),
        Some(&admin),
    )
    .await
}

/// `anhang_antwort` setzt `nosniff` und `ANHANG_CSP` selbst; die Schichten verdoppeln sie nicht.
#[tokio::test]
async fn anhang_download_traegt_eine_csp_mit_rahmenschutz() {
    let (s, h) = anhang_download().await;
    assert_eq!(s, StatusCode::OK);
    nosniff_genau_einmal(&h);
    // Die Route setzt `ANHANG_CSP` selbst; die Schicht lässt ihn stehen, also muss er den
    // Rahmenschutz selbst tragen (ADR-0117).
    let csp = rahmenschutz_genau_einmal(&h);
    assert!(csp.contains("sandbox"), "ANHANG_CSP: {csp}");
    referrer_genau_einmal(&h);
}

// ── no-store unter /api/ (LLH-2191) ─────────────────────────────────────────────────────

fn cache_control(headers: &HeaderMap) -> Vec<String> {
    headers
        .get_all(header::CACHE_CONTROL)
        .iter()
        .map(|v| v.to_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn api_json_ohne_eigenen_kopf_traegt_no_store() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, h) = kopf(&app, "/api/auth/me", Some(&admin)).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(cache_control(&h), ["no-store"]);
}

#[tokio::test]
async fn api_fehler_traegt_no_store() {
    let app = setup().await;
    let (s, h) = kopf(&app, "/api/auth/me", None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    assert_eq!(cache_control(&h), ["no-store"]);
    let (s, h) = kopf(&app, "/api/gibt-es-nicht", None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(cache_control(&h), ["no-store"]);
}

/// Die CSV-Exporte tragen Personendaten und setzen selbst keinen Cache-Kopf.
#[tokio::test]
async fn csv_export_traegt_no_store() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Muster","vorname":"Erika"}"#).await;
    let (s, h) = kopf(
        &app,
        &format!("/api/incidents/{e}/persons/export"),
        Some(&admin),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(cache_control(&h), ["no-store"]);
}

/// Die bereinigte Fassung eines Anhangs setzt `private, no-cache` selbst; der bleibt allein.
#[tokio::test]
async fn eigener_cache_kopf_bleibt_genau_einmal() {
    let (s, h) = anhang_download().await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(cache_control(&h), ["private, no-cache"]);
}

/// Außerhalb von `/api/` setzt die Schicht nichts (der Fallback ist im Test die 404 ohne Frontend).
#[tokio::test]
async fn frontend_fallback_ohne_no_store() {
    let app = setup().await;
    let (_, h) = kopf(&app, "/", None).await;
    assert!(
        !cache_control(&h).iter().any(|v| v.contains("no-store")),
        "{:?}",
        cache_control(&h)
    );
}

// ── HSTS nur mit `--hsts` unter `--tls` (LLH-2191) ──────────────────────────────────────

#[tokio::test]
async fn ohne_hsts_kein_kopf() {
    let app = setup().await;
    let (_, h) = kopf(&app, "/api/auth/me", None).await;
    assert!(h.get(header::STRICT_TRANSPORT_SECURITY).is_none());
}

#[tokio::test]
async fn mit_hsts_genau_der_wert() {
    let (app, _pool) = setup_mit_optionen(RouterOptionen {
        hsts: true,
        csp_mode: lifeline_hub::schutzkoepfe::CspMode::Enforce,
        ..Default::default()
    })
    .await;
    for pfad in ["/api/auth/me", "/"] {
        let (_, h) = kopf(&app, pfad, None).await;
        let werte: Vec<_> = h
            .get_all(header::STRICT_TRANSPORT_SECURITY)
            .iter()
            .collect();
        assert_eq!(werte, ["max-age=31536000"], "[{pfad}] HSTS: {werte:?}");
    }
}

/// Das eingebettete Frontend trägt die volle App-CSP scharf, der Notausgang `--csp-nur-bericht`
/// stellt auf Report-Only zurück (LLH-2234, ADR-0126). Braucht `frontend/dist`; ohne Bundle liefert
/// der Fallback nur seine 404, dann prüft der Test nichts und sagt das. Die Köpfe je Modus sichern
/// sonst die Unit-Tests in `src/static_files.rs`.
#[tokio::test]
async fn frontend_traegt_app_csp_je_modus() {
    use lifeline_hub::schutzkoepfe::{CspMode, FRONTEND_CSP, FRONTEND_CSP_MINDEST};
    let dist = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("frontend/dist/index.html");
    if !dist.exists() {
        eprintln!("frontend/dist fehlt: Modus-Durchreichung nicht geprüft");
        return;
    }
    for (mode, scharf, bericht) in [
        (CspMode::Enforce, FRONTEND_CSP, None),
        (
            CspMode::ReportOnly,
            FRONTEND_CSP_MINDEST,
            Some(FRONTEND_CSP),
        ),
    ] {
        let (app, _pool) = setup_mit_optionen(RouterOptionen {
            csp_mode: mode,
            ..RouterOptionen::default()
        })
        .await;
        let (s, h) = kopf(&app, "/", None).await;
        assert_eq!(s, StatusCode::OK, "{mode:?}");
        assert_eq!(rahmenschutz_genau_einmal(&h), scharf, "{mode:?}");
        let probe: Vec<_> = h
            .get_all(header::CONTENT_SECURITY_POLICY_REPORT_ONLY)
            .iter()
            .map(|v| v.to_str().unwrap())
            .collect();
        assert_eq!(probe, bericht.into_iter().collect::<Vec<_>>(), "{mode:?}");
    }
}

/// Der Modus reist vom Router bis in die Antwort, ohne `frontend/dist`: über den ausgetauschten
/// HEIC-Decoder (`--heic-decoder-verzeichnis`), den `static_files::serve` mit denselben Köpfen
/// ausliefert (LLH-2234). Fällt die Durchreichung in `app.rs` weg, wird der Notausgang-Fall rot.
#[tokio::test]
async fn heic_decoder_traegt_app_csp_je_modus() {
    use lifeline_hub::schutzkoepfe::{CspMode, FRONTEND_CSP, FRONTEND_CSP_MINDEST};
    let verzeichnis = tempfile::tempdir().unwrap();
    std::fs::write(verzeichnis.path().join("libheif.js"), b"var libheif;").unwrap();
    for (mode, scharf, bericht) in [
        (CspMode::Enforce, FRONTEND_CSP, None),
        (
            CspMode::ReportOnly,
            FRONTEND_CSP_MINDEST,
            Some(FRONTEND_CSP),
        ),
    ] {
        let (app, _pool) = setup_mit_optionen(RouterOptionen {
            heic_decoder_verzeichnis: Some(verzeichnis.path().to_path_buf()),
            csp_mode: mode,
            ..RouterOptionen::default()
        })
        .await;
        let (s, h) = kopf(&app, "/bibliotheken/libheif/libheif.js", None).await;
        assert_eq!(s, StatusCode::OK, "{mode:?}");
        assert_eq!(rahmenschutz_genau_einmal(&h), scharf, "{mode:?}");
        let probe: Vec<_> = h
            .get_all(header::CONTENT_SECURITY_POLICY_REPORT_ONLY)
            .iter()
            .map(|v| v.to_str().unwrap())
            .collect();
        assert_eq!(probe, bericht.into_iter().collect::<Vec<_>>(), "{mode:?}");
    }
}
