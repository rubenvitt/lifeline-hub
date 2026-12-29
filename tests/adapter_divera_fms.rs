//! Zuordnung der Divera-Fahrzeuge an einem Adapter der Art `divera_fms` (LLH-2670): Routen
//! `GET`/`PUT /api/admin/adapter/{id}/vehicles`, Rechte, fremde Org, andere Art und Admin-Spur.

use axum::http::StatusCode;
use serde_json::json;

use crate::common;
use common::{anfrage_json, benutzer_anlegen, fremde_org_anlegen, login_cookie, setup_mit_pool};

const PFAD: &str = "/api/admin/adapter/f1/vehicles";

/// Adapter `f1` (divera_fms) und `t1` (andere Art) in der Org des Admins, zwei Stammfahrzeuge und
/// zwei Divera-Fahrzeuge aus einem Abruf.
async fn setup() -> (axum::Router, sqlx::SqlitePool, String, i64) {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let org: i64 = sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO adapter (id, org_id, art, name, intervall_s) \
         VALUES ('f1', ?1, 'divera_fms', 'Divera Fahrzeugstatus', 30), \
                ('t1', ?1, 'divera', 'Divera Alarme', 60)",
    )
    .bind(org)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO fahrzeug (id, org_id, funkrufname, fahrzeugtyp) \
         VALUES (910, ?1, 'Rotkreuz Musterstadt 83-1', 'RTW'), \
                (911, ?1, 'Rotkreuz Musterstadt 19-1', 'KTW')",
    )
    .bind(org)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::raw_sql(
        "INSERT INTO divera_fahrzeug (adapter_id, divera_id, name, typ, fms, fms_ts, gesehen_at) \
         VALUES ('f1', 1, 'rotkreuz musterstadt 83-1', 'RTW', 3, 1798534800, '2026-12-29 09:00:00'), \
                ('f1', 2, 'Florian 2', 'KTW', NULL, NULL, '2026-12-29 09:00:00')",
    )
    .execute(&pool)
    .await
    .unwrap();
    (app, pool, admin, org)
}

#[tokio::test]
async fn liest_mit_vorschlag_und_speichert_mit_spur() {
    let (app, pool, admin, _) = setup().await;
    let (s, z) = anfrage_json(&app, "GET", PFAD, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{z}");
    assert_eq!(z["divera_vehicles"][0]["divera_id"], 2);
    let eins = &z["divera_vehicles"][1];
    assert_eq!(eins["divera_id"], 1);
    assert_eq!(eins["vehicle_type"], "RTW");
    assert_eq!(eins["vehicle_id"], json!(null));
    assert_eq!(eins["suggested_vehicle_id"], 910);
    assert_eq!(eins["fms"], 3);
    assert_eq!(eins["fms_at"], "2026-12-29 09:00:00");
    assert_eq!(eins["in_divera"], true);
    assert_eq!(z["vehicles"].as_array().unwrap().len(), 2);

    let body = json!({ "assignments": [
        { "divera_id": 1, "vehicle_id": 910 },
        { "divera_id": 2, "vehicle_id": 911 }
    ] });
    let (s, z) = anfrage_json(&app, "PUT", PFAD, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::OK, "{z}");
    assert_eq!(z["divera_vehicles"][1]["vehicle_id"], 910);
    assert_eq!(z["divera_vehicles"][1]["suggested_vehicle_id"], json!(null));
    assert_eq!(z["divera_vehicles"][0]["vehicle_id"], 911);
    let spur: Vec<String> = sqlx::query_scalar("SELECT aktion FROM admin_audit ORDER BY id")
        .fetch_all(&pool)
        .await
        .unwrap();
    assert_eq!(spur.last().map(String::as_str), Some("adapter_geaendert"));

    // doppelt vergeben: 400, nichts geändert
    let body = json!({ "assignments": [{ "divera_id": 2, "vehicle_id": 910 }] });
    let (s, _) = anfrage_json(&app, "PUT", PFAD, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    // unbekanntes Feld: 4xx
    let body = json!({ "assignments": [], "x": 1 });
    let (s, _) = anfrage_json(&app, "PUT", PFAD, &admin, Some(&body)).await;
    assert!(s.is_client_error(), "{s}");
}

#[tokio::test]
async fn fremdes_fahrzeug_andere_art_und_fremde_org() {
    let (app, pool, admin, _) = setup().await;
    let (fremd, anna_id) = fremde_org_anlegen(&pool, "Andere", "anna", "annapw1234", "keine").await;
    sqlx::query("UPDATE benutzer SET system_rolle = 'admin' WHERE id = ?")
        .bind(anna_id)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO fahrzeug (id, org_id, funkrufname) VALUES (990, ?, 'Fremd')")
        .bind(fremd)
        .execute(&pool)
        .await
        .unwrap();
    let body = json!({ "assignments": [{ "divera_id": 1, "vehicle_id": 990 }] });
    let (s, _) = anfrage_json(&app, "PUT", PFAD, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let andere = "/api/admin/adapter/t1/vehicles";
    let (s, _) = anfrage_json(&app, "GET", andere, &admin, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);

    let anna = login_cookie(&app, "anna", "annapw1234").await;
    let (s, _) = anfrage_json(&app, "GET", PFAD, &anna, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn fuehrungskraft_liest_und_schreibt_nicht() {
    let (app, _pool, admin, _) = setup().await;
    benutzer_anlegen(&app, &admin, "erika", "fuehrungskraft").await;
    let fk = login_cookie(&app, "erika", "erikapw1").await;
    let (s, _) = anfrage_json(&app, "GET", PFAD, &fk, None).await;
    assert_eq!(s, StatusCode::OK);
    let body = json!({ "assignments": [{ "divera_id": 1, "vehicle_id": 910 }] });
    let (s, _) = anfrage_json(&app, "PUT", PFAD, &fk, Some(&body)).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}
