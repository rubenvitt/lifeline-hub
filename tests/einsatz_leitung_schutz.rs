//! Schutz der letzten aktiven Einsatzleitung (LLH-2198, Security-Review EINS-02): Gezählt werden
//! nur aktive Konten, und Zählen und Schreiben laufen in einer Transaktion.

use axum::http::StatusCode;
use serde_json::Value;

use crate::common;
use common::{anfrage, benutzer_anlegen, einsatz_anlegen, login_cookie, rolle_setzen, setup};

/// Der Admin des Testaufbaus hat die id 1 und ist nach dem Anlegen die Einsatzleitung.
const ADMIN_ID: i64 = 1;

async fn herabstufen(app: &axum::Router, cookie: &str, e: i64, ziel: i64) -> StatusCode {
    anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{e}/members/{ziel}"),
        cookie,
        Some(r#"{"einsatz_rolle":"beobachter"}"#),
    )
    .await
    .0
}

async fn entfernen(app: &axum::Router, cookie: &str, e: i64, ziel: i64) -> StatusCode {
    anfrage(
        app,
        "DELETE",
        &format!("/api/incidents/{e}/members/{ziel}"),
        cookie,
        None,
    )
    .await
    .0
}

async fn deaktivieren(app: &axum::Router, admin: &str, ziel: i64) {
    let (s, j) = anfrage(
        app,
        "POST",
        &format!("/api/users/{ziel}/deactivate"),
        admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "deaktivieren: {j}");
}

async fn mitglieder(app: &axum::Router, cookie: &str, e: i64) -> Vec<Value> {
    let (s, j) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{e}/members"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    j.as_array().unwrap().clone()
}

/// Einsatz mit admin und erika als Einsatzleitung; erika ist danach deaktiviert.
async fn leitung_mit_deaktivierter_zweiter(app: &axum::Router) -> (String, i64, i64) {
    let admin = login_cookie(app, "admin", "startpw12").await;
    let e = einsatz_anlegen(app, &admin).await;
    let erika = benutzer_anlegen(app, &admin, "erika", "keine").await;
    rolle_setzen(app, &admin, e, erika, "einsatzleitung").await;
    deaktivieren(app, &admin, erika).await;
    (admin, e, erika)
}

#[tokio::test]
async fn aktive_leitung_neben_deaktivierter_kann_nicht_herabgestuft_werden() {
    let app = setup().await;
    let (admin, e, _) = leitung_mit_deaktivierter_zweiter(&app).await;
    assert_eq!(
        herabstufen(&app, &admin, e, ADMIN_ID).await,
        StatusCode::CONFLICT
    );
}

#[tokio::test]
async fn aktive_leitung_neben_deaktivierter_kann_nicht_entfernt_werden() {
    let app = setup().await;
    let (admin, e, _) = leitung_mit_deaktivierter_zweiter(&app).await;
    assert_eq!(
        entfernen(&app, &admin, e, ADMIN_ID).await,
        StatusCode::CONFLICT
    );
}

#[tokio::test]
async fn deaktivierte_leitung_kann_entfernt_werden() {
    let app = setup().await;
    let (admin, e, erika) = leitung_mit_deaktivierter_zweiter(&app).await;
    assert_eq!(entfernen(&app, &admin, e, erika).await, StatusCode::OK);
}

#[tokio::test]
async fn zwei_gleichzeitige_herabstufungen_lassen_eine_leitung_uebrig() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    rolle_setzen(&app, &admin, e, erika_id, "einsatzleitung").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;

    let (a, b) = tokio::join!(
        herabstufen(&app, &admin, e, ADMIN_ID),
        herabstufen(&app, &erika, e, erika_id)
    );
    let mut ergebnis = [a, b];
    ergebnis.sort();
    assert_eq!(ergebnis, [StatusCode::OK, StatusCode::CONFLICT]);
    let leitungen = mitglieder(&app, &admin, e)
        .await
        .into_iter()
        .filter(|m| m["einsatz_rolle"] == "einsatzleitung" && m["aktiv"] == true)
        .count();
    assert_eq!(leitungen, 1);
}

#[tokio::test]
async fn mitgliederliste_traegt_aktiv() {
    let app = setup().await;
    let (admin, e, erika) = leitung_mit_deaktivierter_zweiter(&app).await;
    let liste = mitglieder(&app, &admin, e).await;
    let von = |id: i64| {
        liste
            .iter()
            .find(|m| m["benutzer_id"] == id)
            .unwrap()
            .clone()
    };
    assert!(von(ADMIN_ID).as_object().unwrap().contains_key("aktiv"));
    assert_eq!(von(ADMIN_ID)["aktiv"], true);
    assert_eq!(von(erika)["aktiv"], false);
}

// ---------- Rückweg: Admin der Einsatz-Org bestimmt eine Einsatzleitung (LLH-2198, D3) ----------

async fn bestimmen(app: &axum::Router, cookie: &str, e: i64, ziel: i64) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{e}/members/{ziel}/appoint-lead"),
        cookie,
        None,
    )
    .await
}

/// Einsatz, den erika (Führungskraft) angelegt hat und dessen einzige Leitung sie war; erika ist
/// bestätigt deaktiviert. Der Admin ist kein Mitglied.
async fn einsatz_ohne_aktive_leitung(app: &axum::Router) -> (String, i64) {
    let admin = login_cookie(app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(app, &admin, "erika", "fuehrungskraft").await;
    let erika = login_cookie(app, "erika", "erikapw1").await;
    let e = common::einsatz_anlegen_mit(app, &erika, "Sturm").await;
    let (s, j) = anfrage(
        app,
        "POST",
        &format!("/api/users/{erika_id}/deactivate"),
        &admin,
        Some(r#"{"confirmed":true}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    (admin, e)
}

#[tokio::test]
async fn admin_bestimmt_leitung_wenn_keine_aktive_da_ist() {
    let app = setup().await;
    let (admin, e) = einsatz_ohne_aktive_leitung(&app).await;
    let (s, j) = bestimmen(&app, &admin, e, ADMIN_ID).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let admin_eintrag = j
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["benutzer_id"] == ADMIN_ID)
        .expect("Admin ist Mitglied")
        .clone();
    assert_eq!(admin_eintrag["einsatz_rolle"], "einsatzleitung");
    let etb = common::system_etb_inhalte(&app, &admin, e).await;
    assert!(
        etb.iter()
            .any(|t| t.starts_with("Einsatzverwaltung durch Administration bestimmt:")),
        "{etb:?}"
    );
}

/// Eine Admin-Aktion, die den Zugang ändert, schreibt genau einen Eintrag der Admin-Spur
/// (`src/AGENTS.md`, „Admin-Spur“); Ziel ist das bestimmte Konto.
#[tokio::test]
async fn bestimmen_schreibt_einen_eintrag_der_admin_spur() {
    let (app, pool) = common::setup_mit_pool().await;
    let (admin, e) = einsatz_ohne_aktive_leitung(&app).await;
    let (s, _) = bestimmen(&app, &admin, e, ADMIN_ID).await;
    assert_eq!(s, StatusCode::OK);
    let eintraege: Vec<(Option<i64>, Option<i64>)> = sqlx::query_as(
        "SELECT akteur_id, ziel_benutzer_id FROM admin_audit WHERE aktion = 'einsatzleitung_bestimmt'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(eintraege, vec![(Some(ADMIN_ID), Some(ADMIN_ID))]);
}

#[tokio::test]
async fn bestimmen_bei_aktiver_leitung_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "fuehrungskraft").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;
    let e = common::einsatz_anlegen_mit(&app, &erika, "Sturm").await;
    let _ = erika_id;
    assert_eq!(
        bestimmen(&app, &admin, e, ADMIN_ID).await.0,
        StatusCode::CONFLICT
    );
}

#[tokio::test]
async fn einsatzleitung_ohne_adminrolle_bekommt_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "fuehrungskraft").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;
    let e = common::einsatz_anlegen_mit(&app, &erika, "Sturm").await;
    assert_eq!(
        bestimmen(&app, &erika, e, erika_id).await.0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn admin_fremder_org_kommt_nicht_durch() {
    let (app, pool) = common::setup_mit_pool().await;
    let (admin, e) = einsatz_ohne_aktive_leitung(&app).await;
    let _ = admin;
    let (_, fremd_id) =
        common::fremde_org_anlegen(&pool, "Fremd", "fritz", "fritzpw12", "fuehrungskraft").await;
    sqlx::query("UPDATE benutzer SET system_rolle = 'admin' WHERE id = ?")
        .bind(fremd_id)
        .execute(&pool)
        .await
        .unwrap();
    let fritz = login_cookie(&app, "fritz", "fritzpw12").await;
    let (s, _) = bestimmen(&app, &fritz, e, fremd_id).await;
    assert!(
        s == StatusCode::FORBIDDEN || s == StatusCode::NOT_FOUND,
        "fremder Admin: {s}"
    );
}

#[tokio::test]
async fn bestimmen_am_abgeschlossenen_einsatz_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "fuehrungskraft").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;
    let e = common::einsatz_anlegen_mit(&app, &erika, "Sturm").await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &erika,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{erika_id}/deactivate"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        bestimmen(&app, &admin, e, ADMIN_ID).await.0,
        StatusCode::CONFLICT
    );
}

#[tokio::test]
async fn bestimmen_eines_deaktivierten_kontos_ist_409() {
    let app = setup().await;
    let (admin, e) = einsatz_ohne_aktive_leitung(&app).await;
    let hans = benutzer_anlegen(&app, &admin, "hannes", "keine").await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/users/{hans}/deactivate"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        bestimmen(&app, &admin, e, hans).await.0,
        StatusCode::CONFLICT
    );
}
