//! Vermittlung der Helfergeräte über den Hub (LLH-2392, ADR-0153): zwei echte Instanzen, das ELW
//! meldet sich beim Hub. Der Schalter `helfer_vermittlung_fuer_tests` gilt prozessweit, deshalb
//! ein eigenes Test-Binary und die Tests nacheinander.

mod common;

use axum::http::StatusCode;
use lifeline_hub::auth::unterschrift::pruefen::test_authenticator::SoftwarePasskey;
use lifeline_hub::auth::unterschrift::repo as unterschrift;
use lifeline_hub::helfer::vermittlung::helfer_vermittlung_fuer_tests;
use serde_json::json;

const RP: &str = "hub.example.org";
const ORIGIN: &str = "https://hub.example.org";

static NACHEINANDER: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

struct Instanz {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    adresse: String,
    admin: String,
    _server: tokio::task::JoinHandle<()>,
}

async fn instanz() -> Instanz {
    lifeline_hub::auth::unterschrift::set_rp(RP.into(), ORIGIN.into());
    let (app, pool) = common::setup_mit_pool().await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let adresse = format!("http://{}", listener.local_addr().unwrap());
    let router = app.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    lifeline_hub::instanz::fuehrung::save_schalter(&pool, true)
        .await
        .unwrap();
    Instanz {
        app,
        pool,
        adresse,
        admin,
        _server: server,
    }
}

/// Hub mit Unterschriftsschlüssel stellt den Code aus, der ELW löst ihn ein und meldet sich
/// künftig.
async fn gekoppelt() -> (Instanz, Instanz) {
    let hub = instanz().await;
    let elw = instanz().await;
    // Eine Kopplung verlangt einen Admin-Schlüssel der Org (wie `tests/instanz_fuehrung.rs`).
    let p = SoftwarePasskey::new("a", [1u8; 32]);
    let oeff = p.oeffentlich();
    {
        let mut conn = hub.pool.acquire().await.unwrap();
        unterschrift::create_lokal(
            &mut conn,
            &unterschrift::NeuerSchluessel {
                org_id: 1,
                benutzer_id: 1,
                benutzer_name: "Admin",
                credential_id: &p.credential_id,
                schluessel: &oeff,
                rp_id: RP,
                origin: ORIGIN,
                bezeichnung: "Stick A",
            },
        )
        .await
        .unwrap();
    }
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &hub.admin,
        Some(&json!({"adresse": hub.adresse})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = common::anfrage_json(
        &elw.app,
        "POST",
        "/api/admin/instance/redeem",
        &elw.admin,
        Some(&json!({"adresse": hub.adresse, "code": v["code"]})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    (hub, elw)
}

/// Nur melden (Fähigkeiten, Stammdaten, Akten), ohne Abgleich der Einsätze.
async fn melden(elw: &Instanz) {
    sqlx::query("UPDATE instanz_kopplung SET naechste_meldung_at = NULL")
        .execute(&elw.pool)
        .await
        .unwrap();
    lifeline_hub::instanz::melden::run_durchlauf(&elw.pool)
        .await
        .unwrap();
}

#[tokio::test]
async fn faehigkeit_kommt_am_hub_an() {
    let _g = NACHEINANDER.lock().await;
    helfer_vermittlung_fuer_tests(true);
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    let an: i64 = sqlx::query_scalar("SELECT gegenueber_helfer_vermittlung FROM instanz_kopplung")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    assert_eq!(an, 1, "das ELW nennt die Fähigkeit");

    helfer_vermittlung_fuer_tests(false);
    melden(&elw).await;
    let an: i64 = sqlx::query_scalar("SELECT gegenueber_helfer_vermittlung FROM instanz_kopplung")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    helfer_vermittlung_fuer_tests(true);
    assert_eq!(an, 0, "ein älteres ELW nennt sie nicht");
}
