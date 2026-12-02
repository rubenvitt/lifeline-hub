//! Speicherkennung in `GET /api/auth/me` (LLH-2205, ADR-0128). Ohne `main` ist die prozessweite
//! Kennung ungesetzt; `/me` leitet sie dann aus der Instanzidentität in der DB ab. Das ist derselbe
//! Weg, den eine Wiederherstellung aus der Sicherung nimmt: gleiche DB, gleiche Kennung.

use crate::common::{anfrage, login_cookie, test_state};
use axum::http::StatusCode;
use lifeline_hub::live::LiveHub;

#[tokio::test]
async fn me_liefert_die_speicherkennung_stabil_ueber_einen_neustart() {
    let (app, pool) = crate::common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, me) = anfrage(&app, "GET", "/api/auth/me", &admin, None).await;
    assert_eq!(s, StatusCode::OK);
    let kennung = me["speicher_kennung"].as_str().unwrap().to_string();
    assert_eq!(kennung.len(), 32, "{me}");
    assert!(kennung
        .chars()
        .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c)));

    let identitaet = lifeline_hub::instanz::identitaet::load_or_create(&pool)
        .await
        .unwrap();
    assert_eq!(
        kennung,
        lifeline_hub::instanz::identitaet::speicher_kennung(&identitaet.kennung)
    );
    assert_ne!(
        kennung, identitaet.kennung,
        "die Kopplungskennung geht nicht hinaus"
    );

    // Neuer Server auf derselben Datenbank (Neustart, Wiederherstellung): dieselbe Kennung.
    let zweiter = lifeline_hub::app::build_router(test_state(&pool, &LiveHub::new()));
    let admin = login_cookie(&zweiter, "admin", "startpw12").await;
    let (_, me) = anfrage(&zweiter, "GET", "/api/auth/me", &admin, None).await;
    assert_eq!(me["speicher_kennung"], kennung.as_str());
}

#[tokio::test]
async fn jede_datenbank_hat_ihre_eigene_speicherkennung() {
    let a = crate::common::setup().await;
    let b = crate::common::setup().await;
    let ka = login_cookie(&a, "admin", "startpw12").await;
    let kb = login_cookie(&b, "admin", "startpw12").await;
    let (_, ma) = anfrage(&a, "GET", "/api/auth/me", &ka, None).await;
    let (_, mb) = anfrage(&b, "GET", "/api/auth/me", &kb, None).await;
    assert_eq!(ma["id"], mb["id"], "gleiche lokale Benutzer-ID");
    assert_ne!(ma["speicher_kennung"], mb["speicher_kennung"]);
}
