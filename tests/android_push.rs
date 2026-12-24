//! Meldungen der Android-App bei geschlossener App (LLH-2633): Anmeldung, Lebensdauer an Sitzung
//! und Konto, und der Strom des Dauerdiensts samt Nachreichen, Stumm, Alarm und Quittung.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use lifeline_hub::benachrichtigung::{
    melden, Adressat, Anlass, BenachrichtigungArt as Art, BenachrichtigungBezugTyp as Typ, Bezug,
};
use lifeline_hub::live::LiveHub;
use serde_json::{json, Value};
use std::time::Duration;
use tower::ServiceExt;

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einsatz_anlegen, login_cookie, rolle_setzen,
    setup_mit_pool_und_live, sse_lesen_fuer,
};

const KENNUNG: &str = "7a2d3b75-4c2f-4b66-8d2e-1e4c6b8f0a21";
const KENNUNG_2: &str = "1b9a4b7f-63b5-4e1c-9b4d-7c2a7d3e0f32";
/// 32 Byte als Base64url.
const GEHEIMNIS: &str = "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA";
const GEHEIMNIS_2: &str = "ICEiIyQlJicoKSorLC0uLzAxMjM0NTY3ODk6Ozw9Pj8";

fn body(kennung: &str, geheimnis: &str, stumm: &[&str]) -> String {
    json!({ "kennung": kennung, "geheimnis": geheimnis, "inhalt": false, "stumm": stumm })
        .to_string()
}

async fn anmelden(app: &axum::Router, cookie: &str, kennung: &str, geheimnis: &str) -> StatusCode {
    anfrage(
        app,
        "PUT",
        "/api/android-push/registration",
        cookie,
        Some(&body(kennung, geheimnis, &[])),
    )
    .await
    .0
}

async fn zahl(pool: &sqlx::SqlitePool) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM android_push_anmeldung")
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn strom(
    app: &axum::Router,
    kennung: &str,
    geheimnis: &str,
    seit: Option<i64>,
) -> axum::response::Response {
    let mut uri = format!("/api/android-push/live?kennung={kennung}");
    if let Some(s) = seit {
        uri.push_str(&format!("&seit={s}"));
    }
    app.clone()
        .oneshot(
            Request::builder()
                .uri(uri)
                .header(header::AUTHORIZATION, format!("Bearer {geheimnis}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
}

/// Die Ereignisse `(name, daten)` eines gelesenen SSE-Texts.
fn ereignisse(text: &str) -> Vec<(String, Value)> {
    text.split("\n\n")
        .filter_map(|rahmen| {
            let mut name = None;
            let mut daten = String::new();
            for zeile in rahmen.lines() {
                if let Some(n) = zeile.strip_prefix("event: ") {
                    name = Some(n.to_owned());
                } else if let Some(d) = zeile.strip_prefix("data: ") {
                    daten.push_str(d);
                }
            }
            let name = name?;
            (name != "heartbeat")
                .then(|| (name, serde_json::from_str(&daten).unwrap_or(Value::Null)))
        })
        .collect()
}

#[tokio::test]
async fn anmelden_stand_abmelden() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let uri = format!("/api/android-push?kennung={KENNUNG}");
    let (s, v) = anfrage(&app, "GET", &uri, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["angemeldet"], false);

    let (s, _) = anfrage(
        &app,
        "PUT",
        "/api/android-push/registration",
        &admin,
        Some(&body(KENNUNG, GEHEIMNIS, &["lagebericht", "quatsch"])),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (_, v) = anfrage(&app, "GET", &uri, &admin, None).await;
    assert_eq!(v["angemeldet"], true);
    assert_eq!(v["an_dieser_sitzung"], true);
    assert_eq!(v["stumm"], json!(["lagebericht"]));
    // Nur der Hash steht in der Datenbank.
    let hash: String = sqlx::query_scalar("SELECT geheimnis_hash FROM android_push_anmeldung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_ne!(hash, GEHEIMNIS);
    assert_eq!(hash.len(), 64);

    let del = json!({ "kennung": KENNUNG }).to_string();
    let (s, _) = anfrage(
        &app,
        "DELETE",
        "/api/android-push/registration",
        &admin,
        Some(&del),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(zahl(&pool).await, 0);
}

#[tokio::test]
async fn ungueltige_felder_400() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    assert_eq!(
        anmelden(&app, &admin, "keine-uuid", GEHEIMNIS).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        anmelden(&app, &admin, KENNUNG, "kurz").await,
        StatusCode::BAD_REQUEST
    );
}

/// Eine fremde Kennung mit anderem Geheimnis übernimmt niemand; dasselbe Gerät darf das Konto
/// wechseln.
#[tokio::test]
async fn fremde_kennung_422_selbes_geraet_wechselt() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "annika", "keine").await;
    let anna = login_cookie(&app, "annika", "annikapw1").await;
    assert_eq!(
        anmelden(&app, &admin, KENNUNG, GEHEIMNIS).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        anmelden(&app, &anna, KENNUNG, GEHEIMNIS_2).await,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        anmelden(&app, &anna, KENNUNG, GEHEIMNIS).await,
        StatusCode::NO_CONTENT
    );
    let konto: String = sqlx::query_scalar(
        "SELECT b.benutzername FROM android_push_anmeldung a JOIN benutzer b ON b.id = a.benutzer_id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(konto, "annika");
}

/// Logout nimmt die Anmeldung der Sitzung mit; die öffentliche Abmeldung nur mit dem Geheimnis.
#[tokio::test]
async fn logout_und_oeffentlich_abmelden() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    assert_eq!(
        anmelden(&app, &admin, KENNUNG, GEHEIMNIS).await,
        StatusCode::NO_CONTENT
    );
    let (s, _) = anfrage(&app, "POST", "/api/auth/logout", &admin, None).await;
    assert!(s.is_success());
    assert_eq!(zahl(&pool).await, 0);

    let admin = login_cookie(&app, "admin", "startpw12").await;
    assert_eq!(
        anmelden(&app, &admin, KENNUNG, GEHEIMNIS).await,
        StatusCode::NO_CONTENT
    );
    let abmelden = |geheimnis: &'static str| {
        let app = app.clone();
        async move {
            app.oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/android-push/unregister")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({ "kennung": KENNUNG, "geheimnis": geheimnis }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap()
            .status()
        }
    };
    assert_eq!(abmelden(GEHEIMNIS_2).await, StatusCode::NO_CONTENT);
    assert_eq!(zahl(&pool).await, 1, "falsches Geheimnis ändert nichts");
    assert_eq!(abmelden(GEHEIMNIS).await, StatusCode::NO_CONTENT);
    assert_eq!(zahl(&pool).await, 0);
}

#[tokio::test]
async fn strom_ohne_gueltiges_geheimnis_401() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    assert_eq!(
        anmelden(&app, &admin, KENNUNG, GEHEIMNIS).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        strom(&app, KENNUNG, GEHEIMNIS_2, None).await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        strom(&app, KENNUNG_2, GEHEIMNIS, None).await.status(),
        StatusCode::UNAUTHORIZED
    );
    let ohne = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/android-push/live?kennung={KENNUNG}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ohne.status(), StatusCode::UNAUTHORIZED);
}

struct Lage {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    live: LiveHub,
    einsatz: i64,
    anna: i64,
    anna_cookie: String,
}

async fn lage() -> Lage {
    let (app, pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anna = benutzer_anlegen(&app, &admin, "annika", "keine").await;
    rolle_setzen(&app, &admin, einsatz, anna, "fuehrungspersonal").await;
    let anna_cookie = login_cookie(&app, "annika", "annikapw1").await;
    Lage {
        app,
        pool,
        live,
        einsatz,
        anna,
        anna_cookie,
    }
}

impl Lage {
    async fn melden(&self, art: Art, typ: Typ, bezug: i64) -> i64 {
        melden(
            &self.pool,
            &self.live,
            Anlass::neu(self.einsatz, art, Bezug::neu(typ, bezug)).an(Adressat::Nutzer(self.anna)),
        )
        .await;
        sqlx::query_scalar("SELECT MAX(id) FROM benachrichtigung WHERE benutzer_id = ?")
            .bind(self.anna)
            .fetch_one(&self.pool)
            .await
            .unwrap()
    }
}

/// Live: Hinweis und Alarm kommen mit Text, eine stumme Hinweis-Art nicht, ein Alarm trotz
/// stummer Art; eine Quittung kommt als `quittiert`.
#[tokio::test]
async fn strom_liefert_neu_stumm_alarm_und_quittung() {
    let l = lage().await;
    let (s, _) = anfrage(
        &l.app,
        "PUT",
        "/api/android-push/registration",
        &l.anna_cookie,
        Some(&body(KENNUNG, GEHEIMNIS, &["meldung"])),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let antwort = strom(&l.app, KENNUNG, GEHEIMNIS, None).await;
    assert_eq!(antwort.status(), StatusCode::OK);
    let mut body = antwort.into_body();
    let anfang = ereignisse(&sse_lesen_fuer(&mut body, Duration::from_millis(300)).await);
    assert_eq!(anfang.len(), 1, "{anfang:?}");
    assert_eq!(anfang[0].0, "stand");

    let auftrag = l.melden(Art::AuftragErteilt, Typ::Auftrag, 1).await;
    l.melden(Art::Meldung, Typ::Meldung, 1).await;
    let gelesen = ereignisse(&sse_lesen_fuer(&mut body, Duration::from_millis(500)).await);
    assert_eq!(gelesen.len(), 1, "stumme Art fehlt: {gelesen:?}");
    assert_eq!(gelesen[0].0, "benachrichtigung");
    assert_eq!(gelesen[0].1["b"], auftrag);
    assert_eq!(gelesen[0].1["stufe"], "hinweis");
    assert!(gelesen[0].1["titel"]
        .as_str()
        .is_some_and(|t| !t.is_empty()));

    let (s, _) = anfrage(
        &l.app,
        "POST",
        &format!("/api/notifications/{auftrag}/acknowledge"),
        &l.anna_cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let gelesen = ereignisse(&sse_lesen_fuer(&mut body, Duration::from_millis(500)).await);
    assert_eq!(gelesen.len(), 1, "{gelesen:?}");
    assert_eq!(gelesen[0].0, "quittiert");
    assert_eq!(gelesen[0].1["b"], auftrag);

    // Ein Alarm geht auch, wenn seine Art stumm ist.
    sqlx::query("UPDATE android_push_anmeldung SET stumm = '[\"sofortmeldung\"]'")
        .execute(&l.pool)
        .await
        .unwrap();
    let alarm = l.melden(Art::Sofortmeldung, Typ::Meldung, 2).await;
    let gelesen = ereignisse(&sse_lesen_fuer(&mut body, Duration::from_millis(500)).await);
    assert_eq!(gelesen.len(), 1, "{gelesen:?}");
    assert_eq!(gelesen[0].1["b"], alarm);
    assert_eq!(gelesen[0].1["stufe"], "alarm");
}

/// Beim Verbinden mit `seit` kommen die offenen Benachrichtigungen danach, älteste zuerst, ohne
/// quittierte; dann `stand` mit der jüngsten.
#[tokio::test]
async fn strom_reicht_offene_nach_seit_nach() {
    let l = lage().await;
    assert_eq!(
        anmelden(&l.app, &l.anna_cookie, KENNUNG, GEHEIMNIS).await,
        StatusCode::NO_CONTENT
    );
    let alt = l.melden(Art::AuftragErteilt, Typ::Auftrag, 1).await;
    let a = l.melden(Art::AuftragErteilt, Typ::Auftrag, 2).await;
    let quittiert = l.melden(Art::AuftragErteilt, Typ::Auftrag, 3).await;
    let b = l.melden(Art::AuftragErteilt, Typ::Auftrag, 4).await;
    let (s, _) = anfrage(
        &l.app,
        "POST",
        &format!("/api/notifications/{quittiert}/acknowledge"),
        &l.anna_cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);

    let antwort = strom(&l.app, KENNUNG, GEHEIMNIS, Some(alt)).await;
    assert_eq!(antwort.status(), StatusCode::OK);
    let mut body = antwort.into_body();
    let gelesen = ereignisse(&sse_lesen_fuer(&mut body, Duration::from_millis(300)).await);
    let namen: Vec<&str> = gelesen.iter().map(|(n, _)| n.as_str()).collect();
    assert_eq!(
        namen,
        ["benachrichtigung", "benachrichtigung", "stand"],
        "{gelesen:?}"
    );
    assert_eq!(gelesen[0].1["b"], a);
    assert_eq!(gelesen[1].1["b"], b);
    assert_eq!(gelesen[2].1["bis"], b);
}

/// Abgemeldet oder deaktiviert: der Strom nimmt die Verbindung nicht mehr an.
#[tokio::test]
async fn deaktiviertes_konto_401() {
    let l = lage().await;
    assert_eq!(
        anmelden(&l.app, &l.anna_cookie, KENNUNG, GEHEIMNIS).await,
        StatusCode::NO_CONTENT
    );
    sqlx::query("UPDATE benutzer SET aktiv = 0 WHERE id = ?")
        .bind(l.anna)
        .execute(&l.pool)
        .await
        .unwrap();
    assert_eq!(
        strom(&l.app, KENNUNG, GEHEIMNIS, None).await.status(),
        StatusCode::UNAUTHORIZED
    );
}
