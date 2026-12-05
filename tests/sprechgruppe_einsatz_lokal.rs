//! Einsatzlokale Sprechgruppen anlegen, ändern, entfernen (LLH-2413): das Live-Ereignis
//! `sprechgruppe` geht nur bei wirksamer Änderung hinaus.
//!
//! Tragend: ein zweites Anlegen desselben Namens ist idempotent (gleiche `id`, 201) und meldet
//! nichts; sonst lüde jeder Arbeitsplatz die Listen umsonst neu.

use axum::http::StatusCode;
use lifeline_hub::live::{LiveEvent, LiveNachricht};
use serde_json::json;
use tokio::sync::broadcast::Receiver;

use crate::common;
use common::*;

async fn lokale_sprechgruppe(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    bezeichnung: &str,
    betriebsart: &str,
) -> i64 {
    let (status, json) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/talk-groups"),
        cookie,
        Some(&json!({"bezeichnung": bezeichnung, "betriebsart": betriebsart})),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{json:?}");
    json["id"].as_i64().unwrap()
}

fn zaehle(rx: &mut Receiver<LiveNachricht>, event: LiveEvent) -> usize {
    let mut treffer = 0;
    while let Ok(n) = rx.try_recv() {
        if n.event == event {
            treffer += 1;
        }
    }
    treffer
}

struct Aufbau {
    app: axum::Router,
    live: lifeline_hub::live::LiveHub,
    admin: String,
    einsatz: i64,
}

async fn aufbau() -> Aufbau {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    Aufbau {
        app,
        live,
        admin,
        einsatz,
    }
}

#[tokio::test]
async fn anlegen_sendet_sprechgruppe_nur_wenn_neu() {
    let a = aufbau().await;
    let mut rx = a.live.abonniere(a.einsatz);
    let erste = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "Sonder 1", "DMO").await;
    let zweite = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "Sonder 1", "DMO").await;
    assert_eq!(erste, zweite, "derselbe Name ist dieselbe Sprechgruppe");
    assert_eq!(
        zaehle(&mut rx, LiveEvent::Sprechgruppe),
        1,
        "nur das wirksame Anlegen meldet"
    );
}

async fn patch(
    a: &Aufbau,
    einsatz: i64,
    sg: i64,
    body: serde_json::Value,
) -> (StatusCode, serde_json::Value) {
    anfrage_json(
        &a.app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/talk-groups/{sg}"),
        &a.admin,
        Some(&body),
    )
    .await
}

fn meldung(json: &serde_json::Value) -> String {
    json.to_string()
}

#[tokio::test]
async fn patch_benennt_um_und_behaelt_zuordnung() {
    let a = aufbau().await;
    let sg = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "311", "TMO").await;
    let eh = einheit_bilden(&a.app, &a.admin, a.einsatz, "1. Zug").await;
    let (status, _) = anfrage(
        &a.app,
        "PUT",
        &format!("/api/incidents/{}/units/{eh}/talk-groups/{sg}", a.einsatz),
        &a.admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let mut rx = a.live.abonniere(a.einsatz);

    let (status, json) = patch(&a, a.einsatz, sg, json!({"bezeichnung": "312"})).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    assert_eq!(json["bezeichnung"], "312");
    assert_eq!(json["id"], sg);

    let (_, einheiten) = anfrage(
        &a.app,
        "GET",
        &format!("/api/incidents/{}/units", a.einsatz),
        &a.admin,
        None,
    )
    .await;
    let einheit = einheiten
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == eh)
        .unwrap();
    assert_eq!(einheit["sprechgruppen"][0]["id"], sg);
    assert_eq!(einheit["sprechgruppen"][0]["bezeichnung"], "312");
    assert_eq!(zaehle(&mut rx, LiveEvent::Sprechgruppe), 1);
}

#[tokio::test]
async fn patch_aendert_kein_etb() {
    let a = aufbau().await;
    let sg = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "311", "TMO").await;
    let mut rx = a.live.abonniere(a.einsatz);
    let (status, _) = patch(&a, a.einsatz, sg, json!({"hinweis": "Führung"})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(zaehle(&mut rx, LiveEvent::Etb), 0);
}

#[tokio::test]
async fn patch_ohne_wirkung_sendet_nichts() {
    let a = aufbau().await;
    let sg = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "311", "TMO").await;
    let mut rx = a.live.abonniere(a.einsatz);
    let (status, _) = patch(&a, a.einsatz, sg, json!({})).await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = patch(&a, a.einsatz, sg, json!({"bezeichnung": "311"})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(zaehle(&mut rx, LiveEvent::Sprechgruppe), 0);
}

#[tokio::test]
async fn patch_tri_state() {
    let a = aufbau().await;
    let sg = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "311", "TMO").await;
    let (status, json) = patch(&a, a.einsatz, sg, json!({"hinweis": "Führung"})).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    assert_eq!(json["hinweis"], "Führung");
    let (_, json) = patch(&a, a.einsatz, sg, json!({})).await;
    assert_eq!(json["hinweis"], "Führung", "fehlendes Feld lässt stehen");
    let (_, json) = patch(&a, a.einsatz, sg, json!({"hinweis": null})).await;
    assert!(json["hinweis"].is_null(), "null leert");

    let (status, _) = patch(&a, a.einsatz, sg, json!({"netz": "x".repeat(41)})).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = patch(&a, a.einsatz, sg, json!({"bezeichnung": "  "})).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = patch(&a, a.einsatz, sg, json!({"betriebsart": "XYZ"})).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn patch_auf_vorhandenen_namen_ist_409() {
    let a = aufbau().await;
    lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "311", "TMO").await;
    let zweite = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "312", "TMO").await;
    let mut rx = a.live.abonniere(a.einsatz);
    let (status, json) = patch(&a, a.einsatz, zweite, json!({"bezeichnung": "311"})).await;
    assert_eq!(status, StatusCode::CONFLICT, "{json:?}");
    assert!(
        meldung(&json).contains("gibt es in diesem Einsatz schon"),
        "{json:?}"
    );
    let (_, liste) = anfrage(
        &a.app,
        "GET",
        &format!("/api/incidents/{}/talk-groups", a.einsatz),
        &a.admin,
        None,
    )
    .await;
    let namen: Vec<&str> = liste
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["bezeichnung"].as_str().unwrap())
        .collect();
    assert!(namen.contains(&"312"), "312 unverändert: {namen:?}");
    assert_eq!(zaehle(&mut rx, LiveEvent::Sprechgruppe), 0);
}

#[tokio::test]
async fn patch_auf_katalognamen_ist_409() {
    let a = aufbau().await;
    let (status, _) = anfrage_json(
        &a.app,
        "POST",
        "/api/talk-groups",
        &a.admin,
        Some(&json!({"bezeichnung": "401", "betriebsart": "TMO"})),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let sg = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "311", "TMO").await;
    let (status, json) = patch(&a, a.einsatz, sg, json!({"bezeichnung": "401"})).await;
    assert_eq!(status, StatusCode::CONFLICT, "{json:?}");
    assert!(
        meldung(&json).contains("steht schon im Katalog"),
        "{json:?}"
    );
}

#[tokio::test]
async fn patch_katalog_oder_fremder_einsatz_ist_404() {
    let a = aufbau().await;
    let (status, katalog) = anfrage_json(
        &a.app,
        "POST",
        "/api/talk-groups",
        &a.admin,
        Some(&json!({"bezeichnung": "401", "betriebsart": "TMO"})),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let katalog_id = katalog["id"].as_i64().unwrap();
    let (status, _) = patch(&a, a.einsatz, katalog_id, json!({"hinweis": "x"})).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let anderer = einsatz_anlegen(&a.app, &a.admin).await;
    let fremd = lokale_sprechgruppe(&a.app, &a.admin, anderer, "311", "TMO").await;
    let (status, _) = patch(&a, a.einsatz, fremd, json!({"bezeichnung": "999"})).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (_, liste) = anfrage(
        &a.app,
        "GET",
        &format!("/api/incidents/{anderer}/talk-groups"),
        &a.admin,
        None,
    )
    .await;
    assert!(liste
        .as_array()
        .unwrap()
        .iter()
        .any(|s| s["id"] == fremd && s["bezeichnung"] == "311"));
}

async fn entfernen(a: &Aufbau, einsatz: i64, sg: i64) -> (StatusCode, serde_json::Value) {
    anfrage(
        &a.app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/talk-groups/{sg}"),
        &a.admin,
        None,
    )
    .await
}

async fn bezeichnungen(a: &Aufbau, einsatz: i64) -> Vec<String> {
    let (_, liste) = anfrage(
        &a.app,
        "GET",
        &format!("/api/incidents/{einsatz}/talk-groups"),
        &a.admin,
        None,
    )
    .await;
    liste
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["bezeichnung"].as_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn delete_ohne_teilnehmer_raeumt_lage() {
    let a = aufbau().await;
    let sg = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "505", "DMO").await;
    let skizze = format!("/api/incidents/{}/staff/comms-sketch", a.einsatz);
    let (status, json) = anfrage_json(
        &a.app,
        "PUT",
        &format!("{skizze}/layout/sg-{sg}"),
        &a.admin,
        Some(&json!({"x": 0, "y": 0, "version": null})),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    let (_, vorher) = anfrage(&a.app, "GET", &skizze, &a.admin, None).await;
    assert!(vorher["lage"]
        .as_array()
        .unwrap()
        .iter()
        .any(|l| l["element"] == format!("sg-{sg}")));
    let mut rx = a.live.abonniere(a.einsatz);

    let (status, _) = entfernen(&a, a.einsatz, sg).await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    assert!(!bezeichnungen(&a, a.einsatz).await.contains(&"505".into()));
    let (_, nachher) = anfrage(&a.app, "GET", &skizze, &a.admin, None).await;
    assert!(
        !nachher["lage"]
            .as_array()
            .unwrap()
            .iter()
            .any(|l| l["element"] == format!("sg-{sg}")),
        "Lage ist abgeräumt"
    );
    assert_eq!(zaehle(&mut rx, LiveEvent::Sprechgruppe), 1);
}

#[tokio::test]
async fn delete_mit_teilnehmer_ist_409_ohne_zahl() {
    let a = aufbau().await;
    let b = format!("/api/incidents/{}", a.einsatz);
    let sg = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "505", "DMO").await;
    let (_, abschnitt) = anfrage_json(
        &a.app,
        "POST",
        &format!("{b}/sectors"),
        &a.admin,
        Some(&json!({"name": "EA 1"})),
    )
    .await;
    let ab = abschnitt["id"].as_i64().unwrap();
    let eh = einheit_bilden(&a.app, &a.admin, a.einsatz, "1. Zug").await;
    let (status, plan) = anfrage_json(
        &a.app,
        "POST",
        &format!("{b}/staff/comms-plan/positions"),
        &a.admin,
        Some(&json!({"stellenart": "leitstelle", "bezeichnung": "ILS Musterhausen"})),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{plan:?}");
    let ils = plan
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["id"].as_i64().unwrap())
        .max()
        .unwrap();
    let (status, komp) = anfrage_json(
        &a.app,
        "POST",
        &format!("{b}/staff/comms-sketch/components"),
        &a.admin,
        Some(&json!({"art": "repeater"})),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{komp:?}");
    let ko = komp["id"].as_i64().unwrap();

    let ziele = [
        format!("{b}/sectors/{ab}/talk-groups/{sg}"),
        format!("{b}/units/{eh}/talk-groups/{sg}"),
        format!("{b}/command-post/talk-groups/{sg}"),
        format!("{b}/staff/comms-plan/positions/{ils}/talk-groups/{sg}"),
        format!("{b}/staff/comms-sketch/components/{ko}/talk-groups/{sg}"),
    ];
    let mut rx = a.live.abonniere(a.einsatz);
    for pfad in &ziele {
        let body = pfad
            .contains("/positions/")
            .then(|| r#"{"status":"bestehend"}"#);
        let (status, json) = anfrage(&a.app, "PUT", pfad, &a.admin, body).await;
        assert_eq!(status, StatusCode::NO_CONTENT, "{pfad}: {json:?}");

        let (status, json) = entfernen(&a, a.einsatz, sg).await;
        assert_eq!(status, StatusCode::CONFLICT, "{pfad}: {json:?}");
        assert_eq!(
            zaehle(&mut rx, LiveEvent::Sprechgruppe),
            0,
            "abgelehntes DELETE meldet nichts: {pfad}"
        );
        let text = json.to_string();
        assert!(
            text.contains(
                "Die Sprechgruppe ist noch Stellen zugeordnet. Erst die Zuordnungen lösen."
            ),
            "{text}"
        );
        assert!(
            !text.chars().any(|c| c.is_ascii_digit()),
            "keine Zahl: {text}"
        );
        assert!(bezeichnungen(&a, a.einsatz).await.contains(&"505".into()));

        let (status, _) = anfrage(&a.app, "DELETE", pfad, &a.admin, None).await;
        assert_eq!(status, StatusCode::NO_CONTENT, "lösen: {pfad}");
    }
    let (status, _) = entfernen(&a, a.einsatz, sg).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn delete_katalog_fremd_oder_weg_ist_404() {
    let a = aufbau().await;
    let (status, katalog) = anfrage_json(
        &a.app,
        "POST",
        "/api/talk-groups",
        &a.admin,
        Some(&json!({"bezeichnung": "401", "betriebsart": "TMO"})),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    let katalog_id = katalog["id"].as_i64().unwrap();
    let mut rx = a.live.abonniere(a.einsatz);
    let (status, _) = entfernen(&a, a.einsatz, katalog_id).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let anderer = einsatz_anlegen(&a.app, &a.admin).await;
    let fremd = lokale_sprechgruppe(&a.app, &a.admin, anderer, "311", "TMO").await;
    let (status, _) = entfernen(&a, a.einsatz, fremd).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert!(bezeichnungen(&a, anderer).await.contains(&"311".into()));
    assert_eq!(
        zaehle(&mut rx, LiveEvent::Sprechgruppe),
        0,
        "abgelehntes DELETE (404) meldet nichts"
    );

    let eigene = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "505", "DMO").await;
    assert_eq!(
        zaehle(&mut rx, LiveEvent::Sprechgruppe),
        1,
        "das Anlegen meldet"
    );
    let (status, _) = entfernen(&a, a.einsatz, eigene).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = entfernen(&a, a.einsatz, eigene).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "zweites DELETE");
    assert_eq!(
        zaehle(&mut rx, LiveEvent::Sprechgruppe),
        1,
        "nur das wirksame DELETE meldet, das zweite (404) nicht"
    );
}

/// Ein Mitglied mit Rolle `beobachter` liest die Sprechgruppen, ändert und entfernt aber nichts
/// (`EinsatzSchreibzugriff`): 403, die Sprechgruppe bleibt, kein Ereignis.
#[tokio::test]
async fn beobachter_darf_weder_aendern_noch_entfernen() {
    let a = aufbau().await;
    let sg = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "505", "DMO").await;
    let erika = benutzer_anlegen(&a.app, &a.admin, "erika", "keine").await;
    rolle_setzen(&a.app, &a.admin, a.einsatz, erika, "beobachter").await;
    let erika_c = login_cookie(&a.app, "erika", "erikapw1").await;
    let pfad = format!("/api/incidents/{}/talk-groups/{sg}", a.einsatz);
    let mut rx = a.live.abonniere(a.einsatz);

    let (status, _) = anfrage_json(
        &a.app,
        "PATCH",
        &pfad,
        &erika_c,
        Some(&json!({"bezeichnung": "506"})),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "PATCH");
    let (status, _) = anfrage(&a.app, "DELETE", &pfad, &erika_c, None).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "DELETE");

    assert_eq!(bezeichnungen(&a, a.einsatz).await, vec!["505".to_string()]);
    assert_eq!(zaehle(&mut rx, LiveEvent::Sprechgruppe), 0);
}

/// Im abgeschlossenen Einsatz bleibt die Sprechgruppe, wie sie ist: 409 für beide Verben.
#[tokio::test]
async fn abgeschlossener_einsatz_lehnt_aendern_und_entfernen_ab() {
    let a = aufbau().await;
    let sg = lokale_sprechgruppe(&a.app, &a.admin, a.einsatz, "505", "DMO").await;
    let (status, json) = anfrage(
        &a.app,
        "POST",
        &format!("/api/incidents/{}/close", a.einsatz),
        &a.admin,
        None,
    )
    .await;
    assert!(status.is_success(), "abschließen: {status} {json}");
    let pfad = format!("/api/incidents/{}/talk-groups/{sg}", a.einsatz);
    let mut rx = a.live.abonniere(a.einsatz);

    let (status, _) = patch(&a, a.einsatz, sg, json!({"bezeichnung": "506"})).await;
    assert_eq!(status, StatusCode::CONFLICT, "PATCH");
    let (status, _) = anfrage(&a.app, "DELETE", &pfad, &a.admin, None).await;
    assert_eq!(status, StatusCode::CONFLICT, "DELETE");

    assert_eq!(bezeichnungen(&a, a.einsatz).await, vec!["505".to_string()]);
    assert_eq!(zaehle(&mut rx, LiveEvent::Sprechgruppe), 0);
}
