//! Webhook-Adresse einer Anbindung (LLH-2669): Verwaltung unter
//! `/api/admin/adapter/{id}/webhook` und der Auslöser `/api/v1/intake/{schluessel}/trigger`, der den
//! nächsten Abruf vorzieht, durch den ganzen Router.
//!
//! Der Zähler für Maschinen und die Drossel gelten prozessweit; jeder Test, der sie berührt,
//! nimmt eine eigene Quelladresse bzw. eine eigene Anbindung.

use std::net::SocketAddr;
use std::sync::atomic::Ordering;
use std::sync::Arc;

use axum::body::{to_bytes, Body};
use axum::extract::ConnectInfo;
use axum::http::{header, HeaderMap, Request, StatusCode};
use chrono::{Duration, Utc};
use lifeline_hub::adapter::lauf::durchgang;
use lifeline_hub::app::{build_router_mit, RouterOptionen};
use lifeline_hub::live::LiveHub;
use serde_json::{json, Value};
use tower::ServiceExt;

use crate::adapter_testart;
use crate::common;
use common::{anfrage_json, benutzer_anlegen, login_cookie};

const LISTE: &str = "/api/admin/adapter";

/// Auslöser auch ohne TLS, weil `oneshot` keine Verbindung hat. Die TLS-Pflicht prüft ein
/// eigener Test mit den Vorgabe-Optionen.
const OHNE_TLS: RouterOptionen = RouterOptionen {
    demo_daten: false,
    zulassungs_budget: None,
    heic_decoder_verzeichnis: None,
    tls: false,
    einwurf_allow_http: true,
    dokument_eingang_allow_http: false,
    upload_durchsatz: None,
    hsts: false,
    csp_mode: lifeline_hub::schutzkoepfe::CspMode::Enforce,
};

struct Umgebung {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    live: LiveHub,
    rahmen: lifeline_hub::adapter::Rahmen,
    art: Arc<adapter_testart::TestArt>,
    admin: String,
}

async fn umgebung_mit(opt: RouterOptionen) -> Umgebung {
    let (rahmen, art, _) = adapter_testart::rahmen();
    art.ausloeser.store(true, Ordering::SeqCst);
    let pool = lifeline_hub::db::test_pool().await;
    common::start_admin(&pool).await;
    common::pool_merken(&pool);
    let live = LiveHub::new();
    let mut state = common::test_state(&pool, &live);
    state.adapter = rahmen.clone();
    let app = build_router_mit(state, opt);
    let admin = login_cookie(&app, "admin", "startpw12").await;
    Umgebung {
        app,
        pool,
        live,
        rahmen,
        art,
        admin,
    }
}

async fn umgebung() -> Umgebung {
    umgebung_mit(OHNE_TLS).await
}

impl Umgebung {
    /// Eine Anbindung mit Token, also aktiv.
    async fn adapter(&self) -> String {
        let (s, v) = anfrage_json(
            &self.app,
            "POST",
            LISTE,
            &self.admin,
            Some(&json!({ "art": "test", "name": "Divera", "intervall_s": 60 })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        let id = v["id"].as_str().unwrap().to_string();
        let (s, v) = anfrage_json(
            &self.app,
            "PUT",
            &format!("{LISTE}/{id}/secrets/token"),
            &self.admin,
            Some(&json!({ "wert": "token-0815" })),
        )
        .await;
        assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
        id
    }

    /// Erzeugt die Webhook-Adresse und liefert den Schlüssel.
    async fn webhook(&self, id: &str) -> String {
        let (s, v) = anfrage_json(
            &self.app,
            "POST",
            &format!("{LISTE}/{id}/webhook"),
            &self.admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v["schluessel"].as_str().unwrap().to_string()
    }

    async fn ansicht(&self, id: &str) -> Value {
        let (s, v) = anfrage_json(
            &self.app,
            "GET",
            &format!("{LISTE}/{id}"),
            &self.admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
        v
    }

    async fn naechster(&self, id: &str) -> chrono::DateTime<Utc> {
        let t: String = sqlx::query_scalar("SELECT naechster_abruf_at FROM adapter WHERE id = ?")
            .bind(id)
            .fetch_one(&self.pool)
            .await
            .unwrap();
        lifeline_hub::zeit::parse_utc(&t).unwrap()
    }

    async fn lauf(&self, jetzt: chrono::DateTime<Utc>) {
        durchgang(&self.pool, &self.rahmen, &self.live, jetzt)
            .await
            .unwrap();
    }
}

struct Antwort {
    status: StatusCode,
    headers: HeaderMap,
    body: Vec<u8>,
}

impl Antwort {
    fn code(&self) -> String {
        serde_json::from_slice::<Value>(&self.body).unwrap_or(Value::Null)["code"]
            .as_str()
            .unwrap_or_default()
            .to_string()
    }
}

async fn rufe(app: &axum::Router, methode: &str, pfad: &str, quelle: Option<&str>) -> Antwort {
    let mut req = Request::builder().method(methode).uri(pfad);
    let body = if methode == "POST" {
        req = req.header(header::CONTENT_TYPE, "application/json");
        Body::from(r#"{"alarm":{"title":"Probe"}}"#)
    } else {
        Body::empty()
    };
    let mut req = req.body(body).unwrap();
    if let Some(quelle) = quelle {
        let adresse: SocketAddr = quelle.parse().unwrap();
        req.extensions_mut().insert(ConnectInfo(adresse));
    }
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let headers = resp.headers().clone();
    let body = to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap()
        .to_vec();
    Antwort {
        status,
        headers,
        body,
    }
}

fn abruf(schluessel: &str) -> String {
    format!("/api/v1/intake/{schluessel}/trigger")
}

async fn spur(pool: &sqlx::SqlitePool) -> Vec<(String, String, Option<String>)> {
    sqlx::query_as(
        "SELECT aktion, ziel, detail FROM admin_audit WHERE aktion LIKE 'adapter_webhook_%' \
         ORDER BY id",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

// ── Verwaltung ──────────────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn adresse_wird_einmal_gezeigt_gewechselt_und_entfernt_mit_spur() {
    let u = umgebung().await;
    let id = u.adapter().await;
    assert!(u.ansicht(&id).await.get("webhook").is_none());

    let (s, v) = anfrage_json(
        &u.app,
        "POST",
        &format!("{LISTE}/{id}/webhook"),
        &u.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let alt = v["schluessel"].as_str().unwrap().to_string();
    assert!(alt.starts_with("llh_ew_"), "{alt}");
    assert_eq!(
        v["adapter"]["webhook"]["angelegt_von_name"],
        "Administrator"
    );
    assert!(v["adapter"]["webhook"]["zuletzt_at"].is_null());

    // Danach nie wieder lesbar.
    let ansicht = u.ansicht(&id).await;
    assert!(ansicht["webhook"]["angelegt_at"].is_string(), "{ansicht}");
    assert!(!ansicht.to_string().contains(&alt));
    let (_, liste) = anfrage_json(&u.app, "GET", LISTE, &u.admin, None).await;
    assert!(!liste.to_string().contains(&alt));

    // Neue Adresse: die alte gilt sofort nicht mehr.
    let neu = u.webhook(&id).await;
    assert_ne!(neu, alt);
    assert_eq!(
        rufe(&u.app, "GET", &abruf(&alt), None).await.status,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        rufe(&u.app, "GET", &abruf(&neu), None).await.status,
        StatusCode::NO_CONTENT
    );
    assert!(u.ansicht(&id).await["webhook"]["zuletzt_at"].is_string());

    let pfad = format!("{LISTE}/{id}/webhook");
    let (s, v) = anfrage_json(&u.app, "DELETE", &pfad, &u.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v.get("webhook").is_none(), "{v}");
    assert_eq!(
        rufe(&u.app, "GET", &abruf(&neu), None).await.status,
        StatusCode::UNAUTHORIZED
    );
    let (s, _) = anfrage_json(&u.app, "DELETE", &pfad, &u.admin, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);

    let spur = spur(&u.pool).await;
    let aktionen: Vec<&str> = spur.iter().map(|(a, _, _)| a.as_str()).collect();
    assert_eq!(
        aktionen,
        vec![
            "adapter_webhook_erzeugt",
            "adapter_webhook_erzeugt",
            "adapter_webhook_entfernt"
        ]
    );
    assert!(spur.iter().all(|(_, ziel, _)| ziel == "Divera"));
    for (_, _, detail) in &spur {
        let detail = detail.clone().unwrap_or_default();
        assert!(!detail.contains("llh_ew_"), "kein Schlüssel in der Spur");
    }
}

#[tokio::test]
async fn nur_eine_art_mit_ausloeser_und_nur_der_admin_bekommt_eine_adresse() {
    let u = umgebung().await;
    let id = u.adapter().await;
    benutzer_anlegen(&u.app, &u.admin, "fuehrung", "fuehrungskraft").await;
    let fuehrung = login_cookie(&u.app, "fuehrung", "fuehrungpw1").await;
    let pfad = format!("{LISTE}/{id}/webhook");
    let (s, _) = anfrage_json(&u.app, "POST", &pfad, &fuehrung, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    u.art.ausloeser.store(false, Ordering::SeqCst);
    let (s, v) = anfrage_json(&u.app, "POST", &pfad, &u.admin, None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert!(spur(&u.pool).await.is_empty());
}

#[tokio::test]
async fn geloeschte_anbindung_nimmt_ihre_adresse_mit() {
    let u = umgebung().await;
    let id = u.adapter().await;
    let schluessel = u.webhook(&id).await;
    let (s, v) = anfrage_json(&u.app, "DELETE", &format!("{LISTE}/{id}"), &u.admin, None).await;
    assert!(s.is_success(), "{s} {v}");
    let quelle = "198.51.100.231:5000";
    for _ in 0..12 {
        let antwort = rufe(&u.app, "GET", &abruf(&schluessel), Some(quelle)).await;
        assert_eq!(antwort.status, StatusCode::UNAUTHORIZED);
    }
    let ip = quelle.parse::<SocketAddr>().unwrap().ip();
    assert!(
        !lifeline_hub::auth::rate_limit::maschine::ist_gesperrt(ip),
        "eine entfernte Adresse zählt nicht als Fehlversuch"
    );
}

// ── Auslöser ────────────────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn aufruf_zieht_den_abruf_vor_aber_nicht_vor_den_abstand() {
    let u = umgebung().await;
    let id = u.adapter().await;
    let schluessel = u.webhook(&id).await;
    let start = Utc::now();
    u.lauf(start).await;
    assert_eq!(u.art.gesehen().len(), 1);
    let planmaessig = u.naechster(&id).await;
    assert!(planmaessig > start + Duration::seconds(30), "{planmaessig}");

    let antwort = rufe(&u.app, "POST", &abruf(&schluessel), None).await;
    assert_eq!(antwort.status, StatusCode::NO_CONTENT);
    assert!(antwort.body.is_empty());
    let vorgezogen = u.naechster(&id).await;
    assert!(vorgezogen < planmaessig, "{vorgezogen} < {planmaessig}");
    assert!(
        vorgezogen >= start + Duration::seconds(9),
        "frühestens zehn Sekunden nach dem letzten Abruf: {vorgezogen}"
    );

    // Vor dem Abstand nichts, danach genau ein Abruf.
    u.lauf(start + Duration::seconds(5)).await;
    assert_eq!(u.art.gesehen().len(), 1);
    u.lauf(vorgezogen).await;
    assert_eq!(u.art.gesehen().len(), 2);
    // Danach gilt wieder das Intervall.
    assert!(u.naechster(&id).await > vorgezogen + Duration::seconds(30));
    // Keine Spur je Aufruf.
    assert_eq!(spur(&u.pool).await.len(), 1);
}

#[tokio::test]
async fn angehaltene_anbindung_wird_nicht_vorgezogen_und_die_antwort_verraet_es_nicht() {
    let u = umgebung().await;
    let id = u.adapter().await;
    let schluessel = u.webhook(&id).await;
    let (s, v) = anfrage_json(
        &u.app,
        "POST",
        &format!("{LISTE}/{id}/pause"),
        &u.admin,
        None,
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    let vorher: Option<String> =
        sqlx::query_scalar("SELECT naechster_abruf_at FROM adapter WHERE id = ?")
            .bind(&id)
            .fetch_one(&u.pool)
            .await
            .unwrap();
    assert_eq!(
        rufe(&u.app, "GET", &abruf(&schluessel), None).await.status,
        StatusCode::NO_CONTENT
    );
    let nachher: Option<String> =
        sqlx::query_scalar("SELECT naechster_abruf_at FROM adapter WHERE id = ?")
            .bind(&id)
            .fetch_one(&u.pool)
            .await
            .unwrap();
    assert_eq!(vorher, nachher);
}

#[tokio::test]
async fn falsche_schluessel_und_methoden() {
    let u = umgebung().await;
    let id = u.adapter().await;
    let schluessel = u.webhook(&id).await;

    // Ein Einwurf-Schlüssel ist hier fehl am Platz, und umgekehrt.
    let (s, v) = anfrage_json(
        &u.app,
        "POST",
        "/api/admin/intake-credentials",
        &u.admin,
        Some(&json!({ "name": "BOSWatch", "scope": "alarmmeldungen:write" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let einwurf = v["schluessel"].as_str().unwrap().to_string();
    let antwort = rufe(&u.app, "GET", &abruf(&einwurf), None).await;
    assert_eq!(antwort.status, StatusCode::FORBIDDEN);
    assert_eq!(antwort.code(), "missing_scope");
    let antwort = rufe(
        &u.app,
        "GET",
        &format!("/api/v1/intake/{schluessel}/alarm?text=a"),
        None,
    )
    .await;
    assert_eq!(antwort.status, StatusCode::FORBIDDEN);
    assert_eq!(antwort.code(), "missing_scope");
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM alarmmeldung")
            .fetch_one(&u.pool)
            .await
            .unwrap(),
        0
    );

    let antwort = rufe(&u.app, "HEAD", &abruf(&schluessel), None).await;
    assert_eq!(antwort.status, StatusCode::METHOD_NOT_ALLOWED);
    assert_eq!(antwort.headers[header::ALLOW], "GET, POST");

    // Die Antwort wiederholt den Schlüssel nicht.
    let unbekannt = lifeline_hub::public_api::einwurf::neuer_schluessel();
    let antwort = rufe(&u.app, "GET", &abruf(&unbekannt), None).await;
    assert_eq!(antwort.status, StatusCode::UNAUTHORIZED);
    assert_eq!(antwort.code(), "unauthorized");
    assert!(!String::from_utf8_lossy(&antwort.body).contains(&unbekannt));

    // Eine Art, die keinen Auslöser (mehr) nimmt: wie unbekannt.
    u.art.ausloeser.store(false, Ordering::SeqCst);
    assert_eq!(
        rufe(&u.app, "GET", &abruf(&schluessel), None).await.status,
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn zehn_unbekannte_schluessel_sperren_die_quelle() {
    let u = umgebung().await;
    let id = u.adapter().await;
    let schluessel = u.webhook(&id).await;
    let quelle = "198.51.100.232:5000";
    for _ in 0..10 {
        let unbekannt = lifeline_hub::public_api::einwurf::neuer_schluessel();
        let antwort = rufe(&u.app, "GET", &abruf(&unbekannt), Some(quelle)).await;
        assert_eq!(antwort.status, StatusCode::UNAUTHORIZED);
    }
    let antwort = rufe(&u.app, "GET", &abruf(&schluessel), Some(quelle)).await;
    assert_eq!(antwort.status, StatusCode::TOO_MANY_REQUESTS);
    assert!(antwort.headers.contains_key(header::RETRY_AFTER));
    assert_eq!(
        rufe(&u.app, "GET", &abruf(&schluessel), None).await.status,
        StatusCode::NO_CONTENT,
        "eine andere Quelle ist nicht betroffen"
    );
}

#[tokio::test]
async fn abgeloeste_adresse_zaehlt_nicht_als_fehlversuch() {
    let u = umgebung().await;
    let id = u.adapter().await;
    let alt = u.webhook(&id).await;
    let neu = u.webhook(&id).await;
    let quelle = "198.51.100.233:5000";
    for _ in 0..12 {
        let antwort = rufe(&u.app, "GET", &abruf(&alt), Some(quelle)).await;
        assert_eq!(antwort.status, StatusCode::UNAUTHORIZED);
    }
    assert_eq!(
        rufe(&u.app, "GET", &abruf(&neu), Some(quelle)).await.status,
        StatusCode::NO_CONTENT,
        "die Quelle ist nicht gesperrt"
    );
}

#[tokio::test]
async fn der_31_aufruf_wird_gedrosselt() {
    let u = umgebung().await;
    let id = u.adapter().await;
    let schluessel = u.webhook(&id).await;
    // Bis zur ersten 429 aufrufen; die genaue Zahl prüft der Unit-Test in `drossel.rs`.
    let mut angenommen = 0;
    let gedrosselt = loop {
        let antwort = rufe(&u.app, "GET", &abruf(&schluessel), None).await;
        if antwort.status == StatusCode::TOO_MANY_REQUESTS {
            break antwort;
        }
        assert_eq!(antwort.status, StatusCode::NO_CONTENT);
        angenommen += 1;
        assert!(angenommen < 60, "die Drossel greift nicht");
    };
    assert!(angenommen >= 30, "nur {angenommen} Aufrufe gingen durch");
    assert_eq!(gedrosselt.code(), "rate_limited");
    assert!(gedrosselt.headers.contains_key(header::RETRY_AFTER));
}

#[tokio::test]
async fn ohne_tls_ist_jeder_aufruf_403() {
    let u = umgebung_mit(RouterOptionen::default()).await;
    let id = u.adapter().await;
    let schluessel = u.webhook(&id).await;
    let antwort = rufe(&u.app, "GET", &abruf(&schluessel), None).await;
    assert_eq!(antwort.status, StatusCode::FORBIDDEN);
    assert_eq!(antwort.code(), "tls_required");
}

#[tokio::test]
async fn am_gekoppelten_elw_gilt_keine_adresse() {
    let u = umgebung().await;
    let id = u.adapter().await;
    let schluessel = u.webhook(&id).await;
    let org: i64 = sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&u.pool)
        .await
        .unwrap();
    let kopplung: i64 = sqlx::query_scalar(
        "INSERT INTO instanz_kopplung (gegenueber_kennung, gegenueber_schluessel, gegenueber_name, \
         richtung, gegenueber_adresse, zustand, art) VALUES ('hub-wh', 'X', 'Hub Kreis', 'meldet_sich', \
         'https://hub.example', 'aktiv', 'standard') RETURNING id",
    )
    .fetch_one(&u.pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, fremde_org_name) \
         VALUES (?, ?, 'hub-wh/1', 'Kreis')",
    )
    .bind(kopplung)
    .bind(org)
    .execute(&u.pool)
    .await
    .unwrap();
    assert_eq!(
        rufe(&u.app, "GET", &abruf(&schluessel), None).await.status,
        StatusCode::UNAUTHORIZED
    );
    // Verwalten geht am gekoppelten ELW auch nicht.
    let (s, _) = anfrage_json(
        &u.app,
        "POST",
        &format!("{LISTE}/{id}/webhook"),
        &u.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
}
