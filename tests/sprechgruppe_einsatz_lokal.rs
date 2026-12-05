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
