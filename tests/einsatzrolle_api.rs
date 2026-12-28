//! Eigene Einsatzrollen über die API (LLH-2282, Entwurf §3, §4, §6): der System-Admin legt sie
//! an, ändert und löscht sie; die Einsatzleitung weist sie im Reiter „Zugriff“ zu. Eine Änderung
//! wirkt in laufenden Einsätzen sofort, abgeschlossene behalten ihren Abzug. Ein laufender Einsatz
//! behält immer mindestens eine aktive Person mit „Zugriff verwalten“ (`incident:members`).

use std::collections::BTreeSet;

use axum::http::StatusCode;
use serde_json::{json, Value};
use sqlx::SqlitePool;

use crate::common;
use common::{
    anfrage, anfrage_json, benutzer_anlegen, einsatz_anlegen, einsatz_anlegen_mit,
    fremde_org_anlegen, login_cookie, rolle_setzen, system_etb_inhalte,
};
use lifeline_hub::einsatz::recht::Rechte;
use lifeline_hub::einsatzrolle::{repo as rollen_repo, EinsatzrolleEingabe};

/// Der Admin des Testaufbaus (id 1) ist nach dem Anlegen Einsatzleitung jedes Einsatzes.
const ADMIN_ID: i64 = 1;

use common::mit_lesen;

async fn rolle_anlegen(app: &axum::Router, admin: &str, name: &str, rechte: &[&str]) -> Value {
    let rechte = mit_lesen(rechte);
    let (s, v) = anfrage_json(
        app,
        "POST",
        "/api/incident-roles",
        admin,
        Some(&json!({
            "name": name,
            "description": format!("{name} im Einsatz"),
            "permissions": rechte,
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Rolle anlegen: {v}");
    v
}

async fn rolle_aendern(
    app: &axum::Router,
    admin: &str,
    id: i64,
    name: &str,
    rechte: &[&str],
) -> (StatusCode, Value) {
    let rechte = mit_lesen(rechte);
    anfrage_json(
        app,
        "PUT",
        &format!("/api/incident-roles/{id}"),
        admin,
        Some(&json!({ "name": name, "permissions": rechte })),
    )
    .await
}

async fn rolle_loeschen(app: &axum::Router, admin: &str, id: i64) -> (StatusCode, Value) {
    anfrage(
        app,
        "DELETE",
        &format!("/api/incident-roles/{id}"),
        admin,
        None,
    )
    .await
}

async fn rollen(app: &axum::Router, cookie: &str) -> Vec<Value> {
    let (s, v) = anfrage(app, "GET", "/api/incident-roles", cookie, None).await;
    assert_eq!(s, StatusCode::OK, "Rollen lesen: {v}");
    v.as_array().unwrap().clone()
}

async fn zuweisen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    benutzer: i64,
    rolle_id: i64,
) -> (StatusCode, Value) {
    anfrage_json(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/members/{benutzer}"),
        cookie,
        Some(&json!({ "rolle_id": rolle_id })),
    )
    .await
}

async fn mitglied(app: &axum::Router, cookie: &str, einsatz: i64, benutzer: i64) -> Value {
    let (s, v) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/members"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Mitglieder: {v}");
    v.as_array()
        .unwrap()
        .iter()
        .find(|m| m["benutzer_id"] == benutzer)
        .cloned()
        .expect("Mitglied")
}

/// Die gespeicherten Spalten der Mitgliedschaft: (`rolle_id`, `rolle_name`, `rechte`).
async fn abzug(
    pool: &SqlitePool,
    einsatz: i64,
    benutzer: i64,
) -> (Option<i64>, Option<String>, Option<String>) {
    sqlx::query_as(
        "SELECT rolle_id, rolle_name, rechte FROM einsatz_mitgliedschaft \
         WHERE einsatz_id = ? AND benutzer_id = ?",
    )
    .bind(einsatz)
    .bind(benutzer)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn karte_schreiben(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> StatusCode {
    anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/map-views"),
        cookie,
        Some(&json!({ "name": name })),
    )
    .await
    .0
}

async fn kraefte_schreiben(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    name: &str,
) -> StatusCode {
    anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        cookie,
        Some(&json!({ "name": name })),
    )
    .await
    .0
}

async fn abschliessen(app: &axum::Router, admin: &str, einsatz: i64) {
    let (s, v) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/close"),
        admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "abschließen: {v}");
}

/// Ein neues Konto `name` der Org des Admins mit Cookie.
async fn konto(app: &axum::Router, admin: &str, name: &str) -> (i64, String) {
    let id = benutzer_anlegen(app, admin, name, "keine").await;
    let cookie = login_cookie(app, name, &format!("{name}pw1")).await;
    (id, cookie)
}

/// `erika` trägt in `einsatz` die eigene Rolle `rolle` mit `incident:members`; der Admin hat sich
/// danach zum Beobachter herabgestuft. Erika ist damit die letzte Person, die den Zugriff verwaltet.
async fn erika_verwaltet_allein(
    app: &axum::Router,
    admin: &str,
    einsatz: i64,
    erika: i64,
    rolle: i64,
) {
    let (s, v) = zuweisen(app, admin, einsatz, erika, rolle).await;
    assert_eq!(s, StatusCode::OK, "zuweisen: {v}");
    rolle_setzen(app, admin, einsatz, ADMIN_ID, "beobachter").await;
}

fn einsatz_ids(fehler: &Value) -> BTreeSet<i64> {
    fehler["incidents"]
        .as_array()
        .unwrap_or_else(|| panic!("incidents fehlt: {fehler}"))
        .iter()
        .map(|e| e["id"].as_i64().unwrap())
        .collect()
}

#[tokio::test]
async fn admin_legt_rolle_an_und_einsatzleitung_weist_sie_zu() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (leiter_id, leiter) = konto(&app, &admin, "leiter").await;
    rolle_setzen(&app, &admin, einsatz, leiter_id, "einsatzleitung").await;

    let rolle = rolle_anlegen(&app, &admin, "S2 Lage", &["module:lagekarte:write"]).await;
    let rolle_id = rolle["id"].as_i64().expect("id");
    assert_eq!(rolle["name"], "S2 Lage");
    assert_eq!(rolle["description"], "S2 Lage im Einsatz");
    assert_eq!(
        rolle["permissions"],
        json!(mit_lesen(&["module:lagekarte:write"]))
    );
    assert_eq!(rolle["catalog_outdated"], false);
    assert_eq!(rolle["new_permissions"], json!([]));
    assert!(rolle.get("builtin").is_none_or(Value::is_null), "{rolle}");
    assert!(!rolle["summary"].as_str().unwrap().is_empty());

    // Die Einsatzleitung liest die Rollen der Org, mitgelieferte zuerst.
    let liste = rollen(&app, &leiter).await;
    let builtin: Vec<&str> = liste.iter().filter_map(|r| r["builtin"].as_str()).collect();
    assert_eq!(
        builtin,
        [
            "einsatzleitung",
            "fuehrungspersonal",
            "mitarbeit",
            "beobachter"
        ]
    );
    assert!(liste[0].get("id").is_none_or(Value::is_null));
    assert!(liste.iter().any(|r| r["id"] == rolle_id));

    let (erika_id, erika) = konto(&app, &admin, "erika").await;
    let (s, v) = zuweisen(&app, &leiter, einsatz, erika_id, rolle_id).await;
    assert_eq!(s, StatusCode::OK, "zuweisen: {v}");
    let m = mitglied(&app, &leiter, einsatz, erika_id).await;
    assert_eq!(m["rolle_id"], rolle_id);
    assert_eq!(m["rolle_name"], "S2 Lage");
    assert_eq!(m["einsatz_rolle"], "beobachter", "Grundstufe");

    assert_eq!(
        karte_schreiben(&app, &erika, einsatz, "Lage Nord").await,
        StatusCode::CREATED,
        "Lagekarte schreiben"
    );
    assert_eq!(
        kraefte_schreiben(&app, &erika, einsatz, "Trupp").await,
        StatusCode::FORBIDDEN,
        "Kräfte schreiben"
    );
}

#[tokio::test]
async fn nicht_admin_darf_keine_rolle_anlegen() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (leiter_id, leiter) = konto(&app, &admin, "leiter").await;
    rolle_setzen(&app, &admin, einsatz, leiter_id, "einsatzleitung").await;
    let rolle = rolle_anlegen(&app, &admin, "Funk", &["module:chat:record"]).await;
    let id = rolle["id"].as_i64().unwrap();

    let (s, _) = anfrage_json(
        &app,
        "POST",
        "/api/incident-roles",
        &leiter,
        Some(&json!({ "name": "Eigenbau", "permissions": [] })),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "anlegen");
    assert_eq!(
        rolle_aendern(&app, &leiter, id, "Funk", &[]).await.0,
        StatusCode::FORBIDDEN,
        "ändern"
    );
    assert_eq!(
        rolle_loeschen(&app, &leiter, id).await.0,
        StatusCode::FORBIDDEN,
        "löschen"
    );
}

#[tokio::test]
async fn unbekanntes_recht_ergibt_400() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/incident-roles",
        &admin,
        Some(&json!({
            "name": "Phantasie",
            "permissions": ["module:lagekarte:write", "module:gibtsnicht:write", "incident:fliegen"],
        })),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::BAD_REQUEST,
        "unbekannter Wert (Statuscode-Konvention): {v}"
    );
    let text = v["error"].as_str().unwrap();
    assert!(text.contains("module:gibtsnicht:write"), "{text}");
    assert!(text.contains("incident:fliegen"), "{text}");
    assert!(!text.contains("module:lagekarte:write"), "{text}");

    // Erfassen gibt es nur in Meldungen, Chat und ETB.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/incident-roles",
        &admin,
        Some(&json!({ "name": "Phantasie", "permissions": ["module:lagekarte:record"] })),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    assert!(rollen(&app, &admin)
        .await
        .iter()
        .all(|r| r["name"] != "Phantasie"));
}

#[tokio::test]
async fn schreiben_ohne_erfassen_ergibt_422() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/incident-roles",
        &admin,
        Some(&json!({ "name": "ETB", "permissions": ["module:etb:write"] })),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert!(
        v["error"].as_str().unwrap().contains("module:etb:record"),
        "{v}"
    );
}

#[tokio::test]
async fn katalog_nennt_gruppen_und_stand() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, v) = anfrage(&app, "GET", "/api/incident-roles/catalog", &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["version"], lifeline_hub::einsatz::recht::KATALOG_STAND);
    let gruppen: Vec<&str> = v["groups"]
        .as_array()
        .unwrap()
        .iter()
        .map(|g| g["key"].as_str().unwrap())
        .collect();
    assert_eq!(
        gruppen,
        [
            "module",
            "incident_admin",
            "closing_privacy",
            "leadership",
            "exercise"
        ]
    );
    let module = &v["groups"][0]["permissions"];
    assert!(module
        .as_array()
        .unwrap()
        .iter()
        .any(|r| r["key"] == "module:etb:record"
            && r["module"] == "etb"
            && r["level"] == "record"));
    // Jedes Recht nennt den Stand, seit dem es es gibt (LLH-2528).
    for g in v["groups"].as_array().unwrap() {
        for r in g["permissions"].as_array().unwrap() {
            let seit = r["since"]
                .as_i64()
                .unwrap_or_else(|| panic!("since fehlt: {r}"));
            assert_eq!(
                seit,
                lifeline_hub::einsatz::recht::seit(r["key"].as_str().unwrap())
            );
        }
    }
}

async fn rolle_bestaetigen(app: &axum::Router, cookie: &str, id: i64) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incident-roles/{id}/acknowledge"),
        cookie,
        None,
    )
    .await
}

/// LLH-2528: Eine Rolle auf einem älteren Katalogstand nennt die seitdem neuen Rechte;
/// „Bestätigen“ hebt nur den Stand, die Rechte und die Mitgliedschaften bleiben, das ETB bleibt
/// still, die Admin-Spur hält es fest.
#[tokio::test]
async fn neue_rechte_werden_genannt_und_lassen_sich_bestaetigen() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let rolle = rolle_anlegen(&app, &admin, "Funk", &["module:chat:record"]).await;
    let id = rolle["id"].as_i64().unwrap();
    let (erika_id, _) = konto(&app, &admin, "erika").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    zuweisen(&app, &admin, einsatz, erika_id, id).await;
    let etb_vorher = system_etb_inhalte(&app, &admin, einsatz).await;
    let abzug_vorher = abzug(&pool, einsatz, erika_id).await;

    // Ein Stand vor jedem Katalog: alles ist neu.
    sqlx::query("UPDATE einsatzrolle SET katalog_stand = 0 WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let alt = rollen(&app, &admin)
        .await
        .into_iter()
        .find(|r| r["id"] == id)
        .unwrap();
    assert_eq!(alt["catalog_outdated"], true);
    assert_eq!(
        alt["new_permissions"],
        json!(lifeline_hub::einsatz::recht::neu_seit(0)),
        "{alt}"
    );
    // Die neuen Rechte setzt das nicht (gesetzt bleibt, was die Rolle hatte, samt Lesen).
    assert_eq!(alt["permissions"], rolle["permissions"], "nicht gesetzt");

    // Bestätigen: nur ein System-Admin der Org.
    let (_, leiter) = konto(&app, &admin, "leiter").await;
    assert_eq!(
        rolle_bestaetigen(&app, &leiter, id).await.0,
        StatusCode::FORBIDDEN
    );
    let (s, v) = rolle_bestaetigen(&app, &admin, id).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["catalog_outdated"], false);
    assert_eq!(v["new_permissions"], json!([]));
    assert_eq!(v["permissions"], rolle["permissions"]);
    assert_eq!(v["name"], "Funk");
    assert_eq!(v["description"], "Funk im Einsatz");
    assert_eq!(abzug(&pool, einsatz, erika_id).await, abzug_vorher);
    assert_eq!(
        system_etb_inhalte(&app, &admin, einsatz).await,
        etb_vorher,
        "ETB still"
    );
    let spur: Vec<(String, String)> = sqlx::query_as(
        "SELECT aktion, ziel FROM admin_audit WHERE aktion = 'einsatzrolle_bestaetigt'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        spur,
        [("einsatzrolle_bestaetigt".to_string(), "Funk".to_string())]
    );

    // Unbekannte Rolle: 404.
    assert_eq!(
        rolle_bestaetigen(&app, &admin, id + 1000).await.0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn rollenaenderung_wirkt_bei_der_naechsten_anfrage() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let rolle = rolle_anlegen(&app, &admin, "Lagedienst", &["module:lagekarte:write"]).await;
    let rolle_id = rolle["id"].as_i64().unwrap();
    let (erika_id, erika) = konto(&app, &admin, "erika").await;
    zuweisen(&app, &admin, einsatz, erika_id, rolle_id).await;
    assert_eq!(
        karte_schreiben(&app, &erika, einsatz, "Lage Nord").await,
        StatusCode::CREATED
    );

    let (s, v) = rolle_aendern(
        &app,
        &admin,
        rolle_id,
        "Lagedienst",
        &["module:einheiten:write"],
    )
    .await;
    assert_eq!(s, StatusCode::OK, "ändern: {v}");
    assert_eq!(
        v["permissions"],
        json!(mit_lesen(&["module:einheiten:write"]))
    );

    assert_eq!(
        karte_schreiben(&app, &erika, einsatz, "Lage Süd").await,
        StatusCode::FORBIDDEN,
        "Lagekarte nicht mehr"
    );
    assert_eq!(
        kraefte_schreiben(&app, &erika, einsatz, "Trupp").await,
        StatusCode::CREATED,
        "Einheiten jetzt"
    );
}

#[tokio::test]
async fn rollenaenderung_schreibt_etb_eintrag_in_jedem_laufenden_einsatz() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let rolle = rolle_anlegen(&app, &admin, "Funk", &["module:chat:record"]).await;
    let rolle_id = rolle["id"].as_i64().unwrap();
    let (erika_id, _) = konto(&app, &admin, "erika").await;
    let erster = einsatz_anlegen_mit(&app, &admin, "Hochwasser").await;
    let zweiter = einsatz_anlegen_mit(&app, &admin, "Sturm").await;
    let ohne = einsatz_anlegen_mit(&app, &admin, "Ohne Rolle").await;
    let zu = einsatz_anlegen_mit(&app, &admin, "Vorbei").await;
    for e in [erster, zweiter, zu] {
        let (s, v) = zuweisen(&app, &admin, e, erika_id, rolle_id).await;
        assert_eq!(s, StatusCode::OK, "{v}");
    }
    abschliessen(&app, &admin, zu).await;

    let (s, v) = rolle_aendern(&app, &admin, rolle_id, "Funk", &["module:etb:record"]).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let eintrag = "Rolle Funk geändert";
    for e in [erster, zweiter] {
        let inhalte = system_etb_inhalte(&app, &admin, e).await;
        assert_eq!(
            inhalte.iter().filter(|i| i.contains(eintrag)).count(),
            1,
            "Einsatz {e}: {inhalte:?}"
        );
    }
    for e in [ohne, zu] {
        let inhalte = system_etb_inhalte(&app, &admin, e).await;
        assert!(
            !inhalte.iter().any(|i| i.contains(eintrag)),
            "Einsatz {e}: {inhalte:?}"
        );
    }
}

#[tokio::test]
async fn rolle_ohne_zugriff_verwalten_scheitert_mit_allen_betroffenen_einsaetzen() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let verwalter = rolle_anlegen(&app, &admin, "Verwalter", &["incident:members"]).await;
    let rolle_id = verwalter["id"].as_i64().unwrap();
    let (erika_id, erika) = konto(&app, &admin, "erika").await;
    let erster = einsatz_anlegen_mit(&app, &admin, "Hochwasser").await;
    let zweiter = einsatz_anlegen_mit(&app, &admin, "Sturm").await;
    for e in [erster, zweiter] {
        erika_verwaltet_allein(&app, &admin, e, erika_id, rolle_id).await;
    }
    let vorher = abzug(&pool, erster, erika_id).await;

    let (s, v) = rolle_aendern(&app, &admin, rolle_id, "Verwalter", &[]).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["grund"], "letzte_einsatzleitung");
    assert_eq!(einsatz_ids(&v), BTreeSet::from([erster, zweiter]));

    // Nichts geändert: weder die Rolle noch ihr Abzug, noch ein ETB-Eintrag.
    let gespeichert = rollen(&app, &admin)
        .await
        .into_iter()
        .find(|r| r["id"] == rolle_id)
        .unwrap();
    assert_eq!(
        gespeichert["permissions"],
        json!(mit_lesen(&["incident:members"]))
    );
    assert_eq!(abzug(&pool, erster, erika_id).await, vorher);
    assert!(!system_etb_inhalte(&app, &admin, erster)
        .await
        .iter()
        .any(|i| i.contains("Rolle Verwalter")));
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{erster}/members/selection"),
        &erika,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Erika verwaltet weiter");
}

#[tokio::test]
async fn vergebene_rolle_ist_nicht_loeschbar() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let rolle = rolle_anlegen(&app, &admin, "Funk", &["module:chat:record"]).await;
    let rolle_id = rolle["id"].as_i64().unwrap();
    let (erika_id, _) = konto(&app, &admin, "erika").await;
    let einsatz = einsatz_anlegen_mit(&app, &admin, "Hochwasser").await;
    zuweisen(&app, &admin, einsatz, erika_id, rolle_id).await;

    let (s, v) = rolle_loeschen(&app, &admin, rolle_id).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    // LLH-2528: die Einsätze strukturiert, wie bei der letzten Person mit „Zugriff verwalten“.
    assert_eq!(v["grund"], "rolle_vergeben", "{v}");
    assert_eq!(
        v["incidents"],
        json!([{ "id": einsatz, "name": "Hochwasser" }]),
        "{v}"
    );
    assert!(rollen(&app, &admin)
        .await
        .iter()
        .any(|r| r["id"] == rolle_id));
}

#[tokio::test]
async fn rolle_nur_in_abgeschlossenen_einsaetzen_ist_loeschbar() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let rolle = rolle_anlegen(&app, &admin, "Funk", &["module:chat:record"]).await;
    let rolle_id = rolle["id"].as_i64().unwrap();
    let (erika_id, _) = konto(&app, &admin, "erika").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    zuweisen(&app, &admin, einsatz, erika_id, rolle_id).await;
    abschliessen(&app, &admin, einsatz).await;

    let (s, v) = rolle_loeschen(&app, &admin, rolle_id).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    assert!(rollen(&app, &admin)
        .await
        .iter()
        .all(|r| r["id"] != rolle_id));
    let m = mitglied(&app, &admin, einsatz, erika_id).await;
    assert_eq!(m["rolle_name"], "Funk", "Abzug bleibt: {m}");
}

#[tokio::test]
async fn letzte_person_mit_zugriff_verwalten_bleibt_geschuetzt() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let verwalter = rolle_anlegen(&app, &admin, "Verwalter", &["incident:members"]).await;
    let leser = rolle_anlegen(&app, &admin, "Leser", &[]).await;
    let (erika_id, erika) = konto(&app, &admin, "erika").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    erika_verwaltet_allein(
        &app,
        &admin,
        einsatz,
        erika_id,
        verwalter["id"].as_i64().unwrap(),
    )
    .await;

    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/members/{erika_id}"),
        &erika,
        Some(r#"{"einsatz_rolle":"beobachter"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "herabstufen: {v}");
    assert_eq!(v["grund"], "letzte_einsatzleitung");

    let (s, v) = zuweisen(
        &app,
        &erika,
        einsatz,
        erika_id,
        leser["id"].as_i64().unwrap(),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "Rolle ohne Recht: {v}");

    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/members/{erika_id}"),
        &erika,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "entfernen: {v}");

    let m = mitglied(&app, &erika, einsatz, erika_id).await;
    assert_eq!(m["rolle_name"], "Verwalter");
}

#[tokio::test]
async fn deaktivieren_mit_bestaetigung_geht_weiter_durch() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let verwalter = rolle_anlegen(&app, &admin, "Verwalter", &["incident:members"]).await;
    let (erika_id, _) = konto(&app, &admin, "erika").await;
    let einsatz = einsatz_anlegen_mit(&app, &admin, "Hochwasser").await;
    erika_verwaltet_allein(
        &app,
        &admin,
        einsatz,
        erika_id,
        verwalter["id"].as_i64().unwrap(),
    )
    .await;

    let pfad = format!("/api/users/{erika_id}/deactivate");
    let (s, v) = anfrage(&app, "POST", &pfad, &admin, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["grund"], "letzte_einsatzleitung");
    assert_eq!(einsatz_ids(&v), BTreeSet::from([einsatz]));

    let (s, v) = anfrage(&app, "POST", &pfad, &admin, Some(r#"{"confirmed":true}"#)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let detail: String = sqlx::query_scalar(
        "SELECT detail FROM admin_audit WHERE aktion = 'benutzer_deaktiviert' \
         AND ziel_benutzer_id = ?",
    )
    .bind(erika_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(detail.contains("Hochwasser"), "{detail}");
}

#[tokio::test]
async fn abgeschlossene_einsaetze_behalten_ihren_abzug() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let rolle = rolle_anlegen(&app, &admin, "Funk", &["module:chat:record"]).await;
    let rolle_id = rolle["id"].as_i64().unwrap();
    let (erika_id, _) = konto(&app, &admin, "erika").await;
    let laufend = einsatz_anlegen_mit(&app, &admin, "Hochwasser").await;
    let zu = einsatz_anlegen_mit(&app, &admin, "Vorbei").await;
    for e in [laufend, zu] {
        zuweisen(&app, &admin, e, erika_id, rolle_id).await;
    }
    abschliessen(&app, &admin, zu).await;
    let vorher = abzug(&pool, zu, erika_id).await;

    let (s, v) = rolle_aendern(&app, &admin, rolle_id, "Funkdienst", &["module:etb:record"]).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    assert_eq!(abzug(&pool, zu, erika_id).await, vorher, "abgeschlossen");
    assert_eq!(
        abzug(&pool, laufend, erika_id).await,
        (
            Some(rolle_id),
            Some("Funkdienst".to_string()),
            Some(common::mit_lesen_spalte(&["module:etb:record"]))
        ),
        "laufend"
    );
    assert_eq!(
        mitglied(&app, &admin, zu, erika_id).await["rolle_name"],
        "Funk"
    );
}

#[tokio::test]
async fn rolle_einer_fremden_org_ist_nicht_zuweisbar() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (fremde_org, fremder) =
        fremde_org_anlegen(&pool, "Nachbarkreis", "nachbar", "nachbarpw1", "keine").await;
    let mut conn = pool.acquire().await.unwrap();
    let fremde_rolle = rollen_repo::create(
        &mut conn,
        fremde_org,
        &EinsatzrolleEingabe {
            name: "Fremdrolle".into(),
            beschreibung: None,
            rechte: Rechte::aus_keys(&["incident:members".to_string()])
                .unwrap()
                .mit_lesen_aller_module(),
        },
        fremder,
    )
    .await
    .unwrap();
    drop(conn);
    let (erika_id, _) = konto(&app, &admin, "erika").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    let (s, v) = zuweisen(&app, &admin, einsatz, erika_id, fremde_rolle).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
    assert!(rollen(&app, &admin)
        .await
        .iter()
        .all(|r| r["id"] != fremde_rolle));
    assert_eq!(
        rolle_aendern(&app, &admin, fremde_rolle, "Meins", &[])
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        rolle_loeschen(&app, &admin, fremde_rolle).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        rolle_bestaetigen(&app, &admin, fremde_rolle).await.0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn rollenverwaltung_steht_im_admin_protokoll() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let rolle = rolle_anlegen(&app, &admin, "Funk", &["module:chat:record"]).await;
    let id = rolle["id"].as_i64().unwrap();
    assert_eq!(
        rolle_aendern(&app, &admin, id, "Funkdienst", &[]).await.0,
        StatusCode::OK
    );
    assert_eq!(
        rolle_loeschen(&app, &admin, id).await.0,
        StatusCode::NO_CONTENT
    );

    let spur: Vec<(String, String)> = sqlx::query_as(
        "SELECT aktion, ziel FROM admin_audit WHERE aktion LIKE 'einsatzrolle_%' ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        spur,
        [
            ("einsatzrolle_angelegt".to_string(), "Funk".to_string()),
            (
                "einsatzrolle_geaendert".to_string(),
                "Funkdienst".to_string()
            ),
            (
                "einsatzrolle_geloescht".to_string(),
                "Funkdienst".to_string()
            ),
        ]
    );
}

#[tokio::test]
async fn rueckweg_vergibt_die_mitgelieferte_einsatzleitung() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let verwalter = rolle_anlegen(&app, &admin, "Verwalter", &["incident:members"]).await;
    let funk = rolle_anlegen(&app, &admin, "Funk", &["module:chat:record"]).await;
    let (erika_id, _) = konto(&app, &admin, "erika").await;
    let (moritz_id, _) = konto(&app, &admin, "moritz").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    zuweisen(
        &app,
        &admin,
        einsatz,
        moritz_id,
        funk["id"].as_i64().unwrap(),
    )
    .await;
    erika_verwaltet_allein(
        &app,
        &admin,
        einsatz,
        erika_id,
        verwalter["id"].as_i64().unwrap(),
    )
    .await;

    // Der Notweg bestimmt eine weitere Einsatzverwaltung, auch solange Erika über ihre eigene
    // Rolle verwaltet; er ersetzt Moritz' eigene Rolle durch die mitgelieferte.
    let bestimmen = format!("/api/incidents/{einsatz}/members/{moritz_id}/appoint-lead");
    let grund = Some(r#"{"reason":"nicht erreichbar"}"#);
    let (s, v) = anfrage(&app, "POST", &bestimmen, &admin, grund).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let m = mitglied(&app, &admin, einsatz, moritz_id).await;
    assert_eq!(m["einsatz_rolle"], "einsatzleitung");
    // Wer die mitgelieferte Einsatzverwaltung schon hat, wird nicht ein zweites Mal bestimmt.
    let (s, v) = anfrage(&app, "POST", &bestimmen, &admin, grund).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(abzug(&pool, einsatz, moritz_id).await, (None, None, None));
}

/// Eine eigene Rolle darf nicht wie eine mitgelieferte heißen, auch nicht in anderer
/// Schreibweise: sonst hieße in Mitgliederliste und ETB eine Rolle mit wenigen Rechten
/// „Einsatzleitung“.
#[tokio::test]
async fn eigene_rolle_heisst_nicht_wie_eine_mitgelieferte() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    for name in [
        "Einsatzleitung",
        "führungspersonal",
        "MITARBEIT",
        "beobachter",
    ] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            "/api/incident-roles",
            &admin,
            Some(&json!({ "name": name, "permissions": [] })),
        )
        .await;
        assert_eq!(s, StatusCode::CONFLICT, "{name}: {v}");
    }
    let rolle = rolle_anlegen(&app, &admin, "Lagedienst", &[]).await;
    let (s, v) = rolle_aendern(
        &app,
        &admin,
        rolle["id"].as_i64().unwrap(),
        "Einsatzleitung",
        &[],
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "ändern: {v}");
}

/// Wer nur „Zugriff verwalten“ trägt, vergibt keine Rolle mit mehr Rechten, als er selbst hat:
/// weder sich noch anderen die Einsatzleitung, noch eine breitere eigene Rolle (ADR-0170).
/// Eine Rolle innerhalb der eigenen Rechte geht; die Einsatzleitung vergibt alles.
#[tokio::test]
async fn zuweisen_gibt_nie_mehr_rechte_als_der_vergebende_hat() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let personal = rolle_anlegen(
        &app,
        &admin,
        "Personalstelle",
        &["incident:members", "module:personal:write"],
    )
    .await["id"]
        .as_i64()
        .unwrap();
    let schmal = rolle_anlegen(&app, &admin, "Personal lesen", &["module:personal:write"]).await
        ["id"]
        .as_i64()
        .unwrap();
    let breit = rolle_anlegen(&app, &admin, "S2 Lage", &["module:lagekarte:write"]).await["id"]
        .as_i64()
        .unwrap();
    let (erika_id, erika) = konto(&app, &admin, "erika").await;
    let (max_id, _) = konto(&app, &admin, "maxim").await;
    let (s, v) = zuweisen(&app, &admin, einsatz, erika_id, personal).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let setzen = |ziel: i64, body: Value| {
        let app = app.clone();
        let erika = erika.clone();
        async move {
            anfrage_json(
                &app,
                "PUT",
                &format!("/api/incidents/{einsatz}/members/{ziel}"),
                &erika,
                Some(&body),
            )
            .await
        }
    };
    for (ziel, body) in [
        (erika_id, json!({ "einsatz_rolle": "einsatzleitung" })),
        (max_id, json!({ "einsatz_rolle": "einsatzleitung" })),
        (max_id, json!({ "einsatz_rolle": "mitarbeit" })),
        (max_id, json!({ "rolle_id": breit })),
    ] {
        let (s, v) = setzen(ziel, body.clone()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{body}: {v}");
        assert!(
            v["error"]
                .as_str()
                .is_some_and(|t| t.contains("mehr Rechte")),
            "Grund: {v}"
        );
    }
    let m = mitglied(&app, &admin, einsatz, erika_id).await;
    assert_eq!(m["rolle_id"], personal, "Erika bleibt, was sie war");

    for body in [
        json!({ "rolle_id": schmal }),
        json!({ "rolle_id": personal }),
        json!({ "einsatz_rolle": "beobachter" }),
    ] {
        let (s, v) = setzen(max_id, body.clone()).await;
        assert_eq!(s, StatusCode::OK, "{body}: {v}");
    }

    // Die Einsatzleitung (ohne Systemrolle) vergibt alles.
    let (leiter_id, leiter) = konto(&app, &admin, "leiter").await;
    rolle_setzen(&app, &admin, einsatz, leiter_id, "einsatzleitung").await;
    for body in [
        json!({ "einsatz_rolle": "einsatzleitung" }),
        json!({ "rolle_id": breit }),
    ] {
        let (s, v) = anfrage_json(
            &app,
            "PUT",
            &format!("/api/incidents/{einsatz}/members/{max_id}"),
            &leiter,
            Some(&body),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "Einsatzleitung {body}: {v}");
    }
}

/// Der System-Admin der Einsatz-Org vergibt auch mit einer schmalen eigenen Rolle jede Rolle
/// (Admin-Schreibwege am Einsatz).
#[tokio::test]
async fn org_admin_vergibt_jede_rolle() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let personal = rolle_anlegen(&app, &admin, "Personalstelle", &["incident:members"]).await["id"]
        .as_i64()
        .unwrap();
    let (s, v) = zuweisen(&app, &admin, einsatz, ADMIN_ID, personal).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (max_id, _) = konto(&app, &admin, "maxim").await;
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/members/{max_id}"),
        &admin,
        Some(&json!({ "einsatz_rolle": "einsatzleitung" })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// Wer Geräte koppelt, gibt einem Gerät keine Ansicht mit mehr Rechten, als er selbst hat:
/// weder beim Anlegen noch über einen neuen Code für ein bestehendes Gerät, und er hält eine
/// solche Kopplung auch nicht per Verlängerung am Leben.
#[tokio::test]
async fn geraet_koppeln_gibt_nie_mehr_rechte_als_der_koppelnde_hat() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let geraete = rolle_anlegen(&app, &admin, "Gerätewart", &["incident:devices"]).await["id"]
        .as_i64()
        .unwrap();
    let (erika_id, erika) = konto(&app, &admin, "erika").await;
    let (s, v) = zuweisen(&app, &admin, einsatz, erika_id, geraete).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let anlegen = |cookie: String, ansicht: &'static str| {
        let app = app.clone();
        async move {
            anfrage_json(
                &app,
                "POST",
                &format!("/api/incidents/{einsatz}/devices"),
                &cookie,
                Some(&json!({ "ansicht": ansicht, "bezeichnung": format!("{ansicht} 1") })),
            )
            .await
        }
    };
    let (s, v) = anlegen(erika.clone(), "verpflegung").await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Verpflegung schreibt: {v}");
    assert!(
        v["error"]
            .as_str()
            .is_some_and(|t| t.contains("mehr Rechte")),
        "Grund: {v}"
    );
    let (s, v) = anlegen(erika.clone(), "lagemonitor").await;
    assert_eq!(s, StatusCode::CREATED, "Lagemonitor liest nur: {v}");

    let (s, v) = anlegen(admin.clone(), "verpflegung").await;
    assert_eq!(s, StatusCode::CREATED, "Einsatzleitung: {v}");
    let gid = v["kopplung"]["id"].as_i64().unwrap();
    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/devices/{gid}/code"),
        &erika,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "neuer Code: {v}");

    let ende = (chrono::Utc::now() + chrono::Duration::hours(48))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string();
    let verlaengern = |cookie: String| {
        let app = app.clone();
        let ende = ende.clone();
        async move {
            anfrage_json(
                &app,
                "POST",
                &format!("/api/incidents/{einsatz}/devices/{gid}/extend"),
                &cookie,
                Some(&json!({ "laeuft_ab_at": ende })),
            )
            .await
        }
    };
    let (s, v) = verlaengern(erika.clone()).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Verlängerung: {v}");
    assert!(
        v["error"]
            .as_str()
            .is_some_and(|t| t.contains("mehr Rechte")),
        "Grund: {v}"
    );
    let (s, v) = verlaengern(admin.clone()).await;
    assert_eq!(s, StatusCode::OK, "Einsatzleitung verlängert: {v}");
}

/// Wege ohne Modul im Pfad fordern das Schreibrecht ihres Fachmoduls: Sprechgruppen
/// (Fernmeldewesen), Pegel (Wetter & Pegel) und die Wahl der Lagekennzahlen (Lage-Dashboard).
/// Eine Rolle, die nur in der Verpflegung schreibt, ändert dort nichts.
#[tokio::test]
async fn wege_ohne_modul_fordern_das_recht_ihres_fachmoduls() {
    let app = common::setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let verpflegung = rolle_anlegen(&app, &admin, "Küche", &["module:verpflegung:write"]).await
        ["id"]
        .as_i64()
        .unwrap();
    let (erika_id, erika) = konto(&app, &admin, "erika").await;
    let (s, v) = zuweisen(&app, &admin, einsatz, erika_id, verpflegung).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let e = format!("/api/incidents/{einsatz}");
    let wege = [
        (
            "POST",
            format!("{e}/talk-groups"),
            Some(json!({ "bezeichnung": "Küche 1", "betriebsart": "TMO" })),
        ),
        ("PATCH", format!("{e}/talk-groups/999"), Some(json!({}))),
        ("DELETE", format!("{e}/talk-groups/999"), None),
        (
            "PUT",
            format!("{e}/gauges"),
            Some(json!({ "stationen": [] })),
        ),
        (
            "POST",
            format!("{e}/gauges"),
            Some(json!({ "station_uuid": "abc", "name": "Pegel" })),
        ),
        (
            "PUT",
            format!("{e}/gauges/999/forecast"),
            Some(json!({ "hoechststand_cm": 300.0, "zeitpunkt": "2026-12-08T10:00:00Z" })),
        ),
        ("DELETE", format!("{e}/gauges/999/forecast"), None),
        (
            "PUT",
            format!("{e}/situation-metric-selection"),
            Some(json!({ "gewaehlt": [] })),
        ),
    ];
    for (methode, pfad, body) in &wege {
        let (s, v) = anfrage_json(&app, methode, pfad, &erika, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{methode} {pfad}: {v}");
    }
    // Die Einsatzleitung schreibt dort wie bisher.
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("{e}/situation-metric-selection"),
        &admin,
        Some(&json!({ "gewaehlt": [] })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}
