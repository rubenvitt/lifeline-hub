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

// ---------- Notweg: Admin oder Führungskraft der Einsatz-Org bestimmt eine weitere Einsatzleitung
// (LLH-2198 D3, erweitert durch LLH-2283) ----------

const NOTWEG: &str = "Einsatzverwaltung im Notweg bestimmt:";

async fn bestimmen(
    app: &axum::Router,
    cookie: &str,
    e: i64,
    ziel: i64,
    grund: Option<&str>,
) -> (StatusCode, Value) {
    let body = grund.map(|g| serde_json::json!({ "reason": g }).to_string());
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{e}/members/{ziel}/appoint-lead"),
        cookie,
        body.as_deref(),
    )
    .await
}

fn rolle_von(liste: &Value, id: i64) -> Option<String> {
    liste
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["benutzer_id"] == id)
        .map(|m| m["einsatz_rolle"].as_str().unwrap().to_string())
}

async fn notweg_eintraege(app: &axum::Router, cookie: &str, e: i64) -> Vec<String> {
    common::system_etb_inhalte(app, cookie, e)
        .await
        .into_iter()
        .filter(|t| t.starts_with(NOTWEG))
        .collect()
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

/// Einsatz mit erika (Führungskraft) als einziger, aktiver Einsatzleitung; der Admin ist kein
/// Mitglied. Liefert (admin, erika, erika_id, einsatz).
async fn einsatz_mit_leitung_erika(app: &axum::Router) -> (String, String, i64, i64) {
    let admin = login_cookie(app, "admin", "startpw12").await;
    let erika_id = benutzer_anlegen(app, &admin, "erika", "fuehrungskraft").await;
    let erika = login_cookie(app, "erika", "erikapw1").await;
    let e = common::einsatz_anlegen_mit(app, &erika, "Sturm").await;
    (admin, erika, erika_id, e)
}

#[tokio::test]
async fn admin_bestimmt_leitung_wenn_keine_aktive_da_ist() {
    let app = setup().await;
    let (admin, e) = einsatz_ohne_aktive_leitung(&app).await;
    let (s, j) = bestimmen(&app, &admin, e, ADMIN_ID, Some("Konto deaktiviert")).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(rolle_von(&j, ADMIN_ID).as_deref(), Some("einsatzleitung"));
    let etb = notweg_eintraege(&app, &admin, e).await;
    assert_eq!(etb.len(), 1, "{etb:?}");
    assert!(
        etb[0].ends_with(". Bisher keine aktive Einsatzverwaltung. Grund: Konto deaktiviert"),
        "{etb:?}"
    );
}

#[tokio::test]
async fn admin_bestimmt_weitere_leitung_bei_aktiver_leitung() {
    let app = setup().await;
    let (admin, _erika, erika_id, e) = einsatz_mit_leitung_erika(&app).await;
    let (s, j) = bestimmen(&app, &admin, e, ADMIN_ID, Some("nicht erreichbar")).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(rolle_von(&j, ADMIN_ID).as_deref(), Some("einsatzleitung"));
    assert_eq!(rolle_von(&j, erika_id).as_deref(), Some("einsatzleitung"));
    let etb = notweg_eintraege(&app, &admin, e).await;
    assert_eq!(etb.len(), 1, "{etb:?}");
    assert!(
        etb[0].ends_with(". Bisherige Einsatzverwaltung: erika. Grund: nicht erreichbar"),
        "{etb:?}"
    );
}

/// Eine Aktion, die den Zugang ändert, schreibt genau einen Eintrag der Admin-Spur
/// (`src/AGENTS.md`, „Admin-Spur“); Ziel ist das bestimmte Konto, die Angaben tragen Grund und
/// Einsatz.
#[tokio::test]
async fn bestimmen_schreibt_einen_eintrag_der_admin_spur() {
    let (app, pool) = common::setup_mit_pool().await;
    let (admin, e) = einsatz_ohne_aktive_leitung(&app).await;
    let (s, _) = bestimmen(&app, &admin, e, ADMIN_ID, Some("Konto deaktiviert")).await;
    assert_eq!(s, StatusCode::OK);
    let eintraege: Vec<(Option<i64>, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT akteur_id, ziel_benutzer_id, detail FROM admin_audit \
         WHERE aktion = 'einsatzleitung_bestimmt'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(eintraege.len(), 1);
    assert_eq!(
        (eintraege[0].0, eintraege[0].1),
        (Some(ADMIN_ID), Some(ADMIN_ID))
    );
    let detail: Value = serde_json::from_str(eintraege[0].2.as_deref().unwrap()).unwrap();
    assert_eq!(detail["grund"], "Konto deaktiviert");
    assert_eq!(detail["einsaetze"][0]["id"], e);
}

#[tokio::test]
async fn fuehrungskraft_bestimmt_sich_selbst() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let frida_id = benutzer_anlegen(&app, &admin, "frida", "fuehrungskraft").await;
    let frida = login_cookie(&app, "frida", "fridapw1").await;
    let (s, j) = bestimmen(&app, &frida, e, frida_id, Some("Leitung nicht erreichbar")).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(rolle_von(&j, frida_id).as_deref(), Some("einsatzleitung"));
    assert_eq!(rolle_von(&j, ADMIN_ID).as_deref(), Some("einsatzleitung"));
}

#[tokio::test]
async fn fuehrungskraft_als_beobachter_wird_leitung_und_behaelt_stelle() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let frida_id = benutzer_anlegen(&app, &admin, "frida", "fuehrungskraft").await;
    let (s, j) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{e}/members/{frida_id}"),
        &admin,
        Some(r#"{"einsatz_rolle":"beobachter","fuehrungsstelle":"Melder"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let frida = login_cookie(&app, "frida", "fridapw1").await;
    let (s, j) = bestimmen(&app, &frida, e, frida_id, Some("Leitung nicht erreichbar")).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let eintrag = j
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["benutzer_id"] == frida_id)
        .unwrap()
        .clone();
    assert_eq!(eintrag["einsatz_rolle"], "einsatzleitung");
    assert_eq!(eintrag["fuehrungsstelle"], "Melder");
}

#[tokio::test]
async fn ohne_grund_ist_400_und_nichts_geschrieben() {
    let app = setup().await;
    let (admin, _erika, _erika_id, e) = einsatz_mit_leitung_erika(&app).await;
    assert_eq!(
        bestimmen(&app, &admin, e, ADMIN_ID, None).await.0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        bestimmen(&app, &admin, e, ADMIN_ID, Some("   ")).await.0,
        StatusCode::BAD_REQUEST
    );
    let liste = mitglieder(&app, &admin, e).await;
    assert!(liste.iter().all(|m| m["benutzer_id"] != ADMIN_ID));
    assert!(notweg_eintraege(&app, &admin, e).await.is_empty());
}

#[tokio::test]
async fn grund_mit_500_zeichen_geht_mit_501_nicht() {
    let app = setup().await;
    let (admin, _erika, _erika_id, e) = einsatz_mit_leitung_erika(&app).await;
    let hans = benutzer_anlegen(&app, &admin, "hannes", "keine").await;
    let zu_lang = "ä".repeat(501);
    assert_eq!(
        bestimmen(&app, &admin, e, hans, Some(&zu_lang)).await.0,
        StatusCode::BAD_REQUEST
    );
    let genau = "ä".repeat(500);
    let (s, j) = bestimmen(&app, &admin, e, hans, Some(&genau)).await;
    assert_eq!(s, StatusCode::OK, "{j}");
}

#[tokio::test]
async fn ziel_schon_leitung_ist_409_ohne_etb() {
    let app = setup().await;
    let (admin, _erika, erika_id, e) = einsatz_mit_leitung_erika(&app).await;
    let vorher = common::system_etb_inhalte(&app, &admin, e).await.len();
    assert_eq!(
        bestimmen(&app, &admin, e, erika_id, Some("nicht erreichbar"))
            .await
            .0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        common::system_etb_inhalte(&app, &admin, e).await.len(),
        vorher
    );
}

/// Zwei Admins (oder ein Doppelklick) bestimmen gleichzeitig dieselbe Person: genau einmal 200,
/// einmal 409, ein ETB-Eintrag.
#[tokio::test]
async fn zweimal_gleichzeitig_ergibt_200_und_409() {
    let app = setup().await;
    let (admin, _erika, _erika_id, e) = einsatz_mit_leitung_erika(&app).await;
    let hans = benutzer_anlegen(&app, &admin, "hannes", "keine").await;
    let (a, b) = tokio::join!(
        bestimmen(&app, &admin, e, hans, Some("nicht erreichbar")),
        bestimmen(&app, &admin, e, hans, Some("nicht erreichbar")),
    );
    let mut codes = vec![a.0, b.0];
    codes.sort();
    assert_eq!(codes, vec![StatusCode::OK, StatusCode::CONFLICT]);
    assert_eq!(notweg_eintraege(&app, &admin, e).await.len(), 1);
}

#[tokio::test]
async fn einsatzleitung_ohne_orgrolle_bekommt_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let hans = benutzer_anlegen(&app, &admin, "hannes", "keine").await;
    rolle_setzen(&app, &admin, e, hans, "einsatzleitung").await;
    let otto = benutzer_anlegen(&app, &admin, "ottokar", "keine").await;
    let hans_cookie = login_cookie(&app, "hannes", "hannespw1").await;
    assert_eq!(
        bestimmen(&app, &hans_cookie, e, otto, Some("Test")).await.0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn mitglied_ohne_orgrolle_bekommt_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    for (name, rolle) in [
        ("fritzi", "fuehrungspersonal"),
        ("miriam", "mitarbeit"),
        ("berthold", "beobachter"),
    ] {
        let id = benutzer_anlegen(&app, &admin, name, "keine").await;
        rolle_setzen(&app, &admin, e, id, rolle).await;
        let cookie = login_cookie(&app, name, &format!("{name}pw1")).await;
        assert_eq!(
            bestimmen(&app, &cookie, e, id, Some("Test")).await.0,
            StatusCode::FORBIDDEN,
            "{rolle}"
        );
    }
}

async fn fremde_org_mit_rolle(pool: &sqlx::SqlitePool, system_rolle: Option<&str>) -> i64 {
    let (_, fremd_id) =
        common::fremde_org_anlegen(pool, "Fremd", "fritz", "fritzpw12", "fuehrungskraft").await;
    if let Some(r) = system_rolle {
        sqlx::query("UPDATE benutzer SET system_rolle = ? WHERE id = ?")
            .bind(r)
            .bind(fremd_id)
            .execute(pool)
            .await
            .unwrap();
    }
    fremd_id
}

#[tokio::test]
async fn admin_fremder_org_kommt_nicht_durch() {
    let (app, pool) = common::setup_mit_pool().await;
    let (_admin, e) = einsatz_ohne_aktive_leitung(&app).await;
    let fremd_id = fremde_org_mit_rolle(&pool, Some("admin")).await;
    let fritz = login_cookie(&app, "fritz", "fritzpw12").await;
    let (s, _) = bestimmen(&app, &fritz, e, fremd_id, Some("Test")).await;
    assert!(
        s == StatusCode::FORBIDDEN || s == StatusCode::NOT_FOUND,
        "fremder Admin: {s}"
    );
}

#[tokio::test]
async fn fuehrungskraft_fremder_org_kommt_nicht_durch() {
    let (app, pool) = common::setup_mit_pool().await;
    let (_admin, _erika, _erika_id, e) = einsatz_mit_leitung_erika(&app).await;
    let fremd_id = fremde_org_mit_rolle(&pool, None).await;
    let fritz = login_cookie(&app, "fritz", "fritzpw12").await;
    let (s, _) = bestimmen(&app, &fritz, e, fremd_id, Some("Test")).await;
    assert!(
        s == StatusCode::FORBIDDEN || s == StatusCode::NOT_FOUND,
        "fremde Führungskraft: {s}"
    );
}

/// Macht einen Einsatz zum Spiegel (Muster `tests/speicher_belegung.rs`).
async fn zum_spiegel(pool: &sqlx::SqlitePool, e: i64) {
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
        "INSERT INTO spiegel_uebernahme (id) VALUES (1); \
         INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung) VALUES ({e}, 'fremd/{e}'); \
         DELETE FROM spiegel_uebernahme"
    )))
    .execute(pool)
    .await
    .unwrap();
}

#[tokio::test]
async fn notweg_am_spiegel_ist_409() {
    let (app, pool) = common::setup_mit_pool().await;
    let (admin, _erika, _erika_id, e) = einsatz_mit_leitung_erika(&app).await;
    zum_spiegel(&pool, e).await;
    let (s, j) = bestimmen(&app, &admin, e, ADMIN_ID, Some("nicht erreichbar")).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert!(j.to_string().contains("Spiegel"), "{j}");
    let n: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_mitgliedschaft WHERE einsatz_id = ? AND benutzer_id = ?",
    )
    .bind(e)
    .bind(ADMIN_ID)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(n, 0);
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
        bestimmen(&app, &admin, e, ADMIN_ID, Some("Test")).await.0,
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
        bestimmen(&app, &admin, e, hans, Some("Test")).await.0,
        StatusCode::CONFLICT
    );
}

// ---------- Hinweis an die bisherige Einsatzleitung (LLH-2283, D6) ----------

async fn notweg_hinweise(pool: &sqlx::SqlitePool) -> Vec<(i64, String, String, i64, Option<i64>)> {
    sqlx::query_as(
        "SELECT benutzer_id, stufe, bezug_typ, bezug_id, ausloeser_id FROM benachrichtigung \
         WHERE art = 'einsatzleitung_notweg' ORDER BY benutzer_id",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn notweg_benachrichtigt_die_bisherige_leitung() {
    let (app, pool) = common::setup_mit_pool().await;
    let (admin, _erika, erika_id, e) = einsatz_mit_leitung_erika(&app).await;
    let (s, j) = bestimmen(&app, &admin, e, ADMIN_ID, Some("nicht erreichbar")).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(
        notweg_hinweise(&pool).await,
        vec![(
            erika_id,
            "hinweis".to_string(),
            "einsatz".to_string(),
            e,
            Some(ADMIN_ID)
        )]
    );
}

/// Die bisherige Leitung liest, wer den Notweg genommen hat; den Grund nur im ETB (D6).
#[tokio::test]
async fn notweg_hinweis_nennt_den_ausloeser() {
    let (app, pool) = common::setup_mit_pool().await;
    let (admin, erika, _erika_id, e) = einsatz_mit_leitung_erika(&app).await;
    let (s, j) = bestimmen(&app, &admin, e, ADMIN_ID, Some("nicht erreichbar")).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let admin_name: String = sqlx::query_scalar("SELECT anzeigename FROM benutzer WHERE id = ?")
        .bind(ADMIN_ID)
        .fetch_one(&pool)
        .await
        .unwrap();
    let (s, liste) = anfrage(&app, "GET", "/api/notifications", &erika, None).await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    let hinweis = liste
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["art"] == "einsatzleitung_notweg")
        .unwrap_or_else(|| panic!("kein Notweg-Hinweis: {liste}"));
    assert_eq!(
        hinweis["titel"],
        "Weitere Einsatzverwaltung im Notweg bestimmt"
    );
    assert_eq!(
        hinweis["detail"],
        format!(
            "{admin_name} hat im Notweg eine weitere Einsatzverwaltung bestimmt. \
             Einzelheiten im Einsatztagebuch."
        )
    );
}

#[tokio::test]
async fn notweg_ohne_aktive_leitung_benachrichtigt_niemanden() {
    let (app, pool) = common::setup_mit_pool().await;
    let (admin, e) = einsatz_ohne_aktive_leitung(&app).await;
    let (s, _) = bestimmen(&app, &admin, e, ADMIN_ID, Some("Konto deaktiviert")).await;
    assert_eq!(s, StatusCode::OK);
    assert!(notweg_hinweise(&pool).await.is_empty());
}

/// Ist der Akteur selbst Einsatzleitung, bekommt er keinen Hinweis über die eigene Handlung.
#[tokio::test]
async fn notweg_benachrichtigt_nicht_den_akteur() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    let (s, j) = bestimmen(&app, &admin, e, erika_id, Some("zweite Leitung")).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert!(notweg_hinweise(&pool).await.is_empty());
}

// ---------- Kandidaten für den Notweg (LLH-2283, D8) ----------

async fn kandidaten(app: &axum::Router, cookie: &str, e: i64) -> (StatusCode, Value) {
    anfrage(
        app,
        "GET",
        &format!("/api/incidents/{e}/members/lead-candidates"),
        cookie,
        None,
    )
    .await
}

fn ids(liste: &Value) -> Vec<i64> {
    liste
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["benutzer_id"].as_i64().unwrap())
        .collect()
}

#[tokio::test]
async fn kandidaten_ohne_aktive_leitung_mit_akteur() {
    let (app, pool) = common::setup_mit_pool().await;
    let (admin, _erika, erika_id, e) = einsatz_mit_leitung_erika(&app).await;
    let frida_id = benutzer_anlegen(&app, &admin, "frida", "fuehrungskraft").await;
    let bert_id = benutzer_anlegen(&app, &admin, "berthold", "keine").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;
    rolle_setzen(&app, &erika, e, bert_id, "beobachter").await;
    let (_, fremd_id) =
        common::fremde_org_anlegen(&pool, "Fremd", "fritz", "fritzpw12", "fuehrungskraft").await;
    let frida = login_cookie(&app, "frida", "fridapw1").await;
    let (s, j) = kandidaten(&app, &frida, e).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let ids = ids(&j);
    assert!(ids.contains(&frida_id), "{j}");
    assert!(ids.contains(&bert_id), "{j}");
    assert!(ids.contains(&ADMIN_ID), "{j}");
    assert!(!ids.contains(&erika_id), "{j}");
    assert!(!ids.contains(&fremd_id), "{j}");
    let erstes = &j.as_array().unwrap()[0];
    assert!(erstes.get("anzeigename").is_some(), "{j}");
}

#[tokio::test]
async fn kandidaten_nur_fuer_admin_und_fuehrungskraft() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let hans = benutzer_anlegen(&app, &admin, "hannes", "keine").await;
    rolle_setzen(&app, &admin, e, hans, "einsatzleitung").await;
    let hans_cookie = login_cookie(&app, "hannes", "hannespw1").await;
    assert_eq!(
        kandidaten(&app, &hans_cookie, e).await.0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn kandidaten_am_spiegel_ist_409() {
    let (app, pool) = common::setup_mit_pool().await;
    let (admin, _erika, _erika_id, e) = einsatz_mit_leitung_erika(&app).await;
    zum_spiegel(&pool, e).await;
    assert_eq!(kandidaten(&app, &admin, e).await.0, StatusCode::CONFLICT);
}
