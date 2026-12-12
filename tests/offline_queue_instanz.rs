//! Offline-Queue an Instanz und Konto gebunden (LLH-2205, ADR-0128; LLH-2378, ADR-0179): der Kopf
//! `X-Offline-Queue-Instanz` wird gegen die Speicherkennung des Kontos geprüft, im Übergang auch
//! gegen die instanzweite.
//!
//! Eigenständiges Testprogramm (`src/AGENTS.md`, „Integrationstests in Bündeln“): es setzt die
//! prozessweite Instanzkennung (`instanz::set_instanz_kennung`) wie `main`.

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use serde_json::Value;
use tower::ServiceExt;

mod common;
use common::{anfrage, benutzer_anlegen, einsatz_anlegen_mit, login_cookie, setup_mit_pool};

const KENNUNG: &str = "00000000-0000-4000-8000-000000000000";

/// Die instanzweite Speicherkennung von vor LLH-2378 (Übergang).
fn eigene() -> String {
    lifeline_hub::instanz::identitaet::speicher_kennung(KENNUNG)
}

fn kennung_setzen() {
    lifeline_hub::instanz::set_instanz_kennung(KENNUNG.to_string());
}

async fn konto_kennung(pool: &sqlx::SqlitePool, id: i64) -> String {
    sqlx::query_scalar("SELECT konto_kennung FROM benutzer WHERE id = ?")
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn me(app: &axum::Router, cookie: &str) -> Value {
    let (s, me) = anfrage(app, "GET", "/api/auth/me", cookie, None).await;
    assert_eq!(s, StatusCode::OK);
    me
}

/// POST mit den Queue-Köpfen; `instanz = None` lässt den Instanz-Kopf weg.
async fn senden(
    app: &axum::Router,
    uri: &str,
    cookie: &str,
    body: &str,
    benutzer_id: i64,
    instanz: Option<&str>,
) -> StatusCode {
    let mut req = Request::builder()
        .method("POST")
        .uri(uri)
        .header(header::COOKIE, cookie)
        .header(header::CONTENT_TYPE, "application/json")
        .header("X-Offline-Queue-Benutzer-Id", benutzer_id.to_string());
    if let Some(i) = instanz {
        req = req.header("X-Offline-Queue-Instanz", i);
    }
    let resp = app
        .clone()
        .oneshot(req.body(Body::from(body.to_string())).unwrap())
        .await
        .unwrap();
    let status = resp.status();
    let _ = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    status
}

async fn admin_id(app: &axum::Router, cookie: &str) -> i64 {
    let (s, me) = anfrage(app, "GET", "/api/auth/me", cookie, None).await;
    assert_eq!(s, StatusCode::OK);
    me["id"].as_i64().unwrap()
}

async fn inhalte(app: &axum::Router, cookie: &str, einsatz: i64) -> Vec<String> {
    let (_, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        cookie,
        None,
    )
    .await;
    json.as_array()
        .unwrap()
        .iter()
        .filter_map(|e| e["inhalt"].as_str().map(str::to_string))
        .collect()
}

#[tokio::test]
async fn me_liefert_die_speicherkennung_des_kontos_und_die_instanzweite() {
    kennung_setzen();
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let me = me(&app, &admin).await;
    let id = me["id"].as_i64().unwrap();
    let konto = konto_kennung(&pool, id).await;
    assert_eq!(
        me["speicher_kennung"],
        Value::String(lifeline_hub::instanz::identitaet::speicher_kennung_konto(
            KENNUNG, &konto
        ))
    );
    assert_eq!(me["speicher_kennung_instanz"], Value::String(eigene()));
    assert_ne!(me["speicher_kennung"], me["speicher_kennung_instanz"]);
    // Die Konto-Kennung selbst geht nie hinaus.
    assert!(!me.to_string().contains(&konto));
}

/// LLH-2378, Akzeptanz: Das Konto mit der höchsten ID wird gelöscht, das nächste neue bekommt
/// dieselbe ID (SQLite ohne AUTOINCREMENT), aber eine andere Speicherkennung. Eine Vormerkung
/// unter der Kennung des gelöschten Kontos schreibt das neue Konto nicht.
#[tokio::test]
async fn neues_konto_mit_wiedervergebener_id_uebernimmt_keine_vormerkung_des_geloeschten() {
    kennung_setzen();
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let alt_id = benutzer_anlegen(&app, &admin, "kontoalt", "fuehrungskraft").await;
    let alt = login_cookie(&app, "kontoalt", "kontoaltpw1").await;
    let alt_kennung = me(&app, &alt).await["speicher_kennung"]
        .as_str()
        .unwrap()
        .to_string();
    sqlx::query("DELETE FROM benutzer WHERE id = ?")
        .bind(alt_id)
        .execute(&pool)
        .await
        .unwrap();

    let neu_id = benutzer_anlegen(&app, &admin, "kontoneu", "fuehrungskraft").await;
    assert_eq!(neu_id, alt_id, "SQLite vergibt die ID wieder");
    let neu = login_cookie(&app, "kontoneu", "kontoneupw1").await;
    let neu_kennung = me(&app, &neu).await["speicher_kennung"]
        .as_str()
        .unwrap()
        .to_string();
    assert_ne!(neu_kennung, alt_kennung);

    let e = einsatz_anlegen_mit(&app, &neu, "Wiedervergabe").await;
    let uri = format!("/api/incidents/{e}/etb");
    let fremd = r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Vom gelöschten Konto","client_id":"konto-alt-1"}"#;
    assert_eq!(
        senden(&app, &uri, &neu, fremd, neu_id, Some(&alt_kennung)).await,
        StatusCode::PRECONDITION_FAILED
    );
    let eigen = r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Vom neuen Konto","client_id":"konto-neu-1"}"#;
    assert_eq!(
        senden(&app, &uri, &neu, eigen, neu_id, Some(&neu_kennung)).await,
        StatusCode::CREATED
    );
    let da = inhalte(&app, &neu, e).await;
    assert!(!da.iter().any(|i| i == "Vom gelöschten Konto"), "{da:?}");
    assert!(da.iter().any(|i| i == "Vom neuen Konto"), "{da:?}");
}

#[tokio::test]
async fn queue_eintrag_einer_fremden_instanz_ist_412_und_schreibt_nichts() {
    kennung_setzen();
    let (app, _) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = admin_id(&app, &admin).await;
    let e = einsatz_anlegen_mit(&app, &admin, "Instanzbindung").await;
    let uri = format!("/api/incidents/{e}/etb");
    let body = r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Fremde Instanz","client_id":"instanz-fremd-1"}"#;

    let status = senden(
        &app,
        &uri,
        &admin,
        body,
        id,
        Some("ffffffffffffffffffffffffffffffff"),
    )
    .await;
    assert_eq!(status, StatusCode::PRECONDITION_FAILED);
    assert!(
        !inhalte(&app, &admin, e)
            .await
            .iter()
            .any(|i| i == "Fremde Instanz"),
        "nichts geschrieben"
    );
}

#[tokio::test]
async fn queue_eintrag_der_eigenen_instanz_oder_ohne_kopf_geht_durch() {
    kennung_setzen();
    let (app, _) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = admin_id(&app, &admin).await;
    let e = einsatz_anlegen_mit(&app, &admin, "Instanzbindung").await;
    let uri = format!("/api/incidents/{e}/etb");

    let konto = me(&app, &admin).await["speicher_kennung"]
        .as_str()
        .unwrap()
        .to_string();
    let eigen = r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Eigene Instanz","client_id":"instanz-eigen-1"}"#;
    assert_eq!(
        senden(&app, &uri, &admin, eigen, id, Some(&konto)).await,
        StatusCode::CREATED
    );
    // Übergang (LLH-2378): ein Tab mit altem Bundle sendet die instanzweite Kennung.
    let uebergang = r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Instanzweit","client_id":"instanz-weit-1"}"#;
    assert_eq!(
        senden(&app, &uri, &admin, uebergang, id, Some(&eigene())).await,
        StatusCode::CREATED
    );
    // Ältere Clients senden den Kopf nicht: wie bisher.
    let alt = r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Ohne Kopf","client_id":"instanz-alt-1"}"#;
    assert_eq!(
        senden(&app, &uri, &admin, alt, id, None).await,
        StatusCode::CREATED
    );
    let da = inhalte(&app, &admin, e).await;
    assert!(da.iter().any(|i| i == "Eigene Instanz"), "{da:?}");
    assert!(da.iter().any(|i| i == "Instanzweit"), "{da:?}");
    assert!(da.iter().any(|i| i == "Ohne Kopf"), "{da:?}");
}
