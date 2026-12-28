#![cfg(not(feature = "dev-seeds"))]

use axum::body::Body;
use axum::http::{Request, StatusCode};
use lifeline_hub::app::build_router;
use lifeline_hub::db;
use lifeline_hub::live::LiveHub;
use tower::ServiceExt;

mod common;

#[tokio::test]
async fn dev_users_route_fehlt_ohne_feature() {
    let pool = db::test_pool().await;
    let app = build_router(common::test_state(&pool, &LiveHub::new()));
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/dev/users")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    // Fallback gibt für unbekannte /api/-Pfade 404 JSON zurück.
    assert_eq!(resp.status(), StatusCode::NOT_FOUND);
}

/// Die Kennungen der öffentlichen Anbieterliste (`GET /api/auth/providers`).
async fn anbieter_ids(app: axum::Router) -> Vec<String> {
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/auth/providers")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    json.as_array()
        .expect("Array erwartet")
        .iter()
        .map(|p| p["id"].as_str().unwrap().to_string())
        .collect()
}

/// Ohne Feature steht der Dev-Provider nicht in der Liste. Der Schalter dafür lebt in Fach A und
/// wird beim Bau des Routers gesetzt (LLH-2701).
#[tokio::test]
async fn dev_provider_fehlt_ohne_feature() {
    let pool = db::test_pool().await;
    let app = build_router(common::test_state(&pool, &LiveHub::new()));
    let ids = anbieter_ids(app).await;
    assert!(ids.iter().any(|id| id == "passwort"), "{ids:?}");
    assert!(!ids.iter().any(|id| id == "dev"), "{ids:?}");
}
