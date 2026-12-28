//! Die Wand (LLH-2730, Epic LLH-2726): Eine Person mit Leserecht auf das Lagebild bekommt
//! `GET /api/incidents/{id}/situation-monitor` wie der gekoppelte Lagemonitor, nie mehr. Module,
//! die sie nicht lesen darf, fehlen wie im Einsatz ausgeblendete.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};
use sqlx::SqlitePool;
use tower::ServiceExt;

use crate::common;
use common::{anfrage, anfrage_json, benutzer_anlegen, einsatz_anlegen, login_cookie};
use lifeline_hub::einsatz::recht::Rechte;
use lifeline_hub::einsatz::repo::{setze_mitgliedschaft, RollenZuweisung};
use lifeline_hub::einsatzrolle::{repo as rollen_repo, EinsatzrolleEingabe};

/// Legt eine eigene Rolle mit genau `rechte` an, nimmt ein neues Konto `name` ohne Org-Rolle mit
/// ihr in den Einsatz auf und meldet es an.
async fn mit_rechten(
    app: &axum::Router,
    pool: &SqlitePool,
    admin: &str,
    einsatz: i64,
    name: &str,
    rechte: &[&str],
) -> String {
    let id = benutzer_anlegen(app, admin, name, "keine").await;
    let (org_id, admin_id): (i64, i64) = sqlx::query_as(
        "SELECT e.org_id, b.id FROM einsatz e, benutzer b \
         WHERE e.id = ? AND b.benutzername = 'admin'",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    let keys: Vec<String> = rechte.iter().map(|r| r.to_string()).collect();
    let eingabe = EinsatzrolleEingabe {
        name: format!("Rolle {name}"),
        beschreibung: None,
        rechte: Rechte::aus_keys(&keys).unwrap(),
    };
    let mut conn = pool.acquire().await.unwrap();
    let rolle_id = rollen_repo::create(&mut conn, org_id, &eingabe, admin_id)
        .await
        .unwrap();
    drop(conn);
    let rolle = rollen_repo::load(pool, org_id, rolle_id)
        .await
        .unwrap()
        .unwrap();
    setze_mitgliedschaft(pool, einsatz, id, RollenZuweisung::Eigene(rolle), None)
        .await
        .unwrap();
    login_cookie(app, name, &format!("{name}pw1")).await
}

/// Ein gekoppelter Lagemonitor.
async fn monitor(app: &axum::Router, admin: &str, einsatz: i64) -> String {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/devices"),
        admin,
        Some(&json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor Stab"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let code = v["code"]["code"].as_str().unwrap().to_string();
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/devices/pair")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(json!({ "code": code }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    resp.headers()
        .get(header::SET_COOKIE)
        .map(|v| v.to_str().unwrap().split(';').next().unwrap().to_string())
        .expect("Sitzungscookie")
}

/// Die Antwort ohne den Datenstand, der zwischen zwei Abrufen weiterläuft.
fn ohne_stand(mut v: Value) -> Value {
    v.as_object_mut().unwrap().remove("stand_at");
    v
}

#[tokio::test]
async fn wand_zeigt_einer_person_mit_allen_rechten_genau_den_lagemonitor() {
    let (app, _pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    // Etwas Lage: eine Person mit Namen.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &admin,
        Some(&json!({"name": "Muster", "vorname": "Max", "sichtung": "sk1"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let monitor = monitor(&app, &admin, einsatz).await;
    let pfad = format!("/api/incidents/{einsatz}/situation-monitor");

    let (s, am_monitor) = anfrage(&app, "GET", &pfad, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{am_monitor}");
    let (s, an_der_wand) = anfrage(&app, "GET", &pfad, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{an_der_wand}");
    // Dieselben Felder und Werte, auch für den Admin, der alles lesen darf.
    assert_eq!(ohne_stand(an_der_wand.clone()), ohne_stand(am_monitor));
    assert!(
        !an_der_wand.to_string().contains("Muster"),
        "kein Name an der Wand: {an_der_wand}"
    );
}

#[tokio::test]
async fn wand_braucht_das_leserecht_auf_das_lagebild() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let pfad = format!("/api/incidents/{einsatz}/situation-monitor");

    let ohne = mit_rechten(
        &app,
        &pool,
        &admin,
        einsatz,
        "kartenleser",
        &["module:lagekarte:read"],
    )
    .await;
    let (s, v) = anfrage(&app, "GET", &pfad, &ohne, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");

    let mit = mit_rechten(
        &app,
        &pool,
        &admin,
        einsatz,
        "lageleser",
        &["module:lage-dashboard:read"],
    )
    .await;
    let (s, v) = anfrage(&app, "GET", &pfad, &mit, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

#[tokio::test]
async fn wand_laesst_kacheln_ohne_leserecht_weg_wie_ausgeblendete() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &admin,
        Some(&json!({"name": "Muster", "sichtung": "sk1"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let monitor = monitor(&app, &admin, einsatz).await;
    let pfad = format!("/api/incidents/{einsatz}/situation-monitor");

    // Lagebild und Lagekarte, aber weder Betroffene noch Meldungen.
    let leser = mit_rechten(
        &app,
        &pool,
        &admin,
        einsatz,
        "lageleser",
        &["module:lage-dashboard:read", "module:lagekarte:read"],
    )
    .await;
    let (s, v) = anfrage(&app, "GET", &pfad, &leser, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let aus = v["ausgeblendet"]
        .as_array()
        .expect("Kacheln fehlen")
        .clone();
    for kachel in ["betroffene", "meldungen", "kraefte", "uhs"] {
        assert!(aus.contains(&json!(kachel)), "{kachel} fehlt nicht: {v}");
    }
    assert_eq!(v["betroffene"]["gesamt"], json!(0), "{v}");
    assert!(
        v["alarm"]["ausgeblendet"]
            .as_array()
            .unwrap()
            .contains(&json!("vermisst")),
        "{v}"
    );
    // Mit Lagekarte die Zeichen wie am Monitor.
    assert!(v["zeichen"].is_array(), "{v}");

    // Der Monitor sieht die Betroffenen weiterhin.
    let (s, v) = anfrage(&app, "GET", &pfad, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["betroffene"]["gesamt"], json!(1), "{v}");
    assert!(v.get("ausgeblendet").is_none(), "{v}");
}
