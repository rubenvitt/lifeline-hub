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

/// LLH-2573: Die Admin-Spur der Gruppen nennt den Namen, beim Umbenennen auch den vorigen.
#[tokio::test]
async fn admin_spur_der_gruppen_nennt_die_namen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = gruppe(&app, &admin, "Sanität").await;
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
    let spur: Vec<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT aktion, ziel, detail FROM admin_audit WHERE aktion LIKE 'helfergruppe_%' ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let ziel = format!("Helfergruppe #{id}");
    let angaben = |d: &Option<String>| -> serde_json::Value {
        serde_json::from_str(d.as_deref().expect("Angaben")).unwrap()
    };
    assert_eq!(spur.len(), 3, "{spur:?}");
    assert_eq!(
        (spur[0].0.as_str(), &spur[0].1),
        ("helfergruppe_angelegt", &ziel)
    );
    assert_eq!(angaben(&spur[0].2), json!({"name": "Sanität"}));
    assert_eq!(spur[1].0, "helfergruppe_umbenannt");
    assert_eq!(
        angaben(&spur[1].2),
        json!({"name": "Sanitäter", "name_vorher": "Sanität"})
    );
    assert_eq!(spur[2].0, "helfergruppe_geloescht");
    assert_eq!(angaben(&spur[2].2), json!({"name": "Sanitäter"}));

    // Eine fremde oder unbekannte Gruppe schreibt nichts.
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/helper-groups/{id}"),
        &admin,
        Some(&json!({"name": "X"})),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let n: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM admin_audit WHERE aktion LIKE 'helfergruppe_%'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(n, 3);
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
    geraet_mit_schluessel_in(app, pool, admin, name, gruppen)
        .await
        .1
}

/// Wie [`geraet_in`], liefert `(schlüssel, geraet_id)`.
async fn geraet_mit_schluessel_in(
    app: &axum::Router,
    pool: &sqlx::SqlitePool,
    admin: &str,
    name: &str,
    gruppen: &[i64],
) -> (String, i64) {
    let (key, id) = freigeschaltet(app, pool, admin).await;
    sqlx::query("UPDATE helfer_geraet SET name_bei_antrag = ? WHERE id = ?")
        .bind(name)
        .bind(id)
        .execute(pool)
        .await
        .unwrap();
    gruppen_setzen(app, admin, id, gruppen).await;
    (key, id)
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

/// LLH-2573: Die Übersicht hat ein eigenes Lese-Gate (auch nach dem Abschluss); ohne
/// `incident:helpers` bleibt sie zu (403), und eine fremde Organisation scheitert schon am
/// Org-Floor (403 `kein_mitglied`).
#[tokio::test]
async fn uebersicht_ohne_recht_403_und_fremde_org_ohne_zugriff() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    geraet_in(&app, &pool, &admin, "A", &[g1]).await;
    let einsatz = einsatz_mit_kopf(&app, &admin, "E").await;
    assert_eq!(
        alarmieren(&app, &admin, einsatz, &[g1]).await.0,
        StatusCode::CREATED
    );
    let url = format!("/api/incidents/{einsatz}/helper-alarms");

    let fk_id =
        crate::common::benutzer_anlegen(&app, &admin, "fuehrungskraft", "fuehrungskraft").await;
    crate::common::rolle_setzen(&app, &admin, einsatz, fk_id, "fuehrungspersonal").await;
    let fk = login_cookie(&app, "fuehrungskraft", "fuehrungskraftpw1").await;
    let (s, v) = anfrage_json(&app, "GET", &url, &fk, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");

    let (_org, b) =
        fremde_org_anlegen(&pool, "Fremde Org", "fremdadmin", "fremdpw123", "keine").await;
    sqlx::query("UPDATE benutzer SET system_rolle = 'admin' WHERE id = ?")
        .bind(b)
        .execute(&pool)
        .await
        .unwrap();
    let fremd = login_cookie(&app, "fremdadmin", "fremdpw123").await;
    // Der Org-Floor weist ab, bevor das Recht zählt; die Antwort trägt keine Empfänger.
    let (s, v) = anfrage_json(&app, "GET", &url, &fremd, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["grund"], "kein_mitglied", "{v}");

    // Nach dem Abschluss gilt dasselbe.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        anfrage_json(&app, "GET", &url, &fk, None).await.0,
        StatusCode::FORBIDDEN
    );
    let (s, v) = anfrage_json(&app, "GET", &url, &fremd, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["grund"], "kein_mitglied", "{v}");
    let liste = uebersicht(&app, &admin, einsatz).await;
    assert_eq!(
        liste[0]["recipients"].as_array().unwrap().len(),
        1,
        "{liste}"
    );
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

// ---------- Zustellung (Task 4) ----------

use crate::common::relais::{oeffnen, relais_doppel};
use crate::helfer_geraet::mit_schluessel;
use tower::ServiceExt;

const PUSH: &str = "/api/helper-devices/me/push";
const LIVE: &str = "/api/helper-devices/me/live";

/// Body der Push-Anmeldung am Gerät mit Token und Schlüssel aus `n`.
fn push_body(n: u8) -> serde_json::Value {
    json!({
        "registration_id": "0b7e4e0a-3c1d-4f2a-9a55-1d2f6a7c8e90",
        "token": format!("{n:02x}").repeat(32),
        "environment": "sandbox",
        "key": lifeline_hub::web_push::krypto::b64(&[n; 32]),
    })
}

async fn push_anmelden(app: &axum::Router, key: &str, n: u8) {
    let (s, v) = mit_schluessel(app, "PUT", PUSH, key, Some(push_body(n))).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
}

/// Öffnet die Live-Route des Geräts; liefert die Antwort.
async fn live_oeffnen(
    app: &axum::Router,
    auth: Option<(&str, String)>,
) -> axum::response::Response {
    let mut req = axum::http::Request::builder().uri(LIVE);
    if let Some((name, wert)) = auth {
        req = req.header(name, wert);
    }
    app.clone()
        .oneshot(req.body(axum::body::Body::empty()).unwrap())
        .await
        .unwrap()
}

async fn uebergeben_at(pool: &sqlx::SqlitePool, alarm: i64, geraet: i64) -> Option<String> {
    sqlx::query_scalar(
        "SELECT uebergeben_at FROM helfer_alarm_empfaenger WHERE alarm_id = ? AND geraet_id = ?",
    )
    .bind(alarm)
    .bind(geraet)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Wartet bis zu 5 s, bis `uebergeben_at` gesetzt ist.
async fn warte_uebergeben(pool: &sqlx::SqlitePool, alarm: i64, geraet: i64) -> Option<String> {
    for _ in 0..50 {
        if let Some(t) = uebergeben_at(pool, alarm, geraet).await {
            return Some(t);
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    None
}

#[tokio::test]
async fn push_am_geraet_anmelden_und_abmelden() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id) = freigeschaltet(&app, &pool, &admin).await;
    push_anmelden(&app, &key, 1).await;
    let token: Option<String> =
        sqlx::query_scalar("SELECT token FROM helfer_geraet_push WHERE geraet_id = ?")
            .bind(id)
            .fetch_optional(&pool)
            .await
            .unwrap();
    assert_eq!(token, Some("01".repeat(32)));
    // Ein falsches Feld ist 400.
    let mut kaputt = push_body(2);
    kaputt["environment"] = json!("irgendwo");
    let (s, _) = mit_schluessel(&app, "PUT", PUSH, &key, Some(kaputt)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let (s, _) = mit_schluessel(&app, "DELETE", PUSH, &key, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM helfer_geraet_push")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn erreichbar_zaehlt_push_und_frische_live_verbindung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    let (key, _) = geraet_mit_schluessel_in(&app, &pool, &admin, "Push", &[g1]).await;
    push_anmelden(&app, &key, 1).await;
    let alt = geraet_in(&app, &pool, &admin, "Alt", &[g1]).await;
    sqlx::query(
        "UPDATE helfer_geraet SET live_verbunden_at = datetime('now', '-200 seconds') WHERE id = ?",
    )
    .bind(alt)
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
    assert_eq!(v[0]["reachable"], 1, "nur das Gerät mit Push: {v}");
}

#[tokio::test]
async fn alarm_geht_ueber_das_relais_mit_kollaps_alarm() {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let mut relais = relais_doppel().await;
    live.ios_push_einrichten(relais.ios_push(&pool));
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    let (key, ios) = geraet_mit_schluessel_in(&app, &pool, &admin, "iPhone", &[g1]).await;
    push_anmelden(&app, &key, 1).await;
    // Ein Gerät ohne Push (Android) geht nicht an das Relais.
    geraet_in(&app, &pool, &admin, "Android", &[g1]).await;
    let einsatz = einsatz_mit_kopf(&app, &admin, "Hochwasser").await;

    let (s, v) = alarmieren(&app, &admin, einsatz, &[g1]).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let alarm = v["id"].as_i64().unwrap();
    let n = relais.naechste().await;
    let nachrichten = n["nachrichten"].as_array().unwrap();
    assert_eq!(nachrichten.len(), 1, "{n}");
    let m = &nachrichten[0];
    assert_eq!(m["token"], "01".repeat(32));
    assert_eq!(m["stufe"], "alarm", "{m}");
    assert_eq!(m["thema"], "dev.rubeen.lifeline.helfer", "{m}");
    assert_eq!(
        m["kollaps"],
        lifeline_hub::ios_push::helfer::kollaps_alarm("s1", alarm),
        "{m}"
    );
    let (_, klar) = oeffnen(m["nutzlast"].as_str().unwrap(), &[1; 32]);
    assert_eq!(klar["art"], "alarm", "{klar}");
    assert_eq!(klar["e"], einsatz, "{klar}");
    assert_eq!(klar["t"], alarm, "{klar}");
    assert_eq!(klar["titel"], "ÜBUNG – Starkregen", "{klar}");
    assert_eq!(
        klar["text"], "Musterstadt, Marktplatz\nSandsäcke füllen",
        "{klar}"
    );
    assert!(klar.get("w").is_none(), "{klar}");
    relais.keine().await;
    assert!(warte_uebergeben(&pool, alarm, ios).await.is_some());
}

#[tokio::test]
async fn live_route_liefert_helfer_alarm_nur_dem_eigenen_geraet() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g1 = gruppe(&app, &admin, "Sanität").await;
    let g2 = gruppe(&app, &admin, "Technik").await;
    let (key_a, a) = geraet_mit_schluessel_in(&app, &pool, &admin, "A", &[g1]).await;
    let (key_b, b) = geraet_mit_schluessel_in(&app, &pool, &admin, "B", &[g2]).await;
    let auth = |k: &str| Some(("authorization", format!("Bearer {k}")));
    let strom_a = live_oeffnen(&app, auth(&key_a)).await;
    let strom_b = live_oeffnen(&app, auth(&key_b)).await;
    assert_eq!(strom_a.status(), StatusCode::OK);
    assert_eq!(strom_b.status(), StatusCode::OK);
    // Das Verbinden macht beide erreichbar.
    let frisch: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM helfer_geraet WHERE id IN (?, ?) \
         AND live_verbunden_at > datetime('now', '-10 seconds')",
    )
    .bind(a)
    .bind(b)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(frisch, 2);

    let einsatz = einsatz_mit_kopf(&app, &admin, "E").await;
    let (s, v) = alarmieren(&app, &admin, einsatz, &[g1]).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["reachable"], 1, "{v}");
    let alarm = v["id"].as_i64().unwrap();
    let mut body_a = strom_a.into_body();
    let mut body_b = strom_b.into_body();
    let gelesen_a =
        common::sse_lesen_fuer(&mut body_a, std::time::Duration::from_millis(500)).await;
    let gelesen_b =
        common::sse_lesen_fuer(&mut body_b, std::time::Duration::from_millis(500)).await;
    assert!(
        gelesen_a.contains(&format!(
            "event: helfer_alarm\ndata: {{\"alarm_id\":{alarm}}}"
        )),
        "{gelesen_a}"
    );
    assert!(!gelesen_b.contains("helfer_alarm"), "{gelesen_b}");
    assert!(warte_uebergeben(&pool, alarm, a).await.is_some());
}

#[tokio::test]
async fn live_route_ohne_geraeteschluessel_ist_401() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    assert_eq!(
        live_oeffnen(&app, None).await.status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        live_oeffnen(&app, Some(("cookie", admin))).await.status(),
        StatusCode::UNAUTHORIZED
    );
}

// ---------- Abrufen, Antworten, Zustellnachweis, Probealarm (Geräteseite) ----------

use crate::helfer_geraet::{beitreten, profil};

const ALARME: &str = "/api/helper-devices/me/alarms";

/// Ein Gerät in einer Gruppe und ein Einsatz, alarmiert; liefert `(schlüssel, gerät, einsatz, alarm)`.
async fn alarmiertes_geraet(
    app: &axum::Router,
    pool: &sqlx::SqlitePool,
    admin: &str,
) -> (String, i64, i64, i64) {
    let g = gruppe(app, admin, "Sanität").await;
    let (key, id) = geraet_mit_schluessel_in(app, pool, admin, "A", &[g]).await;
    let einsatz = einsatz_mit_kopf(app, admin, "Hochwasser").await;
    let (s, v) = alarmieren(app, admin, einsatz, &[g]).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    (key, id, einsatz, v["id"].as_i64().unwrap())
}

async fn antworten(
    app: &axum::Router,
    key: &str,
    alarm: i64,
    body: serde_json::Value,
) -> (StatusCode, serde_json::Value) {
    mit_schluessel(
        app,
        "POST",
        &format!("{ALARME}/{alarm}/response"),
        key,
        Some(body),
    )
    .await
}

async fn zeile(
    pool: &sqlx::SqlitePool,
    alarm: i64,
    geraet: i64,
) -> (Option<String>, Option<i64>, Option<i64>) {
    sqlx::query_as(
        "SELECT antwort, minuten, kopplung_id FROM helfer_alarm_empfaenger \
         WHERE alarm_id = ? AND geraet_id = ?",
    )
    .bind(alarm)
    .bind(geraet)
    .fetch_one(pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn abruf_nennt_offene_alarme_und_setzt_gesehen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id, einsatz, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    let (s, v) = mit_schluessel(&app, "GET", ALARME, &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v[0]["id"], alarm, "{v}");
    assert_eq!(v[0]["incident_id"], einsatz, "{v}");
    assert_eq!(v[0]["keyword"], "ÜBUNG – Starkregen", "{v}");
    assert_eq!(v[0]["location"], "Musterstadt, Marktplatz", "{v}");
    assert_eq!(v[0]["text"], "Sandsäcke füllen", "{v}");
    assert!(v[0]["response"].is_null(), "{v}");
    let gesehen: Option<String> = sqlx::query_scalar(
        "SELECT gesehen_at FROM helfer_alarm_empfaenger WHERE alarm_id = ? AND geraet_id = ?",
    )
    .bind(alarm)
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(gesehen.is_some());
    // Ein beendeter Alarm fehlt.
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helper-alarms/{alarm}/end"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (_, v) = mit_schluessel(&app, "GET", ALARME, &key, None).await;
    assert_eq!(v, json!([]));
}

#[tokio::test]
async fn antwort_coming_in_speichert_minuten() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id, _, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    let (s, v) = antworten(
        &app,
        &key,
        alarm,
        json!({"response": "coming_in", "minutes": 15}),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    assert_eq!(
        zeile(&pool, alarm, id).await.0.as_deref(),
        Some("coming_in")
    );
    assert_eq!(zeile(&pool, alarm, id).await.1, Some(15));
    // Die letzte Antwort gilt; Minuten entfallen.
    let (s, v) = antworten(&app, &key, alarm, json!({"response": "coming"})).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    assert_eq!(zeile(&pool, alarm, id).await.0.as_deref(), Some("coming"));
    assert_eq!(zeile(&pool, alarm, id).await.1, None);
    let (_, v) = mit_schluessel(&app, "GET", ALARME, &key, None).await;
    assert_eq!(v[0]["response"], "coming", "{v}");
}

#[tokio::test]
async fn coming_in_ohne_minuten_ist_422() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id, _, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    for body in [
        json!({"response": "coming_in"}),
        json!({"response": "coming", "minutes": 5}),
    ] {
        let (s, v) = antworten(&app, &key, alarm, body).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    }
    assert_eq!(zeile(&pool, alarm, id).await.0, None);
}

#[tokio::test]
async fn minuten_7_ist_422() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _, _, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    let (s, v) = antworten(
        &app,
        &key,
        alarm,
        json!({"response": "coming_in", "minutes": 7}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let (s, v) = antworten(&app, &key, alarm, json!({"response": "vielleicht"})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
}

#[tokio::test]
async fn antwort_auf_beendeten_alarm_ist_409_und_aendert_nichts() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id, einsatz, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helper-alarms/{alarm}/end"),
        &admin,
        None,
    )
    .await;
    let (s, v) = antworten(&app, &key, alarm, json!({"response": "coming"})).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["grund"], "alarm_ended", "{v}");
    assert_eq!(zeile(&pool, alarm, id).await.0, None);
}

#[tokio::test]
async fn antwort_auf_fremden_alarm_ist_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, _, _, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    let (fremd, _) = freigeschaltet(&app, &pool, &admin).await;
    let (s, v) = antworten(&app, &fremd, alarm, json!({"response": "coming"})).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
    let (s, _) = antworten(&app, &fremd, 99999, json!({"response": "coming"})).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn join_mit_alarm_id_verknuepft_kopplung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id, einsatz, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    let a = beitreten(
        &app,
        &key,
        einsatz,
        json!({"profile": profil(), "alarm_id": alarm}),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let kopplung: i64 =
        sqlx::query_scalar("SELECT id FROM geraet_kopplung WHERE ansicht = 'helfer'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(zeile(&pool, alarm, id).await.2, Some(kopplung));
    // „Ich komme“ legt keine zweite Kopplung an.
    let (s, _) = antworten(&app, &key, alarm, json!({"response": "coming"})).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let n: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM geraet_kopplung WHERE ansicht = 'helfer'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(n, 1);
}

#[tokio::test]
async fn join_mit_fremder_alarm_id_verknuepft_nichts() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, id, _, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    let (fremd, _) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz2 = einsatz_mit_kopf(&app, &admin, "Zweiter").await;
    let a = beitreten(
        &app,
        &fremd,
        einsatz2,
        json!({"profile": profil(), "alarm_id": alarm}),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    assert_eq!(zeile(&pool, alarm, id).await.2, None);
}

async fn alarm_mit_kopplung(
    app: &axum::Router,
    pool: &sqlx::SqlitePool,
    admin: &str,
) -> (String, i64, i64, i64) {
    let (key, id, einsatz, alarm) = alarmiertes_geraet(app, pool, admin).await;
    let a = beitreten(
        app,
        &key,
        einsatz,
        json!({"profile": profil(), "alarm_id": alarm}),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    (key, id, alarm, zeile(pool, alarm, id).await.2.unwrap())
}

async fn kopplung_offen(pool: &sqlx::SqlitePool, kopplung: i64) -> bool {
    sqlx::query_scalar("SELECT widerrufen_at IS NULL FROM geraet_kopplung WHERE id = ?")
        .bind(kopplung)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn wechsel_auf_not_coming_beendet_unbestaetigte_kopplung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _, alarm, kopplung) = alarm_mit_kopplung(&app, &pool, &admin).await;
    let (s, v) = antworten(&app, &key, alarm, json!({"response": "not_coming"})).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    assert!(!kopplung_offen(&pool, kopplung).await);
}

#[tokio::test]
async fn wechsel_auf_not_coming_laesst_bestaetigte_stehen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id, alarm, kopplung) = alarm_mit_kopplung(&app, &pool, &admin).await;
    let einsatz: i64 = sqlx::query_scalar("SELECT einsatz_id FROM helfer_alarm WHERE id = ?")
        .bind(alarm)
        .fetch_one(&pool)
        .await
        .unwrap();
    let einheit = common::einheit_bilden(&app, &admin, einsatz, "San-Trupp 2").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helpers/{kopplung}/confirm"),
        &admin,
        Some(&json!({"target": {"kind": "unit", "id": einheit}, "is_tracker": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = antworten(&app, &key, alarm, json!({"response": "not_coming"})).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    assert!(kopplung_offen(&pool, kopplung).await);
    assert_eq!(
        zeile(&pool, alarm, id).await.0.as_deref(),
        Some("not_coming")
    );
}

#[tokio::test]
async fn delivered_setzt_zugestellt_einmal() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id, _, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    let lesen = || async {
        sqlx::query_scalar::<_, Option<String>>(
            "SELECT zugestellt_at FROM helfer_alarm_empfaenger WHERE alarm_id = ? AND geraet_id = ?",
        )
        .bind(alarm)
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap()
    };
    assert!(lesen().await.is_none());
    let uri = format!("{ALARME}/{alarm}/delivered");
    let (s, v) = mit_schluessel(&app, "POST", &uri, &key, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let erste = lesen().await.expect("gesetzt");
    sqlx::query("UPDATE helfer_alarm_empfaenger SET zugestellt_at = '2000-01-01 00:00:00'")
        .execute(&pool)
        .await
        .unwrap();
    let (s, _) = mit_schluessel(&app, "POST", &uri, &key, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(
        lesen().await.unwrap(),
        "2000-01-01 00:00:00",
        "bleibt; erste {erste}"
    );
    let (fremd, _) = freigeschaltet(&app, &pool, &admin).await;
    let (s, _) = mit_schluessel(&app, "POST", &uri, &fremd, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

/// LLH-2573: Der Zustellnachweis kommt, während Antworten und Abrufe schreiben. Eine andere
/// Verbindung hält die Schreibsperre länger als `busy_timeout` (5 s); ohne `write_retry!` scheiterte
/// das `UPDATE` dann mit 500, mit der Wiederholung kommt es nach der Freigabe durch.
#[tokio::test]
async fn delivered_uebersteht_eine_gehaltene_schreibsperre() {
    let (_dir, pool) = lifeline_hub::db::test_pool_datei().await;
    let (app, pool, _live) =
        common::setup_mit_optionen_auf(pool, lifeline_hub::app::RouterOptionen::default()).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id, _, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;

    let mut sperre = pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
    sqlx::query("UPDATE helfer_alarm SET text = text WHERE id = ?")
        .bind(alarm)
        .execute(&mut *sperre)
        .await
        .unwrap();
    let halten = tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(6500)).await;
        sperre.commit().await.unwrap();
    });
    let uri = format!("{ALARME}/{alarm}/delivered");
    let (s, v) = mit_schluessel(&app, "POST", &uri, &key, None).await;
    halten.await.unwrap();
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let zugestellt: Option<String> = sqlx::query_scalar(
        "SELECT zugestellt_at FROM helfer_alarm_empfaenger WHERE alarm_id = ? AND geraet_id = ?",
    )
    .bind(alarm)
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(zugestellt.is_some());
}

/// LLH-2573: Scheitert das Laden der Push-Anmeldungen, sperrt die Drossel den nächsten Versuch
/// nicht. Das Gerät bekommt eine eigene hohe ID: die Drossel ist prozessweit, und die Tests eines
/// Binarys teilen sich die IDs verschiedener Datenbanken.
#[tokio::test]
async fn probealarm_nach_fehler_sofort_wieder_moeglich() {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let relais = relais_doppel().await;
    live.ios_push_einrichten(relais.ios_push(&pool));
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id) = geraet_mit_schluessel_in(&app, &pool, &admin, "iPhone", &[]).await;
    sqlx::query("UPDATE helfer_geraet SET id = 72573 WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let uri = "/api/helper-devices/me/test-alarm";
    sqlx::query("ALTER TABLE helfer_geraet_push RENAME TO helfer_geraet_push_weg")
        .execute(&pool)
        .await
        .unwrap();
    let (s, v) = mit_schluessel(&app, "POST", uri, &key, None).await;
    assert_eq!(s, StatusCode::INTERNAL_SERVER_ERROR, "{v}");
    sqlx::query("ALTER TABLE helfer_geraet_push_weg RENAME TO helfer_geraet_push")
        .execute(&pool)
        .await
        .unwrap();
    let (s, v) = mit_schluessel(&app, "POST", uri, &key, None).await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    let (s, v) = mit_schluessel(&app, "POST", uri, &key, None).await;
    assert_eq!(s, StatusCode::TOO_MANY_REQUESTS, "{v}");
}

#[tokio::test]
async fn probealarm_speichert_nichts_und_ist_gedrosselt() {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let mut relais = relais_doppel().await;
    live.ios_push_einrichten(relais.ios_push(&pool));
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = geraet_mit_schluessel_in(&app, &pool, &admin, "iPhone", &[]).await;
    push_anmelden(&app, &key, 1).await;
    let uri = "/api/helper-devices/me/test-alarm";
    let (s, v) = mit_schluessel(&app, "POST", uri, &key, None).await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    let n = relais.naechste().await;
    let (_, klar) = oeffnen(n["nachrichten"][0]["nutzlast"].as_str().unwrap(), &[1; 32]);
    assert_eq!(klar["art"], "probe", "{klar}");
    assert_eq!(klar["t"], 0, "{klar}");
    let (s, v) = mit_schluessel(&app, "POST", uri, &key, None).await;
    assert_eq!(s, StatusCode::TOO_MANY_REQUESTS, "{v}");
    relais.keine().await;
    let n: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM helfer_alarm) + (SELECT COUNT(*) FROM helfer_alarm_empfaenger)",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(n, 0);
}

// ---------- Ende mit Einsatz, Führungswechsel und Sperre ----------

async fn beendet_grund(pool: &sqlx::SqlitePool, alarm: i64) -> Option<String> {
    sqlx::query_scalar("SELECT beendet_grund FROM helfer_alarm WHERE id = ?")
        .bind(alarm)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn einsatz_abschliessen_beendet_offene_alarme() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _, einsatz, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        beendet_grund(&pool, alarm).await.as_deref(),
        Some("incident_closed")
    );
    let (s, v) = mit_schluessel(&app, "GET", ALARME, &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v.as_array().unwrap().len(), 0, "{v}");
    // Das Ende steht mit den Zählungen der Antworten im ETB (Spec „Ende“).
    let etb = crate::common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t.contains("Helfer-Alarm beendet: 0 kommen, 0 kommen nicht, 1 ohne Antwort")),
        "{etb:?}"
    );
    // Die Übersicht bleibt nach dem Abschluss lesbar.
    let liste = uebersicht(&app, &admin, einsatz).await;
    assert!(liste[0]["ended_at"].is_string(), "{liste}");
    assert_eq!(
        liste[0]["recipients"].as_array().unwrap().len(),
        1,
        "{liste}"
    );
}

/// LLH-2573: Ein entferntes Gerät nimmt seine Empfängerzeile nicht mit. Name und Antwort bleiben
/// im Verlauf und in den Zählungen des ETB-Endes; das Gerät ist `null` und als entfernt markiert.
#[tokio::test]
async fn entferntes_geraet_bleibt_im_verlauf() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id, einsatz, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    let (s, v) = antworten(&app, &key, alarm, json!({"response": "coming"})).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");

    let (s, v) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/helper-devices/{id}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");

    let liste = uebersicht(&app, &admin, einsatz).await;
    let r = &liste[0]["recipients"];
    assert_eq!(r.as_array().unwrap().len(), 1, "{liste}");
    assert_eq!(r[0]["name"], "A", "{liste}");
    assert_eq!(r[0]["device_id"], serde_json::Value::Null, "{liste}");
    assert_eq!(r[0]["removed"], true, "{liste}");
    assert_eq!(r[0]["response"], "coming", "{liste}");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helper-alarms/{alarm}/end"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let etb = crate::common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t.contains("Helfer-Alarm beendet: 1 kommen, 0 kommen nicht, 0 ohne Antwort")),
        "{etb:?}"
    );
    // Der Schlüssel des entfernten Geräts gilt nicht mehr.
    let (s, _) = mit_schluessel(&app, "GET", ALARME, &key, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn joined_folgt_der_laufenden_kopplung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _, alarm, _) = alarm_mit_kopplung(&app, &pool, &admin).await;
    let einsatz: i64 = sqlx::query_scalar("SELECT einsatz_id FROM helfer_alarm WHERE id = ?")
        .bind(alarm)
        .fetch_one(&pool)
        .await
        .unwrap();
    let (s, _) = antworten(&app, &key, alarm, json!({"response": "coming"})).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let liste = uebersicht(&app, &admin, einsatz).await;
    assert_eq!(liste[0]["recipients"][0]["joined"], true, "{liste}");
    let (s, _) = antworten(&app, &key, alarm, json!({"response": "not_coming"})).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let liste = uebersicht(&app, &admin, einsatz).await;
    assert_eq!(liste[0]["recipients"][0]["joined"], false, "{liste}");
}

#[tokio::test]
async fn einsatz_mit_alarm_laesst_sich_loeschen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, _, einsatz, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    // Wie Skelett-Löschung, Abräumen und Demo-Entfernen: `DELETE FROM einsatz` mit Fremdschlüsseln.
    let fk: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(fk, 1);
    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let n: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM helfer_alarm WHERE id = ?1) \
              + (SELECT COUNT(*) FROM helfer_alarm_empfaenger WHERE alarm_id = ?1) \
              + (SELECT COUNT(*) FROM helfer_alarm_gruppe WHERE alarm_id = ?1)",
    )
    .bind(alarm)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn alarm_ende_wird_auf_der_live_route_gemeldet() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _, einsatz, alarm) = alarmiertes_geraet(&app, &pool, &admin).await;
    let strom = live_oeffnen(&app, Some(("authorization", format!("Bearer {key}")))).await;
    assert_eq!(strom.status(), StatusCode::OK);
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let mut body = strom.into_body();
    let gelesen = common::sse_lesen_fuer(&mut body, std::time::Duration::from_millis(500)).await;
    assert!(
        gelesen.contains(&format!(
            "event: helfer_alarm_ende\ndata: {{\"alarm_id\":{alarm}}}"
        )),
        "{gelesen}"
    );
}

#[tokio::test]
async fn sperren_loescht_push_am_geraet() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id) = geraet_mit_schluessel_in(&app, &pool, &admin, "iPhone", &[]).await;
    push_anmelden(&app, &key, 1).await;
    let push = || async {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM helfer_geraet_push WHERE geraet_id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
    };
    assert_eq!(push().await, 1);
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/helper-devices/{id}/deactivate"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    assert_eq!(push().await, 0);
}

/// Der Alarm ist offen, das Gerät hat einen iOS-Push; ein Aufruf von `erinnern_alarm` mit kurzem
/// Abstand zeigt, ob die frische Prüfung die Erinnerung zulässt.
async fn erinnerung(
    pool: &sqlx::SqlitePool,
    live: &lifeline_hub::live::LiveHub,
    einsatz: i64,
    alarm: i64,
    geraet: i64,
) {
    lifeline_hub::helfer::alarm::erinnern_alarm(
        pool.clone(),
        live.clone(),
        einsatz,
        alarm,
        vec![geraet],
        vec![(1, std::time::Duration::from_millis(50))],
    )
    .await;
}

#[tokio::test]
async fn erinnerung_geht_nur_an_offene_unbeantwortete_freigeschaltete() {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let mut relais = relais_doppel().await;
    live.ios_push_einrichten(relais.ios_push(&pool));
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, id, einsatz, alarm) = {
        let g = gruppe(&app, &admin, "Sanität").await;
        let (key, id) = geraet_mit_schluessel_in(&app, &pool, &admin, "iPhone", &[g]).await;
        push_anmelden(&app, &key, 1).await;
        let einsatz = einsatz_mit_kopf(&app, &admin, "Hochwasser").await;
        let (s, v) = alarmieren(&app, &admin, einsatz, &[g]).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        (key, id, einsatz, v["id"].as_i64().unwrap())
    };
    relais.naechste().await; // der Alarm selbst

    // Kontrolle: unbeantwortet, offen, freigeschaltet -> Erinnerung mit Stufe.
    erinnerung(&pool, &live, einsatz, alarm, id).await;
    let n = relais.naechste().await;
    let (_, klar) = oeffnen(n["nachrichten"][0]["nutzlast"].as_str().unwrap(), &[1; 32]);
    assert_eq!(klar["w"], 1, "{klar}");

    // Nach der Antwort keine.
    let (s, v) = antworten(&app, &key, alarm, json!({"response": "coming"})).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    erinnerung(&pool, &live, einsatz, alarm, id).await;
    relais.keine().await;

    // Antwort zurück, Gerät gesperrt -> keine.
    sqlx::query("UPDATE helfer_alarm_empfaenger SET antwort = NULL")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("UPDATE helfer_geraet SET zustand = 'gesperrt' WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    erinnerung(&pool, &live, einsatz, alarm, id).await;
    relais.keine().await;
    sqlx::query("UPDATE helfer_geraet SET zustand = 'freigeschaltet' WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();

    // Alarm beendet -> keine.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helper-alarms/{alarm}/end"),
        &admin,
        None,
    )
    .await;
    assert!(s.is_success(), "{v}");
    erinnerung(&pool, &live, einsatz, alarm, id).await;
    relais.keine().await;
}

// ---------- Live an die Leitung (LLH-2567) ----------

/// Wartet auf das nächste `helfer`-Ereignis mit `helfer_alarm_id` und liefert seine Daten.
async fn naechstes_alarm_ereignis(
    rx: &mut tokio::sync::broadcast::Receiver<lifeline_hub::live::LiveNachricht>,
) -> serde_json::Value {
    loop {
        let n = tokio::time::timeout(std::time::Duration::from_secs(2), rx.recv())
            .await
            .expect("helfer-Ereignis kommt")
            .unwrap();
        if n.event == lifeline_hub::live::LiveEvent::Helfer {
            let v: serde_json::Value = serde_json::from_str(&n.data).unwrap();
            if v.get("helfer_alarm_id").is_some() {
                return v;
            }
        }
    }
}

#[tokio::test]
async fn zustand_eines_empfaengers_meldet_die_leitung_live() {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let g = gruppe(&app, &admin, "Sanität").await;
    let (key, _) = geraet_mit_schluessel_in(&app, &pool, &admin, "A", &[g]).await;
    let einsatz = einsatz_mit_kopf(&app, &admin, "Hochwasser").await;
    let mut rx = live.abonniere(einsatz);

    let (s, v) = alarmieren(&app, &admin, einsatz, &[g]).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let alarm = v["id"].as_i64().unwrap();
    let erwartet = json!({ "einsatz_id": einsatz, "helfer_alarm_id": alarm });
    assert_eq!(
        naechstes_alarm_ereignis(&mut rx).await,
        erwartet,
        "Auslösen"
    );

    let (s, _) = mit_schluessel(&app, "GET", ALARME, &key, None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(naechstes_alarm_ereignis(&mut rx).await, erwartet, "gesehen");

    let uri = format!("{ALARME}/{alarm}/delivered");
    let (s, _) = mit_schluessel(&app, "POST", &uri, &key, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(
        naechstes_alarm_ereignis(&mut rx).await,
        erwartet,
        "zugestellt"
    );

    let (s, _) = antworten(&app, &key, alarm, json!({ "response": "coming" })).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(naechstes_alarm_ereignis(&mut rx).await, erwartet, "Antwort");

    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helper-alarms/{alarm}/end"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(naechstes_alarm_ereignis(&mut rx).await, erwartet, "Ende");
}
