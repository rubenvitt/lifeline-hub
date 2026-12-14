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
    live: lifeline_hub::live::LiveHub,
    adresse: String,
    admin: String,
    _server: tokio::task::JoinHandle<()>,
}

async fn instanz() -> Instanz {
    common::referenzschema_vorwaermen().await;
    lifeline_hub::auth::unterschrift::set_rp(RP.into(), ORIGIN.into());
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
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
        live,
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

// ── Ferne Helfer-Kopplung am ELW (Task 4) ───────────────────────────────────────────────────

/// Ein gespiegelter Einsatz mit zwei Einheiten des ELW, beide am Hub angekommen.
struct Lage {
    hub: Instanz,
    elw: Instanz,
    /// Instanzkopplung am ELW.
    kopplung_elw: i64,
    spiegel: i64,
    /// Der Einsatz am ELW.
    einsatz: i64,
    /// `(Einheit am ELW, ihr Spiegel am Hub)`.
    einheiten: Vec<(i64, i64)>,
}

async fn durchlauf(elw: &Instanz) {
    lifeline_hub::instanz::spiegel::takt::durchlauf(&elw.pool, Some(&elw.app), true)
        .await
        .unwrap();
}

async fn lage() -> Lage {
    let (hub, elw, _, spiegel) = gespiegelt().await;
    let einsatz: i64 =
        sqlx::query_scalar("SELECT id FROM einsatz WHERE spiegel = 0 ORDER BY id DESC LIMIT 1")
            .fetch_one(&elw.pool)
            .await
            .unwrap();
    let mut elw_einheiten = Vec::new();
    for name in ["Trupp 1", "Trupp 2"] {
        let (s, v) = common::anfrage_json(
            &elw.app,
            "POST",
            &format!("/api/incidents/{einsatz}/units"),
            &elw.admin,
            Some(&json!({ "name": name })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        elw_einheiten.push(v["id"].as_i64().unwrap());
    }
    durchlauf(&elw).await;
    let mut einheiten = Vec::new();
    for e in elw_einheiten {
        let lokal: String = sqlx::query_scalar(
            "SELECT lokaler_schluessel FROM spiegel_herkunft \
             WHERE einsatz_id = ? AND art = 'einsatz_einheit' AND fremder_schluessel = ?",
        )
        .bind(spiegel)
        .bind(e.to_string())
        .fetch_one(&hub.pool)
        .await
        .unwrap();
        einheiten.push((e, lokal.parse().unwrap()));
    }
    let kopplung_elw: i64 = sqlx::query_scalar("SELECT id FROM instanz_kopplung")
        .fetch_one(&elw.pool)
        .await
        .unwrap();
    Lage {
        hub,
        elw,
        kopplung_elw,
        spiegel,
        einsatz,
        einheiten,
    }
}

/// „Ich bin dabei“ am Hub mit dem Helfergerät `key` und der Einheit `ziel` (ID am Hub). Liefert
/// das Sitzungscookie der vermittelten Kopplung.
async fn beitreten(l: &Lage, key: &str, ziel: i64) -> String {
    beitreten_mit(l, key, ziel, false).await
}

/// Wie [`beitreten`], mit „Mich orten lassen“ nach `track`.
async fn beitreten_mit(l: &Lage, key: &str, ziel: i64, track: bool) -> String {
    beitreten_body(
        l,
        key,
        json!({
            "profile": {"name": "Max M.", "qualifications": ["Sanitäter"]},
            "target": {"kind": "unit", "id": ziel},
            "track": track,
        }),
    )
    .await
}

/// „Ich bin dabei“ am Hub mit dem Body `body`. Liefert das Sitzungscookie.
async fn beitreten_body(l: &Lage, key: &str, body: serde_json::Value) -> String {
    use tower::ServiceExt;
    let resp = l
        .hub
        .app
        .clone()
        .oneshot(
            axum::http::Request::builder()
                .method("POST")
                .uri(format!(
                    "/api/helper-devices/me/incidents/{}/join",
                    l.spiegel
                ))
                .header(axum::http::header::CONTENT_TYPE, "application/json")
                .header(axum::http::header::AUTHORIZATION, format!("Bearer {key}"))
                .body(axum::body::Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);
    resp.headers()
        .get(axum::http::header::SET_COOKIE)
        .unwrap()
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string()
}

/// Die fernen Kopplungen am ELW: `(id, helfer_zustand, einheit_id, beendet)`.
async fn ferne(elw: &Instanz) -> Vec<(i64, String, Option<i64>, bool)> {
    sqlx::query_as(
        "SELECT id, helfer_zustand, einheit_id, widerrufen_at IS NOT NULL FROM geraet_kopplung \
         WHERE instanz_kopplung_id IS NOT NULL ORDER BY id",
    )
    .fetch_all(&elw.pool)
    .await
    .unwrap()
}

async fn etb_anzahl(elw: &Instanz, einsatz: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
        .bind(einsatz)
        .fetch_one(&elw.pool)
        .await
        .unwrap()
}

/// Eine Meldung `angemeldet`, wie der Hub sie für die erste Einheit der Lage baut.
async fn angemeldet(l: &Lage, id: i64, einsatz_kennung: &str) -> HelferMeldung {
    let (elw_einheit, hub_einheit) = l.einheiten[0];
    let profil = lifeline_hub::helfer::anmeldung::Profil {
        name: "Max M.".into(),
        qualifikationen: None,
        telefon: None,
    };
    let ziel = Verweis {
        tabelle: "einheit".into(),
        schluessel: hub_einheit.to_string(),
        gegen: Some(elw_einheit.to_string()),
    };
    let ab = (chrono::Utc::now() + chrono::Duration::hours(1))
        .format(lifeline_hub::zeit::FORMAT)
        .to_string();
    HelferMeldung {
        id,
        kennung: "00000000-0000-4000-8000-0000000000b1".into(),
        einsatz: einsatz_kennung.into(),
        art: "angemeldet".into(),
        daten: hub::angemeldet_daten(&profil, Some(ziel), false, false, &ab),
        seit: lifeline_hub::zeit::jetzt(),
    }
}

async fn einsatz_kennung(l: &Lage) -> String {
    sqlx::query_scalar("SELECT kennung FROM einsatz WHERE id = ?")
        .bind(l.einsatz)
        .fetch_one(&l.elw.pool)
        .await
        .unwrap()
}

use lifeline_hub::helfer::vermittlung::abbildung::Verweis;
use lifeline_hub::helfer::vermittlung::{fern, hub, HelferMeldung};

#[tokio::test]
async fn anmeldung_am_hub_wartet_am_elw() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    beitreten(&l, &key, l.einheiten[0].1).await;
    durchlauf(&l.elw).await;
    durchlauf(&l.elw).await;

    let hub_name: String = sqlx::query_scalar("SELECT gegenueber_name FROM instanz_kopplung")
        .fetch_one(&l.elw.pool)
        .await
        .unwrap();
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "GET",
        &format!("/api/incidents/{}/helpers", l.einsatz),
        &l.elw.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let helfer = v["helpers"].as_array().unwrap();
    assert_eq!(helfer.len(), 1, "{v}");
    let h = &helfer[0];
    assert_eq!(h["state"], "unbestaetigt", "{h}");
    assert_eq!(h["relayed_by"], hub_name.as_str(), "{h}");
    assert_eq!(h["display_name"], "Max M.", "{h}");
    assert_eq!(h["qualifications"], json!(["Sanitäter"]), "{h}");
    assert_eq!(h["via_device"], true, "{h}");
    assert_eq!(h["target"]["kind"], "unit", "{h}");
    assert_eq!(
        h["target"]["id"], l.einheiten[0].0,
        "Ziel ist die Einheit des ELW: {h}"
    );
    assert_eq!(ausgang(&l.hub).await, 0, "quittiert und gelöscht");
}

#[tokio::test]
async fn doppelte_meldung_legt_nicht_doppelt_an() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let kennung = einsatz_kennung(&l).await;
    let kopplung = lifeline_hub::instanz::repo::load_kopplung(&l.elw.pool, l.kopplung_elw)
        .await
        .unwrap();
    let meldungen = vec![angemeldet(&l, 41, &kennung).await];
    for _ in 0..2 {
        let q = fern::verarbeite_meldungen(&l.elw.pool, None, &kopplung, &meldungen)
            .await
            .unwrap();
        assert_eq!(q, vec![41], "jeder Aufruf quittiert");
    }
    let f = ferne(&l.elw).await;
    assert_eq!(f.len(), 1, "eine ferne Kopplung: {f:?}");
    assert_eq!(f[0].1, "unbestaetigt");
    assert_eq!(f[0].2, Some(l.einheiten[0].0));
    // Erstellt von sich selbst, ohne Sitzung und Code (Entscheidung 1).
    let (selbst, sitzungen, codes): (bool, i64, i64) = sqlx::query_as(
        "SELECT erstellt_von = benutzer_id, \
                (SELECT COUNT(*) FROM session WHERE kopplung_id = gk.id), \
                (SELECT COUNT(*) FROM geraet_kopplungscode WHERE kopplung_id = gk.id) \
         FROM geraet_kopplung gk WHERE gk.id = ?",
    )
    .bind(f[0].0)
    .fetch_one(&l.elw.pool)
    .await
    .unwrap();
    assert!(selbst);
    assert_eq!((sitzungen, codes), (0, 0));
}

#[tokio::test]
async fn ziel_am_hub_aendert_ziel_am_elw() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let cookie = beitreten(&l, &key, l.einheiten[0].1).await;
    durchlauf(&l.elw).await;
    assert_eq!(ferne(&l.elw).await[0].2, Some(l.einheiten[0].0));

    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "PUT",
        "/api/devices/me",
        &cookie,
        Some(&json!({"target": {"kind": "unit", "id": l.einheiten[1].1}})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;
    let f = ferne(&l.elw).await;
    assert_eq!(f.len(), 1);
    assert_eq!(f[0].2, Some(l.einheiten[1].0), "neues Ziel am ELW");
    assert_eq!(ausgang(&l.hub).await, 0);
}

#[tokio::test]
async fn abmelden_unbestaetigt_beendet_ferne_ohne_etb() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let cookie = beitreten(&l, &key, l.einheiten[0].1).await;
    durchlauf(&l.elw).await;
    let f = ferne(&l.elw).await;
    assert_eq!(f.len(), 1);
    assert!(!f[0].3);
    let etb = etb_anzahl(&l.elw, l.einsatz).await;

    let (s, v) = common::anfrage_json(&l.hub.app, "POST", "/api/auth/logout", &cookie, None).await;
    assert!(s.is_success(), "{s} {v}");
    durchlauf(&l.elw).await;
    let f = ferne(&l.elw).await;
    assert!(f[0].3, "die ferne Kopplung ist beendet: {f:?}");
    assert_eq!(
        etb_anzahl(&l.elw, l.einsatz).await,
        etb,
        "unbestätigt: kein ETB-Eintrag"
    );
    assert_eq!(ausgang(&l.hub).await, 0);
}

#[tokio::test]
async fn geschlossene_selbstanmeldung_am_elw_legt_abgelehnt_an() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    beitreten(&l, &key, l.einheiten[0].1).await;
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "PUT",
        &format!("/api/incidents/{}/helpers/enrollment", l.einsatz),
        &l.elw.admin,
        Some(&json!({"open": false})),
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    durchlauf(&l.elw).await;
    let f = ferne(&l.elw).await;
    assert_eq!(f.len(), 1, "{f:?}");
    assert_eq!(f[0].1, "abgelehnt");
    assert!(f[0].3, "abgelehnt ist beendet");
    assert_eq!(ausgang(&l.hub).await, 0);
}

#[tokio::test]
async fn fremder_einsatz_wird_verworfen() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let kopplung = lifeline_hub::instanz::repo::load_kopplung(&l.elw.pool, l.kopplung_elw)
        .await
        .unwrap();
    let fremd = angemeldet(&l, 7, "fremde-instanz/99").await;
    let mut unbekannt = angemeldet(&l, 8, "fremde-instanz/99").await;
    unbekannt.kennung = "00000000-0000-4000-8000-0000000000c2".into();
    unbekannt.art = "abgemeldet".into();
    let mut neue_art = unbekannt.clone();
    neue_art.id = 9;
    neue_art.art = "kommt_spaeter".into();
    let q = fern::verarbeite_meldungen(&l.elw.pool, None, &kopplung, &[fremd, unbekannt, neue_art])
        .await
        .unwrap();
    assert_eq!(q, vec![7, 8, 9], "quittiert und verworfen");
    assert!(ferne(&l.elw).await.is_empty());
}

#[tokio::test]
async fn ferne_sitzung_kommt_nicht_von_aussen() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let kennung = einsatz_kennung(&l).await;
    let kopplung = lifeline_hub::instanz::repo::load_kopplung(&l.elw.pool, l.kopplung_elw)
        .await
        .unwrap();
    fern::verarbeite_meldungen(
        &l.elw.pool,
        None,
        &kopplung,
        &[angemeldet(&l, 1, &kennung).await],
    )
    .await
    .unwrap();
    assert_eq!(ferne(&l.elw).await.len(), 1);
    // Ohne Cookie gibt es keine Helfer-Sitzung, auch nicht für die ferne Kopplung: die
    // Extension setzt nur Code im Prozess.
    for (methode, uri, body) in [
        ("GET", "/api/devices/me", json!(null)),
        (
            "PUT",
            "/api/devices/me",
            json!({"target": {"kind": "unit", "id": l.einheiten[1].0}}),
        ),
        ("POST", "/api/devices/me/leave", json!({})),
    ] {
        let (s, v) = roh(&l.elw.app, methode, uri, None, body).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED, "{methode} {uri}: {v}");
    }
    assert!(!ferne(&l.elw).await[0].3, "nichts beendet");

    // Im Prozess trägt die Extension die ferne Kopplung.
    use tower::ServiceExt;
    let mut req = axum::http::Request::builder()
        .method("GET")
        .uri("/api/devices/me")
        .body(axum::body::Body::empty())
        .unwrap();
    req.extensions_mut().insert(fern::FerneHelferSitzung {
        kopplung_id: ferne(&l.elw).await[0].0,
    });
    let resp = l.elw.app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
}

/// Eine Meldung an die erste ferne Kopplung der Lage (Kennung wie in `angemeldet`).
fn meldung(id: i64, einsatz: &str, art: &str, daten: serde_json::Value) -> HelferMeldung {
    HelferMeldung {
        id,
        kennung: "00000000-0000-4000-8000-0000000000b1".into(),
        einsatz: einsatz.into(),
        art: art.into(),
        daten,
        seit: lifeline_hub::zeit::jetzt(),
    }
}

/// Eine offene Quittung (der Auftrag ist hier unbekannt) hält `raus` und `abgemeldet` nicht auf;
/// danach sind die offene und die Beendigung quittiert, und eine spätere Meldung läuft normal.
async fn beendigung_wartet_nicht(art: &str) {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let kennung = einsatz_kennung(&l).await;
    let kopplung = lifeline_hub::instanz::repo::load_kopplung(&l.elw.pool, l.kopplung_elw)
        .await
        .unwrap();
    let router = Some(&l.elw.app);
    let q = fern::verarbeite_meldungen(
        &l.elw.pool,
        router,
        &kopplung,
        &[angemeldet(&l, 41, &kennung).await],
    )
    .await
    .unwrap();
    assert_eq!(q, vec![41]);
    let quittung = meldung(
        42,
        &kennung,
        "quittung",
        json!({
            "auftrag": { "tabelle": "auftrag", "schluessel": "999999" },
            "empfaenger": { "tabelle": "auftrag_empfaenger", "schluessel": "999999" },
            "schritt": "annehmen",
        }),
    );
    let q = fern::verarbeite_meldungen(&l.elw.pool, router, &kopplung, &[quittung.clone()])
        .await
        .unwrap();
    assert!(q.is_empty(), "die Quittung bleibt offen: {q:?}");

    let ende = meldung(43, &kennung, art, json!({}));
    let spaeter = meldung(44, &kennung, "pausiert", json!({}));
    let mut q = fern::verarbeite_meldungen(
        &l.elw.pool,
        router,
        &kopplung,
        &[quittung, ende.clone(), spaeter],
    )
    .await
    .unwrap();
    q.sort();
    assert_eq!(
        q,
        vec![42, 43, 44],
        "offene Quittung verworfen, Ende und Spätere quittiert"
    );
    let f = ferne(&l.elw).await;
    assert!(f[0].3, "die ferne Kopplung ist beendet: {f:?}");

    // Wiederholung: weder ein zweites Mal ausgeführt noch offen.
    let q = fern::verarbeite_meldungen(&l.elw.pool, router, &kopplung, &[ende])
        .await
        .unwrap();
    assert_eq!(q, vec![43]);
}

#[tokio::test]
async fn abgemeldet_wartet_nicht_hinter_offener_meldung() {
    beendigung_wartet_nicht("abgemeldet").await;
}

#[tokio::test]
async fn raus_wartet_nicht_hinter_offener_meldung() {
    beendigung_wartet_nicht("raus").await;
}

// ── Entscheide des ELW an den Hub (Task 5) ──────────────────────────────────────────────────

use lifeline_hub::helfer::vermittlung::{EntscheidStand, HelferEntscheid};

/// Am Hub angemeldet (Einheit 1 der Lage) und am ELW als ferne Kopplung angelegt. Liefert das
/// Sitzungscookie am Hub und die ferne Kopplung am ELW.
async fn angemeldet_am_elw(l: &Lage) -> (String, i64) {
    let key = helfergeraet(&l.hub).await;
    let cookie = beitreten(l, &key, l.einheiten[0].1).await;
    durchlauf(&l.elw).await;
    (cookie, ferne(&l.elw).await.last().unwrap().0)
}

/// Eine Handlung der Leitung am ELW an der fernen Kopplung `gid`.
async fn leitung_elw(
    l: &Lage,
    gid: i64,
    aktion: &str,
    body: serde_json::Value,
) -> (StatusCode, serde_json::Value) {
    common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/helpers/{gid}/{aktion}", l.einsatz),
        &l.elw.admin,
        Some(&body),
    )
    .await
}

/// Bestätigen am ELW für das Ziel, mit dem sich der Helfer angemeldet hat (Einheit 1).
async fn bestaetigen_elw(l: &Lage, gid: i64, mehr: serde_json::Value) {
    let mut body = json!({
        "is_tracker": false,
        "expected_target": {"kind": "unit", "id": l.einheiten[0].0},
    });
    for (k, v) in mehr.as_object().unwrap() {
        body[k] = v.clone();
    }
    let (s, v) = leitung_elw(l, gid, "confirm", body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// Die vermittelte Kopplung am Hub zur fernen Kopplung `gid` am ELW.
#[derive(Debug, sqlx::FromRow)]
struct AmHub {
    id: i64,
    ferne_kennung: String,
    helfer_zustand: String,
    einheit_id: Option<i64>,
    ortungsgeraet: bool,
    beendet: bool,
}

async fn am_hub(l: &Lage, gid: i64) -> AmHub {
    let kennung: String =
        sqlx::query_scalar("SELECT ferne_kennung FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    sqlx::query_as(
        "SELECT id, ferne_kennung, helfer_zustand, einheit_id, ortungsgeraet <> 0 AS ortungsgeraet, \
                widerrufen_at IS NOT NULL AS beendet \
         FROM geraet_kopplung WHERE vermittelt_an IS NOT NULL AND ferne_kennung = ?",
    )
    .bind(kennung)
    .fetch_one(&l.hub.pool)
    .await
    .unwrap()
}

/// Der zuletzt vom Hub quittierte Stand der fernen Kopplung `gid` am ELW.
async fn quittiert(l: &Lage, gid: i64) -> Option<serde_json::Value> {
    let roh: Option<String> =
        sqlx::query_scalar("SELECT vermittlung_quittiert FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    roh.map(|r| serde_json::from_str(&r).unwrap())
}

#[tokio::test]
async fn bestaetigung_am_elw_macht_hub_aktiv() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, gid) = angemeldet_am_elw(&l).await;
    assert_eq!(
        quittiert(&l, gid).await,
        None,
        "wartend: noch nichts entschieden"
    );
    bestaetigen_elw(&l, gid, json!({})).await;
    durchlauf(&l.elw).await;

    let (s, v) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "aktiv", "{v}");
    assert_eq!(v["target"]["kind"], "unit", "{v}");
    assert_eq!(
        v["target"]["id"], l.einheiten[0].1,
        "Ziel ist die Spiegel-ID am Hub: {v}"
    );
    let ab_elw: String =
        sqlx::query_scalar("SELECT laeuft_ab_at FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    assert_eq!(v["expires_at"], ab_elw.as_str(), "Ablauf wie am ELW: {v}");
    let q = quittiert(&l, gid).await.expect("der Hub hat quittiert");
    assert_eq!(q["zustand"], "aktiv", "{q}");
}

#[tokio::test]
async fn ablehnung_am_elw_kommt_an() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, gid) = angemeldet_am_elw(&l).await;
    let (s, v) = leitung_elw(&l, gid, "reject", json!(null)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;

    let h = am_hub(&l, gid).await;
    assert_eq!(h.helfer_zustand, "abgelehnt", "{h:?}");
    assert!(h.beendet, "{h:?}");
    let (s, _) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED, "die Sitzung ist weg");
    let q = quittiert(&l, gid).await.expect("quittiert");
    assert_eq!(
        (&q["zustand"], &q["grund"]),
        (&json!("abgelehnt"), &json!("rejected"))
    );
}

#[tokio::test]
async fn entfernen_am_elw_beendet_am_hub() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, gid) = angemeldet_am_elw(&l).await;
    bestaetigen_elw(&l, gid, json!({})).await;
    durchlauf(&l.elw).await;
    assert_eq!(am_hub(&l, gid).await.helfer_zustand, "aktiv");

    let (s, v) = leitung_elw(&l, gid, "revoke", json!(null)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;
    let h = am_hub(&l, gid).await;
    assert!(h.beendet, "{h:?}");
    let ereignis: String = sqlx::query_scalar(
        "SELECT ereignis FROM geraet_kopplung_ereignis WHERE kopplung_id = ? ORDER BY id DESC LIMIT 1",
    )
    .bind(h.id)
    .fetch_one(&l.hub.pool)
    .await
    .unwrap();
    assert_eq!(ereignis, "widerrufen");
    let (s, _) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let q = quittiert(&l, gid).await.expect("quittiert");
    assert_eq!(
        (&q["zustand"], &q["grund"]),
        (&json!("beendet"), &json!("revoked"))
    );
}

#[tokio::test]
async fn verlaengern_am_elw_verlaengert_am_hub() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, gid) = angemeldet_am_elw(&l).await;
    bestaetigen_elw(&l, gid, json!({})).await;
    durchlauf(&l.elw).await;
    let ende = (chrono::Utc::now() + chrono::Duration::hours(10))
        .format(lifeline_hub::zeit::FORMAT)
        .to_string();
    let (s, v) = leitung_elw(&l, gid, "extend", json!({"laeuft_ab_at": ende})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;

    let (s, v) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["expires_at"], ende.as_str(), "{v}");
    let q = quittiert(&l, gid).await.expect("quittiert");
    assert_eq!(q["laeuft_ab_at"], ende.as_str(), "{q}");
}

/// Review Focus 3: „Ich bin raus“ am Hub entlässt die Kraft am ELW genau einmal, auch wenn die
/// Antwort des Abgleichs verloren geht und die Meldung noch einmal kommt.
#[tokio::test]
async fn ich_bin_raus_am_hub_entlaesst_am_elw() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, gid) = angemeldet_am_elw(&l).await;
    bestaetigen_elw(
        &l,
        gid,
        json!({"admit": {"strength_position": "mannschaft"}}),
    )
    .await;
    durchlauf(&l.elw).await;
    let person: i64 = sqlx::query_scalar("SELECT person_id FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(&l.elw.pool)
        .await
        .unwrap();

    let (s, v) =
        common::anfrage_json(&l.hub.app, "POST", "/api/devices/me/leave", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let kopplung_hub: i64 = sqlx::query_scalar("SELECT id FROM instanz_kopplung")
        .fetch_one(&l.hub.pool)
        .await
        .unwrap();
    let meldungen = lifeline_hub::helfer::vermittlung::ausgang::list_offene(
        &l.hub.pool,
        kopplung_hub,
        usize::MAX,
    )
    .await
    .unwrap();
    assert_eq!(meldungen.len(), 1);
    assert_eq!(meldungen[0].art, "raus");
    durchlauf(&l.elw).await;

    // Die Antwort ging verloren: die Meldung kommt noch einmal, der Abgleich wiederholt sich.
    let kopplung = lifeline_hub::instanz::repo::load_kopplung(&l.elw.pool, l.kopplung_elw)
        .await
        .unwrap();
    let q = fern::verarbeite_meldungen(&l.elw.pool, Some(&l.elw.app), &kopplung, &meldungen)
        .await
        .unwrap();
    assert_eq!(q, vec![meldungen[0].id], "quittiert, ohne zweite Wirkung");
    durchlauf(&l.elw).await;

    let etb = common::system_etb_inhalte(&l.elw.app, &l.elw.admin, l.einsatz).await;
    let entlassen: Vec<&String> = etb.iter().filter(|t| t.contains("entlassen")).collect();
    assert_eq!(entlassen.len(), 1, "genau ein Entlassungs-ETB: {etb:?}");
    let beendet_als: Option<String> =
        sqlx::query_scalar("SELECT beendet_als FROM einsatz_personal WHERE id = ?")
            .bind(person)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    assert!(beendet_als.is_some(), "die Kraft ist entlassen");
    assert!(am_hub(&l, gid).await.beendet);
    assert_eq!(ausgang(&l.hub).await, 0);
    let q = quittiert(&l, gid).await.expect("quittiert");
    assert_eq!(
        (&q["zustand"], &q["grund"]),
        (&json!("beendet"), &json!("signed_out"))
    );
}

/// Ein Entscheid `bestaetigt` an die vermittelte Kopplung zur fernen Kopplung `gid`, Ziel ist
/// die Einheit `elw_einheit` des ELW.
async fn entscheid_bestaetigt(l: &Lage, gid: i64, schluessel: &str) -> HelferEntscheid {
    let stand = EntscheidStand {
        zustand: "aktiv".into(),
        grund: None,
        ziel: Some(Verweis {
            tabelle: "einheit".into(),
            schluessel: schluessel.into(),
            gegen: None,
        }),
        person: false,
        person_verweis: None,
        ortungsgeraet: false,
        laeuft_ab_at: Some(
            (chrono::Utc::now() + chrono::Duration::hours(5))
                .format(lifeline_hub::zeit::FORMAT)
                .to_string(),
        ),
    };
    HelferEntscheid {
        kennung: am_hub(l, gid).await.ferne_kennung,
        art: "bestaetigt".into(),
        daten: serde_json::to_value(stand).unwrap(),
    }
}

async fn kopplung_am_hub(l: &Lage) -> lifeline_hub::instanz::repo::KopplungZeile {
    let id: i64 = sqlx::query_scalar("SELECT id FROM instanz_kopplung")
        .fetch_one(&l.hub.pool)
        .await
        .unwrap();
    lifeline_hub::instanz::repo::load_kopplung(&l.hub.pool, id)
        .await
        .unwrap()
}

/// Review Focus 3: derselbe Entscheid zweimal (Antwort verloren) ändert einmal und wird beide
/// Male quittiert.
#[tokio::test]
async fn doppelter_entscheid_ist_harmlos() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (_, gid) = angemeldet_am_elw(&l).await;
    let e = entscheid_bestaetigt(&l, gid, &l.einheiten[1].0.to_string()).await;
    let kopplung = kopplung_am_hub(&l).await;
    let mut conn = l.hub.pool.acquire().await.unwrap();
    for _ in 0..2 {
        let q = hub::wende_entscheide_an(&mut conn, &kopplung, std::slice::from_ref(&e))
            .await
            .unwrap();
        assert_eq!(q, vec![e.kennung.clone()], "jeder Aufruf quittiert");
    }
    drop(conn);
    let h = am_hub(&l, gid).await;
    assert_eq!(h.helfer_zustand, "aktiv", "{h:?}");
    assert_eq!(h.einheit_id, Some(l.einheiten[1].1), "{h:?}");
    let bestaetigt: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM geraet_kopplung_ereignis WHERE kopplung_id = ? AND ereignis = 'bestaetigt'",
    )
    .bind(h.id)
    .fetch_one(&l.hub.pool)
    .await
    .unwrap();
    assert_eq!(bestaetigt, 1, "ein Zustand, eine Spur");
}

/// Eine Runde der Entscheide ohne Übernahme der Spiegeldaten: Das ELW sammelt seine Entscheide,
/// der Hub wendet sie an, das ELW merkt sich die Quittungen. So kommt ein Entscheid am Hub an,
/// bevor die Zeilen, auf die er verweist, gespiegelt sind. Liefert die Quittungen.
async fn entscheide_vor_der_uebernahme(l: &Lage) -> Vec<String> {
    let kopplung_elw = lifeline_hub::instanz::repo::load_kopplung(&l.elw.pool, l.kopplung_elw)
        .await
        .unwrap();
    let entscheide = fern::sammle_entscheide(&l.elw.pool, &kopplung_elw)
        .await
        .unwrap();
    assert!(!entscheide.is_empty(), "das ELW hat etwas entschieden");
    let kopplung = kopplung_am_hub(l).await;
    // Der Pool der Testinstanz hat eine Verbindung: sie gilt nur für den Aufruf.
    let mut conn = l.hub.pool.acquire().await.unwrap();
    let q = hub::wende_entscheide_an(&mut conn, &kopplung, &entscheide)
        .await
        .unwrap();
    drop(conn);
    fern::merke_quittiert(&l.elw.pool, &kopplung_elw, &entscheide, &q)
        .await
        .unwrap();
    q
}

/// `(person_id, laeuft_ab_at)` der vermittelten Kopplung `id` am Hub.
async fn person_und_ablauf_am_hub(l: &Lage, id: i64) -> (Option<i64>, String) {
    sqlx::query_as("SELECT person_id, laeuft_ab_at FROM geraet_kopplung WHERE id = ?")
        .bind(id)
        .fetch_one(&l.hub.pool)
        .await
        .unwrap()
}

/// LLH-2409, Punkt 1 (Entscheidung Ruben 04.12.2026, „Zustand übernehmen, Rest nachholen“): Die
/// Leitung bestätigt am ELW mit einer neu aufgenommenen Kraft, deren Spiegelzeile am Hub noch
/// fehlt. Der Hub übernimmt Zustand und Ablauf sofort und quittiert; `person_id` bleibt leer statt
/// falsch. Sobald die Spiegelzeile da ist, trägt der nächste Abgleich die Person nach, ohne dass
/// das ELW den Entscheid noch einmal schickt.
#[tokio::test]
async fn bestaetigung_ohne_gespiegelte_person_gilt_sofort_und_holt_die_person_nach() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, gid) = angemeldet_am_elw(&l).await;
    bestaetigen_elw(
        &l,
        gid,
        json!({"admit": {"strength_position": "mannschaft"}}),
    )
    .await;
    let (person_elw, ab_elw): (i64, String) =
        sqlx::query_as("SELECT person_id, laeuft_ab_at FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    let h = am_hub(&l, gid).await;
    let (_, ab_vorher) = person_und_ablauf_am_hub(&l, h.id).await;
    assert_ne!(ab_vorher, ab_elw, "die Bestätigung verlängert");

    let q = entscheide_vor_der_uebernahme(&l).await;
    assert_eq!(q, vec![h.ferne_kennung.clone()], "quittiert");
    let h = am_hub(&l, gid).await;
    assert_eq!(h.helfer_zustand, "aktiv", "{h:?}");
    assert_eq!(
        h.einheit_id,
        Some(l.einheiten[0].1),
        "das Ziel ist abbildbar"
    );
    assert_eq!(
        person_und_ablauf_am_hub(&l, h.id).await,
        (None, ab_elw.clone()),
        "Ablauf wie am ELW, die Person noch leer"
    );
    let (s, v) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        (&v["state"], &v["expires_at"]),
        (&json!("aktiv"), &json!(ab_elw)),
        "{v}"
    );

    // Die Spiegelzeile der Kraft kommt mit dem nächsten Abgleich; der Entscheid ist quittiert und
    // geht nicht noch einmal.
    let kopplung_elw = lifeline_hub::instanz::repo::load_kopplung(&l.elw.pool, l.kopplung_elw)
        .await
        .unwrap();
    assert!(
        fern::sammle_entscheide(&l.elw.pool, &kopplung_elw)
            .await
            .unwrap()
            .is_empty(),
        "nichts mehr zu senden"
    );
    durchlauf(&l.elw).await;
    let person_hub = am_spiegel(&l, "einsatz_personal", person_elw).await;
    assert_eq!(
        person_und_ablauf_am_hub(&l, h.id).await,
        (Some(person_hub), ab_elw),
        "die Person ist nachgetragen"
    );
    let offen: Option<String> =
        sqlx::query_scalar("SELECT vermittlung_quittiert FROM geraet_kopplung WHERE id = ?")
            .bind(h.id)
            .fetch_one(&l.hub.pool)
            .await
            .unwrap();
    assert_eq!(offen, None, "nichts mehr offen");
}

/// Review Focus 4 mit LLH-2409: Die Leitung bestätigt am ELW auf eine Einheit, die am Hub noch
/// nicht gespiegelt ist. Der Hub wird sofort `aktiv`, das bisherige Ziel (der Wunsch des Geräts)
/// fällt weg statt falsch stehen zu bleiben, und der nächste Abgleich trägt das richtige nach.
#[tokio::test]
async fn ungespiegeltes_ziel_bleibt_leer_und_wird_nachgeholt() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (_, gid) = angemeldet_am_elw(&l).await;
    assert_eq!(am_hub(&l, gid).await.einheit_id, Some(l.einheiten[0].1));
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/units", l.einsatz),
        &l.elw.admin,
        Some(&json!({ "name": "Trupp 3" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let neu_elw = v["id"].as_i64().unwrap();
    bestaetigen_elw(&l, gid, json!({"target": {"kind": "unit", "id": neu_elw}})).await;

    let q = entscheide_vor_der_uebernahme(&l).await;
    assert_eq!(q.len(), 1, "quittiert: {q:?}");
    let h = am_hub(&l, gid).await;
    assert_eq!(
        (h.helfer_zustand.as_str(), h.einheit_id),
        ("aktiv", None),
        "aktiv, Ziel leer statt falsch"
    );

    durchlauf(&l.elw).await;
    let neu_hub = am_spiegel(&l, "einsatz_einheit", neu_elw).await;
    let h = am_hub(&l, gid).await;
    assert_eq!(
        (h.helfer_zustand.as_str(), h.einheit_id),
        ("aktiv", Some(neu_hub)),
        "das Ziel ist nachgetragen"
    );
}

/// LLH-2409, Punkt 6: Ein unbestätigter Stand geht vom ELW nicht hinaus, und ein Hub, dem ein
/// anderes ELW ihn doch schickt, quittiert ihn, ohne den Zielwunsch des Geräts zu ändern. Vor der
/// Bestätigung ändert nur das Gerät sein Ziel; das andere Ziel der Leitung kommt mit `aktiv`.
#[tokio::test]
async fn unbestaetigter_stand_aendert_das_ziel_am_hub_nicht() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (_, gid) = angemeldet_am_elw(&l).await;
    let kopplung_elw = lifeline_hub::instanz::repo::load_kopplung(&l.elw.pool, l.kopplung_elw)
        .await
        .unwrap();
    assert!(
        fern::sammle_entscheide(&l.elw.pool, &kopplung_elw)
            .await
            .unwrap()
            .is_empty(),
        "unbestätigt: kein Entscheid"
    );
    let mut e = entscheid_bestaetigt(&l, gid, &l.einheiten[1].0.to_string()).await;
    e.daten["zustand"] = json!("unbestaetigt");
    e.art = "ziel_gesetzt".into();
    let kopplung = kopplung_am_hub(&l).await;
    let mut conn = l.hub.pool.acquire().await.unwrap();
    let q = hub::wende_entscheide_an(&mut conn, &kopplung, std::slice::from_ref(&e))
        .await
        .unwrap();
    drop(conn);
    assert_eq!(q, vec![e.kennung.clone()]);
    let h = am_hub(&l, gid).await;
    assert_eq!(
        (h.helfer_zustand.as_str(), h.einheit_id),
        ("unbestaetigt", Some(l.einheiten[0].1)),
        "der Wunsch des Geräts bleibt"
    );
}

/// LLH-2409, Punkt 7: Scheitert ein Entscheid an einem Constraint (hier der Teilindex
/// `ux_helfer_ortung_einheit` gegen eine Kopplung, die keine vermittelte ist), ist das technisch:
/// keine Quittung, das ELW schickt ihn wieder. Ist der Konflikt weg, wird er angewendet.
#[tokio::test]
async fn technischer_konflikt_bleibt_offen() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (_, gid) = angemeldet_am_elw(&l).await;
    // Eine zweite Kopplung hält am Hub die Ortung der Einheit, ohne vermittelt zu sein.
    let key2 = helfergeraet(&l.hub).await;
    beitreten(&l, &key2, l.einheiten[0].1).await;
    let andere: i64 = sqlx::query_scalar(
        "SELECT MAX(id) FROM geraet_kopplung WHERE ansicht = 'helfer' AND vermittelt_an IS NOT NULL",
    )
    .fetch_one(&l.hub.pool)
    .await
    .unwrap();
    sqlx::query(
        "UPDATE geraet_kopplung SET vermittelt_an = NULL, ortungsgeraet = 1, \
         helfer_zustand = 'aktiv' WHERE id = ?",
    )
    .bind(andere)
    .execute(&l.hub.pool)
    .await
    .unwrap();
    let mut e = entscheid_bestaetigt(&l, gid, &l.einheiten[0].0.to_string()).await;
    e.daten["ortungsgeraet"] = json!(true);
    let kopplung = kopplung_am_hub(&l).await;
    let mut conn = l.hub.pool.acquire().await.unwrap();
    let q = hub::wende_entscheide_an(&mut conn, &kopplung, std::slice::from_ref(&e))
        .await
        .unwrap();
    drop(conn);
    assert!(
        q.is_empty(),
        "der 409 aus dem Index wird nicht quittiert: {q:?}"
    );
    assert_eq!(am_hub(&l, gid).await.helfer_zustand, "unbestaetigt");

    sqlx::query("UPDATE geraet_kopplung SET ortungsgeraet = 0 WHERE id = ?")
        .bind(andere)
        .execute(&l.hub.pool)
        .await
        .unwrap();
    let mut conn = l.hub.pool.acquire().await.unwrap();
    let q = hub::wende_entscheide_an(&mut conn, &kopplung, std::slice::from_ref(&e))
        .await
        .unwrap();
    drop(conn);
    assert_eq!(q, vec![e.kennung.clone()]);
    let h = am_hub(&l, gid).await;
    assert!(h.ortungsgeraet && h.helfer_zustand == "aktiv", "{h:?}");
}

/// Review Focus 2: Das Ortungsgerät wechselt am ELW zwischen zwei Helfern derselben Einheit; beide
/// Entscheide kommen in einem Paket, der Teilindex `ux_helfer_ortung_einheit` hält am Hub.
#[tokio::test]
async fn ortungsgeraet_wechselt_in_einem_paket() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    for i in [&l.hub, &l.elw] {
        let (s, v) = common::anfrage_json(
            &i.app,
            "PUT",
            "/api/org-settings",
            &i.admin,
            Some(&json!({"ortung_im_einsatz": true})),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
    }
    // B meldet sich zuerst an: sein Entscheid (Ortungsgerät an) steht im Paket vor dem von A.
    let key_b = helfergeraet(&l.hub).await;
    beitreten_mit(&l, &key_b, l.einheiten[0].1, true).await;
    let key_a = helfergeraet(&l.hub).await;
    beitreten_mit(&l, &key_a, l.einheiten[0].1, true).await;
    durchlauf(&l.elw).await;
    let f = ferne(&l.elw).await;
    assert_eq!(f.len(), 2, "{f:?}");
    let (b, a) = (f[0].0, f[1].0);

    bestaetigen_elw(&l, a, json!({"is_tracker": true})).await;
    durchlauf(&l.elw).await;
    assert!(am_hub(&l, a).await.ortungsgeraet, "A trägt die Ortung");

    bestaetigen_elw(&l, b, json!({"is_tracker": true, "replace": true})).await;
    durchlauf(&l.elw).await;
    let (qa, qb) = (
        quittiert(&l, a).await.unwrap(),
        quittiert(&l, b).await.unwrap(),
    );
    assert_eq!(qa["ortungsgeraet"], false, "{qa}");
    assert_eq!(qb["ortungsgeraet"], true, "{qb}");
    let (ha, hb) = (am_hub(&l, a).await, am_hub(&l, b).await);
    assert!(
        !ha.ortungsgeraet && hb.ortungsgeraet,
        "B trägt die Ortung: {ha:?} {hb:?}"
    );
    assert_eq!(hb.helfer_zustand, "aktiv");
}

// ── Positionen und Pause (Task 6) ───────────────────────────────────────────────────────────

use lifeline_hub::helfer::vermittlung::positionen;

/// „Ortung im Einsatz“ an Hub und ELW an, „Auch Personen orten“ nach `personen`.
async fn ortung_an(l: &Lage, personen: bool) {
    for i in [&l.hub, &l.elw] {
        let (s, v) = common::anfrage_json(
            &i.app,
            "PUT",
            "/api/org-settings",
            &i.admin,
            Some(&json!({"ortung_im_einsatz": true, "ortung_personen": personen})),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
    }
}

/// Mit „Mich orten lassen“ (als Person nach `person`) am Hub für Einheit 1 angemeldet, am ELW
/// angelegt und dort mit `mehr` bestätigt; der Stand ist am Hub angekommen. Liefert das
/// Sitzungscookie am Hub und die ferne Kopplung am ELW.
async fn ortend_bestaetigt(l: &Lage, person: bool, mehr: serde_json::Value) -> (String, i64) {
    let key = helfergeraet(&l.hub).await;
    let cookie = beitreten_body(
        l,
        &key,
        json!({
            "profile": {"name": "Max M.", "qualifications": ["Sanitäter"]},
            "target": {"kind": "unit", "id": l.einheiten[0].1},
            "track": true,
            "track_person": person,
        }),
    )
    .await;
    durchlauf(&l.elw).await;
    let gid = ferne(&l.elw).await.last().unwrap().0;
    bestaetigen_elw(l, gid, mehr).await;
    durchlauf(&l.elw).await;
    assert_eq!(am_hub(l, gid).await.helfer_zustand, "aktiv");
    (cookie, gid)
}

/// Die App sendet am Hub eine Position.
async fn position_am_hub(
    l: &Lage,
    cookie: &str,
    lat: f64,
    lon: f64,
) -> (StatusCode, serde_json::Value) {
    common::anfrage_json(
        &l.hub.app,
        "PUT",
        "/api/devices/me/position",
        cookie,
        Some(&json!({
            "lat": lat,
            "lon": lon,
            "accuracy_m": 5.0,
            "recorded_at": chrono::Utc::now().to_rfc3339(),
        })),
    )
    .await
}

/// Position und Quelle einer Zeile (`einsatz_einheit` oder `einsatz_personal`).
async fn position_von(
    pool: &sqlx::SqlitePool,
    tabelle: &str,
    id: i64,
) -> (Option<f64>, Option<f64>, Option<String>, Option<String>) {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT lat, lon, position_quelle, position_aktualisiert_at FROM {tabelle} WHERE id = ?"
    )))
    .bind(id)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Was am Hub an Positionen steht: Zeilen in `position_letzte` und Einträge im Änderungslog.
async fn positionsstand_hub(l: &Lage) -> (i64, i64) {
    let letzte: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM position_letzte")
        .fetch_one(&l.hub.pool)
        .await
        .unwrap();
    let log: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_aenderung")
        .fetch_one(&l.hub.pool)
        .await
        .unwrap();
    (letzte, log)
}

async fn ferne_kennung(l: &Lage, gid: i64) -> String {
    sqlx::query_scalar("SELECT ferne_kennung FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(&l.elw.pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn position_am_hub_landet_am_elw_nicht_im_spiegel() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    ortung_an(&l, false).await;
    let (cookie, gid) = ortend_bestaetigt(&l, false, json!({"is_tracker": true})).await;
    assert!(am_hub(&l, gid).await.ortungsgeraet);
    let (elw_einheit, hub_einheit) = l.einheiten[0];
    let vorher = positionsstand_hub(&l).await;

    let (s, v) = position_am_hub(&l, &cookie, 50.1, 8.6).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["stored"], true, "{v}");
    assert_eq!(
        positionsstand_hub(&l).await,
        vorher,
        "am Hub nur im Speicher, nichts in den Tabellen"
    );
    assert_eq!(
        position_von(&l.hub.pool, "einsatz_einheit", hub_einheit)
            .await
            .0,
        None,
        "der Spiegel bleibt unberührt"
    );

    durchlauf(&l.elw).await;
    let (lat, lon, quelle, _) = position_von(&l.elw.pool, "einsatz_einheit", elw_einheit).await;
    assert_eq!(
        (lat, lon, quelle.as_deref()),
        (Some(50.1), Some(8.6), Some("helfer")),
        "am ELW am Ziel"
    );
    assert_eq!(
        positionsstand_hub(&l).await.0,
        vorher.0,
        "keine neue Zeile in `position_letzte` am Hub"
    );
}

#[tokio::test]
async fn position_wird_nur_einmal_geliefert() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    ortung_an(&l, false).await;
    let (cookie, gid) = ortend_bestaetigt(&l, false, json!({"is_tracker": true})).await;
    let (s, v) = position_am_hub(&l, &cookie, 50.1, 8.6).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;
    let elw_einheit = l.einheiten[0].0;
    let geliefert = position_von(&l.elw.pool, "einsatz_einheit", elw_einheit).await;
    assert_eq!(geliefert.0, Some(50.1));

    let kopplung = kopplung_am_hub(&l).await;
    let gewuenscht = [ferne_kennung(&l, gid).await];
    assert!(
        positionen::beantworte(&l.hub.pool, &kopplung, &gewuenscht)
            .await
            .unwrap()
            .is_empty(),
        "ohne neue Position liefert der Hub nichts mehr"
    );
    durchlauf(&l.elw).await;
    assert_eq!(
        position_von(&l.elw.pool, "einsatz_einheit", elw_einheit).await,
        geliefert,
        "die Position am ELW bleibt, wie sie ist"
    );
}

#[tokio::test]
async fn alte_position_verfaellt() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    ortung_an(&l, false).await;
    let (cookie, gid) = ortend_bestaetigt(&l, false, json!({"is_tracker": true})).await;
    let (s, v) = position_am_hub(&l, &cookie, 50.1, 8.6).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    positionen::altere_fuer_tests(&l.hub.pool, am_hub(&l, gid).await.id, 121);
    durchlauf(&l.elw).await;
    assert_eq!(
        position_von(&l.elw.pool, "einsatz_einheit", l.einheiten[0].0)
            .await
            .0,
        None,
        "älter als 120 s: verfallen"
    );
}

#[tokio::test]
async fn pause_am_hub_pausiert_am_elw() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    ortung_an(&l, true).await;
    let (cookie, gid) = ortend_bestaetigt(
        &l,
        true,
        json!({"admit": {"strength_position": "mannschaft"}}),
    )
    .await;
    let person: i64 = sqlx::query_scalar("SELECT person_id FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(&l.elw.pool)
        .await
        .unwrap();
    let (s, v) = position_am_hub(&l, &cookie, 50.1, 8.6).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;
    assert_eq!(
        position_von(&l.elw.pool, "einsatz_personal", person)
            .await
            .0,
        Some(50.1),
        "die Person ist am ELW geortet"
    );

    // Eine Position vor der Pause bleibt nicht im Puffer.
    let (s, v) = position_am_hub(&l, &cookie, 50.2, 8.7).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "PUT",
        "/api/devices/me/position",
        &cookie,
        Some(&json!({"paused": true})),
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    let kopplung_hub: i64 = sqlx::query_scalar("SELECT id FROM instanz_kopplung")
        .fetch_one(&l.hub.pool)
        .await
        .unwrap();
    let meldungen = lifeline_hub::helfer::vermittlung::ausgang::list_offene(
        &l.hub.pool,
        kopplung_hub,
        usize::MAX,
    )
    .await
    .unwrap();
    assert_eq!(
        meldungen.iter().map(|m| m.art.as_str()).collect::<Vec<_>>(),
        ["pausiert"]
    );
    let pausiert_hub: bool =
        sqlx::query_scalar("SELECT pausiert_at IS NOT NULL FROM geraet_kopplung WHERE id = ?")
            .bind(am_hub(&l, gid).await.id)
            .fetch_one(&l.hub.pool)
            .await
            .unwrap();
    assert!(pausiert_hub);

    durchlauf(&l.elw).await;
    let pausiert_elw: bool =
        sqlx::query_scalar("SELECT pausiert_at IS NOT NULL FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    assert!(pausiert_elw, "die ferne Kopplung ist pausiert");
    assert_eq!(
        position_von(&l.elw.pool, "einsatz_personal", person)
            .await
            .0,
        None,
        "die Personenposition am ELW ist gelöscht"
    );
    assert_eq!(ausgang(&l.hub).await, 0, "quittiert");
}

/// Review Focus 1: Am Hub geht „Auch Personen orten“ aus, während der Spiegel läuft. Der Schalter
/// wirkt (gespeichert, die nächste Personenposition der App wird abgewiesen), der Spiegel bleibt
/// unberührt (die Personenzeile am Hub wie vorher, die Position am ELW bleibt), und der nächste
/// Abgleich läuft (eine neue Einheit des ELW kommt im Spiegel an).
#[tokio::test]
async fn ortung_aus_am_hub_bei_laufendem_spiegel() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    ortung_an(&l, true).await;
    let (cookie, gid) = ortend_bestaetigt(
        &l,
        true,
        json!({"admit": {"strength_position": "mannschaft"}}),
    )
    .await;
    let person_elw: i64 = sqlx::query_scalar("SELECT person_id FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(&l.elw.pool)
        .await
        .unwrap();
    let person_hub = am_spiegel(&l, "einsatz_personal", person_elw).await;
    // Die offene vermittelte Kopplung am Hub hält die Person des Spiegels (Entscheid mit
    // `person_verweis`); die Auswahl der Personen muss den Spiegel also ausschließen.
    let h = am_hub(&l, gid).await;
    let (person_am_hub, _) = person_und_ablauf_am_hub(&l, h.id).await;
    assert_eq!(person_am_hub, Some(person_hub));
    let (s, v) = position_am_hub(&l, &cookie, 50.1, 8.6).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;
    durchlauf(&l.elw).await;
    let position_elw = position_von(&l.elw.pool, "einsatz_personal", person_elw).await;
    assert_eq!(position_elw.0, Some(50.1), "die Person ist am ELW geortet");
    let spiegelzeile_vorher = position_von(&l.hub.pool, "einsatz_personal", person_hub).await;

    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "PUT",
        "/api/org-settings",
        &l.hub.admin,
        Some(&json!({"ortung_personen": false})),
    )
    .await;
    assert!(
        s.is_success(),
        "der Schalter scheitert nicht am Spiegel: {s} {v}"
    );
    let (s, v) =
        common::anfrage_json(&l.hub.app, "GET", "/api/org-settings", &l.hub.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        v["ortung_personen"], false,
        "der Schalter ist gespeichert: {v}"
    );
    let (s, v) = position_am_hub(&l, &cookie, 50.2, 8.7).await;
    assert_eq!(
        s,
        StatusCode::FORBIDDEN,
        "ohne Personenortung nimmt der Hub keine Personenposition mehr an: {v}"
    );
    assert_eq!(
        position_von(&l.hub.pool, "einsatz_personal", person_hub).await,
        spiegelzeile_vorher,
        "die Personenzeile des Spiegels ist unberührt"
    );

    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/units", l.einsatz),
        &l.elw.admin,
        Some(&json!({ "name": "Trupp 3" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let trupp3 = v["id"].as_i64().unwrap();
    lifeline_hub::instanz::spiegel::takt::durchlauf(&l.elw.pool, Some(&l.elw.app), true)
        .await
        .expect("der Abgleich läuft");
    am_spiegel(&l, "einsatz_einheit", trupp3).await;
    assert_eq!(
        position_von(&l.elw.pool, "einsatz_personal", person_elw).await,
        position_elw,
        "die Position am ELW bleibt; sie gehört der führenden Instanz"
    );
    assert_eq!(
        position_von(&l.hub.pool, "einsatz_personal", person_hub).await,
        spiegelzeile_vorher,
        "die Übernahme spiegelt den Stand des ELW"
    );
}

// ── Aufträge und Quittungen über die Vermittlung (Task 7) ───────────────────────────────────

/// Bestätigt am ELW (Einheit 1) und am Hub aktiv. Liefert das Sitzungscookie am Hub, die ferne
/// Kopplung am ELW und die vermittelte Kopplung am Hub.
async fn bestaetigt(l: &Lage) -> (String, i64, i64) {
    let (cookie, gid) = angemeldet_am_elw(l).await;
    bestaetigen_elw(l, gid, json!({})).await;
    durchlauf(&l.elw).await;
    let h = am_hub(l, gid).await;
    assert_eq!(h.helfer_zustand, "aktiv", "{h:?}");
    (cookie, gid, h.id)
}

/// Erteilt am ELW einen Auftrag an Einheit 1 der Lage. Liefert Auftrag und Empfängerzeile am ELW.
async fn auftrag_am_elw(l: &Lage, text: &str) -> (i64, i64) {
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/tasks", l.einsatz),
        &l.elw.admin,
        Some(&json!({
            "auftrag_text": text,
            "empfaenger": [{"empfaenger_typ": "einheit", "einheit_id": l.einheiten[0].0}],
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let auftrag = v["id"].as_i64().unwrap();
    let empfaenger: i64 =
        sqlx::query_scalar("SELECT id FROM auftrag_empfaenger WHERE auftrag_id = ?")
            .bind(auftrag)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    (auftrag, empfaenger)
}

/// Die Spiegelzeile am Hub zur Zeile `fremd` der Tabelle `art` am ELW.
async fn am_spiegel(l: &Lage, art: &str, fremd: i64) -> i64 {
    let lokal: String = sqlx::query_scalar(
        "SELECT lokaler_schluessel FROM spiegel_herkunft \
         WHERE einsatz_id = ? AND art = ? AND fremder_schluessel = ?",
    )
    .bind(l.spiegel)
    .bind(art)
    .bind(fremd.to_string())
    .fetch_one(&l.hub.pool)
    .await
    .unwrap();
    lokal.parse().unwrap()
}

/// Die Ereignisse „Auftrag an Helfer-Apps“ seit dem Abonnieren, die die Kopplung `kopplung` nennen.
fn auftrag_ereignisse(
    rx: &mut tokio::sync::broadcast::Receiver<(Vec<i64>, i64)>,
    kopplung: i64,
) -> Vec<i64> {
    let mut auftraege = Vec::new();
    while let Ok((kopplungen, auftrag)) = rx.try_recv() {
        if kopplungen.contains(&kopplung) {
            auftraege.push(auftrag);
        }
    }
    auftraege
}

/// Die Spalten einer Empfängerzeile, die ein Schritt der App setzt.
async fn zeilenstand(
    pool: &sqlx::SqlitePool,
    empfaenger: i64,
) -> (Option<String>, Option<String>, Option<String>) {
    sqlx::query_as(
        "SELECT quittiert_at, angenommen_at, abgelehnt_at FROM auftrag_empfaenger WHERE id = ?",
    )
    .bind(empfaenger)
    .fetch_one(pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn auftrag_am_elw_erreicht_vermittelte_app() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (_cookie, _gid, hub_kopplung) = bestaetigt(&l).await;
    let mut rx = l.hub.live.abonniere_helfer_auftrag();
    let (auftrag, _) = auftrag_am_elw(&l, "Zelt 3 aufbauen").await;
    durchlauf(&l.elw).await;
    let am_hub = am_spiegel(&l, "auftrag", auftrag).await;
    assert_eq!(
        auftrag_ereignisse(&mut rx, hub_kopplung),
        vec![am_hub],
        "genau ein Ereignis für die vermittelte Kopplung, mit dem Auftrag des Spiegels"
    );
    let gesendet: Option<i64> =
        sqlx::query_scalar("SELECT helfer_gesendet FROM auftrag_empfaenger WHERE auftrag_id = ?")
            .bind(am_hub)
            .fetch_one(&l.hub.pool)
            .await
            .unwrap();
    assert_eq!(gesendet, None, "am Spiegel setzt der Hub den Merker nicht");
}

/// iOS-Push am Hub an ein Relais-Doppel, mit einer Push-Anmeldung der vermittelten Kopplung
/// `kopplung` am Hub.
async fn push_am_hub(l: &Lage, kopplung: i64) -> common::relais::RelaisDoppel {
    let relais = common::relais::relais_doppel().await;
    l.hub.live.ios_push_einrichten(relais.ios_push(&l.hub.pool));
    lifeline_hub::helfer::push::save_registration(
        &l.hub.pool,
        &lifeline_hub::helfer::push::HelferPushAnmeldung {
            kopplung_id: kopplung,
            kennung: "0b7e4e0a-3c1d-4f2a-9a55-1d2f6a7c8e90".into(),
            token: "01".repeat(32),
            umgebung: lifeline_hub::ios_push::relais::Umgebung::Sandbox,
            schluessel: [1; 32],
            kritisch: false,
        },
    )
    .await
    .unwrap();
    relais
}

#[tokio::test]
async fn auftrag_kommt_nicht_doppelt() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, _gid, hub_kopplung) = bestaetigt(&l).await;
    let mut relais = push_am_hub(&l, hub_kopplung).await;
    let mut rx = l.hub.live.abonniere_helfer_auftrag();
    let (auftrag, empfaenger) = auftrag_am_elw(&l, "Zelt 3 aufbauen").await;
    durchlauf(&l.elw).await;
    assert_eq!(auftrag_ereignisse(&mut rx, hub_kopplung).len(), 1);
    relais.naechste().await;
    relais.keine().await;

    durchlauf(&l.elw).await;
    assert!(
        auftrag_ereignisse(&mut rx, hub_kopplung).is_empty(),
        "ohne neue Empfängerzeile kein zweites Mal"
    );

    // Eine geänderte Empfängerzeile (angenommen am ELW, zurück im Spiegel) ist nicht neu: die App
    // erfährt die Änderung live, aber ohne zweiten Push.
    let (a_hub, e_hub) = (
        am_spiegel(&l, "auftrag", auftrag).await,
        am_spiegel(&l, "auftrag_empfaenger", empfaenger).await,
    );
    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "POST",
        &format!("/api/devices/me/tasks/{a_hub}/recipients/{e_hub}/accept"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    durchlauf(&l.elw).await;
    durchlauf(&l.elw).await;
    assert!(
        zeilenstand(&l.hub.pool, e_hub).await.1.is_some(),
        "die Änderung ist im Spiegel"
    );
    assert_eq!(
        auftrag_ereignisse(&mut rx, hub_kopplung),
        vec![a_hub],
        "die geänderte Zeile meldet die App einmal live"
    );
    relais.keine().await;
    let gesendet: Option<i64> =
        sqlx::query_scalar("SELECT helfer_gesendet FROM auftrag_empfaenger WHERE id = ?")
            .bind(e_hub)
            .fetch_one(&l.hub.pool)
            .await
            .unwrap();
    assert_eq!(gesendet, None, "am Spiegel setzt der Hub den Merker nicht");
}

/// Fix-Runde I2: Hebt das ELW einen Auftrag auf, erfährt die vermittelte App am Hub das mit dem
/// nächsten Abgleich live, genau einmal; eine Runde ohne Änderung meldet nichts.
#[tokio::test]
async fn aufhebung_am_elw_erreicht_vermittelte_app_live() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (_cookie, _gid, hub_kopplung) = bestaetigt(&l).await;
    let (auftrag, _) = auftrag_am_elw(&l, "Zelt 3 aufbauen").await;
    durchlauf(&l.elw).await;
    let a_hub = am_spiegel(&l, "auftrag", auftrag).await;
    let mut rx = l.hub.live.abonniere_helfer_auftrag();

    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/tasks/{auftrag}/void", l.einsatz),
        &l.elw.admin,
        Some(&json!({"grund": "Lage hat sich erledigt"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;
    let aufgehoben: bool =
        sqlx::query_scalar("SELECT aufgehoben_at IS NOT NULL FROM auftrag WHERE id = ?")
            .bind(a_hub)
            .fetch_one(&l.hub.pool)
            .await
            .unwrap();
    assert!(aufgehoben, "die Aufhebung ist im Spiegel");
    assert_eq!(
        auftrag_ereignisse(&mut rx, hub_kopplung),
        vec![a_hub],
        "genau ein Änderungsereignis für die vermittelte Kopplung"
    );

    durchlauf(&l.elw).await;
    assert!(
        auftrag_ereignisse(&mut rx, hub_kopplung).is_empty(),
        "ohne Änderung kein Ereignis"
    );
}

#[tokio::test]
async fn quittung_am_hub_ist_202_und_kommt_an() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, _gid, _) = bestaetigt(&l).await;
    let (auftrag, empfaenger) = auftrag_am_elw(&l, "Zelt 3 aufbauen").await;
    durchlauf(&l.elw).await;
    let (a_hub, e_hub) = (
        am_spiegel(&l, "auftrag", auftrag).await,
        am_spiegel(&l, "auftrag_empfaenger", empfaenger).await,
    );

    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "POST",
        &format!("/api/devices/me/tasks/{a_hub}/recipients/{e_hub}/accept"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    assert_eq!(v["id"], a_hub, "der Auftrag aus dem Spiegel: {v}");
    assert_eq!(
        v["recipients"][0]["accepted_at"],
        serde_json::Value::Null,
        "der Spiegel ist noch unverändert: {v}"
    );
    let (art, daten): (String, String) =
        sqlx::query_as("SELECT art, daten FROM helfer_vermittlung_ausgang")
            .fetch_one(&l.hub.pool)
            .await
            .unwrap();
    assert_eq!(art, "quittung");
    let daten: serde_json::Value = serde_json::from_str(&daten).unwrap();
    assert_eq!(daten["schritt"], "annehmen", "{daten}");
    assert_eq!(daten["auftrag"]["gegen"], auftrag.to_string(), "{daten}");
    assert_eq!(
        daten["empfaenger"]["gegen"],
        empfaenger.to_string(),
        "{daten}"
    );

    durchlauf(&l.elw).await;
    let elw = zeilenstand(&l.elw.pool, empfaenger).await;
    assert!(elw.1.is_some(), "am ELW angenommen: {elw:?}");
    assert!(
        elw.0.is_some(),
        "Annehmen schließt die Quittung ein: {elw:?}"
    );

    durchlauf(&l.elw).await;
    assert_eq!(
        zeilenstand(&l.hub.pool, e_hub).await,
        elw,
        "der Spiegel am Hub zeigt denselben Stand"
    );
    assert_eq!(ausgang(&l.hub).await, 0, "quittiert");
    let (s, v) =
        common::anfrage_json(&l.hub.app, "GET", "/api/devices/me/tasks", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(
        v["tasks"][0]["recipients"][0]["accepted_at"].is_string(),
        "{v}"
    );
}

/// Review Focus 4: Ein Verweis, der am ELW (noch) nicht übersetzbar ist, bekommt keine Quittung und
/// ändert nichts, auch nicht an einer bekannten Zeile, die der andere Verweis nennt.
#[tokio::test]
async fn quittung_fuer_ungespiegelten_auftrag_wartet() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (_cookie, gid, _) = bestaetigt(&l).await;
    let (auftrag, empfaenger) = auftrag_am_elw(&l, "Zelt 3 aufbauen").await;
    let kennung = einsatz_kennung(&l).await;
    let kopplung = lifeline_hub::instanz::repo::load_kopplung(&l.elw.pool, l.kopplung_elw)
        .await
        .unwrap();
    let bis_vorher: i64 =
        sqlx::query_scalar("SELECT vermittlung_meldung_bis FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    let etb_vorher = etb_anzahl(&l.elw, l.einsatz).await;
    let zeile_vorher = zeilenstand(&l.elw.pool, empfaenger).await;
    let verweis = |tabelle: &str, schluessel: &str, gegen: Option<i64>| json!({"tabelle": tabelle, "schluessel": schluessel, "gegen": gegen.map(|g| g.to_string())});
    let ferne_kennung: String =
        sqlx::query_scalar("SELECT ferne_kennung FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    let mut meldungen = Vec::new();
    for (id, a, e) in [
        // Unbekannter Auftrag, bekannte Empfängerzeile.
        (
            1_000_001,
            verweis("auftrag", "999999", None),
            verweis("auftrag_empfaenger", "1", Some(empfaenger)),
        ),
        // Bekannter Auftrag, unbekannte Empfängerzeile.
        (
            1_000_002,
            verweis("auftrag", "1", Some(auftrag)),
            verweis("auftrag_empfaenger", "999999", None),
        ),
    ] {
        let mut m = meldung(
            id,
            &kennung,
            "quittung",
            json!({"auftrag": a, "empfaenger": e, "schritt": "annehmen"}),
        );
        m.kennung = ferne_kennung.clone();
        meldungen.push(m);
    }
    let q = fern::verarbeite_meldungen(&l.elw.pool, Some(&l.elw.app), &kopplung, &meldungen)
        .await
        .unwrap();
    assert!(q.is_empty(), "keine Quittung: {q:?}");
    assert_eq!(
        zeilenstand(&l.elw.pool, empfaenger).await,
        zeile_vorher,
        "nichts angenommen"
    );
    let bis_nachher: i64 =
        sqlx::query_scalar("SELECT vermittlung_meldung_bis FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    assert_eq!(bis_nachher, bis_vorher, "nichts als verarbeitet gemerkt");
    assert_eq!(etb_anzahl(&l.elw, l.einsatz).await, etb_vorher, "kein ETB");
}

/// Fix-Runde I1: Die App am Hub nimmt einen Auftrag an, das ELW berichtigt ihn vor dem nächsten
/// Abgleich ohne diesen Empfänger. Die Quittung nennt eine Zeile, die vom ELW stammte und dort
/// gelöscht ist: Sie wird quittiert und verworfen, und die nächste Meldung derselben Kennung (die
/// Annahme eines zweiten Auftrags) läuft in derselben Runde.
#[tokio::test]
async fn quittung_an_geloeschte_zeile_blockiert_nicht() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, _gid, _) = bestaetigt(&l).await;
    let (auftrag_1, empfaenger_1) = auftrag_am_elw(&l, "Zelt 3 aufbauen").await;
    let (auftrag_2, empfaenger_2) = auftrag_am_elw(&l, "Zelt 4 aufbauen").await;
    durchlauf(&l.elw).await;
    for (auftrag, empfaenger) in [(auftrag_1, empfaenger_1), (auftrag_2, empfaenger_2)] {
        let (a_hub, e_hub) = (
            am_spiegel(&l, "auftrag", auftrag).await,
            am_spiegel(&l, "auftrag_empfaenger", empfaenger).await,
        );
        let (s, v) = common::anfrage_json(
            &l.hub.app,
            "POST",
            &format!("/api/devices/me/tasks/{a_hub}/recipients/{e_hub}/accept"),
            &cookie,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    }
    assert_eq!(ausgang(&l.hub).await, 2);

    // Berichtigung am ELW, solange niemand quittiert hat: Einheit 2 statt Einheit 1.
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "PATCH",
        &format!("/api/incidents/{}/tasks/{auftrag_1}", l.einsatz),
        &l.elw.admin,
        Some(&json!({
            "empfaenger": [{"empfaenger_typ": "einheit", "einheit_id": l.einheiten[1].0}],
        })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let geloescht: bool =
        sqlx::query_scalar("SELECT NOT EXISTS (SELECT 1 FROM auftrag_empfaenger WHERE id = ?)")
            .bind(empfaenger_1)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    assert!(geloescht, "die Zeile der Einheit 1 ist am ELW gelöscht");

    durchlauf(&l.elw).await;
    assert!(
        zeilenstand(&l.elw.pool, empfaenger_2).await.1.is_some(),
        "die spätere Annahme läuft in derselben Runde"
    );
    let angenommen_1: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM auftrag_empfaenger WHERE auftrag_id = ? AND angenommen_at IS NOT NULL",
    )
    .bind(auftrag_1)
    .fetch_one(&l.elw.pool)
    .await
    .unwrap();
    assert_eq!(
        angenommen_1, 0,
        "der berichtigte Auftrag bleibt unangenommen"
    );

    durchlauf(&l.elw).await;
    assert_eq!(
        ausgang(&l.hub).await,
        0,
        "beide quittiert, nichts wartet mehr"
    );
}

// ── Führungswechsel und verwaiste Kopplungen (Task 8) ──────────────────────────────────────

/// Ein Takt von `geraet::ablauf` an der Instanz `i`.
async fn ablauf_takt(i: &Instanz) {
    let jetzt = chrono::Utc::now();
    lifeline_hub::geraet::ablauf::AblaufFenster::ab(jetzt)
        .takt(&i.pool, &i.live, jetzt)
        .await
        .unwrap();
}

/// `(beendet, ende_grund)` der Helfer-Kopplung `id` am Pool `pool`.
async fn ende_von(pool: &sqlx::SqlitePool, id: i64) -> (bool, Option<String>) {
    sqlx::query_as("SELECT widerrufen_at IS NOT NULL, ende_grund FROM geraet_kopplung WHERE id = ?")
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Offene Meldungen im Ausgang des Hubs für den Spiegel der Lage.
async fn ausgang_im_einsatz(l: &Lage) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM helfer_vermittlung_ausgang WHERE einsatz_id = ?")
        .bind(l.spiegel)
        .fetch_one(&l.hub.pool)
        .await
        .unwrap()
}

/// Vermittelt angemeldet (unbestätigt), dann übergibt das ELW die Führung an den Hub (wie
/// `tests/instanz_fuehrung.rs`). Vor dem Melden liegt am Hub eine Zieländerung im Ausgang, die
/// das ELW nie mehr abholt. Liefert Geräteschlüssel, Sitzungscookie am Hub und die ferne
/// Kopplung am ELW; der Hub hat die Führung nach dem Melden übernommen, ohne Abgleich danach.
async fn nach_uebergabe(l: &Lage) -> (String, String, i64) {
    let key = helfergeraet(&l.hub).await;
    let cookie = beitreten(l, &key, l.einheiten[0].1).await;
    durchlauf(&l.elw).await;
    let gid = ferne(&l.elw).await.last().unwrap().0;
    // Erst nach zwei Runden kennt der Führer den Stand des Spiegels (Übergabe sonst 409).
    durchlauf(&l.elw).await;
    let hub_kennung: String = sqlx::query_scalar("SELECT gegenueber_kennung FROM instanz_kopplung")
        .fetch_one(&l.elw.pool)
        .await
        .unwrap();
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/command/hand-over", l.einsatz),
        &l.elw.admin,
        Some(&json!({"an": hub_kennung})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "PUT",
        "/api/devices/me",
        &cookie,
        Some(&json!({"target": {"kind": "unit", "id": l.einheiten[1].1}})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(ausgang_im_einsatz(l).await, 1, "Zieländerung wartet");

    melden(&l.elw).await;
    let spiegel: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = ?)")
            .bind(l.spiegel)
            .fetch_one(&l.hub.pool)
            .await
            .unwrap();
    assert!(!spiegel, "der Hub führt jetzt");
    (key, cookie, gid)
}

#[tokio::test]
async fn fuehrungswechsel_beendet_vermittelte_und_ferne() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (key, cookie, gid) = nach_uebergabe(&l).await;

    assert_eq!(
        ende_von(&l.elw.pool, gid).await,
        (true, Some("lead_changed".into())),
        "die ferne Kopplung am ELW endet mit dem Wechsel"
    );
    let h = am_hub(&l, gid).await;
    assert_eq!(
        ende_von(&l.hub.pool, h.id).await,
        (true, Some("lead_changed".into())),
        "die vermittelte Kopplung am Hub endet mit dem Wechsel"
    );
    assert_eq!(ausgang_im_einsatz(&l).await, 0, "der Ausgang ist leer");
    let (s, _) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let (s, v) = roh(
        &l.hub.app,
        "GET",
        "/api/helper-devices/me",
        Some(&key),
        json!(null),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["last_end_reason"], "lead_changed", "{v}");
}

#[tokio::test]
async fn nach_wechsel_ein_tippen() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (key, _, _) = nach_uebergabe(&l).await;

    let (s, v) = roh(
        &l.hub.app,
        "POST",
        &format!("/api/helper-devices/me/incidents/{}/join", l.spiegel),
        Some(&key),
        json!({"profile": {"name": "Max M."}}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["relayed"], false, "der Hub führt: lokal: {v}");
    let vermittelt_an: Option<i64> = sqlx::query_scalar(
        "SELECT vermittelt_an FROM geraet_kopplung WHERE ansicht = 'helfer' ORDER BY id DESC LIMIT 1",
    )
    .fetch_one(&l.hub.pool)
    .await
    .unwrap();
    assert_eq!(vermittelt_an, None);
    assert_eq!(
        ausgang(&l.hub).await,
        0,
        "die alte Kopplung war schon beendet: keine Abmeldung an das ELW"
    );
}

/// Löscht die Instanzkopplung an `i` (die Stellvertreter-Konten der Kopplung zuerst, sie
/// verweisen ohne Kaskade darauf); `vermittelt_an` und `instanz_kopplung_id` fallen auf NULL.
async fn entkoppeln(i: &Instanz) {
    for sql in ["DELETE FROM spiegel_konto", "DELETE FROM instanz_kopplung"] {
        sqlx::query(sql).execute(&i.pool).await.unwrap();
    }
}

#[tokio::test]
async fn entkoppeln_beendet_verwaiste() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, gid) = angemeldet_am_elw(&l).await;
    let h = am_hub(&l, gid).await;

    entkoppeln(&l.hub).await;
    ablauf_takt(&l.hub).await;
    assert!(
        ende_von(&l.hub.pool, h.id).await.0,
        "die vermittelte Kopplung ohne Instanzkopplung ist beendet"
    );
    let (s, _) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);

    entkoppeln(&l.elw).await;
    assert!(!ende_von(&l.elw.pool, gid).await.0);
    ablauf_takt(&l.elw).await;
    assert!(
        ende_von(&l.elw.pool, gid).await.0,
        "die ferne Kopplung ohne Instanzkopplung ist beendet"
    );
}

/// Der Abschluss am ELW beendet die ferne Kopplung dort nur über den Status; am Hub widerruft
/// der Abgleich die vermittelte Kopplung des abgeschlossenen Spiegels (`widerrufe_am_spiegel`)
/// und merkt sich den Grund für die App.
#[tokio::test]
async fn abschluss_am_elw_beendet_am_hub_mit_grund() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let cookie = beitreten(&l, &key, l.einheiten[0].1).await;
    durchlauf(&l.elw).await;
    let gid = ferne(&l.elw).await.last().unwrap().0;
    bestaetigen_elw(&l, gid, json!({})).await;
    durchlauf(&l.elw).await;
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/close", l.einsatz),
        &l.elw.admin,
        Some(&json!({})),
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    durchlauf(&l.elw).await;

    let h = am_hub(&l, gid).await;
    assert_eq!(
        ende_von(&l.hub.pool, h.id).await,
        (true, Some("incident_closed".into()))
    );
    let (s, _) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let (s, v) = roh(
        &l.hub.app,
        "GET",
        "/api/helper-devices/me",
        Some(&key),
        json!(null),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["last_end_reason"], "incident_closed", "{v}");
}

/// `last_end_reason` aus `GET /api/helper-devices/me` für das Helfergerät `key` am Hub.
async fn letzter_grund(l: &Lage, key: &str) -> serde_json::Value {
    let (s, v) = roh(
        &l.hub.app,
        "GET",
        "/api/helper-devices/me",
        Some(key),
        json!(null),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v["last_end_reason"].clone()
}

/// Die Führung geht an eine Instanz, die am Hub nicht gekoppelt ist (`richte_aus`, Zweig
/// „anderes Gegenüber führt“ ohne neue Zuordnung): Die vermittelte Kopplung endet sofort mit
/// `lead_changed` und verliert ihre Meldungen, nicht erst im Takt als verwaiste ohne Grund.
#[tokio::test]
async fn fuehrung_an_ungekoppelte_instanz_beendet_vermittelte() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let cookie = beitreten(&l, &key, l.einheiten[0].1).await;
    durchlauf(&l.elw).await;
    let gid = ferne(&l.elw).await.last().unwrap().0;
    let h = am_hub(&l, gid).await;
    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "PUT",
        "/api/devices/me",
        &cookie,
        Some(&json!({"target": {"kind": "unit", "id": l.einheiten[1].1}})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(ausgang_im_einsatz(&l).await, 1, "Zieländerung wartet");

    // Die Akte des Spiegels kommt mit dem Melden an den Hub; dann führt dort scheinbar eine
    // Instanz, mit der der Hub nicht gekoppelt ist.
    melden(&l.elw).await;
    let n = sqlx::query(
        "UPDATE einsatz_fuehrung SET fuehrer_kennung = 'nicht-gekoppelt', \
         fuehrer_name = 'Fremde Instanz' WHERE einsatz_id = ?",
    )
    .bind(l.spiegel)
    .execute(&l.hub.pool)
    .await
    .unwrap()
    .rows_affected();
    assert_eq!(n, 1, "der Spiegel hat eine Akte");
    let mut tx = l.hub.pool.begin().await.unwrap();
    lifeline_hub::instanz::spiegel::fuehrung::richte_aus(&mut tx, l.spiegel)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let hinweis: Option<String> =
        sqlx::query_scalar("SELECT hinweis FROM einsatz_spiegel WHERE einsatz_id = ?")
            .bind(l.spiegel)
            .fetch_one(&l.hub.pool)
            .await
            .unwrap();
    assert_eq!(
        hinweis.as_deref(),
        Some("Die führende Instanz ist hier nicht gekoppelt.")
    );

    assert_eq!(
        ende_von(&l.hub.pool, h.id).await,
        (true, Some("lead_changed".into())),
        "die vermittelte Kopplung endet mit dem Wechsel, ohne Takt"
    );
    assert_eq!(ausgang_im_einsatz(&l).await, 0, "der Ausgang ist leer");
    let (s, _) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    assert_eq!(letzter_grund(&l, &key).await, "lead_changed");
}

/// Der Spiegel hängt nicht mehr an der Instanzkopplung der vermittelten Kopplung (Fall 2 von
/// `VERWAISTE_SQL`): Der Takt beendet sie ohne Grund, und die App sieht `null`.
#[tokio::test]
async fn spiegel_ohne_zuordnung_beendet_verwaiste_ohne_grund() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let cookie = beitreten(&l, &key, l.einheiten[0].1).await;
    durchlauf(&l.elw).await;
    let gid = ferne(&l.elw).await.last().unwrap().0;
    let h = am_hub(&l, gid).await;

    sqlx::query("UPDATE einsatz_spiegel SET kopplung_org_id = NULL WHERE einsatz_id = ?")
        .bind(l.spiegel)
        .execute(&l.hub.pool)
        .await
        .unwrap();
    assert!(!ende_von(&l.hub.pool, h.id).await.0);
    ablauf_takt(&l.hub).await;
    assert_eq!(
        ende_von(&l.hub.pool, h.id).await,
        (true, None),
        "die verwaiste Kopplung ist ohne Grund beendet"
    );
    let (s, _) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    assert_eq!(letzter_grund(&l, &key).await, json!(null));
}

/// Nach dem Führungswechsel tippt der Helfer am Hub lokal neu ein; diese Kopplung läuft ab (ohne
/// `widerrufen_at`). Der Grund der älteren, vermittelten Kopplung gilt dann nicht mehr.
#[tokio::test]
async fn letzter_grund_nur_von_der_juengsten_kopplung() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (key, _, _) = nach_uebergabe(&l).await;
    assert_eq!(letzter_grund(&l, &key).await, "lead_changed");

    let (s, v) = roh(
        &l.hub.app,
        "POST",
        &format!("/api/helper-devices/me/incidents/{}/join", l.spiegel),
        Some(&key),
        json!({"profile": {"name": "Max M."}}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let n = sqlx::query(
        "UPDATE geraet_kopplung SET laeuft_ab_at = datetime('now', '-1 minute') \
         WHERE id = (SELECT MAX(id) FROM geraet_kopplung WHERE ansicht = 'helfer') \
           AND vermittelt_an IS NULL AND widerrufen_at IS NULL",
    )
    .execute(&l.hub.pool)
    .await
    .unwrap()
    .rows_affected();
    assert_eq!(n, 1, "die lokale Kopplung läuft ab");
    assert_eq!(
        letzter_grund(&l, &key).await,
        json!(null),
        "die abgelaufene lokale Kopplung trägt keinen Grund"
    );
}

// ── Fixwelle (Gesamt-Review LLH-2392) ───────────────────────────────────────────────────────

/// Widerruft die Kopplung `kopplung` an der Instanz `i` über die Route des Admins (Org des Admins
/// aus der Kopplung nehmen).
async fn widerrufen_als_admin(i: &Instanz, kopplung: i64) {
    let (s, v) = common::anfrage_json(
        &i.app,
        "POST",
        &format!("/api/admin/instance/pairings/{kopplung}/revoke"),
        &i.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// Fixwelle I1, Hub: Der Hub-Admin nimmt die Org aus der Kopplung (echter Widerrufsweg). Eine
/// zweite Org hält die Kopplung aktiv, der Leitungsschalter ist aus (keine Rücknahme der
/// Führung). Der Hub stellt dem ELW weder Meldungen noch Positionen mehr zu, und der Takt beendet
/// die vermittelten Kopplungen.
#[tokio::test]
async fn org_widerruf_am_hub_beendet_vermittelte() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    ortung_an(&l, false).await;
    let (cookie, gid) = ortend_bestaetigt(&l, false, json!({"is_tracker": true})).await;
    let h = am_hub(&l, gid).await;
    let kopplung = kopplung_am_hub(&l).await;
    // Eine zweite, unbestätigte Anmeldung: ihre Meldung `angemeldet` liegt im Ausgang.
    let key2 = helfergeraet(&l.hub).await;
    let cookie2 = beitreten(&l, &key2, l.einheiten[1].1).await;
    assert_eq!(ausgang(&l.hub).await, 1);
    let (s, v) = position_am_hub(&l, &cookie, 50.1, 8.6).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    sqlx::query("INSERT INTO organisation (id, name) VALUES (2, 'Zweite Org')")
        .execute(&l.hub.pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO instanz_kopplung_org \
         (kopplung_id, org_id, fremde_org_kennung, fremde_org_name, bestaetigt_at) \
         VALUES (?, 2, 'elw/zweite', 'Zweite', datetime('now'))",
    )
    .bind(kopplung.id)
    .execute(&l.hub.pool)
    .await
    .unwrap();
    lifeline_hub::instanz::fuehrung::save_schalter(&l.hub.pool, false)
        .await
        .unwrap();
    widerrufen_als_admin(&l.hub, kopplung.id).await;
    let zustand: String = sqlx::query_scalar("SELECT zustand FROM instanz_kopplung WHERE id = ?")
        .bind(kopplung.id)
        .fetch_one(&l.hub.pool)
        .await
        .unwrap();
    assert_eq!(zustand, "aktiv", "die zweite Org trägt die Kopplung weiter");

    assert!(
        lifeline_hub::helfer::vermittlung::ausgang::list_offene(
            &l.hub.pool,
            kopplung.id,
            usize::MAX
        )
        .await
        .unwrap()
        .is_empty(),
        "keine Meldung mehr an das ELW einer widerrufenen Org"
    );
    let gewuenscht = [ferne_kennung(&l, gid).await];
    assert!(
        positionen::beantworte(&l.hub.pool, &kopplung, &gewuenscht)
            .await
            .unwrap()
            .is_empty(),
        "keine Position mehr an das ELW einer widerrufenen Org"
    );

    ablauf_takt(&l.hub).await;
    assert!(
        ende_von(&l.hub.pool, h.id).await.0,
        "die vermittelte Kopplung ist beendet"
    );
    for c in [&cookie, &cookie2] {
        let (s, _) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", c, None).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED);
    }
    assert_eq!(ausgang(&l.hub).await, 0, "der Ausgang ist leer");
}

/// Fixwelle I1, ELW: Der ELW-Admin widerruft die Kopplung (echter Widerrufsweg, der Hub erfährt
/// es mit der Meldung). Der Takt am ELW beendet die ferne Kopplung, der am Hub die vermittelte.
#[tokio::test]
async fn widerruf_am_elw_beendet_ferne() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (_cookie, gid, hub_id) = bestaetigt(&l).await;

    widerrufen_als_admin(&l.elw, l.kopplung_elw).await;
    assert!(!ende_von(&l.elw.pool, gid).await.0);
    ablauf_takt(&l.elw).await;
    assert!(
        ende_von(&l.elw.pool, gid).await.0,
        "die ferne Kopplung einer widerrufenen Kopplung ist beendet"
    );
    ablauf_takt(&l.hub).await;
    assert!(
        ende_von(&l.hub.pool, hub_id).await.0,
        "die vermittelte Kopplung ist beendet"
    );
}

/// Fixwelle I2: Die Leitung am ELW ordnet der vermittelten Kraft eine Person zu und schickt einen
/// Auftrag an die Person. Der Hub kennt die Person (Spiegelzeile), die App bekommt den Auftrag,
/// und ihre Quittung kommt am ELW an.
#[tokio::test]
async fn auftrag_an_person_erreicht_vermittelte_app() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, gid) = angemeldet_am_elw(&l).await;
    bestaetigen_elw(
        &l,
        gid,
        json!({"admit": {"strength_position": "mannschaft"}}),
    )
    .await;
    durchlauf(&l.elw).await;
    let h = am_hub(&l, gid).await;
    assert_eq!(h.helfer_zustand, "aktiv", "{h:?}");
    let person: i64 = sqlx::query_scalar("SELECT person_id FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(&l.elw.pool)
        .await
        .unwrap();
    let person_hub: Option<i64> =
        sqlx::query_scalar("SELECT person_id FROM geraet_kopplung WHERE id = ?")
            .bind(h.id)
            .fetch_one(&l.hub.pool)
            .await
            .unwrap();
    assert_eq!(
        person_hub,
        Some(am_spiegel(&l, "einsatz_personal", person).await),
        "die Person der Kopplung am Hub ist die Spiegelzeile"
    );

    let mut rx = l.hub.live.abonniere_helfer_auftrag();
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/tasks", l.einsatz),
        &l.elw.admin,
        Some(&json!({
            "auftrag_text": "Zur Sanitätsstation",
            "empfaenger": [{"empfaenger_typ": "person", "person_id": person}],
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let auftrag = v["id"].as_i64().unwrap();
    let empfaenger: i64 =
        sqlx::query_scalar("SELECT id FROM auftrag_empfaenger WHERE auftrag_id = ?")
            .bind(auftrag)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    durchlauf(&l.elw).await;
    let (a_hub, e_hub) = (
        am_spiegel(&l, "auftrag", auftrag).await,
        am_spiegel(&l, "auftrag_empfaenger", empfaenger).await,
    );
    assert_eq!(
        auftrag_ereignisse(&mut rx, h.id),
        vec![a_hub],
        "der Auftrag an die Person erreicht die vermittelte App"
    );
    let (s, v) =
        common::anfrage_json(&l.hub.app, "GET", "/api/devices/me/tasks", &cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["tasks"][0]["id"], a_hub, "{v}");

    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "POST",
        &format!("/api/devices/me/tasks/{a_hub}/recipients/{e_hub}/accept"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    durchlauf(&l.elw).await;
    assert!(
        zeilenstand(&l.elw.pool, empfaenger).await.1.is_some(),
        "die Quittung ist am ELW angekommen"
    );
}

/// Fixwelle T6: Am Hub zählt für die Personenortung die Person, die die Leitung am ELW zugeordnet
/// hat, nicht nur der Wunsch „Mich als Person orten“. Ohne Person und ohne Ortungsgerät: 403
/// `no_role`, wie an einer lokalen Kopplung.
#[tokio::test]
async fn personenortung_am_hub_braucht_die_person() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    ortung_an(&l, true).await;
    let (cookie, _gid) = ortend_bestaetigt(&l, true, json!({})).await;
    let (s, v) = position_am_hub(&l, &cookie, 50.1, 8.6).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["reason"], "no_role", "{v}");
}

/// Fixwelle T6: Eine Position, die sich mit der Pause überschneidet und doch noch im Puffer
/// landet, geht nach dem Fortsetzen nicht mehr an das ELW.
#[tokio::test]
async fn fortsetzen_vergisst_alte_position() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    ortung_an(&l, false).await;
    let (cookie, gid) = ortend_bestaetigt(&l, false, json!({"is_tracker": true})).await;
    let pause = |an: bool| {
        let body = json!({ "paused": an });
        let (app, cookie) = (l.hub.app.clone(), cookie.clone());
        async move {
            common::anfrage_json(
                &app,
                "PUT",
                "/api/devices/me/position",
                &cookie,
                Some(&body),
            )
            .await
        }
    };
    let (s, v) = pause(true).await;
    assert!(s.is_success(), "{s} {v}");
    durchlauf(&l.elw).await;
    // Die Sendung lief vor der Pause durch die Prüfung und merkt sich erst danach.
    positionen::merke(
        &l.hub.pool,
        am_hub(&l, gid).await.id,
        lifeline_hub::helfer::vermittlung::HelferPosition {
            kennung: ferne_kennung(&l, gid).await,
            lat: 50.1,
            lon: 8.6,
            genauigkeit: None,
            zeitpunkt: lifeline_hub::zeit::jetzt(),
        },
    );
    let (s, v) = pause(false).await;
    assert!(s.is_success(), "{s} {v}");
    durchlauf(&l.elw).await;
    durchlauf(&l.elw).await;
    assert_eq!(
        position_von(&l.elw.pool, "einsatz_einheit", l.einheiten[0].0)
            .await
            .0,
        None,
        "die Position von vor der Pause erreicht das ELW nicht"
    );
}

/// Fixwelle M1: „Ich bin raus“ am Hub vergisst die gemerkte Position der Kopplung.
#[tokio::test]
async fn raus_vergisst_die_position() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    ortung_an(&l, false).await;
    let (cookie, gid) = ortend_bestaetigt(&l, false, json!({"is_tracker": true})).await;
    let (s, v) = position_am_hub(&l, &cookie, 50.1, 8.6).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let id = am_hub(&l, gid).await.id;
    assert!(positionen::is_gemerkt_fuer_tests(&l.hub.pool, id));
    let (s, v) =
        common::anfrage_json(&l.hub.app, "POST", "/api/devices/me/leave", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    assert!(
        !positionen::is_gemerkt_fuer_tests(&l.hub.pool, id),
        "nach dem Ende liegt keine Position mehr im Speicher"
    );
}

/// Fixwelle T7: Ein Schritt an einem aufgehobenen Auftrag ist am Hub 422 wie an einer lokalen
/// Kopplung und geht nicht in den Ausgang.
#[tokio::test]
async fn quittung_an_aufgehobenen_auftrag_ist_422() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, _gid, _) = bestaetigt(&l).await;
    let (auftrag, empfaenger) = auftrag_am_elw(&l, "Zelt 3 aufbauen").await;
    durchlauf(&l.elw).await;
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/tasks/{auftrag}/void", l.einsatz),
        &l.elw.admin,
        Some(&json!({"grund": "Lage hat sich erledigt"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;
    let (a_hub, e_hub) = (
        am_spiegel(&l, "auftrag", auftrag).await,
        am_spiegel(&l, "auftrag_empfaenger", empfaenger).await,
    );
    for ende in ["acknowledge", "accept"] {
        let (s, v) = common::anfrage_json(
            &l.hub.app,
            "POST",
            &format!("/api/devices/me/tasks/{a_hub}/recipients/{e_hub}/{ende}"),
            &cookie,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{ende}: {v}");
    }
    assert_eq!(ausgang(&l.hub).await, 0, "nichts eingereiht");
}

/// Fixwelle I3: „Ich bin raus“, während das ELW länger als `AUSGANG_ALTER_MAX` fehlt. Der Takt
/// löscht die Meldung nicht; kommt das ELW zurück, entlässt es die Kraft.
#[tokio::test]
async fn raus_ueberdauert_den_verfall_des_ausgangs() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, gid) = angemeldet_am_elw(&l).await;
    bestaetigen_elw(
        &l,
        gid,
        json!({"admit": {"strength_position": "mannschaft"}}),
    )
    .await;
    durchlauf(&l.elw).await;
    let person: i64 = sqlx::query_scalar("SELECT person_id FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(&l.elw.pool)
        .await
        .unwrap();
    let (s, v) =
        common::anfrage_json(&l.hub.app, "POST", "/api/devices/me/leave", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    // Das ELW war 25 Stunden fort.
    sqlx::query("UPDATE helfer_vermittlung_ausgang SET erstellt_at = datetime('now', '-25 hours')")
        .execute(&l.hub.pool)
        .await
        .unwrap();
    ablauf_takt(&l.hub).await;
    assert_eq!(ausgang(&l.hub).await, 1, "„Ich bin raus“ verfällt nicht");

    durchlauf(&l.elw).await;
    assert!(
        ende_von(&l.elw.pool, gid).await.0,
        "die ferne Kopplung ist beendet"
    );
    let beendet_als: Option<String> =
        sqlx::query_scalar("SELECT beendet_als FROM einsatz_personal WHERE id = ?")
            .bind(person)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    assert!(beendet_als.is_some(), "die Kraft ist entlassen");
    assert_eq!(ausgang(&l.hub).await, 0, "quittiert");
}

/// Fixwelle I3: Ist die Kopplung am Hub beendet, ohne dass eine Meldung dazu im Ausgang steht,
/// und meldet das ELW sie als laufend, reiht der Hub die Abmeldung neu ein; das ELW beendet sie.
#[tokio::test]
async fn beendete_kopplung_am_hub_reiht_abmeldung_neu_ein() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, gid, hub_id) = bestaetigt(&l).await;
    let (s, v) =
        common::anfrage_json(&l.hub.app, "POST", "/api/devices/me/leave", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    // Die Meldung ging verloren.
    sqlx::query("DELETE FROM helfer_vermittlung_ausgang")
        .execute(&l.hub.pool)
        .await
        .unwrap();
    assert!(ende_von(&l.hub.pool, hub_id).await.0);
    // Die Leitung am ELW verlängert: ein neuer Stand `aktiv` geht an den Hub.
    let ende = (chrono::Utc::now() + chrono::Duration::hours(10))
        .format(lifeline_hub::zeit::FORMAT)
        .to_string();
    let (s, v) = leitung_elw(&l, gid, "extend", json!({"laeuft_ab_at": ende})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;
    durchlauf(&l.elw).await;
    assert!(
        ende_von(&l.elw.pool, gid).await.0,
        "das ELW beendet die ferne Kopplung"
    );
    assert_eq!(ausgang(&l.hub).await, 0, "quittiert");
}

// ── Restpunkte aus dem Review (LLH-2409) ────────────────────────────────────────────────────

/// Die Kopplungsspur am Hub schreibt das Ende `ereignis` für die vermittelte Kopplung `id`, wie es
/// ein Widerruf ohne handelnde Person täte (verwaist, Org-Widerruf), und leert ihren Ausgang.
async fn am_hub_widerrufen(l: &Lage, id: i64) {
    let mut conn = l.hub.pool.acquire().await.unwrap();
    assert!(lifeline_hub::geraet::repo::beenden(
        &mut conn,
        id,
        None,
        lifeline_hub::geraet::repo::KopplungEreignis::Widerrufen,
    )
    .await
    .unwrap());
    sqlx::query("DELETE FROM helfer_vermittlung_ausgang WHERE kopplung_id = ?")
        .bind(id)
        .execute(&mut *conn)
        .await
        .unwrap();
}

/// `art` der Meldungen im Ausgang des Hubs zur vermittelten Kopplung `id`, älteste zuerst.
async fn ausgang_von(l: &Lage, id: i64) -> Vec<String> {
    sqlx::query_scalar(
        "SELECT art FROM helfer_vermittlung_ausgang WHERE kopplung_id = ? ORDER BY id",
    )
    .bind(id)
    .fetch_all(&l.hub.pool)
    .await
    .unwrap()
}

/// LLH-2409, Punkt 3: Die Selbstheilung (`abgemeldet` neu einreihen) greift nur, wenn das Gerät
/// die Kopplung am Hub selbst beendet hat und keine Abmeldung mehr im Ausgang steht; eine andere
/// offene Meldung hält sie nicht auf. Hat der Hub sie widerrufen, schweigt er, damit das ELW
/// nicht „abgemeldet“ statt des echten Grunds ins ETB schreibt.
#[tokio::test]
async fn selbstheilung_nur_nach_abmeldung_durch_das_geraet() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let kopplung = kopplung_am_hub(&l).await;

    // Am Hub widerrufen, am ELW noch aktiv: kein `abgemeldet`.
    let (_, gid, hub_id) = bestaetigt(&l).await;
    am_hub_widerrufen(&l, hub_id).await;
    let mut e = entscheid_bestaetigt(&l, gid, &l.einheiten[0].0.to_string()).await;
    let mut conn = l.hub.pool.acquire().await.unwrap();
    let q = hub::wende_entscheide_an(&mut conn, &kopplung, std::slice::from_ref(&e))
        .await
        .unwrap();
    drop(conn);
    assert_eq!(q, vec![e.kennung.clone()], "quittiert");
    assert!(
        ausgang_von(&l, hub_id).await.is_empty(),
        "nichts eingereiht"
    );

    // Vom Gerät beendet, die Abmeldung verloren, eine Zieländerung noch offen: `abgemeldet`.
    let (cookie, gid, hub_id) = bestaetigt(&l).await;
    sqlx::query(
        "INSERT INTO helfer_vermittlung_ausgang \
         (instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten) \
         SELECT vermittelt_an, einsatz_id, id, ferne_kennung, 'pausiert', '{}' \
         FROM geraet_kopplung WHERE id = ?",
    )
    .bind(hub_id)
    .execute(&l.hub.pool)
    .await
    .unwrap();
    let (s, v) =
        common::anfrage_json(&l.hub.app, "POST", "/api/devices/me/leave", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    sqlx::query("DELETE FROM helfer_vermittlung_ausgang WHERE kopplung_id = ? AND art = 'raus'")
        .bind(hub_id)
        .execute(&l.hub.pool)
        .await
        .unwrap();
    e = entscheid_bestaetigt(&l, gid, &l.einheiten[0].0.to_string()).await;
    let mut conn = l.hub.pool.acquire().await.unwrap();
    hub::wende_entscheide_an(&mut conn, &kopplung, std::slice::from_ref(&e))
        .await
        .unwrap();
    // Steht die Abmeldung schon im Ausgang, kommt keine zweite.
    hub::wende_entscheide_an(&mut conn, &kopplung, std::slice::from_ref(&e))
        .await
        .unwrap();
    drop(conn);
    assert_eq!(ausgang_von(&l, hub_id).await, ["pausiert", "abgemeldet"]);
}

/// LLH-2409, Punkt 5: Das ELW liest für seine Entscheide keine abgelaufene offene Kopplung und
/// keine an einem geschlossenen Einsatz.
#[tokio::test]
async fn entscheide_lassen_abgelaufene_und_geschlossene_aus() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (_, gid) = angemeldet_am_elw(&l).await;
    bestaetigen_elw(&l, gid, json!({})).await;
    let kopplung_elw = lifeline_hub::instanz::repo::load_kopplung(&l.elw.pool, l.kopplung_elw)
        .await
        .unwrap();
    let anzahl = || async {
        fern::sammle_entscheide(&l.elw.pool, &kopplung_elw)
            .await
            .unwrap()
            .len()
    };
    assert_eq!(anzahl().await, 1, "die Bestätigung geht hinaus");
    let ablauf: String =
        sqlx::query_scalar("SELECT laeuft_ab_at FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    sqlx::query(
        "UPDATE geraet_kopplung SET laeuft_ab_at = datetime('now', '-1 minute') WHERE id = ?",
    )
    .bind(gid)
    .execute(&l.elw.pool)
    .await
    .unwrap();
    assert_eq!(anzahl().await, 0, "abgelaufen");
    sqlx::query("UPDATE geraet_kopplung SET laeuft_ab_at = ? WHERE id = ?")
        .bind(&ablauf)
        .bind(gid)
        .execute(&l.elw.pool)
        .await
        .unwrap();
    assert_eq!(anzahl().await, 1);

    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/close", l.einsatz),
        &l.elw.admin,
        Some(&json!({})),
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    assert_eq!(anzahl().await, 0, "der Einsatz ist geschlossen");
}

/// LLH-2409, Punkt 8: Nennt das ELW die Fähigkeit beim Melden nicht, merkt der Hub das und stellt
/// keine Meldung zu, auch wenn beide Seiten sie verarbeiten könnten; mit der Fähigkeit wieder.
#[tokio::test]
async fn hub_ohne_faehigkeit_des_elw_liefert_nicht_aus() {
    let _g = NACHEINANDER.lock().await;
    let (hub, elw, kopplung, spiegel) = gespiegelt().await;
    ausgangszeile(&hub, kopplung, spiegel).await;
    helfer_vermittlung_fuer_tests(false);
    melden(&elw).await;
    helfer_vermittlung_fuer_tests(true);
    let an: bool =
        sqlx::query_scalar("SELECT gegenueber_helfer_vermittlung <> 0 FROM instanz_kopplung")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert!(!an, "der Hub kennt die Fähigkeit des ELW nicht mehr");
    lifeline_hub::instanz::spiegel::takt::durchlauf(&elw.pool, Some(&elw.app), true)
        .await
        .unwrap();
    assert_eq!(
        ausgang(&hub).await,
        1,
        "nicht zugestellt (das ELW hätte quittiert)"
    );

    melden(&elw).await;
    lifeline_hub::instanz::spiegel::takt::durchlauf(&elw.pool, Some(&elw.app), true)
        .await
        .unwrap();
    assert_eq!(
        ausgang(&hub).await,
        0,
        "mit der Fähigkeit zugestellt und quittiert"
    );
}

/// LLH-2409, Punkt 10: Tritt dasselbe Helfergerät am Hub erneut bei, endet seine alte vermittelte
/// Kopplung; das ELW beendet die ferne und legt die neue an.
#[tokio::test]
async fn neues_beitreten_beendet_die_alte_vermittelte_kopplung() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let alt = beitreten(&l, &key, l.einheiten[0].1).await;
    durchlauf(&l.elw).await;
    let alt_elw = ferne(&l.elw).await.last().unwrap().0;
    let alt_hub = am_hub(&l, alt_elw).await.id;

    let neu = beitreten(&l, &key, l.einheiten[1].1).await;
    assert!(
        ende_von(&l.hub.pool, alt_hub).await.0,
        "die alte ist am Hub beendet"
    );
    assert_eq!(ausgang_von(&l, alt_hub).await, ["abgemeldet"]);
    let (s, _) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &alt, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);

    durchlauf(&l.elw).await;
    let f = ferne(&l.elw).await;
    assert_eq!(f.len(), 2, "{f:?}");
    assert_eq!(f[0].0, alt_elw);
    assert!(f[0].3, "die alte ferne Kopplung ist beendet: {f:?}");
    assert!(!f[1].3, "die neue läuft: {f:?}");
    assert_eq!(f[1].2, Some(l.einheiten[1].0), "mit dem neuen Ziel");
    assert_eq!(ausgang(&l.hub).await, 0, "beides quittiert");
    let (s, v) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &neu, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// LLH-2409, Punkt 11: Abmelden (Logout) geht auch, wenn der Ausgang des Einsatzes voll ist, und
/// die Abmeldung wird über der Grenze eingereiht.
#[tokio::test]
async fn abmelden_ueber_der_grenze_wird_eingereiht() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let cookie = beitreten(&l, &key, l.einheiten[0].1).await;
    let kopplung = kopplung_am_hub(&l).await;
    let max = lifeline_hub::helfer::vermittlung::AUSGANG_JE_EINSATZ_MAX as i64;
    sqlx::query(
        "INSERT INTO helfer_vermittlung_ausgang \
         (instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten) \
         WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) \
         SELECT ?, ?, 0, '00000000-0000-4000-8000-000000000000', 'pausiert', '{}' FROM n",
    )
    .bind(max - ausgang_im_einsatz(&l).await)
    .bind(kopplung.id)
    .bind(l.spiegel)
    .execute(&l.hub.pool)
    .await
    .unwrap();
    assert_eq!(ausgang_im_einsatz(&l).await, max, "voll");
    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "PUT",
        "/api/devices/me",
        &cookie,
        Some(&json!({"target": {"kind": "unit", "id": l.einheiten[1].1}})),
    )
    .await;
    assert_eq!(s, StatusCode::SERVICE_UNAVAILABLE, "{v}");

    let (s, v) = common::anfrage_json(&l.hub.app, "POST", "/api/auth/logout", &cookie, None).await;
    assert!(s.is_success(), "{s} {v}");
    assert_eq!(
        ausgang_im_einsatz(&l).await,
        max + 1,
        "über der Grenze eingereiht"
    );
    let letzte: String =
        sqlx::query_scalar("SELECT art FROM helfer_vermittlung_ausgang ORDER BY id DESC LIMIT 1")
            .fetch_one(&l.hub.pool)
            .await
            .unwrap();
    assert_eq!(letzte, "abgemeldet");
    let (s, _) = common::anfrage_json(&l.hub.app, "GET", "/api/devices/me", &cookie, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

/// LLH-2409, Punkt 12: Ein Einsatz, den das ELW führt, der aber nicht mehr `aktiv` ist, nimmt
/// keine Anmeldung an: quittiert und verworfen, keine ferne Kopplung (Entscheidung 10).
#[tokio::test]
async fn gefuehrter_aber_nicht_aktiver_einsatz_wird_verworfen() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let kennung = einsatz_kennung(&l).await;
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/close", l.einsatz),
        &l.elw.admin,
        Some(&json!({})),
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    let (gefuehrt, status): (bool, String) =
        sqlx::query_as("SELECT spiegel = 0, status FROM einsatz WHERE id = ?")
            .bind(l.einsatz)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    assert!(gefuehrt && status != "aktiv", "{status}");
    let kopplung = lifeline_hub::instanz::repo::load_kopplung(&l.elw.pool, l.kopplung_elw)
        .await
        .unwrap();
    let q = fern::verarbeite_meldungen(
        &l.elw.pool,
        Some(&l.elw.app),
        &kopplung,
        &[angemeldet(&l, 51, &kennung).await],
    )
    .await
    .unwrap();
    assert_eq!(q, vec![51], "quittiert und verworfen");
    assert!(ferne(&l.elw).await.is_empty());
}

/// LLH-2409, Punkt 13: Die Schritte der App am Hub kommen über HTTP an den Hub und als Meldung über
/// die Routen der Helfer-App am ELW an: Annehmen und Erledigt mit Rückmeldung, Ablehnen mit
/// Grund, Pause und Fortsetzen, zuletzt „Ich bin raus“.
#[tokio::test]
async fn router_pfade_fuer_quittung_pause_und_raus() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    ortung_an(&l, false).await;
    let (cookie, gid) = ortend_bestaetigt(&l, false, json!({"is_tracker": true})).await;
    let (a1, e1) = auftrag_am_elw(&l, "Zelt 3 aufbauen").await;
    let (a2, e2) = auftrag_am_elw(&l, "Wasser holen").await;
    durchlauf(&l.elw).await;
    let lr = &l;
    let schritt = |auftrag: i64, empfaenger: i64, ende: &'static str, body: serde_json::Value| {
        let (app, cookie) = (lr.hub.app.clone(), cookie.clone());
        async move {
            let a = am_spiegel(lr, "auftrag", auftrag).await;
            let e = am_spiegel(lr, "auftrag_empfaenger", empfaenger).await;
            let (s, v) = common::anfrage_json(
                &app,
                "POST",
                &format!("/api/devices/me/tasks/{a}/recipients/{e}/{ende}"),
                &cookie,
                Some(&body),
            )
            .await;
            assert_eq!(s, StatusCode::ACCEPTED, "{ende}: {v}");
        }
    };
    schritt(a1, e1, "accept", json!({})).await;
    schritt(a1, e1, "complete", json!({"report": "Zelt steht"})).await;
    schritt(a2, e2, "decline", json!({"reason": "Keine Hände frei"})).await;
    durchlauf(&l.elw).await;
    let zeile = |id: i64| {
        let pool = l.elw.pool.clone();
        async move {
            let z: (bool, bool, Option<String>, bool, Option<String>) = sqlx::query_as(
                "SELECT angenommen_at IS NOT NULL, erledigt_at IS NOT NULL, rueckmeldung, \
                        abgelehnt_at IS NOT NULL, ablehnungsgrund \
                 FROM auftrag_empfaenger WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
            z
        }
    };
    assert_eq!(
        zeile(e1).await,
        (true, true, Some("Zelt steht".into()), false, None),
        "angenommen und erledigt, mit Rückmeldung"
    );
    assert_eq!(
        zeile(e2).await,
        (false, false, None, true, Some("Keine Hände frei".into())),
        "abgelehnt, mit Grund"
    );

    let pausiert_elw = || async {
        sqlx::query_scalar::<_, bool>(
            "SELECT pausiert_at IS NOT NULL FROM geraet_kopplung WHERE id = ?",
        )
        .bind(gid)
        .fetch_one(&l.elw.pool)
        .await
        .unwrap()
    };
    for (an, erwartet) in [(true, true), (false, false)] {
        let (s, v) = common::anfrage_json(
            &l.hub.app,
            "PUT",
            "/api/devices/me/position",
            &cookie,
            Some(&json!({ "paused": an })),
        )
        .await;
        assert!(s.is_success(), "{s} {v}");
        durchlauf(&l.elw).await;
        assert_eq!(
            pausiert_elw().await,
            erwartet,
            "pausiert am ELW: {erwartet}"
        );
    }

    let (s, v) =
        common::anfrage_json(&l.hub.app, "POST", "/api/devices/me/leave", &cookie, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    durchlauf(&l.elw).await;
    assert!(ende_von(&l.elw.pool, gid).await.0, "am ELW beendet");
    assert_eq!(ausgang(&l.hub).await, 0, "alles quittiert");
}

/// LLH-2409, Punkt 9: Was die Vermittlung über einen Helfer an das ELW gibt, steht genau in diesen
/// Feldern und in keinem weiteren: die Meldung mit Kennung, Einsatzkennung, Art, Zeitpunkt und
/// `daten`; `daten` mit Name, Qualifikationen, Telefon, Ziel als Verweis, den beiden
/// Ortungswünschen und dem Ablauf. Kein Gerät, keine IP, keine Konto- oder Sitzungsangabe.
#[tokio::test]
async fn paket_traegt_genau_die_angemeldeten_felder() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    beitreten_body(
        &l,
        &key,
        json!({
            "profile": {"name": "Max M.", "qualifications": ["Sanitäter"], "phone": "+49 151 123-45"},
            "target": {"kind": "unit", "id": l.einheiten[0].1},
        }),
    )
    .await;
    let kopplung = kopplung_am_hub(&l).await;
    let meldungen = lifeline_hub::helfer::vermittlung::ausgang::list_offene(
        &l.hub.pool,
        kopplung.id,
        usize::MAX,
    )
    .await
    .unwrap();
    assert_eq!(meldungen.len(), 1);
    let m = serde_json::to_value(&meldungen[0]).unwrap();
    let schluessel = |v: &serde_json::Value| {
        let mut k: Vec<String> = v.as_object().unwrap().keys().cloned().collect();
        k.sort();
        k
    };
    assert_eq!(
        schluessel(&m),
        ["art", "daten", "einsatz", "id", "kennung", "seit"],
        "{m}"
    );
    assert_eq!(
        schluessel(&m["daten"]),
        [
            "laeuft_ab_at",
            "name",
            "ortung_gewuenscht",
            "person_gewuenscht",
            "qualifikationen",
            "telefon",
            "ziel"
        ],
        "{m}"
    );
    assert_eq!(
        schluessel(&m["daten"]["ziel"]),
        ["gegen", "schluessel", "tabelle"],
        "{m}"
    );
    assert_eq!(
        (&m["daten"]["name"], &m["daten"]["telefon"]),
        (&json!("Max M."), &json!("+49 151 123-45"))
    );
    assert_eq!(m["daten"]["qualifikationen"], json!(["Sanitäter"]));
    // Am Hub steht das Profil nur an der Kopplung und in dieser Meldung, nicht am Gerät.
    let geraet: String = sqlx::query_scalar(
        "SELECT json_object('name', name) FROM helfer_geraet ORDER BY id DESC LIMIT 1",
    )
    .fetch_one(&l.hub.pool)
    .await
    .unwrap_or_default();
    assert!(!geraet.contains("+49"), "{geraet}");
}

/// LLH-2156: „Frei“ am Hub geht als Meldung `frei` an das ELW, das Ziel und Person dort frei
/// meldet; der Hub antwortet 202.
#[tokio::test]
async fn frei_am_hub_meldet_am_elw_frei() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let (cookie, gid, _) = bestaetigt(&l).await;
    let einheit: i64 = sqlx::query_scalar("SELECT einheit_id FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(&l.elw.pool)
        .await
        .unwrap();
    let fms = |anker: i64| {
        let pool = l.elw.pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "SELECT id FROM fahrzeug_status WHERE fms_anker = ? ORDER BY id LIMIT 1",
            )
            .bind(anker)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    sqlx::query("UPDATE einsatz_einheit SET status_id = ? WHERE id = ?")
        .bind(fms(3).await)
        .bind(einheit)
        .execute(&l.elw.pool)
        .await
        .unwrap();

    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "POST",
        "/api/devices/me/available",
        &cookie,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    let art: String = sqlx::query_scalar("SELECT art FROM helfer_vermittlung_ausgang")
        .fetch_one(&l.hub.pool)
        .await
        .unwrap();
    assert_eq!(art, "frei");

    durchlauf(&l.elw).await;
    let status: Option<i64> =
        sqlx::query_scalar("SELECT status_id FROM einsatz_einheit WHERE id = ?")
            .bind(einheit)
            .fetch_one(&l.elw.pool)
            .await
            .unwrap();
    assert_eq!(status, Some(fms(1).await), "am ELW frei");
    durchlauf(&l.elw).await;
    assert_eq!(ausgang(&l.hub).await, 0, "quittiert");
}
