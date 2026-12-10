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

// --- Alarm auslösen, Übersicht, beenden (Task 3) ---

use crate::helfer_geraet::{als_spiegel, einsatz_mit_kopf};

async fn gruppe(app: &axum::Router, admin: &str, name: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        "/api/helper-groups",
        admin,
        Some(&json!({ "name": name })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

async fn gruppen_setzen(app: &axum::Router, admin: &str, geraet: i64, ids: &[i64]) {
    let (s, v) = anfrage_json(
        app,
        "PUT",
        &format!("/api/helper-devices/{geraet}/groups"),
        admin,
        Some(&json!({ "group_ids": ids })),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
}

/// Ein freigeschaltetes Gerät mit eigenem Namen in den Gruppen.
async fn geraet_in(
    app: &axum::Router,
    pool: &sqlx::SqlitePool,
    admin: &str,
    name: &str,
    gruppen: &[i64],
) -> i64 {
    let (_key, id) = freigeschaltet(app, pool, admin).await;
    sqlx::query("UPDATE helfer_geraet SET name_bei_antrag = ? WHERE id = ?")
        .bind(name)
        .bind(id)
        .execute(pool)
        .await
        .unwrap();
    gruppen_setzen(app, admin, id, gruppen).await;
    id
}

async fn alarmieren(
    app: &axum::Router,
    admin: &str,
    einsatz: i64,
    gruppen: &[i64],
) -> (StatusCode, serde_json::Value) {
    anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/helper-alarms"),
        admin,
        Some(&json!({ "group_ids": gruppen, "text": "Sandsäcke füllen" })),
    )
    .await
}

async fn uebersicht(app: &axum::Router, admin: &str, einsatz: i64) -> serde_json::Value {
    let (s, v) = anfrage_json(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/helper-alarms"),
        admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

fn empfaenger_namen(alarm: &serde_json::Value) -> Vec<String> {
    let mut n: Vec<String> = alarm["recipients"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["name"].as_str().unwrap().to_string())
        .collect();
    n.sort();
    n
}

#[tokio::test]
async fn alarm_geht_nur_an_freigeschaltete_geraete_der_gewaehlten_gruppen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    let g2 = gruppe(&app, &admin, "Technik").await;
    geraet_in(&app, &pool, &admin, "A", &[g1]).await;
    geraet_in(&app, &pool, &admin, "B", &[g2]).await;
    let c = geraet_in(&app, &pool, &admin, "C", &[g1]).await;
    sqlx::query("UPDATE helfer_geraet SET zustand = 'gesperrt' WHERE id = ?")
        .bind(c)
        .execute(&pool)
        .await
        .unwrap();
    // D: fremde Org, gleichnamige Gruppe.
    let (fremde_org, _) =
        fremde_org_anlegen(&pool, "Fremd", "fremder", "fremdpw1234", "keine").await;
    let fg: i64 = sqlx::query_scalar(
        "INSERT INTO helfer_gruppe (org_id, name) VALUES (?, 'Sanität') RETURNING id",
    )
    .bind(fremde_org)
    .fetch_one(&pool)
    .await
    .unwrap();
    let d: i64 = sqlx::query_scalar(
        "INSERT INTO helfer_geraet (org_id, schluessel_hash, name_bei_antrag, geraetename, \
         geteilt, zustand, beantragt_at) VALUES (?, 'h', 'D', '', 0, 'freigeschaltet', \
         datetime('now')) RETURNING id",
    )
    .bind(fremde_org)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO helfer_geraet_gruppe (geraet_id, gruppe_id) VALUES (?, ?)")
        .bind(d)
        .bind(fg)
        .execute(&pool)
        .await
        .unwrap();

    let einsatz = einsatz_mit_kopf(&app, &admin, "Hochwasser").await;
    let (s, v) = alarmieren(&app, &admin, einsatz, &[g1]).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let liste = uebersicht(&app, &admin, einsatz).await;
    assert_eq!(empfaenger_namen(&liste[0]), ["A"], "{liste}");
    assert_eq!(liste[0]["groups"], json!(["Sanität"]), "{liste}");
    assert_eq!(liste[0]["text"], "Sandsäcke füllen");
    // Die Gruppe einer fremden Org ist 404.
    let (s, _) = alarmieren(&app, &admin, einsatz, &[fg]).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn erreichbarkeit_zaehlt_geraete_und_erreichbare() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    let a = geraet_in(&app, &pool, &admin, "A", &[g1]).await;
    geraet_in(&app, &pool, &admin, "B", &[g1]).await;
    sqlx::query("UPDATE helfer_geraet SET live_verbunden_at = datetime('now') WHERE id = ?")
        .bind(a)
        .execute(&pool)
        .await
        .unwrap();
    let einsatz = einsatz_mit_kopf(&app, &admin, "E").await;
    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/helper-alarms/reachability"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v[0]["devices"], 2, "{v}");
    assert_eq!(v[0]["reachable"], 1, "{v}");
    assert_eq!(v[0]["name"], "Sanität");
}

#[tokio::test]
async fn geraet_mit_kopplung_am_einsatz_wird_uebersprungen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    let a = geraet_in(&app, &pool, &admin, "A", &[g1]).await;
    geraet_in(&app, &pool, &admin, "B", &[g1]).await;
    let einsatz = einsatz_mit_kopf(&app, &admin, "E").await;
    // A hat schon eine offene Helfer-Kopplung an diesem Einsatz.
    sqlx::query(
        "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
         erstellt_von, erstellt_at, laeuft_ab_at, helfer_zustand, helfer_geraet_id) \
         VALUES (?, 1, 'helfer', 'A', 1, datetime('now'), datetime('now', '+1 day'), 'aktiv', ?)",
    )
    .bind(einsatz)
    .bind(a)
    .execute(&pool)
    .await
    .unwrap();
    let (s, v) = alarmieren(&app, &admin, einsatz, &[g1]).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(
        empfaenger_namen(&uebersicht(&app, &admin, einsatz).await[0]),
        ["B"]
    );
}

#[tokio::test]
async fn geraet_mit_offenem_alarm_bekommt_keinen_zweiten() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    let g2 = gruppe(&app, &admin, "Technik").await;
    geraet_in(&app, &pool, &admin, "A", &[g1]).await;
    geraet_in(&app, &pool, &admin, "B", &[g2]).await;
    let einsatz = einsatz_mit_kopf(&app, &admin, "E").await;
    assert_eq!(
        alarmieren(&app, &admin, einsatz, &[g1]).await.0,
        StatusCode::CREATED
    );
    assert_eq!(
        alarmieren(&app, &admin, einsatz, &[g1, g2]).await.0,
        StatusCode::CREATED
    );
    let liste = uebersicht(&app, &admin, einsatz).await;
    // Der jüngste Alarm steht zuerst.
    assert_eq!(empfaenger_namen(&liste[0]), ["B"], "{liste}");
    assert_eq!(empfaenger_namen(&liste[1]), ["A"], "{liste}");
}

#[tokio::test]
async fn alarm_schreibt_etb_beim_ausloesen_und_beenden() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    geraet_in(&app, &pool, &admin, "A", &[g1]).await;
    let einsatz = einsatz_mit_kopf(&app, &admin, "E").await;
    let (_, v) = alarmieren(&app, &admin, einsatz, &[g1]).await;
    let id = v["id"].as_i64().expect("id");
    let etb = crate::common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t.contains("Helfer alarmiert: Gruppen Sanität, 1 Geräte, davon 0 erreichbar")),
        "{etb:?}"
    );
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helper-alarms/{id}/end"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let etb = crate::common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t.contains("Helfer-Alarm beendet: 0 kommen, 0 kommen nicht, 1 ohne Antwort")),
        "{etb:?}"
    );
    assert!(uebersicht(&app, &admin, einsatz).await[0]["ended_at"].is_string());
}

#[tokio::test]
async fn beenden_zweimal_ist_idempotent() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    geraet_in(&app, &pool, &admin, "A", &[g1]).await;
    let einsatz = einsatz_mit_kopf(&app, &admin, "E").await;
    let (_, v) = alarmieren(&app, &admin, einsatz, &[g1]).await;
    let id = v["id"].as_i64().unwrap();
    let pfad = format!("/api/incidents/{einsatz}/helper-alarms/{id}/end");
    assert_eq!(
        anfrage_json(&app, "POST", &pfad, &admin, None).await.0,
        StatusCode::NO_CONTENT
    );
    let vorher = crate::common::system_etb_inhalte(&app, &admin, einsatz)
        .await
        .len();
    assert_eq!(
        anfrage_json(&app, "POST", &pfad, &admin, None).await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        crate::common::system_etb_inhalte(&app, &admin, einsatz)
            .await
            .len(),
        vorher
    );
    // Ein unbekannter Alarm ist 404.
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helper-alarms/99999/end"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn ohne_recht_helfer_verwalten_ist_403() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    geraet_in(&app, &pool, &admin, "A", &[g1]).await;
    let einsatz = einsatz_mit_kopf(&app, &admin, "E").await;
    let fk_id =
        crate::common::benutzer_anlegen(&app, &admin, "fuehrungskraft", "fuehrungskraft").await;
    let fk = login_cookie(&app, "fuehrungskraft", "fuehrungskraftpw1").await;
    crate::common::rolle_setzen(&app, &admin, einsatz, fk_id, "fuehrungspersonal").await;
    assert_eq!(
        alarmieren(&app, &fk, einsatz, &[g1]).await.0,
        StatusCode::FORBIDDEN
    );
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM helfer_alarm")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn gespiegelter_einsatz_kann_nicht_alarmieren() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    geraet_in(&app, &pool, &admin, "A", &[g1]).await;
    let einsatz = einsatz_mit_kopf(&app, &admin, "E").await;
    als_spiegel(&pool, einsatz, 10).await;
    let (s, v) = alarmieren(&app, &admin, einsatz, &[g1]).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["grund"], "incident_not_led_here", "{v}");
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM helfer_alarm")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn ohne_gruppe_ist_422() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_mit_kopf(&app, &admin, "E").await;
    let (s, v) = alarmieren(&app, &admin, einsatz, &[]).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
}
