//! Speicherkennung in `GET /api/auth/me` (LLH-2205; je Konto seit LLH-2378, ADR-0179). Ohne `main`
//! ist die prozessweite Kennung ungesetzt; `/me` leitet sie dann aus der Instanzidentität in der
//! DB ab. Das ist derselbe Weg, den eine Wiederherstellung aus der Sicherung nimmt: gleiche DB,
//! gleiche Kennung.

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
    let konto: String = sqlx::query_scalar("SELECT konto_kennung FROM benutzer WHERE id = ?")
        .bind(me["id"].as_i64().unwrap())
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        kennung,
        lifeline_hub::instanz::identitaet::speicher_kennung_konto(&identitaet.kennung, &konto)
    );
    assert_eq!(
        me["speicher_kennung_instanz"],
        lifeline_hub::instanz::identitaet::speicher_kennung(&identitaet.kennung).as_str()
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

/// LLH-2378: Eine Kopie der Datenbank bekommt per `instanz-identitaet-erneuern` eine eigene
/// Identität: neue Speicherkennungen, alle Sitzungen beendet, ein Eintrag in der Admin-Spur.
#[tokio::test]
async fn erneuerte_identitaet_gibt_der_kopie_eigene_speicherkennungen() {
    let (app, pool) = crate::common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, vorher) = anfrage(&app, "GET", "/api/auth/me", &admin, None).await;

    let e = lifeline_hub::instanz::identitaet::erneuern_fuer_kopie(&pool)
        .await
        .unwrap();
    assert_ne!(e.fingerabdruck, e.fingerabdruck_vorher);
    assert!(e.sitzungen_beendet >= 1, "{e:?}");
    assert_eq!(e.kopplungen, 0);

    let (s, _) = anfrage(&app, "GET", "/api/auth/me", &admin, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "alte Sitzung beendet");
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, nachher) = anfrage(&app, "GET", "/api/auth/me", &admin, None).await;
    assert_eq!(nachher["id"], vorher["id"]);
    assert_ne!(nachher["speicher_kennung"], vorher["speicher_kennung"]);
    assert_ne!(
        nachher["speicher_kennung_instanz"],
        vorher["speicher_kennung_instanz"]
    );

    let spur: Vec<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT aktion, ziel, detail FROM admin_audit WHERE aktion = 'instanz_identitaet_erneuert'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(spur.len(), 1, "{spur:?}");
    assert_eq!(spur[0].1, lifeline_hub::instanz::identitaet::DIESE_INSTANZ);
    assert!(
        spur[0]
            .2
            .as_deref()
            .unwrap_or("")
            .contains(&e.fingerabdruck),
        "{spur:?}"
    );
}
