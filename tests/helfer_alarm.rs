//! Helfer-Alarm, Server (Spec `docs/superpowers/specs/2026-12-10-wqcwxcnp-helfer-alarmierung-design.md`):
//! Gruppen von Helfergeräten.

use axum::http::StatusCode;
use serde_json::json;

use crate::common;
use crate::helfer_geraet::freigeschaltet;
use common::{anfrage_json, fremde_org_anlegen, login_cookie, setup_mit_pool};

#[tokio::test]
async fn gruppen_anlegen_und_geraet_zuordnen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_key, geraet) = freigeschaltet(&app, &pool, &admin).await;

    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/helper-groups",
        &admin,
        Some(&json!({"name": "Sanität"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let id = v["id"].as_i64().expect("id");

    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/helper-devices/{geraet}/groups"),
        &admin,
        Some(&json!({"group_ids": [id]})),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");

    let (s, v) = anfrage_json(&app, "GET", "/api/helper-groups", &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v[0]["name"], "Sanität", "{v}");
    assert_eq!(v[0]["device_count"], 1, "{v}");

    let (_, v) = anfrage_json(&app, "GET", "/api/helper-devices", &admin, None).await;
    assert_eq!(v[0]["group_ids"], json!([id]), "{v}");

    // Umbenennen und Löschen; das Gerät verliert die Zuordnung.
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/helper-groups/{id}"),
        &admin,
        Some(&json!({"name": "Sanitäter"})),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let (s, _) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/helper-groups/{id}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (_, v) = anfrage_json(&app, "GET", "/api/helper-devices", &admin, None).await;
    assert_eq!(v[0]["group_ids"], json!([]), "{v}");
}

#[tokio::test]
async fn gruppenname_doppelt_ist_409() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let body = json!({"name": "Sanität"});
    let (s, _) = anfrage_json(&app, "POST", "/api/helper-groups", &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, v) = anfrage_json(&app, "POST", "/api/helper-groups", &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
}

#[tokio::test]
async fn gruppe_einer_fremden_org_ist_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_key, geraet) = freigeschaltet(&app, &pool, &admin).await;
    let (org, b) =
        fremde_org_anlegen(&pool, "Fremde Org", "fremdadmin", "fremdpw123", "keine").await;
    sqlx::query("UPDATE benutzer SET system_rolle = 'admin' WHERE id = ?")
        .bind(b)
        .execute(&pool)
        .await
        .unwrap();
    let fremd = login_cookie(&app, "fremdadmin", "fremdpw123").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/helper-groups",
        &fremd,
        Some(&json!({"name": "Fremd"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let fremde_id = v["id"].as_i64().unwrap();

    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/helper-groups",
        &admin,
        Some(&json!({"name": "Eigene"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let eigene_id = v["id"].as_i64().unwrap();
    let url = format!("/api/helper-devices/{geraet}/groups");
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &url,
        &admin,
        Some(&json!({"group_ids": [eigene_id]})),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");

    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &url,
        &admin,
        Some(&json!({"group_ids": [eigene_id, fremde_id]})),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
    let ids: Vec<i64> = sqlx::query_scalar("SELECT gruppe_id FROM helfer_geraet_gruppe")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert_eq!(ids, vec![eigene_id], "Menge unverändert");

    // Ein Gerät einer anderen Organisation ist 404.
    let fremdes: i64 = sqlx::query_scalar(
        "INSERT INTO helfer_geraet (org_id, schluessel_hash, name_bei_antrag, geraetename, \
             geteilt, zustand, beantragt_at) \
         VALUES (?, 'h', 'F', 'G', 0, 'freigeschaltet', datetime('now')) RETURNING id",
    )
    .bind(org)
    .fetch_one(&pool)
    .await
    .unwrap();
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/helper-devices/{fremdes}/groups"),
        &admin,
        Some(&json!({"group_ids": [eigene_id]})),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
}

#[tokio::test]
async fn gruppenname_leer_oder_zu_lang_ist_400() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    for name in ["  ".to_string(), "x".repeat(101)] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            "/api/helper-groups",
            &admin,
            Some(&json!({ "name": name })),
        )
        .await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    }
}
