//! Übung und Übungsuhr (LLH-2715, ADR-0205): Schreibwege nur in Übungen, Recht „Übung leiten“,
//! Org-Schalter, Artwechsel und Abschluss beenden, die Uhr übersteht einen Neustart.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};
use tower::ServiceExt;

use crate::common::{
    anfrage, anfrage_json, benutzer_anlegen, login_cookie, rolle_setzen, setup_mit_pool_und_live,
    test_state,
};
use lifeline_hub::app::build_router;
use lifeline_hub::live::LiveHub;

async fn einsatz_der_art(app: &axum::Router, cookie: &str, art: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        "/api/incidents",
        cookie,
        Some(&json!({"bezeichnung": "ÜBUNG – Starkregen Musterstadt", "einsatzart": art})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

async fn post(app: &axum::Router, cookie: &str, einsatz: i64, pfad: &str) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/exercise{pfad}"),
        cookie,
        None,
    )
    .await
}

async fn kopf(app: &axum::Router, cookie: &str, einsatz: i64) -> Value {
    let (s, v) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

async fn uebungen(pool: &sqlx::SqlitePool, einsatz: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM uebung WHERE einsatz_id = ?")
        .bind(einsatz)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Abnahme: Jeder Schreibweg des Trainingsmodus scheitert im Realeinsatz und schreibt nichts.
#[tokio::test]
async fn realeinsatz_weist_jeden_schreibweg_ab() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let real = einsatz_der_art(&app, &admin, "realeinsatz").await;
    for pfad in ["", "/start", "/pause", "/resume"] {
        let (s, v) = post(&app, &admin, real, pfad).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{pfad}: {v}");
    }
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{real}/exercise/jump"),
        &admin,
        Some(&json!({"exercise_time_ms": 60_000})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(uebungen(&pool, real).await, 0);
    assert!(kopf(&app, &admin, real).await.get("exercise").is_none());
}

/// Abnahme: Ein Neustart mitten in der Übung lässt die Uhr richtig weiterlaufen.
#[tokio::test]
async fn neustart_mitten_in_der_uebung_laesst_die_uhr_weiterlaufen() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_der_art(&app, &admin, "uebung").await;
    let (s, v) = post(&app, &admin, id, "").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["state"], "vorbereitet");
    let (s, gestartet) = post(&app, &admin, id, "/start").await;
    assert_eq!(s, StatusCode::OK, "{gestartet}");
    assert_eq!(gestartet["state"], "laeuft");
    let seit = gestartet["running_since"].as_str().unwrap().to_string();
    // Die Uhr soll eine Minute gelaufen sein: den Startzeitpunkt zurückdatieren.
    sqlx::query(
        "UPDATE uebung SET laeuft_seit = strftime('%Y-%m-%d %H:%M:%f', 'now', '-60 seconds') \
         WHERE einsatz_id = ?",
    )
    .bind(id)
    .execute(&pool)
    .await
    .unwrap();
    drop(app);

    // Neustart: neuer Router, neuer Live-Hub, dieselbe Datenbank.
    let app = build_router(test_state(&pool, &LiveHub::new()));
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let k = kopf(&app, &admin, id).await;
    assert_eq!(k["exercise"]["state"], "laeuft");
    assert_eq!(k["exercise"]["exercise_time_ms"], 0);
    assert_ne!(k["exercise"]["running_since"].as_str().unwrap(), seit);

    let (s, angehalten) = post(&app, &admin, id, "/pause").await;
    assert_eq!(s, StatusCode::OK, "{angehalten}");
    let stand = angehalten["exercise_time_ms"].as_i64().unwrap();
    assert!((60_000..70_000).contains(&stand), "{stand}");
    assert!(angehalten.get("running_since").is_none());

    // Angehalten übersteht der Stand einen zweiten Neustart unverändert.
    let app = build_router(test_state(&pool, &LiveHub::new()));
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let k = kopf(&app, &admin, id).await;
    assert_eq!(k["exercise"]["state"], "pausiert");
    assert_eq!(k["exercise"]["exercise_time_ms"], stand);
}

#[tokio::test]
async fn ohne_recht_403() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_der_art(&app, &admin, "uebung").await;
    let fp = benutzer_anlegen(&app, &admin, "fuehrung", "keine").await;
    rolle_setzen(&app, &admin, id, fp, "fuehrungspersonal").await;
    let fuehrung = login_cookie(&app, "fuehrung", "fuehrungpw1").await;
    let (s, v) = post(&app, &fuehrung, id, "").await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    // Lesen darf sie die Uhr trotzdem.
    assert_eq!(post(&app, &admin, id, "").await.0, StatusCode::CREATED);
    assert_eq!(
        kopf(&app, &fuehrung, id).await["exercise"]["state"],
        "vorbereitet"
    );
    assert_eq!(
        post(&app, &fuehrung, id, "/end").await.0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn geraet_darf_nicht_steuern() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_der_art(&app, &admin, "uebung").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{id}/devices"),
        &admin,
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
    let geraet = resp
        .headers()
        .get(header::SET_COOKIE)
        .map(|v| v.to_str().unwrap().split(';').next().unwrap().to_string())
        .unwrap();
    assert_eq!(post(&app, &admin, id, "").await.0, StatusCode::CREATED);
    assert_eq!(post(&app, &admin, id, "/start").await.0, StatusCode::OK);
    for pfad in ["/pause", "/end"] {
        let (s, v) = post(&app, &geraet, id, pfad).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{pfad}: {v}");
    }
    // Die Uhr sieht das Gerät im Kopf.
    assert_eq!(kopf(&app, &geraet, id).await["exercise"]["state"], "laeuft");
}

#[tokio::test]
async fn schalter_aus_403_beenden_geht() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_der_art(&app, &admin, "uebung").await;
    assert_eq!(post(&app, &admin, id, "").await.0, StatusCode::CREATED);
    assert_eq!(post(&app, &admin, id, "/start").await.0, StatusCode::OK);
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        "/api/org-settings",
        &admin,
        Some(&json!({"trainingsmodus": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["trainingsmodus"], false);
    let (s, v) = post(&app, &admin, id, "/pause").await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    // Die Uhr zeigt weiter, bis jemand beendet.
    assert_eq!(kopf(&app, &admin, id).await["exercise"]["state"], "laeuft");
    assert_eq!(
        post(&app, &admin, id, "/end").await.0,
        StatusCode::NO_CONTENT
    );
    assert!(kopf(&app, &admin, id).await.get("exercise").is_none());
    let grund: String = sqlx::query_scalar("SELECT beendet_grund FROM uebung WHERE einsatz_id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(grund, "manuell");
    // Ohne offene Übung gibt es nichts zu beenden.
    assert_eq!(
        post(&app, &admin, id, "/end").await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
}

#[tokio::test]
async fn artwechsel_beendet_die_uebung() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_der_art(&app, &admin, "uebung").await;
    assert_eq!(post(&app, &admin, id, "").await.0, StatusCode::CREATED);
    assert_eq!(post(&app, &admin, id, "/start").await.0, StatusCode::OK);
    // Eine andere Kopfangabe lässt die Übung stehen.
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{id}"),
        &admin,
        Some(&json!({"stichwort": "Starkregen"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["exercise"]["state"], "laeuft");
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{id}"),
        &admin,
        Some(&json!({"einsatzart": "realeinsatz"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v.get("exercise").is_none(), "{v}");
    let grund: String = sqlx::query_scalar("SELECT beendet_grund FROM uebung WHERE einsatz_id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(grund, "einsatzart");
}

#[tokio::test]
async fn abschluss_beendet_die_uebung() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_der_art(&app, &admin, "uebung").await;
    assert_eq!(post(&app, &admin, id, "").await.0, StatusCode::CREATED);
    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{id}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v.get("exercise").is_none(), "{v}");
    let grund: String = sqlx::query_scalar("SELECT beendet_grund FROM uebung WHERE einsatz_id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(grund, "einsatz_abgeschlossen");
}

#[tokio::test]
async fn zweite_offene_uebung_409_sprung_rueckwaerts_422() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_der_art(&app, &admin, "uebung").await;
    assert_eq!(post(&app, &admin, id, "").await.0, StatusCode::CREATED);
    assert_eq!(post(&app, &admin, id, "").await.0, StatusCode::CONFLICT);
    assert_eq!(post(&app, &admin, id, "/start").await.0, StatusCode::OK);
    assert_eq!(post(&app, &admin, id, "/pause").await.0, StatusCode::OK);
    let springen = |ms: i64| {
        let app = app.clone();
        let admin = admin.clone();
        async move {
            anfrage_json(
                &app,
                "POST",
                &format!("/api/incidents/{id}/exercise/jump"),
                &admin,
                Some(&json!({ "exercise_time_ms": ms })),
            )
            .await
        }
    };
    let (s, v) = springen(3_600_000).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["exercise_time_ms"], 3_600_000);
    assert_eq!(v["state"], "pausiert");
    assert_eq!(springen(60_000).await.0, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(springen(-1).await.0, StatusCode::BAD_REQUEST);
    let (s, v) = post(&app, &admin, id, "/resume").await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let k = kopf(&app, &admin, id).await;
    assert_eq!(k["exercise"]["exercise_time_ms"], 3_600_000);
    assert!(k["exercise"]["running_since"].as_str().is_some());
}
