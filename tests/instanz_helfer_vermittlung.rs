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

/// Gekoppelt, gemeldet (mit Fähigkeit) und ein Einsatz des ELW am Hub gespiegelt. Liefert die
/// Instanzkopplung und den Spiegel am Hub.
async fn gespiegelt() -> (Instanz, Instanz, i64, i64) {
    helfer_vermittlung_fuer_tests(true);
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    common::einsatz_anlegen(&elw.app, &elw.admin).await;
    lifeline_hub::instanz::spiegel::takt::durchlauf(&elw.pool, Some(&elw.app), true)
        .await
        .unwrap();
    let kopplung: i64 = sqlx::query_scalar("SELECT id FROM instanz_kopplung")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    let spiegel: i64 = sqlx::query_scalar("SELECT einsatz_id FROM einsatz_spiegel")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    (hub, elw, kopplung, spiegel)
}

/// Eine Meldung im Ausgang des Hubs: `abgemeldet` zu einer Kennung, die das ELW nicht kennt.
async fn ausgangszeile(hub: &Instanz, kopplung: i64, spiegel: i64) {
    sqlx::query(
        "INSERT INTO helfer_vermittlung_ausgang \
         (instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten) \
         VALUES (?, ?, 999, '00000000-0000-4000-8000-0000000000aa', 'abgemeldet', '{}')",
    )
    .bind(kopplung)
    .bind(spiegel)
    .execute(&hub.pool)
    .await
    .unwrap();
}

async fn ausgang(hub: &Instanz) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM helfer_vermittlung_ausgang")
        .fetch_one(&hub.pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn meldung_wird_zugestellt_und_quittiert() {
    let _g = NACHEINANDER.lock().await;
    let (hub, elw, kopplung, spiegel) = gespiegelt().await;
    ausgangszeile(&hub, kopplung, spiegel).await;
    assert_eq!(ausgang(&hub).await, 1);
    lifeline_hub::instanz::spiegel::takt::durchlauf(&elw.pool, Some(&elw.app), true)
        .await
        .unwrap();
    assert_eq!(
        ausgang(&hub).await,
        0,
        "zugestellt, quittiert und in derselben Runde des Abgleichs gelöscht"
    );
}

#[tokio::test]
async fn aelteres_elw_quittiert_nicht() {
    let _g = NACHEINANDER.lock().await;
    let (hub, elw, kopplung, spiegel) = gespiegelt().await;
    ausgangszeile(&hub, kopplung, spiegel).await;
    // Der Hub kennt die Fähigkeit noch und stellt zu; das ELW verarbeitet nichts.
    helfer_vermittlung_fuer_tests(false);
    let lauf =
        lifeline_hub::instanz::spiegel::takt::durchlauf(&elw.pool, Some(&elw.app), true).await;
    helfer_vermittlung_fuer_tests(true);
    lauf.unwrap();
    assert_eq!(ausgang(&hub).await, 1, "die Meldung bleibt im Ausgang");
}

/// Anfrage ohne Cookie, optional mit dem Geräteschlüssel als Bearer.
async fn roh(
    app: &axum::Router,
    methode: &str,
    uri: &str,
    key: Option<&str>,
    body: serde_json::Value,
) -> (StatusCode, serde_json::Value) {
    use tower::ServiceExt;
    let mut req = axum::http::Request::builder()
        .method(methode)
        .uri(uri)
        .header(axum::http::header::CONTENT_TYPE, "application/json");
    if let Some(k) = key {
        req = req.header(axum::http::header::AUTHORIZATION, format!("Bearer {k}"));
    }
    let resp = app
        .clone()
        .oneshot(req.body(axum::body::Body::from(body.to_string())).unwrap())
        .await
        .unwrap();
    let status = resp.status();
    let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null),
    )
}

/// Ein freigeschaltetes Helfergerät am Hub: Org-QR, Antrag, Freischalten. Liefert den Schlüssel.
async fn helfergeraet(hub: &Instanz) -> String {
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/helper-devices/invitations",
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = roh(
        &hub.app,
        "POST",
        "/api/helper-devices/enroll",
        None,
        json!({"code": v["code"], "name": "Max M.", "device_name": "Handy", "shared": false}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let key = v["key"].as_str().unwrap().to_string();
    let id: i64 = sqlx::query_scalar("SELECT id FROM helfer_geraet ORDER BY id DESC LIMIT 1")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/helper-devices/{id}/confirm"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    key
}

/// Am Hub nimmt `join` einen Spiegel nur an, wenn das ELW die Fähigkeit beim letzten Melden
/// genannt hat; ohne ist es 409 `relay_unsupported` wie bisher.
#[tokio::test]
async fn join_am_hub_braucht_die_faehigkeit() {
    let _g = NACHEINANDER.lock().await;
    let (hub, elw, kopplung, spiegel) = gespiegelt().await;
    let key = helfergeraet(&hub).await;
    let join = format!("/api/helper-devices/me/incidents/{spiegel}/join");
    let body = json!({"profile": {"name": "Max M."}});

    // Ein älteres ELW meldet sich ohne die Fähigkeit.
    helfer_vermittlung_fuer_tests(false);
    melden(&elw).await;
    helfer_vermittlung_fuer_tests(true);
    let (s, v) = roh(&hub.app, "POST", &join, Some(&key), body.clone()).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "relay_unsupported", "{v}");
    assert_eq!(ausgang(&hub).await, 0);

    // Mit der Fähigkeit beim nächsten Melden: angenommen und eingereiht.
    melden(&elw).await;
    let (s, v) = roh(&hub.app, "POST", &join, Some(&key), body).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["relayed"], true, "{v}");
    let (an, art): (i64, String) =
        sqlx::query_as("SELECT instanz_kopplung_id, art FROM helfer_vermittlung_ausgang")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert_eq!((an, art.as_str()), (kopplung, "angemeldet"));
}
