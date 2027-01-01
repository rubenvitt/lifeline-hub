//! Leckprüfung neuer Passwörter (LLH-2284, ADR-0167): Wechsel im Profil (`POST
//! /api/auth/password`) und Festlegen nach Einmalpasswort (`POST /api/auth/password/set`)
//! lehnen häufige Passwörter immer und geleakte mit eingeschalteter Prüfung ab; fällt der
//! Leckdienst aus, gilt das Passwort als angenommen.
//!
//! Der Leckdienst ist ein Stub auf 127.0.0.1, angebunden über `Leckpruefung::mit_basis`.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};
use sha1::{Digest, Sha1};
use tower::ServiceExt;

use lifeline_hub::auth::passwort_pruefung::Leckpruefung;

use crate::common;
use common::{anfrage, benutzer_anlegen, login_cookie, setup, setup_mit_state};

const MELDUNG: &str =
    "Dieses Passwort ist aus bekannten Datenlecks bekannt und deshalb unsicher. Bitte ein anderes wählen.";
/// Steht nicht in der eingebetteten Liste; der Stub meldet es als geleakt.
const GELEAKT: &str = "Lagekarte-geleakt-1";
const GUT: &str = "Kaffeekanne-Lagekarte-7";

fn sha1_hex(passwort: &str) -> String {
    Sha1::digest(passwort.as_bytes())
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect()
}

/// Stub des Leckdienstes: kennt [`GELEAKT`], füllt jede Antwort mit einer Zeile `:0` auf und
/// zählt die Abrufe. Mit `status` ≠ 200 antwortet er nur mit diesem Status.
async fn stub(status: StatusCode) -> (String, Arc<AtomicUsize>) {
    let zaehler = Arc::new(AtomicUsize::new(0));
    let z = zaehler.clone();
    let hash = sha1_hex(GELEAKT);
    let app = axum::Router::new().route(
        "/range/{praefix}",
        axum::routing::get(
            move |axum::extract::Path(praefix): axum::extract::Path<String>,
                  koepfe: axum::http::HeaderMap| {
                let z = z.clone();
                let hash = hash.clone();
                async move {
                    z.fetch_add(1, Ordering::SeqCst);
                    assert_eq!(praefix.len(), 5, "nur fünf Zeichen verlassen den Server");
                    assert_eq!(
                        koepfe.get("add-padding").and_then(|v| v.to_str().ok()),
                        Some("true")
                    );
                    if status != StatusCode::OK {
                        return (status, String::new());
                    }
                    let mut rumpf = String::from("0018A45C4D1DEF81644B54AB7F969B88D65:0\r\n");
                    if hash.starts_with(&praefix) {
                        rumpf.push_str(&format!("{}:42\r\n", &hash[5..]));
                    }
                    (StatusCode::OK, rumpf)
                }
            },
        ),
    );
    let lauscher = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let adresse = lauscher.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(lauscher, app).await.unwrap() });
    (format!("http://{adresse}"), zaehler)
}

/// App mit eingeschalteter Prüfung gegen `basis`.
async fn app_mit_pruefung(basis: &str) -> axum::Router {
    let leck = Leckpruefung::mit_basis(basis);
    setup_mit_state(move |s| s.passwort_leckpruefung = leck)
        .await
        .0
}

fn wechsel(alt: &str, neu: &str) -> String {
    format!(r#"{{"altes_passwort":"{alt}","neues_passwort":"{neu}"}}"#)
}

/// Legt `nutzerin` (Passwort `nutzerinpw1`) an und liefert ihr Sitzungs-Cookie.
async fn nutzerin(app: &axum::Router) -> String {
    let admin = login_cookie(app, "admin", "startpw12").await;
    benutzer_anlegen(app, &admin, "nutzerin", "keine").await;
    login_cookie(app, "nutzerin", "nutzerinpw1").await
}

async fn login_status(app: &axum::Router, passwort: &str) -> StatusCode {
    let body = format!(r#"{{"benutzername":"nutzerin","passwort":"{passwort}"}}"#);
    anfrage(app, "POST", "/api/auth/login", "", Some(&body))
        .await
        .0
}

/// Gibt `maxim` ein Einmalpasswort, meldet ihn damit an und liefert das Wechsel-Cookie.
async fn zwischenschritt(app: &axum::Router) -> String {
    let admin = login_cookie(app, "admin", "startpw12").await;
    let max = benutzer_anlegen(app, &admin, "maxim", "keine").await;
    let (status, json) = anfrage(
        app,
        "POST",
        &format!("/api/users/{max}/one-time-password"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{json}");
    let pw = json["einmalpasswort"].as_str().unwrap().to_string();
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({"benutzername": "maxim", "passwort": pw}).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    resp.headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .map(|c| c.to_str().unwrap().split(';').next().unwrap().to_string())
        .find(|c| c.starts_with("passwort_wechsel=") && c.len() > "passwort_wechsel=".len())
        .expect("der Zwischenschritt setzt das Wechsel-Cookie")
}

async fn festlegen(app: &axum::Router, wechsel_cookie: &str, neu: &str) -> (StatusCode, Value) {
    let body = json!({ "neues_passwort": neu }).to_string();
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/password/set")
                .header(header::COOKIE, wechsel_cookie)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

#[tokio::test]
async fn wechsel_mit_haeufigem_passwort_ist_422_und_aendert_nichts() {
    let app = setup().await;
    let cookie = nutzerin(&app).await;

    let (status, json) = anfrage(
        &app,
        "POST",
        "/api/auth/password",
        &cookie,
        Some(&wechsel("nutzerinpw1", "Password123")),
    )
    .await;

    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(json["error"], MELDUNG);
    assert_eq!(login_status(&app, "nutzerinpw1").await, StatusCode::OK);
}

#[tokio::test]
async fn festlegen_mit_haeufigem_passwort_ist_422_und_zweiter_versuch_gelingt() {
    let app = setup().await;
    let wechsel_cookie = zwischenschritt(&app).await;

    let (status, json) = festlegen(&app, &wechsel_cookie, "qwertyuiop").await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(json["error"], MELDUNG);

    let (status, json) = festlegen(&app, &wechsel_cookie, GUT).await;
    assert_eq!(status, StatusCode::OK, "{json}");
}

#[tokio::test]
async fn wechsel_mit_geleaktem_passwort_ist_422_wenn_pruefung_an() {
    let (basis, zaehler) = stub(StatusCode::OK).await;
    let app = app_mit_pruefung(&basis).await;
    let cookie = nutzerin(&app).await;

    let (status, json) = anfrage(
        &app,
        "POST",
        "/api/auth/password",
        &cookie,
        Some(&wechsel("nutzerinpw1", GELEAKT)),
    )
    .await;

    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(json["error"], MELDUNG);
    assert_eq!(zaehler.load(Ordering::SeqCst), 1);
    assert_eq!(login_status(&app, "nutzerinpw1").await, StatusCode::OK);
}

#[tokio::test]
async fn wechsel_mit_geleaktem_passwort_gelingt_ohne_pruefung() {
    let app = setup().await;
    let cookie = nutzerin(&app).await;

    let (status, _) = anfrage(
        &app,
        "POST",
        "/api/auth/password",
        &cookie,
        Some(&wechsel("nutzerinpw1", GELEAKT)),
    )
    .await;

    assert_eq!(status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn wechsel_ohne_treffer_gelingt_wenn_pruefung_an() {
    let (basis, zaehler) = stub(StatusCode::OK).await;
    let app = app_mit_pruefung(&basis).await;
    let cookie = nutzerin(&app).await;

    let (status, _) = anfrage(
        &app,
        "POST",
        "/api/auth/password",
        &cookie,
        Some(&wechsel("nutzerinpw1", GUT)),
    )
    .await;

    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(zaehler.load(Ordering::SeqCst), 1);
    assert_eq!(login_status(&app, GUT).await, StatusCode::OK);
}

#[tokio::test]
async fn wechsel_gelingt_wenn_dienst_500_liefert() {
    let (basis, zaehler) = stub(StatusCode::INTERNAL_SERVER_ERROR).await;
    let app = app_mit_pruefung(&basis).await;
    let cookie = nutzerin(&app).await;

    let (status, _) = anfrage(
        &app,
        "POST",
        "/api/auth/password",
        &cookie,
        Some(&wechsel("nutzerinpw1", GELEAKT)),
    )
    .await;

    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(zaehler.load(Ordering::SeqCst), 1);
}

/// Die Frist selbst misst `auth::passwort_pruefung` mit virtueller Uhr (LLH-2771): Hier liefen
/// neben der Frist die Argon2-Hashes des Wechsels, und auf einem langsamen Runner war die echte
/// Zeit dann länger, ohne dass am Zeitlimit etwas falsch war.
#[tokio::test]
async fn wechsel_gelingt_wenn_dienst_schweigt() {
    // Ein Port, der annimmt, aber nie antwortet.
    let lauscher = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let basis = format!("http://{}", lauscher.local_addr().unwrap());
    let zaehler = Arc::new(AtomicUsize::new(0));
    let z = zaehler.clone();
    tokio::spawn(async move {
        let mut offen = Vec::new();
        while let Ok((verbindung, _)) = lauscher.accept().await {
            z.fetch_add(1, Ordering::SeqCst);
            offen.push(verbindung);
        }
    });
    let app = app_mit_pruefung(&basis).await;
    let cookie = nutzerin(&app).await;

    let (status, _) = anfrage(
        &app,
        "POST",
        "/api/auth/password",
        &cookie,
        Some(&wechsel("nutzerinpw1", GELEAKT)),
    )
    .await;

    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(zaehler.load(Ordering::SeqCst), 1, "ein Abruf, kein zweiter");
    assert_eq!(login_status(&app, GELEAKT).await, StatusCode::OK);
}

#[tokio::test]
async fn falsches_altes_passwort_fragt_den_dienst_nicht() {
    let (basis, zaehler) = stub(StatusCode::OK).await;
    let app = app_mit_pruefung(&basis).await;
    let cookie = nutzerin(&app).await;

    let (status, _) = anfrage(
        &app,
        "POST",
        "/api/auth/password",
        &cookie,
        Some(&wechsel("falsch-falsch", GUT)),
    )
    .await;

    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(zaehler.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn festlegen_mit_geleaktem_passwort_ist_422_und_zweiter_versuch_gelingt() {
    let (basis, zaehler) = stub(StatusCode::OK).await;
    let app = app_mit_pruefung(&basis).await;
    let wechsel_cookie = zwischenschritt(&app).await;

    let (status, json) = festlegen(&app, &wechsel_cookie, GELEAKT).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(json["error"], MELDUNG);

    let (status, json) = festlegen(&app, &wechsel_cookie, GUT).await;
    assert_eq!(status, StatusCode::OK, "{json}");
    assert_eq!(zaehler.load(Ordering::SeqCst), 2);
}
