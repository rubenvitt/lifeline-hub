//! Taktische Zeichen auf dem Lagemonitor (LLH-2383): der Block `zeichen` in
//! `GET /api/incidents/{id}/situation-monitor` trägt die einsatzweiten freien Zeichen ohne
//! Beschriftung, nur bei sichtbarer Lagekarte.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};
use tower::ServiceExt;

use lifeline_hub::app::build_router;
use lifeline_hub::live::LiveHub;

use crate::common;
use common::{anfrage, anfrage_json, einsatz_anlegen_mit, login_cookie};

const SPEC: &str = r#"{"v":1,"spec":{"kind":"formation"}}"#;

struct Umgebung {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    admin: String,
    einsatz: i64,
}

async fn umgebung() -> Umgebung {
    let pool = lifeline_hub::db::test_pool().await;
    common::start_admin(&pool).await;
    let app = build_router(common::test_state(&pool, &LiveHub::new()));
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen_mit(&app, &admin, "Lage A").await;
    Umgebung {
        app,
        pool,
        admin,
        einsatz,
    }
}

impl Umgebung {
    /// Ein freies Zeichen mit Beschriftung, wahlweise in einer eigenen Kartenansicht.
    async fn zeichen(&self, label: &str, ansicht: Option<i64>) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO freies_zeichen (einsatz_id, lat, lon, zeichen_spec, label, ansicht_id) \
             VALUES (?, 52.5, 13.4, ?, ?, ?) RETURNING id",
        )
        .bind(self.einsatz)
        .bind(SPEC)
        .bind(label)
        .bind(ansicht)
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }

    async fn ansicht(&self) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO karten_ansicht (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
        )
        .bind(self.einsatz)
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }

    /// Ein gekoppelter Lagemonitor (Cookie der Gerätesitzung).
    async fn monitor(&self) -> String {
        let (s, v) = anfrage_json(
            &self.app,
            "POST",
            &format!("/api/incidents/{}/devices", self.einsatz),
            &self.admin,
            Some(&json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor Stab"})),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        let code = v["code"]["code"].as_str().unwrap().to_string();
        let resp = self
            .app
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

    async fn lagebild(&self, monitor: &str) -> Value {
        let (s, v) = anfrage(
            &self.app,
            "GET",
            &format!("/api/incidents/{}/situation-monitor", self.einsatz),
            monitor,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v:?}");
        v
    }
}

#[tokio::test]
async fn zeichen_ohne_beschriftung_und_ohne_ansichtszeichen() {
    let u = umgebung().await;
    let id = u.zeichen("Fam. Beispiel", None).await;
    let ansicht = u.ansicht().await;
    u.zeichen("Nur in Nord", Some(ansicht)).await;
    let monitor = u.monitor().await;
    let v = u.lagebild(&monitor).await;
    assert_eq!(
        v["zeichen"],
        json!([{ "id": id, "lat": 52.5, "lon": 13.4, "zeichen_spec": SPEC }]),
        "{v}"
    );
    // Die Beschriftung ist Freitext und erreicht den Monitor nie.
    let text = v.to_string();
    assert!(
        !text.contains("Beispiel") && !text.contains("Nur in Nord"),
        "{text}"
    );
}

#[tokio::test]
async fn ohne_zeichen_leere_liste() {
    let u = umgebung().await;
    let monitor = u.monitor().await;
    assert_eq!(u.lagebild(&monitor).await["zeichen"], json!([]));
}

#[tokio::test]
async fn ausgeblendete_lagekarte_kein_block() {
    let u = umgebung().await;
    u.zeichen("A", None).await;
    let (s, v) = anfrage(
        &u.app,
        "PUT",
        &format!("/api/incidents/{}/module-overrides/lagekarte", u.einsatz),
        &u.admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert!(s.is_success(), "{s} {v:?}");
    let monitor = u.monitor().await;
    let v = u.lagebild(&monitor).await;
    assert!(v.get("zeichen").is_none(), "{v}");
}
