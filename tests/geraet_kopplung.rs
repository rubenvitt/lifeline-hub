//! Gerätekopplung (LFH-892): Verwaltung durch die Einsatzleitung, Einlösen des Codes,
//! Durchsetzung an der Sitzung und sofortiger Widerruf.
//!
//! Spec: `openspec/specs/geraete-kopplung/spec.md`.

use axum::body::{to_bytes, Body};
use axum::extract::ConnectInfo;
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};
use std::net::SocketAddr;
use std::time::Duration;
use tower::ServiceExt;

use crate::common;
use common::{
    anfrage, anfrage_json, anfrage_mit_offline_queue_benutzer, benutzer_anlegen, einheit_bilden,
    einsatz_anlegen, einsatz_anlegen_mit, login_cookie, mitglied_mit_funktion, plan_hochladen,
    png_bytes, rolle_setzen, setup_mit_pool_und_live, system_etb_inhalte,
};

// ---------- Helfer ----------

struct Antwort {
    status: StatusCode,
    cookie: Option<String>,
    body: Value,
}

/// `POST /api/devices/pair` ohne Sitzung, optional von einer festen Adresse.
async fn koppeln(app: &axum::Router, code: &str, peer: Option<SocketAddr>) -> Antwort {
    let mut req = Request::builder()
        .method("POST")
        .uri("/api/devices/pair")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(json!({ "code": code }).to_string()))
        .unwrap();
    if let Some(p) = peer {
        req.extensions_mut().insert(ConnectInfo(p));
    }
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let cookie = resp
        .headers()
        .get(header::SET_COOKIE)
        .map(|v| v.to_str().unwrap().split(';').next().unwrap().to_string());
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    Antwort {
        status,
        cookie,
        body: serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    }
}

/// Legt eine aktive UHS an.
async fn uhs_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, bez: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": bez})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let uhs = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/status"),
        cookie,
        Some(&json!({"status": "aktiv"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    uhs
}

async fn anlegen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    body: Value,
) -> (StatusCode, Value) {
    anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/devices"),
        cookie,
        Some(&body),
    )
    .await
}

/// Kopplung anlegen (201) und `(kopplung_id, code)` liefern.
async fn kopplung(app: &axum::Router, cookie: &str, einsatz: i64, body: Value) -> (i64, String) {
    let (s, v) = anlegen(app, cookie, einsatz, body).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    (
        v["kopplung"]["id"].as_i64().unwrap(),
        v["code"]["code"].as_str().unwrap().to_string(),
    )
}

/// Ein gekoppeltes UHS-Tablet: `(kopplung_id, geräte-cookie)`.
async fn tablet(app: &axum::Router, cookie: &str, einsatz: i64, uhs: i64) -> (i64, String) {
    let (id, code) = kopplung(
        app,
        cookie,
        einsatz,
        json!({"ansicht": "uhs-tablet", "uhs_id": uhs, "bezeichnung": "Tablet 1"}),
    )
    .await;
    let a = koppeln(app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    (id, a.cookie.expect("Sitzungscookie"))
}

async fn me(app: &axum::Router, cookie: &str) -> (StatusCode, Value) {
    anfrage(app, "GET", "/api/auth/me", cookie, None).await
}

async fn widerrufen(app: &axum::Router, cookie: &str, einsatz: i64, id: i64) {
    let (s, v) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/devices/{id}/revoke"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["status"], "widerrufen");
}

async fn geraetekonto(pool: &sqlx::SqlitePool, kopplung_id: i64) -> (i64, String) {
    sqlx::query_as(
        "SELECT b.id, b.benutzername FROM geraet_kopplung gk JOIN benutzer b ON b.id = gk.benutzer_id \
         WHERE gk.id = ?",
    )
    .bind(kopplung_id)
    .fetch_one(pool)
    .await
    .unwrap()
}

// ---------- Verwaltung ----------

#[tokio::test]
async fn fuehrungspersonal_darf_nicht_koppeln() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let fp = benutzer_anlegen(&app, &admin, "fuehrung", "keine").await;
    rolle_setzen(&app, &admin, einsatz, fp, "fuehrungspersonal").await;
    let fp = login_cookie(&app, "fuehrung", "fuehrungpw1").await;

    let (s, _) = anlegen(
        &app,
        &fp,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let anzahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM geraet_kopplung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(anzahl, 0, "keine Kopplung entstanden");
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/devices"),
        &fp,
        None,
    )
    .await;
    assert_eq!(
        s,
        StatusCode::FORBIDDEN,
        "Übersicht nur für die Einsatzleitung"
    );
}

#[tokio::test]
async fn anlegen_prueft_eingaben() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;

    let faelle = [
        json!({"ansicht": "uhs-tablet", "bezeichnung": "Tablet 1"}),
        json!({"ansicht": "lagemonitor", "uhs_id": uhs, "bezeichnung": "Monitor"}),
        json!({"ansicht": "kiosk", "bezeichnung": "X"}),
        json!({"ansicht": "lagemonitor", "bezeichnung": "  "}),
        json!({"ansicht": "lagemonitor", "bezeichnung": "x".repeat(61)}),
        json!({"ansicht": "lagemonitor", "bezeichnung": "M", "laeuft_ab_at": "2020-01-01 00:00"}),
        json!({"ansicht": "lagemonitor", "bezeichnung": "M", "laeuft_ab_at": "unsinn"}),
    ];
    for body in faelle {
        let (s, v) = anlegen(&app, &admin, einsatz, body.clone()).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{body} → {v}");
    }

    // Über 72 Stunden ab jetzt.
    let zu_weit = (chrono::Utc::now() + chrono::Duration::hours(73))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string();
    let (s, _) = anlegen(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "M", "laeuft_ab_at": zu_weit}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

/// Helfer-App (Spec 2026-11-24-vakwvkpg): eine Helfer-Kopplung entsteht nur über die Einladung
/// (`POST /api/devices/helpers/redeem`), nie über die Kopplungsmaske der Leitung.
#[tokio::test]
async fn helfer_ansicht_entsteht_nur_ueber_die_einladung() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anlegen(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "helfer", "bezeichnung": "Handy"}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM geraet_kopplung")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 0);
}

/// Routenliste `helfer`: den Helferzustand und das Senden der Position erreicht nur eine
/// Helfer-Kopplung; andere Geräte und Personen bekommen 403.
#[tokio::test]
async fn nur_helfer_erreichen_den_helferzustand() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (_, geraet) = tablet(&app, &admin, einsatz, uhs).await;
    for cookie in [&geraet, &admin] {
        let (s, v) = anfrage(&app, "GET", "/api/devices/me", cookie, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
        let (s, v) = anfrage(
            &app,
            "PUT",
            "/api/devices/me",
            cookie,
            Some(r#"{"target":{"kind":"unit","id":1}}"#),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
        // Position senden ebenso (Task 7): nur die Helfer-Kopplung.
        let (s, v) = anfrage(
            &app,
            "PUT",
            "/api/devices/me/position",
            cookie,
            Some(r#"{"lat":50.1,"lon":8.6,"recorded_at":"2026-11-25T10:00:00Z"}"#),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
        // „Ich bin raus“ ebenso (LLH-2391): nur die Helfer-Kopplung.
        let (s, v) = anfrage(&app, "POST", "/api/devices/me/leave", cookie, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    }
}

#[tokio::test]
async fn uhs_eines_anderen_einsatzes_ist_404() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen_mit(&app, &admin, "Anderer").await;
    let fremde_uhs = uhs_anlegen(&app, &admin, anderer, "UHS Süd").await;

    let (s, _) = anlegen(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "uhs-tablet", "uhs_id": fremde_uhs, "bezeichnung": "Tablet 1"}),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

// ---------- Weitere Stellen (LFH-1040) ----------

/// Alle Ansichten des Katalogs sind koppelbar; die Übersicht bietet sie in Bedienreihenfolge an,
/// mit der Art ihrer Stelle.
#[tokio::test]
async fn uebersicht_bietet_alle_ansichten() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/devices"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    // Die Rechte je Ansicht prüft `uebersicht_nennt_rechte_je_ansicht`.
    let mut ansichten = v["ansichten"].clone();
    for a in ansichten.as_array_mut().expect("Liste") {
        a.as_object_mut().expect("Objekt").remove("rechte");
    }
    assert_eq!(
        ansichten,
        json!([
            {"ansicht": "uhs-tablet", "stellenart": "uhs", "stelle_pflicht": true},
            {"ansicht": "uhs-laptop", "stellenart": "uhs", "stelle_pflicht": true},
            {"ansicht": "lagemonitor", "stellenart": null, "stelle_pflicht": false},
            {"ansicht": "betreuungsstelle", "stellenart": "betreuungsstelle", "stelle_pflicht": true},
            {"ansicht": "bereitstellungsraum", "stellenart": "bereitstellungsraum", "stelle_pflicht": true},
            {"ansicht": "einsatzabschnitt", "stellenart": "einsatzabschnitt", "stelle_pflicht": true},
            // LLH-1048: die Verpflegung bindet wahlweise an eine Verpflegungsstelle.
            {"ansicht": "verpflegung", "stellenart": "verpflegungsstelle", "stelle_pflicht": false},
            // LLH-1579: das Handy einer Einheit.
            {"ansicht": "einheit", "stellenart": "einheit", "stelle_pflicht": true},
        ])
    );
}

/// Die Übersicht nennt je Ansicht die Rechte ihres Geräts (LLH-2525), damit die Oberfläche eine
/// Ansicht über den eigenen Rechten vorab sperrt: die geliehene Rolle ohne Führung.
#[tokio::test]
async fn uebersicht_nennt_rechte_je_ansicht() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/devices"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let rechte = |ansicht: &str| -> Vec<String> {
        let a = v["ansichten"]
            .as_array()
            .expect("Liste")
            .iter()
            .find(|a| a["ansicht"] == ansicht)
            .unwrap_or_else(|| panic!("Ansicht {ansicht} fehlt"));
        serde_json::from_value(a["rechte"].clone()).expect("Rechte als Liste")
    };
    for a in v["ansichten"].as_array().expect("Liste") {
        let name = a["ansicht"].as_str().expect("Name");
        assert!(
            !rechte(name).iter().any(|r| r == "incident:leadership"),
            "{name} trägt keine Führung"
        );
    }
    assert!(
        rechte("uhs-tablet").contains(&"module:unfallhilfsstellen:write".to_string()),
        "{v}"
    );
    assert!(
        !rechte("lagemonitor").iter().any(|r| r.ends_with(":write")),
        "Der Lagemonitor schreibt nirgends: {v}"
    );
}

/// `stelle_id` bindet wie das bisherige `uhs_id`; Übersicht und Selbstsicht tragen beides.
#[tokio::test]
async fn stelle_id_bindet_wie_uhs_id() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;

    let (s, v) = anlegen(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "uhs-laptop", "stelle_id": uhs, "bezeichnung": "Laptop"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["kopplung"]["uhs_id"], uhs);
    assert_eq!(v["kopplung"]["stelle_id"], uhs);
    assert_eq!(v["kopplung"]["stelle"], "UHS Nord");

    let a = koppeln(&app, v["code"]["code"].as_str().unwrap(), None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    let (s, ich) = me(&app, &a.cookie.unwrap()).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(ich["geraet"]["stelle_id"], uhs);
    assert_eq!(ich["geraet"]["uhs_id"], uhs);
}

/// Wird der Abschnitt eines Abschnittsgeräts aufgelöst, endet die Kopplung wie bei einem
/// Widerruf: die nächste Anfrage ist 401, das ETB nennt das Gerät. Die Kopplung entsteht direkt
/// im Repository; der Weg über Kopplungscode und Einlösen ist hier nicht Gegenstand.
#[tokio::test]
async fn aufgeloester_abschnitt_beendet_seine_kopplung() {
    use lifeline_hub::geraet::repo::{self, NeueKopplung};
    use lifeline_hub::geraet::{Bindungsart, Funktionsansicht, Stelle};

    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/sectors"),
        &admin,
        Some(r#"{"name":"EA Nord"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let abschnitt = v["id"].as_i64().unwrap();
    let (admin_id, org_id): (i64, i64) =
        sqlx::query_as("SELECT id, org_id FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(&pool)
            .await
            .unwrap();

    let mut conn = pool.acquire().await.unwrap();
    let kopplung_id = repo::anlegen(
        &mut conn,
        NeueKopplung {
            einsatz_id: einsatz,
            org_id,
            ansicht: Funktionsansicht::Einsatzabschnitt,
            stelle: Some(Stelle {
                art: Bindungsart::Einsatzabschnitt,
                id: abschnitt,
            }),
            stelle_name: Some("EA Nord"),
            bezeichnung: "Tablet EA",
            laeuft_ab_at: "2099-01-01 00:00:00",
            von: admin_id,
        },
    )
    .await
    .unwrap();
    let (code, _) = repo::code_ausstellen(&mut conn, kopplung_id, admin_id)
        .await
        .unwrap();
    drop(conn);
    let a = koppeln(&app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    let geraet = a.cookie.unwrap();
    let (s, ich) = me(&app, &geraet).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(ich["geraet"]["stelle_id"], abschnitt);
    assert_eq!(ich["geraet"]["stelle"], "EA Nord");
    assert_eq!(ich["geraet"]["uhs_id"], Value::Null);

    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/sectors/{abschnitt}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");

    let (s, _) = me(&app, &geraet).await;
    assert_eq!(
        s,
        StatusCode::UNAUTHORIZED,
        "das Gerät verliert sofort jeden Zugriff"
    );
    let widerrufen: Option<String> =
        sqlx::query_scalar("SELECT widerrufen_at FROM geraet_kopplung WHERE id = ?")
            .bind(kopplung_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(widerrufen.is_some(), "Kopplung widerrufen");
    let etb = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter().any(|t| t.contains("EA Nord · Tablet EA")
            && t.contains("widerrufen")
            && t.contains("aufgelöst")),
        "ETB nennt das Gerät: {etb:?}"
    );
}

// ---------- Abschnittsgerät (LFH-1043) ----------

const ZONE_POLY: &str =
    r#"{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}"#;

async fn abschnitt_anlegen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    name: &str,
    ueber: Option<i64>,
) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/sectors"),
        cookie,
        Some(&json!({"name": name, "ueber_abschnitt_id": ueber})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

async fn einheit_anlegen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    name: &str,
    abschnitt: i64,
) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        cookie,
        Some(&json!({"name": name, "abschnitt_id": abschnitt})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

/// Ein Auftrag an die Empfänger; liefert die Antwort (mit Empfängerzeilen).
async fn auftrag_an(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    text: &str,
    empfaenger: Value,
) -> Value {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/tasks"),
        cookie,
        Some(&json!({"auftrag_text": text, "empfaenger": empfaenger})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v
}

/// Nord ⊃ Nord-Ost, daneben Süd; je eine Einheit darin.
struct AbschnittsLage {
    einsatz: i64,
    nord: i64,
    ost: i64,
    sued: i64,
    zug_nord: i64,
    zug_ost: i64,
    zug_sued: i64,
}

async fn abschnittslage(app: &axum::Router, admin: &str) -> AbschnittsLage {
    let einsatz = einsatz_anlegen(app, admin).await;
    let nord = abschnitt_anlegen(app, admin, einsatz, "EA Nord", None).await;
    let ost = abschnitt_anlegen(app, admin, einsatz, "UA Nord-Ost", Some(nord)).await;
    let sued = abschnitt_anlegen(app, admin, einsatz, "EA Süd", None).await;
    AbschnittsLage {
        einsatz,
        nord,
        ost,
        sued,
        zug_nord: einheit_anlegen(app, admin, einsatz, "1. Zug", nord).await,
        zug_ost: einheit_anlegen(app, admin, einsatz, "2. Zug", ost).await,
        zug_sued: einheit_anlegen(app, admin, einsatz, "3. Zug", sued).await,
    }
}

/// Ein an `abschnitt` gekoppeltes Abschnittsgerät: `(kopplung_id, geräte-cookie)`.
async fn abschnittsgeraet(
    app: &axum::Router,
    admin: &str,
    einsatz: i64,
    abschnitt: i64,
) -> (i64, String) {
    let (id, code) = kopplung(
        app,
        admin,
        einsatz,
        json!({"ansicht": "einsatzabschnitt", "stelle_id": abschnitt, "bezeichnung": "Tablet EA"}),
    )
    .await;
    let a = koppeln(app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    (id, a.cookie.expect("Sitzungscookie"))
}

fn namen(v: &Value, feld: &str) -> Vec<String> {
    let mut n: Vec<String> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|x| x[feld].as_str().unwrap().to_string())
        .collect();
    n.sort();
    n
}

#[tokio::test]
async fn abschnittsgeraet_sieht_nur_seinen_teilbaum() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = abschnittsgeraet(&app, &admin, l.einsatz, l.nord).await;
    let basis = format!("/api/incidents/{}", l.einsatz);

    let (s, v) = anfrage(&app, "GET", &format!("{basis}/sectors"), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(namen(&v, "name"), ["EA Nord", "UA Nord-Ost"]);
    let (s, v) = anfrage(&app, "GET", &format!("{basis}/units"), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(namen(&v, "name"), ["1. Zug", "2. Zug"]);

    // Einsatzweite Zähler bekommt das Gerät nicht.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("{basis}/module-counts"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for modul in ["einheiten", "einsatzabschnitte", "auftraege", "meldungen"] {
        assert!(v.get(modul).is_none(), "kein Zähler {modul}: {v}");
    }

    // Umgehängt: Nord-Ost unter Süd → das Gerät verliert den Ast sofort.
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{basis}/sectors/{}", l.ost),
        &admin,
        Some(&json!({"ueber_abschnitt_id": l.sued})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (_, v) = anfrage(&app, "GET", &format!("{basis}/units"), &geraet, None).await;
    assert_eq!(namen(&v, "name"), ["1. Zug"]);

    // Nicht gelistet: 403.
    for (m, p) in [
        ("GET", format!("{basis}/etb")),
        ("GET", format!("{basis}/persons")),
        ("GET", format!("{basis}/uhs")),
        ("GET", format!("{basis}/personnel")),
        ("PATCH", format!("{basis}/sectors/{}", l.nord)),
        ("PUT", format!("{basis}/units/{}/status", l.zug_nord)),
        ("POST", format!("{basis}/tasks")),
    ] {
        let (s, _) = anfrage(&app, m, &p, &geraet, Some("{}")).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {p}");
    }
}

#[tokio::test]
async fn abschnittsgeraet_quittiert_und_meldet_nur_eigene_auftraege() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = abschnittsgeraet(&app, &admin, l.einsatz, l.nord).await;
    let basis = format!("/api/incidents/{}/tasks", l.einsatz);

    let an_ost = auftrag_an(
        &app,
        &admin,
        l.einsatz,
        "Deich sichern",
        json!([{"empfaenger_typ": "abschnitt", "abschnitt_id": l.ost}]),
    )
    .await;
    let an_sued = auftrag_an(
        &app,
        &admin,
        l.einsatz,
        "Straße sperren",
        json!([{"empfaenger_typ": "einheit", "einheit_id": l.zug_sued}]),
    )
    .await;
    let gemischt = auftrag_an(
        &app,
        &admin,
        l.einsatz,
        "Sandsäcke füllen",
        json!([
            {"empfaenger_typ": "abschnitt", "abschnitt_id": l.sued},
            {"empfaenger_typ": "einheit", "einheit_id": l.zug_ost},
        ]),
    )
    .await;
    let id = |v: &Value| v["id"].as_i64().unwrap();
    let zeile = |v: &Value, schluessel: &str, wert: i64| {
        v["empfaenger"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e[schluessel] == wert)
            .unwrap()["id"]
            .as_i64()
            .unwrap()
    };

    let (s, v) = anfrage(&app, "GET", &basis, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let mut texte: Vec<&str> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["auftrag_text"].as_str().unwrap())
        .collect();
    texte.sort();
    assert_eq!(texte, ["Deich sichern", "Sandsäcke füllen"]);

    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("{basis}/{}", id(&an_ost)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("{basis}/{}", id(&an_sued)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremder Auftrag");

    // Quittung: die Zeile der eigenen Einheit ja, die von Süd nicht.
    let quittieren = |aid: i64, zid: i64| format!("{basis}/{aid}/recipients/{zid}/acknowledge");
    let (s, v) = anfrage(
        &app,
        "POST",
        &quittieren(id(&gemischt), zeile(&gemischt, "einheit_id", l.zug_ost)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, _) = anfrage(
        &app,
        "POST",
        &quittieren(id(&gemischt), zeile(&gemischt, "abschnitt_id", l.sued)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremde Empfängerzeile");
    let (s, _) = anfrage(
        &app,
        "POST",
        &quittieren(id(&an_sued), zeile(&an_sued, "einheit_id", l.zug_sued)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremder Auftrag");

    // Vollzug: eigener Auftrag ja, fremder 404, abnehmen gar nicht.
    let vollzug = |aid: i64| format!("{basis}/{aid}/execution");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &vollzug(id(&an_ost)),
        &geraet,
        Some(&json!({"status": "vollzogen", "vollzugsmeldung": "Deich gesichert"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &vollzug(id(&an_sued)),
        &geraet,
        Some(&json!({"status": "in_arbeit"})),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("{basis}/{}/accept", id(&an_ost)),
        &geraet,
        Some("{}"),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

/// LLH-1156, i6k6mzed (design.md D2): Ein gekoppeltes Gerät erhält keine Auflösung. Ein Auftrag
/// an S3 zeigt dem Abschnittsgerät nur den Snapshot, auch wenn ein Mitglied S3 führt; die
/// Einsatzleitung sieht den Namen.
#[tokio::test]
async fn abschnittsgeraet_erhaelt_keine_aufloesung() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let basis = format!("/api/incidents/{}", l.einsatz);
    mitglied_mit_funktion(&app, &admin, l.einsatz, "Müller", "mueller", "s3").await;
    let auftrag = auftrag_an(
        &app,
        &admin,
        l.einsatz,
        "Lage erkunden",
        json!([
            {"empfaenger_typ": "abschnitt", "abschnitt_id": l.nord},
            {"empfaenger_typ": "funktion", "funktion": "s3"},
        ]),
    )
    .await;
    let detail = format!("{basis}/tasks/{}", auftrag["id"].as_i64().unwrap());
    let s3 = |a: &Value| {
        a["empfaenger"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["funktion"] == "s3")
            .unwrap()
            .clone()
    };

    // Gegenprobe: die Einsatzleitung sieht die Besetzung.
    let (s, v) = anfrage(&app, "GET", &detail, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(s3(&v)["aktuelle_besetzung"]["name"], "Müller");

    let (_, geraet) = abschnittsgeraet(&app, &admin, l.einsatz, l.nord).await;
    let (s, v) = anfrage(&app, "GET", &detail, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let e = s3(&v);
    assert_eq!(e["snap_anzeige"], "S3 Einsatz");
    assert!(
        e.get("aktuelle_besetzung").is_none(),
        "Gerät ohne Auflösung: {e}"
    );
    let (s, v) = anfrage(&app, "GET", &format!("{basis}/tasks"), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let e = s3(&v.as_array().unwrap()[0]);
    assert!(
        e.get("aktuelle_besetzung").is_none(),
        "Gerät ohne Auflösung (Liste): {e}"
    );
}

const BEFEHL_ROH: &str = r#"{"vorlage":"befehl_lad","titel":"TITEL","zeitstand":"2026-06-02 10:00:00","abschnitte":[{"schluessel":"lage","text":"L"},{"schluessel":"auftrag","text":"A"},{"schluessel":"durchfuehrung","text":"D"}]}"#;

/// Ein Befehlsentwurf mit dem Verteiler `verteiler`; freigegeben, wenn `freigeben`.
async fn befehl_an(
    app: &axum::Router,
    admin: &str,
    einsatz: i64,
    titel: &str,
    verteiler: Value,
    freigeben: bool,
) -> Value {
    let basis = format!("/api/incidents/{einsatz}/orders");
    let (s, v) = anfrage(
        app,
        "POST",
        &basis,
        admin,
        Some(&BEFEHL_ROH.replace("TITEL", titel)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let id = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        app,
        "PATCH",
        &format!("{basis}/{id}"),
        admin,
        Some(&json!({ "verteiler": verteiler })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    if !freigeben {
        return v;
    }
    let (s, v) = anfrage(app, "POST", &format!("{basis}/{id}/release"), admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

/// LLH-1190 (Spec `funktionsansichten`, „Ansicht Einsatzabschnitt“): das Abschnittsgerät liest
/// nur die geltenden Fassungen der Befehle an seinen Bereich und quittiert nur seine eigenen
/// Verteiler-Zeilen.
#[tokio::test]
async fn abschnittsgeraet_sieht_und_quittiert_nur_befehle_an_seinen_bereich() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = abschnittsgeraet(&app, &admin, l.einsatz, l.nord).await;
    let basis = format!("/api/incidents/{}/orders", l.einsatz);
    let id = |v: &Value| v["id"].as_i64().unwrap();
    let zeile = |v: &Value, schluessel: &str, wert: i64| {
        v["verteiler"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e[schluessel] == wert)
            .unwrap()["id"]
            .as_i64()
            .unwrap()
    };

    let gemischt = befehl_an(
        &app,
        &admin,
        l.einsatz,
        "Deich halten",
        json!([
            {"empfaenger_typ": "abschnitt", "abschnitt_id": l.sued},
            {"empfaenger_typ": "einheit", "einheit_id": l.zug_ost},
        ]),
        true,
    )
    .await;
    let an_sued = befehl_an(
        &app,
        &admin,
        l.einsatz,
        "Straße sperren",
        json!([{"empfaenger_typ": "abschnitt", "abschnitt_id": l.sued}]),
        true,
    )
    .await;
    let entwurf = befehl_an(
        &app,
        &admin,
        l.einsatz,
        "Noch nicht frei",
        json!([{"empfaenger_typ": "abschnitt", "abschnitt_id": l.nord}]),
        false,
    )
    .await;
    // Fassung 1 an Nord, Fassung 2 fortgeschrieben und freigegeben: nur Fassung 2 gilt.
    let alt = befehl_an(
        &app,
        &admin,
        l.einsatz,
        "Sandsäcke",
        json!([{"empfaenger_typ": "abschnitt", "abschnitt_id": l.nord}]),
        true,
    )
    .await;
    let (s, neu) = anfrage(
        &app,
        "POST",
        &format!("{basis}/{}/revise", id(&alt)),
        &admin,
        Some("{}"),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{neu}");
    let (s, neu) = anfrage(
        &app,
        "POST",
        &format!("{basis}/{}/release", id(&neu)),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{neu}");

    // Liste: nur die geltenden Fassungen mit eigenem Empfänger.
    let (s, v) = anfrage(&app, "GET", &basis, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let mut ids: Vec<i64> = v.as_array().unwrap().iter().map(id).collect();
    ids.sort_unstable();
    let mut erwartet = vec![id(&gemischt), id(&neu)];
    erwartet.sort_unstable();
    assert_eq!(ids, erwartet, "{v}");

    // Detail: eigener Befehl ja, fremder, Entwurf und überholte Fassung nicht.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("{basis}/{}", id(&gemischt)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["abschnitte"][0]["text"], "L", "Befehlstext lesbar");
    for (wer, b) in [
        ("fremd", &an_sued),
        ("Entwurf", &entwurf),
        ("überholt", &alt),
    ] {
        let (s, _) = anfrage(&app, "GET", &format!("{basis}/{}", id(b)), &geraet, None).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{wer}");
    }

    // Quittieren: die eigene Zeile ja, auch ein zweites Mal; die von Süd nicht.
    let pfad = |bid: i64, vid: i64, wort: &str| format!("{basis}/{bid}/distribution/{vid}/{wort}");
    let eigene = zeile(&gemischt, "einheit_id", l.zug_ost);
    for _ in 0..2 {
        let (s, v) = anfrage(
            &app,
            "POST",
            &pfad(id(&gemischt), eigene, "acknowledge"),
            &geraet,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
        let e = v["verteiler"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == eigene)
            .unwrap()
            .clone();
        assert!(e["quittiert_at"].is_string(), "{e}");
    }
    for (wer, bid, vid) in [
        (
            "fremde Zeile",
            id(&gemischt),
            zeile(&gemischt, "abschnitt_id", l.sued),
        ),
        (
            "fremder Befehl",
            id(&an_sued),
            zeile(&an_sued, "abschnitt_id", l.sued),
        ),
        (
            "überholte Fassung",
            id(&alt),
            zeile(&alt, "abschnitt_id", l.nord),
        ),
    ] {
        for wort in ["acknowledge", "undo"] {
            let (s, _) = anfrage(&app, "POST", &pfad(bid, vid, wort), &geraet, None).await;
            assert_eq!(s, StatusCode::NOT_FOUND, "{wer} {wort}");
        }
    }
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("{basis}/{}", id(&an_sued)),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert!(
        v["verteiler"][0]["quittiert_at"].is_null(),
        "Süd bleibt offen"
    );

    // Zurücknehmen der eigenen Zeile.
    let (s, v) = anfrage(
        &app,
        "POST",
        &pfad(id(&gemischt), eigene, "undo"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["verteiler"][1]["quittiert_at"].is_null(), "{v}");

    // ETB nennt den Empfänger, einmal Quittung, einmal Rücknahme.
    let etb = system_etb_inhalte(&app, &admin, l.einsatz).await;
    let quittiert = etb
        .iter()
        .filter(|i| i.starts_with("Empfang quittiert: Einsatzbefehl v1"))
        .count();
    let zurueck = etb
        .iter()
        .filter(|i| i.starts_with("Quittung zurückgenommen: Einsatzbefehl v1"))
        .count();
    assert_eq!((quittiert, zurueck), (1, 1), "{etb:?}");

    // Eine Quittung, die die Leitung für den eigenen Eintrag gesetzt hat, nimmt das Gerät zurück
    // wie jede Person mit Schreibrecht.
    let (s, v) = anfrage(
        &app,
        "POST",
        &pfad(id(&gemischt), eigene, "acknowledge"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage(
        &app,
        "POST",
        &pfad(id(&gemischt), eigene, "undo"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let e = v["verteiler"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == eigene)
        .unwrap()
        .clone();
    assert!(e["quittiert_at"].is_null(), "{e}");

    // Alles andere an Befehlen bleibt verboten.
    for (m, p) in [
        ("POST", basis.clone()),
        ("PATCH", format!("{basis}/{}", id(&entwurf))),
        ("POST", format!("{basis}/{}/release", id(&entwurf))),
        ("POST", format!("{basis}/{}/revise", id(&gemischt))),
        ("GET", format!("{basis}/{}/enclosures", id(&gemischt))),
    ] {
        let (s, _) = anfrage(&app, m, &p, &geraet, Some("{}")).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {p}");
    }
}

#[tokio::test]
async fn abschnittsgeraet_meldet_mit_eigenem_absender() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = abschnittsgeraet(&app, &admin, l.einsatz, l.nord).await;
    let meldungen = format!("/api/incidents/{}/reports", l.einsatz);
    let meldung = |bezug: Value| {
        let mut m = json!({
            "absender": "EA Nord",
            "meldeweg": "persoenlich",
            "inhalt": "Lage ruhig",
            "ereigniszeit": "2026-10-08 10:00:00",
        });
        m.as_object_mut()
            .unwrap()
            .extend(bezug.as_object().unwrap().clone());
        m
    };

    let (s, v) = anfrage_json(&app, "POST", &meldungen, &geraet, Some(&meldung(json!({})))).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(
        v["abschnitt_id"], l.nord,
        "ohne Angabe der eigene Abschnitt"
    );
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &meldungen,
        &geraet,
        Some(&meldung(json!({"abschnitt_id": l.ost}))),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["abschnitt_id"], l.ost, "Unterabschnitt bleibt");
    for bezug in [
        json!({"abschnitt_id": l.sued}),
        json!({"einheit_id": l.zug_sued}),
    ] {
        let (s, v) = anfrage_json(&app, "POST", &meldungen, &geraet, Some(&meldung(bezug))).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    }
    let _ = l.zug_nord;
}

/// Spec `meldungseingang`, „Lagemeldung vom Gerät“ (LLH-1031): UHS-Laptop und Abschnittsgerät
/// senden über dieselbe Meldungsroute eine Lagemeldung. Der Server macht sie lagerelevant; die
/// Führung sieht sie in der Liste der Lagemeldungen als Meldung eines Geräts. Das Gerät bekommt
/// dafür keine Route: weder die Liste noch die Kenntnisnahme.
#[tokio::test]
async fn geraetelagemeldung_ist_lagerelevant_und_als_geraet_erkennbar() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, abschnitt) = abschnittsgeraet(&app, &admin, l.einsatz, l.nord).await;
    let meldungen = format!("/api/incidents/{}/reports", l.einsatz);
    let lagemeldung = |absender: &str, inhalt: &str, prioritaet: &str| {
        json!({
            "absender": absender,
            "empfaenger": "Einsatzleitung",
            "meldeweg": "sonstige",
            "meldungsart": "lagemeldung",
            "prioritaet": prioritaet,
            "inhalt": inhalt,
            "ereigniszeit": "2026-10-08 10:00:00",
        })
    };
    let (s, ea) = anfrage_json(
        &app,
        "POST",
        &meldungen,
        &abschnitt,
        Some(&lagemeldung("EA Nord", "Deich hält", "dringend")),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{ea}");
    assert_eq!(ea["lagerelevant"], true, "{ea}");

    let (einsatz_uhs, nord, _sued, _tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let uhs = laptop(&app, &admin, einsatz_uhs, nord).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz_uhs}/reports"),
        &uhs,
        Some(&lagemeldung(
            "UHS Nord · Laptop 1",
            "Platz 4 belegt",
            "normal",
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["lagerelevant"], true, "{v}");

    for (einsatz, mid, absender, prioritaet) in [
        (l.einsatz, ea["id"].clone(), "EA Nord", "dringend"),
        (
            einsatz_uhs,
            v["id"].clone(),
            "UHS Nord · Laptop 1",
            "normal",
        ),
    ] {
        let (s, liste) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/situation/reports"),
            &admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{liste}");
        let liste = liste.as_array().unwrap();
        assert_eq!(liste.len(), 1, "{liste:?}");
        let z = &liste[0];
        assert_eq!(z["id"], mid);
        assert_eq!(z["meldung_absender"], absender);
        assert_eq!(z["meldungsart"], "lagemeldung");
        assert_eq!(z["prioritaet"], prioritaet);
        assert_eq!(z["meldung_status"], "neu");
        assert_eq!(z["is_von_geraet"], true, "{z}");
        assert_eq!(z["is_neu"], true);
    }

    // Keine Lage-Routen am Gerät.
    let mid = ea["id"].as_i64().unwrap();
    for (methode, pfad, body) in [
        (
            "GET",
            format!("/api/incidents/{}/situation/reports", l.einsatz),
            None,
        ),
        (
            "POST",
            format!("/api/incidents/{}/reports/{mid}/situation-seen", l.einsatz),
            Some("{}".to_string()),
        ),
        (
            "POST",
            format!("/api/incidents/{}/situation/seen", l.einsatz),
            Some(json!({ "meldung_ids": [mid] }).to_string()),
        ),
    ] {
        let (s, _) = anfrage(&app, methode, &pfad, &abschnitt, body.as_deref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "Gerät {methode} {pfad}");
    }
}

#[tokio::test]
async fn abschnittsgeraet_sieht_gefahrenzonen_aber_keine_bezirke() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = abschnittsgeraet(&app, &admin, l.einsatz, l.nord).await;
    let zonen = format!("/api/incidents/{}/zones", l.einsatz);
    for typ in ["absperrbereich", "evakuierungsbezirk", "freie_skizze"] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &zonen,
            &admin,
            Some(&json!({"typ": typ, "geometrie_typ": "Polygon", "geometrie": ZONE_POLY})),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{typ}: {v}");
    }
    let (s, v) = anfrage(&app, "GET", &zonen, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(namen(&v, "typ"), ["absperrbereich"]);
    let (_, v) = anfrage(&app, "GET", &zonen, &admin, None).await;
    assert_eq!(
        v.as_array().unwrap().len(),
        3,
        "die Einsatzleitung sieht alle"
    );
}

/// Widerruf beendet auch ein Abschnittsgerät sofort.
#[tokio::test]
async fn widerrufenes_abschnittsgeraet_verliert_jeden_zugriff() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (id, geraet) = abschnittsgeraet(&app, &admin, l.einsatz, l.nord).await;
    let einheiten = format!("/api/incidents/{}/units", l.einsatz);
    let (s, _) = anfrage(&app, "GET", &einheiten, &geraet, None).await;
    assert_eq!(s, StatusCode::OK);
    widerrufen(&app, &admin, l.einsatz, id).await;
    let (s, _) = anfrage(&app, "GET", &einheiten, &geraet, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn kein_koppeln_am_abgeschlossenen_einsatz() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);

    let (s, _) = anlegen(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
}

// ---------- Code ----------

#[tokio::test]
async fn code_einloesen_gibt_eine_geraetesitzung() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (id, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "uhs-tablet", "uhs_id": uhs, "bezeichnung": "Tablet 1"}),
    )
    .await;
    assert_eq!(code.len(), 8);

    // Kleinschreibung und Bindestrich stören nicht.
    let eingabe = format!("{}-{}", &code[..4], &code[4..]).to_lowercase();
    let a = koppeln(&app, &eingabe, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    assert_eq!(a.body["ansicht"], "uhs-tablet");
    let geraet = a.cookie.unwrap();

    let (s, v) = me(&app, &geraet).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v["geraet"]["kopplung_id"], id);
    assert_eq!(v["geraet"]["einsatz_id"], einsatz);
    assert_eq!(v["geraet"]["uhs_id"], uhs);
    assert_eq!(v["geraet"]["stelle"], "UHS Nord");
    assert_eq!(v["geraet"]["bezeichnung"], "Tablet 1");
    assert_eq!(v["anzeigename"], "UHS Nord · Tablet 1");

    // Eine Person sieht `geraet: null`.
    let (_, v) = me(&app, &admin).await;
    assert!(v["geraet"].is_null());

    // Die Übersicht zeigt die Kopplung als aktiv.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/devices"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v["kopplungen"][0]["status"], "aktiv");
    assert!(v["kopplungen"][0]["gekoppelt_at"].is_string());
}

#[tokio::test]
async fn code_gilt_nur_einmal() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (id, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    assert_eq!(koppeln(&app, &code, None).await.status, StatusCode::OK);
    let zweites = koppeln(&app, &code, None).await;
    assert_eq!(zweites.status, StatusCode::UNAUTHORIZED);
    assert!(zweites.cookie.is_none());
    let sitzungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM session WHERE kopplung_id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(sitzungen, 1, "keine zweite Sitzung");
}

#[tokio::test]
async fn falscher_und_abgelaufener_code_antworten_gleich() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    sqlx::query("UPDATE geraet_kopplungscode SET laeuft_ab_at = datetime('now', '-1 minute')")
        .execute(&pool)
        .await
        .unwrap();

    let abgelaufen = koppeln(&app, &code, None).await;
    let unbekannt = koppeln(&app, "ZZZZZZZZ", None).await;
    let unform = koppeln(&app, "kurz", None).await;
    for a in [&abgelaufen, &unbekannt, &unform] {
        assert_eq!(a.status, StatusCode::UNAUTHORIZED);
        assert!(a.cookie.is_none());
    }
    assert_eq!(abgelaufen.body, unbekannt.body);
    assert_eq!(unbekannt.body, unform.body);
}

#[tokio::test]
async fn zu_viele_fehlversuche_sperren_die_adresse() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    // Eigene Adresse, damit parallele Tests die globale Sperre nicht teilen.
    let peer: SocketAddr = "203.0.113.92:40000".parse().unwrap();
    for i in 0..10 {
        let a = koppeln(&app, "ZZZZZZZZ", Some(peer)).await;
        assert_eq!(a.status, StatusCode::UNAUTHORIZED, "Versuch {i}");
    }
    let a = koppeln(&app, &code, Some(peer)).await;
    assert_eq!(
        a.status,
        StatusCode::TOO_MANY_REQUESTS,
        "auch für einen richtigen Code"
    );
    // Der Code ist nicht verbraucht: von einer anderen Adresse gilt er.
    let frei: SocketAddr = "203.0.113.93:40000".parse().unwrap();
    assert_eq!(
        koppeln(&app, &code, Some(frei)).await.status,
        StatusCode::OK
    );
}

/// AUTH-12: Fehlversuche am Kopplungscode zählen in einem eigenen Zähler. Zehn erfundene Codes
/// sperren das Koppeln dieser Quelle, nicht die Passwort-Anmeldung eines Menschen hinter
/// derselben Adresse (Gäste-WLAN der Wache). Mutationsprobe: zählt `koppeln` wieder in die
/// Anmeldesperre, antwortet der Login mit 429.
#[tokio::test]
async fn falsche_kopplungscodes_sperren_die_passwort_anmeldung_nicht() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let peer: SocketAddr = "203.0.113.97:40000".parse().unwrap();
    for i in 0..10 {
        let a = koppeln(&app, "ZZZZZZZZ", Some(peer)).await;
        assert_eq!(a.status, StatusCode::UNAUTHORIZED, "Versuch {i}");
    }
    assert_eq!(
        koppeln(&app, "ZZZZZZZZ", Some(peer)).await.status,
        StatusCode::TOO_MANY_REQUESTS,
        "das Koppeln selbst ist gesperrt"
    );

    let mut req = Request::builder()
        .method("POST")
        .uri("/api/auth/login")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            json!({ "benutzername": "admin", "passwort": "startpw12" }).to_string(),
        ))
        .unwrap();
    req.extensions_mut().insert(ConnectInfo(peer));
    let status = app.clone().oneshot(req).await.unwrap().status();
    assert_eq!(
        status,
        StatusCode::OK,
        "Passwort-Anmeldung derselben Quelle"
    );
}

#[tokio::test]
async fn neuer_code_beendet_das_alte_geraet() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (id, erstes) = tablet(&app, &admin, einsatz, uhs).await;

    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/devices/{id}/code"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    // Bis zur Einlösung arbeitet das alte Gerät weiter.
    assert_eq!(me(&app, &erstes).await.0, StatusCode::OK);

    let zweites = koppeln(&app, v["code"]["code"].as_str().unwrap(), None).await;
    assert_eq!(zweites.status, StatusCode::OK);
    assert_eq!(me(&app, &erstes).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(me(&app, &zweites.cookie.unwrap()).await.0, StatusCode::OK);
}

// ---------- Ende der Kopplung ----------

#[tokio::test]
async fn abgelaufene_kopplung_ist_401() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (id, geraet) = tablet(&app, &admin, einsatz, uhs).await;
    assert_eq!(me(&app, &geraet).await.0, StatusCode::OK);

    sqlx::query(
        "UPDATE geraet_kopplung SET laeuft_ab_at = datetime('now', '-1 minute') WHERE id = ?",
    )
    .bind(id)
    .execute(&pool)
    .await
    .unwrap();
    assert_eq!(me(&app, &geraet).await.0, StatusCode::UNAUTHORIZED);
    let (_, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/devices"),
        &admin,
        None,
    )
    .await;
    assert_eq!(v["kopplungen"][0]["status"], "abgelaufen");
}

#[tokio::test]
async fn verlaengern_hebt_das_ende_an() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (id, _) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    let ende = (chrono::Utc::now() + chrono::Duration::hours(48))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/devices/{id}/extend"),
        &admin,
        Some(&json!({"laeuft_ab_at": ende})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["laeuft_ab_at"], ende);

    let zu_weit = (chrono::Utc::now() + chrono::Duration::hours(80))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string();
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/devices/{id}/extend"),
        &admin,
        Some(&json!({"laeuft_ab_at": zu_weit})),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn einsatzabschluss_beendet_jede_kopplung() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (_, geraet) = tablet(&app, &admin, einsatz, uhs).await;
    let mut strom = live_geraet(&app, &geraet, einsatz).await;

    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert!(
        strom_endet(&mut strom).await,
        "Live-Kanal endet mit dem Abschluss"
    );
    assert_eq!(me(&app, &geraet).await.0, StatusCode::UNAUTHORIZED);
}

/// Öffnet den Live-Kanal eines Geräts und liefert den offenen Body.
async fn live_geraet(app: &axum::Router, cookie: &str, einsatz: i64) -> Body {
    let resp = common::live_oeffnen(app, cookie, einsatz).await;
    resp.into_body()
}

/// Liest den Strom, bis er endet (`true`) oder 3 s lang offen bleibt (`false`). Gelesene
/// Ereignisnamen landen in `ereignisse`.
async fn strom_lesen(body: &mut Body, ereignisse: &mut Vec<String>, frist: Duration) -> bool {
    use http_body_util::BodyExt;
    let ende = tokio::time::Instant::now() + frist;
    loop {
        let rest = ende.saturating_duration_since(tokio::time::Instant::now());
        match tokio::time::timeout(rest, std::pin::Pin::new(&mut *body).frame()).await {
            Err(_) => return false,
            Ok(None) => return true,
            Ok(Some(Err(_))) => return true,
            Ok(Some(Ok(frame))) => {
                if let Some(daten) = frame.data_ref() {
                    for zeile in String::from_utf8_lossy(daten).lines() {
                        if let Some(name) = zeile.strip_prefix("event:") {
                            ereignisse.push(name.trim().to_string());
                        }
                    }
                }
            }
        }
    }
}

async fn strom_endet(body: &mut Body) -> bool {
    strom_lesen(body, &mut Vec::new(), Duration::from_secs(3)).await
}

#[tokio::test]
async fn widerruf_schliesst_den_offenen_kanal_und_sperrt_die_naechste_anfrage() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (id, geraet) = tablet(&app, &admin, einsatz, uhs).await;
    let (_, monitor_code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    let monitor = koppeln(&app, &monitor_code, None).await.cookie.unwrap();

    let mut strom = live_geraet(&app, &geraet, einsatz).await;
    let mut monitor_strom = live_geraet(&app, &monitor, einsatz).await;
    // Der Strom ist offen, solange niemand widerruft.
    assert!(!strom_lesen(&mut strom, &mut Vec::new(), Duration::from_millis(300)).await);

    widerrufen(&app, &admin, einsatz, id).await;
    assert!(
        strom_endet(&mut strom).await,
        "der Server schließt den Kanal"
    );
    assert_eq!(me(&app, &geraet).await.0, StatusCode::UNAUTHORIZED);

    // Das andere Gerät arbeitet weiter.
    assert!(
        !strom_lesen(
            &mut monitor_strom,
            &mut Vec::new(),
            Duration::from_millis(300)
        )
        .await,
        "der Kanal des Monitors bleibt offen"
    );
    assert_eq!(me(&app, &monitor).await.0, StatusCode::OK);

    // Ein zweiter Widerruf ändert nichts und schreibt keinen zweiten Eintrag.
    widerrufen(&app, &admin, einsatz, id).await;
    let widerrufe = system_etb_inhalte(&app, &admin, einsatz)
        .await
        .into_iter()
        .filter(|t| t.contains("widerrufen"))
        .count();
    assert_eq!(widerrufe, 1);
}

#[tokio::test]
async fn live_kanal_des_tablets_traegt_kein_etb() {
    let (app, pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (_, geraet) = tablet(&app, &admin, einsatz, uhs).await;

    let mut tablet_strom = live_geraet(&app, &geraet, einsatz).await;
    let mut admin_strom = live_geraet(&app, &admin, einsatz).await;
    let etb_id: i64 = sqlx::query_scalar("SELECT MAX(id) FROM etb_eintrag WHERE einsatz_id = ?")
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();
    live.publiziere(einsatz, etb_id);

    let mut beim_admin = Vec::new();
    strom_lesen(
        &mut admin_strom,
        &mut beim_admin,
        Duration::from_millis(500),
    )
    .await;
    assert!(
        beim_admin.iter().any(|e| e == "etb"),
        "Gegenprobe: {beim_admin:?}"
    );
    let mut beim_tablet = Vec::new();
    strom_lesen(
        &mut tablet_strom,
        &mut beim_tablet,
        Duration::from_millis(500),
    )
    .await;
    assert!(!beim_tablet.iter().any(|e| e == "etb"), "{beim_tablet:?}");
}

// ---------- Schranke ----------

#[tokio::test]
async fn geraet_erreicht_nur_gelistete_routen_seines_einsatzes() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen_mit(&app, &admin, "Anderer").await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (_, geraet) = tablet(&app, &admin, einsatz, uhs).await;

    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Einsatzkopf ist gelistet");

    for (methode, uri) in [
        ("GET", format!("/api/incidents/{einsatz}/etb")),
        ("GET", format!("/api/incidents/{einsatz}/devices")),
        ("GET", format!("/api/incidents/{einsatz}/module-defaults")),
        ("GET", "/api/incidents".to_string()),
        ("GET", "/api/users".to_string()),
        ("POST", format!("/api/incidents/{einsatz}/close")),
        ("GET", "/api/live".to_string()),
    ] {
        let (s, _) = anfrage(&app, methode, &uri, &geraet, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{methode} {uri}");
    }

    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{anderer}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "anderer Einsatz");
}

/// LLH-1492: Die eigenen Anträge am Spiegel liest jede Ansicht (Band in der Gerätehülle), nur im
/// eigenen Einsatz. Verwerfen darf jede Ansicht außer dem Lagemonitor, der nie schreibt.
#[tokio::test]
async fn geraet_liest_die_antraege_seines_einsatzes() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen_mit(&app, &admin, "Anderer").await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (_, tablet) = tablet(&app, &admin, einsatz, uhs).await;
    let (_, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    let monitor = koppeln(&app, &code, None)
        .await
        .cookie
        .expect("Sitzungscookie");

    for (wer, cookie) in [("Tablet", &tablet), ("Lagemonitor", &monitor)] {
        let (s, v) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/requests"),
            cookie,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{wer}: {v}");
        let (s, _) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{anderer}/requests"),
            cookie,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{wer}: anderer Einsatz");
    }

    let verwerfen = format!("/api/incidents/{einsatz}/requests/999999");
    let (s, _) = anfrage(&app, "DELETE", &verwerfen, &monitor, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Lagemonitor verwirft nicht");
    let (s, v) = anfrage(&app, "DELETE", &verwerfen, &tablet, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "Tablet erreicht den Handler: {v}");
}

/// Absturzbericht (LLH-1822, Change `a12ms7g9-seitenzustaende`, D3; Spec `seiten-zustaende`,
/// „Absturz wird dem Server gemeldet“): Eine Gerätesitzung ist eine Sitzung, auch die Gerätehülle
/// meldet ihre Abstürze. `CurrentUser` lässt Geräte nur auf die Routen in `geraet::ALLE_GERAETE`;
/// ohne Eintrag dort wäre der Bericht 403 und still verloren. Der Lagemonitor schreibt sonst
/// nichts, den Bericht darf er trotzdem senden.
#[tokio::test]
async fn ein_bericht_aus_einer_geraetesitzung_wird_mit_204_angenommen() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;

    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/client-errors",
        &monitor,
        Some(&json!({
            "route": "/geraet/lagemonitor",
            "version": "1.2.3",
            "meldung": "kaputt",
            "stack": "Error: kaputt",
        })),
    )
    .await;

    assert_eq!(s, StatusCode::NO_CONTENT, "{v:?}");
}

/// LFH-1072: der Kachel-Proxy verlangt eine Sitzung; jedes gekoppelte Gerät besteht sie, gleich
/// welche Ansicht. Die Kachel außerhalb des Rasters ist 204 ohne Abruf, die unbekannte Quelle 404.
#[tokio::test]
async fn geraet_erreicht_den_kachel_proxy() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (_, uhs_tablet) = tablet(&app, &admin, einsatz, uhs).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;

    for geraet in [&uhs_tablet, &monitor] {
        let (s, _) = anfrage(
            &app,
            "GET",
            "/api/map/proxy/999/raster/64/0/0",
            geraet,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::NO_CONTENT);
        let (s, _) = anfrage(&app, "GET", "/api/map/proxy/999/style.json", geraet, None).await;
        assert_eq!(s, StatusCode::NOT_FOUND);
    }
}

/// LLH-2574: die Ortssuche ohne Einsatz gilt für jedes angemeldete Konto, aber nicht für ein
/// gekoppeltes Gerät: sie steht in keiner Routenliste.
#[tokio::test]
async fn geraet_erreicht_die_ortssuche_ohne_einsatz_nicht() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (_, uhs_tablet) = tablet(&app, &admin, einsatz, uhs).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;

    for geraet in [&uhs_tablet, &monitor] {
        let (s, _) = anfrage(
            &app,
            "GET",
            "/api/place-search?q=Hauptstrasse",
            geraet,
            None,
        )
        .await;
        assert!(
            s == StatusCode::FORBIDDEN || s == StatusCode::NOT_FOUND,
            "Gerät darf nicht suchen: {s}"
        );
    }
}

#[tokio::test]
async fn modulfreigaben_des_geraets_folgen_der_ansicht() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (_, geraet) = tablet(&app, &admin, einsatz, uhs).await;

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/module-access"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    // Antwort: Modul-Key → Freigabe.
    let sichtbar: Vec<&String> = v
        .as_object()
        .unwrap()
        .iter()
        .filter(|(_, f)| f["sichtbar"] == true)
        .map(|(k, _)| k)
        .collect();
    assert!(!sichtbar.is_empty(), "{v}");
    for m in sichtbar {
        assert!(
            // Material seit LLH-2536 (Reiter „Material“ der eigenen UHS), `meldungen` für
            // „Nachschub melden“ und „Ausfall melden“ (LLH-2538).
            ["unfallhilfsstellen", "personen", "material", "meldungen"].contains(&m.as_str()),
            "Modul {m} gehört nicht zum Tablet: {v}"
        );
    }
}

#[tokio::test]
async fn modulfreigabe_sperrt_zusaetzlich() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (_, geraet) = tablet(&app, &admin, einsatz, uhs).await;

    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/personen"),
        &admin,
        Some(&json!({"sichtbar": true, "benoetigte_rolle": "fuehrungskraft"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (_, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/module-access"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(v["personen"]["zugriff"], false, "{v}");
    assert_eq!(v["unfallhilfsstellen"]["zugriff"], true, "{v}");

    // Die Kopplungsmaske nennt die Sperre vorab.
    let (_, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/devices"),
        &admin,
        None,
    )
    .await;
    let tablet = v["sperren"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["ansicht"] == "uhs-tablet")
        .unwrap();
    assert_eq!(tablet["gesperrte_module"], json!(["personen"]));
}

/// LFH-1150 (design.md D4): Ein Gerät zählt nicht als Führung im Einsatz, obwohl das Tablet als
/// Führungspersonal schreibt. Liste, Freigabe und Kopplungsmaske sagen dasselbe.
#[tokio::test]
async fn einsatzfuehrung_sperrt_das_geraet() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (_, geraet) = tablet(&app, &admin, einsatz, uhs).await;

    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/personen"),
        &admin,
        Some(&json!({"sichtbar": true, "benoetigte_rolle": "einsatzfuehrung"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (_, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/module-access"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(v["personen"]["zugriff"], false, "{v}");

    let (_, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/devices"),
        &admin,
        None,
    )
    .await;
    let tablet = v["sperren"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["ansicht"] == "uhs-tablet")
        .unwrap();
    assert_eq!(tablet["gesperrte_module"], json!(["personen"]));
}

// ---------- Gerätekonto ----------

#[tokio::test]
async fn geraetekonto_ist_keine_person() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (id, _) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    let (konto, benutzername) = geraetekonto(&pool, id).await;

    let (s, v) = anfrage(&app, "GET", "/api/users", &admin, None).await;
    assert_eq!(s, StatusCode::OK);
    assert!(
        v.as_array().unwrap().iter().all(|b| b["id"] != konto),
        "Benutzerliste ohne Gerätekonto: {v}"
    );
    for (methode, uri, body) in [
        (
            "PATCH",
            format!("/api/users/{konto}"),
            Some(r#"{"anzeigename":"X"}"#),
        ),
        ("POST", format!("/api/users/{konto}/deactivate"), None),
        ("POST", format!("/api/users/{konto}/totp/reset"), None),
        (
            "PUT",
            format!("/api/incidents/{einsatz}/members/{konto}"),
            Some(r#"{"einsatz_rolle":"fuehrungspersonal"}"#),
        ),
    ] {
        let (s, v) = anfrage(&app, methode, &uri, &admin, body).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{methode} {uri}: {v}");
    }

    // Passwortanmeldung scheitert wie mit falschem Passwort.
    let falsch = anfrage(
        &app,
        "POST",
        "/api/auth/login",
        "",
        Some(&json!({"benutzername": "admin", "passwort": "falsch"}).to_string()),
    )
    .await;
    let geraet = anfrage(
        &app,
        "POST",
        "/api/auth/login",
        "",
        Some(&json!({"benutzername": benutzername, "passwort": "irgendwas"}).to_string()),
    )
    .await;
    assert_eq!(geraet.0, StatusCode::UNAUTHORIZED);
    assert_eq!(geraet, falsch);
}

// ---------- Audit ----------

#[tokio::test]
async fn kopplung_ist_auditiert() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (id, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "uhs-tablet", "uhs_id": uhs, "bezeichnung": "Tablet 1"}),
    )
    .await;
    let (konto, _) = geraetekonto(&pool, id).await;
    let peer: SocketAddr = "203.0.113.94:40000".parse().unwrap();
    sqlx::query("DELETE FROM auth_audit")
        .execute(&pool)
        .await
        .unwrap();

    assert_eq!(
        koppeln(&app, "ZZZZZZZZ", Some(peer)).await.status,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        koppeln(&app, &code, Some(peer)).await.status,
        StatusCode::OK
    );
    // Die Gerätesitzung merkt sich ihren Weg wie die der Personen (LFH-1152).
    let weg: Option<String> =
        sqlx::query_scalar("SELECT anmeldeweg FROM session WHERE benutzer_id = ?")
            .bind(konto)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(weg.as_deref(), Some("geraetecode"));
    widerrufen(&app, &admin, einsatz, id).await;

    let audit: Vec<(String, String, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT ereignis, provider, benutzer_id, peer_ip FROM auth_audit ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    let ip = Some("203.0.113.94".to_string());
    assert_eq!(
        audit,
        [
            (
                "login_fehlgeschlagen".into(),
                "geraetecode".into(),
                None,
                ip.clone()
            ),
            ("login_ok".into(), "geraetecode".into(), Some(konto), ip),
        ]
    );

    let spur: Vec<String> = sqlx::query_scalar(
        "SELECT ereignis FROM geraet_kopplung_ereignis WHERE kopplung_id = ? ORDER BY id",
    )
    .bind(id)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        spur,
        ["angelegt", "code_ausgestellt", "eingeloest", "widerrufen"]
    );

    let (_, etb) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        &admin,
        None,
    )
    .await;
    let system: Vec<(&str, &str)> = etb
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e["typ"] == "system")
        .map(|e| {
            (
                e["inhalt"].as_str().unwrap(),
                e["erfasser_name"].as_str().unwrap(),
            )
        })
        .collect();
    let finde = |wort: &str| {
        system
            .iter()
            .find(|(t, _)| t.contains("UHS Nord · Tablet 1") && t.contains(wort))
            .unwrap_or_else(|| panic!("kein ETB-Eintrag „{wort}“: {system:?}"))
    };
    finde("angelegt");
    assert_eq!(
        finde("gekoppelt").1,
        "UHS Nord · Tablet 1",
        "Erfasser ist das Gerät"
    );
    assert!(finde("widerrufen").0.contains("widerrufen von"));
}

// ---------- Stellenbindung (Subtask UHS-Tablet) ----------

/// Zwei aktive UHS und ein Tablet der ersten: `(einsatz, nord, sued, tablet-cookie)`.
async fn zwei_uhs_mit_tablet(app: &axum::Router, admin: &str) -> (i64, i64, i64, String) {
    let einsatz = einsatz_anlegen(app, admin).await;
    let nord = uhs_anlegen(app, admin, einsatz, "UHS Nord").await;
    let sued = uhs_anlegen(app, admin, einsatz, "UHS Süd").await;
    let (_, geraet) = tablet(app, admin, einsatz, nord).await;
    (einsatz, nord, sued, geraet)
}

/// Person mit Eintritt in `uhs` (Aufnahme in einem Schritt), angelegt von `cookie`.
async fn person_in(app: &axum::Router, cookie: &str, einsatz: i64, uhs: Option<i64>) -> Value {
    let mut body = json!({"name": "Muster", "vorname": "Max"});
    if let Some(u) = uhs {
        body["uhs_id"] = json!(u);
    }
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        cookie,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v
}

/// LLH-1572 (design.md D6): ein leichter Fall am Tablet geht in die eigene UHS und gleich wieder
/// hinaus, er bleibt in der Liste des Tablets („ausgetreten“, entlassen) und trägt die Maßnahmen.
#[tokio::test]
async fn tablet_erfasst_leichten_fall_in_der_eigenen_uhs() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        Some(&json!({
            "status": "betroffen",
            "anlass": "verletzung",
            "massnahmen": ["wundversorgung"],
            "entlassen": true,
            "antreff_ort": "UHS Nord",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["aktuelle_verbleib_art"], "entlassung");
    assert!(v["aktuelle_uhs_id"].is_null(), "{v}");
    let pid = v["id"].as_i64().unwrap();

    let (s, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    let ids: Vec<i64> = liste
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["id"].as_i64().unwrap())
        .collect();
    assert_eq!(ids, vec![pid], "der leichte Fall lag in der eigenen UHS");
    let (s, d) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{pid}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{d}");
    assert_eq!(d["massnahmen"][0]["art"], "wundversorgung");
    assert_eq!(d["aufenthalt"], Value::Null, "ausgetreten aus UHS {nord}");
}

#[tokio::test]
async fn tablet_bekommt_rettungsmittel_nur_aus_verbleiben_der_eigenen_uhs() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    for (uhs, rettungsmittel) in [(nord, "KTW Nord"), (sued, "KTW Süd")] {
        let p = person_in(&app, &admin, einsatz, Some(uhs)).await;
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/persons/{}/whereabouts", p["id"]),
            &admin,
            Some(&json!({ "art": "transport", "transport_durch": "fremd",
                          "transportmittel": rettungsmittel })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/transport-means"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        v["bisher"],
        json!(["KTW Nord"]),
        "Freitexte nur aus Verbleiben der eigenen Personen"
    );
}

/// LLH-2551: Das UHS-Tablet liest die Krankenhäuser des Katalogs als Vorschläge für das Ziel eines
/// Transports über die einsatzbezogene Route; den Katalog der Organisation selbst erreicht es nicht.
#[tokio::test]
async fn tablet_liest_krankenhaeuser_am_einsatz_nicht_den_org_katalog() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/external-agencies",
        &admin,
        Some(
            &json!({ "bezeichnung": "Klinikum Nord", "art": "krankenhaus",
                      "fachrichtungen": ["unfallchirurgie"] }),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/hospitals"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v[0]["name"], "Klinikum Nord");
    assert_eq!(v[0]["specialties"], json!(["unfallchirurgie"]));
    let (s, _) = anfrage(&app, "GET", "/api/external-agencies", &geraet, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

/// LLH-2198/LLH-2247 (M5): Die UHS-Ansicht des Tablets trägt das Modul Personen, also nennt
/// das UHS-Detail die Person der Belegung (`person_id`); ohne dieses Recht fiele sie weg.
#[tokio::test]
async fn tablet_sieht_die_person_der_belegung_im_uhs_detail() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let person = person_in(&app, &admin, einsatz, Some(nord)).await;

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs/{nord}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let belegungen = v["belegungen"].as_array().expect("Belegungen");
    assert!(!belegungen.is_empty(), "{v}");
    assert!(
        belegungen.iter().all(|b| b["person_id"] == person["id"]),
        "Person der Belegung fehlt: {v}"
    );
}

#[tokio::test]
async fn tablet_kennt_nur_die_eigene_uhs() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ids: Vec<i64> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|u| u["id"].as_i64().unwrap())
        .collect();
    assert_eq!(ids, vec![nord], "UHS-Liste nur mit der eigenen UHS");

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs/{nord}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["material"], json!([]), "Das Tablet liest kein Material");

    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs/{sued}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremde UHS");

    // Der Personenzähler zählt den ganzen Einsatz und fehlt deshalb am Tablet.
    person_in(&app, &admin, einsatz, Some(sued)).await;
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/module-counts"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v.get("personen").is_none(), "{v}");
}

#[tokio::test]
async fn tablet_setzt_verfuegbarkeit_aber_bearbeitet_den_grundriss_nicht() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let platz = |uhs: i64| {
        let app = app.clone();
        let admin = admin.clone();
        async move {
            let (s, v) = anfrage_json(
                &app,
                "POST",
                &format!("/api/incidents/{einsatz}/uhs/{uhs}/seats"),
                &admin,
                Some(&json!({"typ": "bett", "bezeichnung": "B1"})),
            )
            .await;
            assert_eq!(s, StatusCode::CREATED, "{v}");
            v["id"].as_i64().unwrap()
        }
    };
    let platz_nord = platz(nord).await;
    let platz_sued = platz(sued).await;

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{nord}/seats"),
        &geraet,
        Some(&json!({"typ": "bett", "bezeichnung": "B2"})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Grundriss bearbeiten: {v}");

    let verfuegbarkeit =
        |uhs: i64, pid: i64| format!("/api/incidents/{einsatz}/uhs/{uhs}/seats/{pid}/availability");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &verfuegbarkeit(nord, platz_nord),
        &geraet,
        Some(&json!({"verfuegbarkeit": "gesperrt"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "eigene UHS: {v}");
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &verfuegbarkeit(sued, platz_sued),
        &geraet,
        Some(&json!({"verfuegbarkeit": "gesperrt"})),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremde UHS");
}

#[tokio::test]
async fn aufnahme_am_tablet_steht_im_eingang_der_eigenen_uhs() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;

    // Ohne Angabe bucht der Server in die eigene UHS, im selben Schritt.
    let p = person_in(&app, &geraet, einsatz, None).await;
    assert_eq!(p["aktuelle_uhs_id"], json!(nord), "{p}");
    assert_eq!(
        p["aktueller_platz_id"],
        Value::Null,
        "Eingang ohne Platz: {p}"
    );

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert!(
        v.as_array().unwrap().iter().any(|x| x["id"] == p["id"]),
        "in der Patientenliste des Tablets: {v}"
    );

    // Den Anlass der Hilfeleistung setzt das Tablet an Personen der eigenen UHS (LLH-1566).
    let pid = p["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/reason"),
        &geraet,
        Some(&json!({"anlass": "hitze_kaelte"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    // Eine andere UHS lässt das Tablet nicht zu.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        Some(&json!({"name": "Fremd", "uhs_id": sued})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
}

#[tokio::test]
async fn aufnahme_scheitert_ganz_wenn_der_eintritt_scheitert() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{nord}/status"),
        &admin,
        Some(&json!({"status": "aufgeloest"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let vorher: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_person WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        Some(&json!({"name": "Muster"})),
    )
    .await;
    assert!(
        s.is_client_error(),
        "aufgelöste UHS nimmt niemanden auf: {s} {v}"
    );
    let nachher: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_person WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(nachher, vorher, "keine Person ohne Eintritt");
}

/// Die Druckansicht einer Person gibt es am Gerät nicht (LLH-1120, Spec `druck-dokumente`): die
/// Route steht in keiner Routenliste, das Tablet erhält 403 und schreibt keinen Druck-Eintrag.
#[tokio::test]
async fn tablet_oeffnet_keine_druckansicht_der_person() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let eigen = person_in(&app, &admin, einsatz, Some(nord)).await;
    let pid = eigen["id"].as_i64().unwrap();
    let basis = format!("/api/incidents/{einsatz}/persons/{pid}");
    let (s, v) = anfrage_json(&app, "GET", &basis, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "Vorbedingung: das Detail liest es: {v}");
    let (s, v) = anfrage_json(&app, "GET", &format!("{basis}/print"), &geraet, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    let druck: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM person_zugriff_audit WHERE einsatz_id = ? AND art = 'druck'",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(druck, 0);
}

#[tokio::test]
async fn person_der_anderen_uhs_ist_fuer_das_tablet_404() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let fremd = person_in(&app, &admin, einsatz, Some(sued)).await;
    let ohne = person_in(&app, &admin, einsatz, None).await;

    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(liste, json!([]), "keine fremde Person in der Liste");

    for p in [&fremd, &ohne] {
        let pid = p["id"].as_i64().unwrap();
        let basis = format!("/api/incidents/{einsatz}/persons/{pid}");
        for (methode, uri, body) in [
            ("GET", basis.clone(), None),
            ("PATCH", basis.clone(), Some(json!({"name": "X"}))),
            (
                "POST",
                format!("{basis}/triage"),
                Some(json!({"kategorie": "sk2"})),
            ),
            (
                "POST",
                format!("{basis}/whereabouts"),
                Some(json!({"art": "entlassung"})),
            ),
            ("POST", format!("{basis}/notes"), Some(json!({"text": "x"}))),
            (
                "POST",
                format!("{basis}/reason"),
                Some(json!({"anlass": "intoxikation"})),
            ),
            (
                "POST",
                format!("{basis}/uhs-occupancy"),
                Some(json!({"art": "austritt"})),
            ),
        ] {
            let (s, v) = anfrage_json(&app, methode, &uri, &geraet, body.as_ref()).await;
            assert_eq!(s, StatusCode::NOT_FOUND, "{methode} {uri}: {v}");
        }
    }
}

#[tokio::test]
async fn tablet_bucht_nicht_in_eine_fremde_uhs() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let p = person_in(&app, &geraet, einsatz, None).await;
    let pid = p["id"].as_i64().unwrap();

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/uhs-occupancy"),
        &geraet,
        Some(&json!({"art": "wechsel", "uhs_id": sued})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Wechsel in die UHS Süd: {v}");

    // Die Einsatzleitung verlegt die Person; danach nimmt das Tablet sie nicht mehr heraus.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/uhs-occupancy"),
        &admin,
        Some(&json!({"art": "wechsel", "uhs_id": sued})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/uhs-occupancy"),
        &geraet,
        Some(&json!({"art": "austritt"})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Austritt aus der UHS Süd: {v}");
}

#[tokio::test]
async fn tablet_traegt_den_verbleib_nach_dem_austritt_ein() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let p = person_in(&app, &geraet, einsatz, None).await;
    let pid = p["id"].as_i64().unwrap();

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/uhs-occupancy"),
        &geraet,
        Some(&json!({"art": "austritt"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Austritt aus der eigenen UHS: {v}");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/whereabouts"),
        &geraet,
        Some(&json!({"art": "transport", "ziel": "KH Mitte"})),
    )
    .await;
    assert!(s.is_success(), "Verbleib nach Austritt: {s} {v}");
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{pid}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["abgleiche"], json!([]), "kein Abgleich am Gerät");
}

// ---------- UHS-Laptop (Subtask LFH-1025) ----------

/// Ein gekoppelter UHS-Laptop: Geräte-Cookie.
async fn laptop(app: &axum::Router, cookie: &str, einsatz: i64, uhs: i64) -> String {
    let (_, code) = kopplung(
        app,
        cookie,
        einsatz,
        json!({"ansicht": "uhs-laptop", "uhs_id": uhs, "bezeichnung": "Laptop 1"}),
    )
    .await;
    let a = koppeln(app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    a.cookie.expect("Sitzungscookie")
}

#[tokio::test]
async fn laptop_bearbeitet_grundriss_und_stammdaten_der_eigenen_uhs() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let geraet = laptop(&app, &admin, einsatz, nord).await;
    let plaetze = |uhs: i64| format!("/api/incidents/{einsatz}/uhs/{uhs}/seats");

    // Platz anlegen: Laptop ja, Tablet nein, fremde UHS 404.
    let neu = json!({"typ": "bett", "bezeichnung": "B1"});
    let (s, v) = anfrage_json(&app, "POST", &plaetze(nord), &geraet, Some(&neu)).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let platz = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(&app, "POST", &plaetze(nord), &tablet, Some(&neu)).await;
    assert_eq!(
        s,
        StatusCode::FORBIDDEN,
        "Tablet bearbeitet den Grundriss nicht"
    );
    let (s, _) = anfrage_json(&app, "POST", &plaetze(sued), &geraet, Some(&neu)).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremde UHS");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{}/bulk", plaetze(nord)),
        &geraet,
        Some(&json!({"typ": "bett", "menge": 2})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{}/{platz}", plaetze(nord)),
        &geraet,
        Some(&json!({"bezeichnung": "Liege 1"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("{}/{platz}", plaetze(nord)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);

    // Stammdaten der eigenen UHS, nicht der fremden.
    let stamm = json!({"standort": "Halle 2"});
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/uhs/{nord}"),
        &geraet,
        Some(&stamm),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["standort"], "Halle 2");
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/uhs/{sued}"),
        &geraet,
        Some(&stamm),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremde UHS");
}

#[tokio::test]
async fn laptop_wechselt_den_uhs_status_nicht() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _sued, _tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let geraet = laptop(&app, &admin, einsatz, nord).await;

    let verboten: [(&str, String, Option<Value>); 4] = [
        (
            "POST",
            format!("/api/incidents/{einsatz}/uhs/{nord}/status"),
            Some(json!({"status": "aufgeloest"})),
        ),
        (
            "DELETE",
            format!("/api/incidents/{einsatz}/uhs/{nord}"),
            None,
        ),
        (
            "POST",
            format!("/api/incidents/{einsatz}/uhs"),
            Some(json!({"typ": "behandlungsplatz", "bezeichnung": "UHS West"})),
        ),
        (
            "GET",
            format!("/api/incidents/{einsatz}/uhs/{nord}/attachments/accesses"),
            None,
        ),
    ];
    for (methode, pfad, body) in verboten {
        let (s, v) = anfrage_json(&app, methode, &pfad, &geraet, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{methode} {pfad}: {v}");
    }
}

#[tokio::test]
async fn laptop_liest_material_und_anhaenge_der_eigenen_uhs() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let geraet = laptop(&app, &admin, einsatz, nord).await;

    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/material",
        &admin,
        Some(
            &json!({"bezeichnung": "Wolldecke", "kategorie": "Betreuung", "art": "verbrauchsgut"}),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &admin,
        Some(&json!({"material_id": v["id"], "menge": 20})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{}", v["id"]),
        &admin,
        Some(&json!({"uhs_id": nord})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let detail = format!("/api/incidents/{einsatz}/uhs/{nord}");
    let (s, v) = anfrage(&app, "GET", &detail, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["material"].as_array().unwrap().len(), 1, "{v}");
    let (_, v) = anfrage(&app, "GET", &detail, &tablet, None).await;
    assert_eq!(v["material"], json!([]), "Tablet liest kein Material");

    let anhaenge = |uhs: i64| format!("/api/incidents/{einsatz}/uhs/{uhs}/attachments");
    let (s, v) = anfrage(&app, "GET", &anhaenge(nord), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, _) = anfrage(&app, "GET", &anhaenge(sued), &geraet, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremde UHS");
    let (s, _) = anfrage(&app, "GET", &anhaenge(nord), &tablet, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Tablet liest keine Anhänge");
}

/// Status eines `GET` auf das Plan-Bild (ohne JSON-Antwort).
async fn plan_bild_status(app: &axum::Router, cookie: &str, einsatz: i64, uhs: i64) -> StatusCode {
    app.clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/incidents/{einsatz}/uhs/{uhs}/plan/image"))
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
        .status()
}

/// LFH-999: das Tablet sieht den Plan seiner UHS, ändert ihn aber nicht; der Laptop setzt ihn.
#[tokio::test]
async fn tablet_sieht_den_plan_laptop_setzt_ihn() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let geraet = laptop(&app, &admin, einsatz, nord).await;
    let bild = png_bytes(40, 30);

    let (s, v) = plan_hochladen(&app, einsatz, nord, &geraet, "halle.png", &bild).await;
    assert_eq!(s, StatusCode::OK, "Laptop setzt den Plan: {v}");
    let (s, v) = plan_hochladen(&app, einsatz, sued, &admin, "halle.png", &bild).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, _) = plan_hochladen(&app, einsatz, sued, &geraet, "halle.png", &bild).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "Laptop: fremde UHS");

    assert_eq!(
        plan_bild_status(&app, &tablet, einsatz, nord).await,
        StatusCode::OK
    );
    assert_eq!(
        plan_bild_status(&app, &tablet, einsatz, sued).await,
        StatusCode::NOT_FOUND,
        "fremde UHS"
    );
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs/{nord}"),
        &tablet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["plan"]["bild_breite"], 40, "Detail trägt den Plan: {v}");

    let (s, _) = plan_hochladen(&app, einsatz, nord, &tablet, "halle.png", &bild).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Tablet hinterlegt nicht");
    let plan = format!("/api/incidents/{einsatz}/uhs/{nord}/plan");
    let (s, _) = anfrage(&app, "PATCH", &plan, &tablet, Some(r#"{"x":20}"#)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Tablet ändert nicht");
    let (s, _) = anfrage(&app, "DELETE", &plan, &tablet, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Tablet entfernt nicht");
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("{plan}/from-attachment"),
        &tablet,
        Some(r#"{"anhang_id":1}"#),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Tablet übernimmt nicht");
    let (s, v) = anfrage(&app, "PATCH", &plan, &geraet, Some(r#"{"x":20}"#)).await;
    assert_eq!(s, StatusCode::OK, "Laptop ändert: {v}");
}

#[tokio::test]
async fn laptop_meldet_und_liest_nur_eigene_meldungen() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _sued, tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let geraet = laptop(&app, &admin, einsatz, nord).await;
    let meldungen = format!("/api/incidents/{einsatz}/reports");
    let meldung = |inhalt: &str| {
        json!({
            "absender": "UHS Nord",
            "meldeweg": "persoenlich",
            "inhalt": inhalt,
            "ereigniszeit": "2026-10-04 10:00:00",
        })
    };

    let (s, v) = anfrage_json(&app, "POST", &meldungen, &admin, Some(&meldung("Lage"))).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &meldungen,
        &geraet,
        Some(&meldung("Decken knapp")),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    let (s, v) = anfrage(&app, "GET", &meldungen, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let inhalte: Vec<&str> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["inhalt"].as_str().unwrap())
        .collect();
    assert_eq!(inhalte, vec!["Decken knapp"], "nur die eigene Meldung");

    // Das Tablet liest seit LLH-2538 Meldungen, aber wie jedes Gerät nur die eigenen.
    let (s, v) = anfrage(&app, "GET", &meldungen, &tablet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v, json!([]), "Tablet sieht die Meldung des Laptops nicht");
}

/// LLH-2538: das UHS-Tablet meldet Nachschub an die Einsatzleitung (Entwurf LLH-2298, nur über
/// „Nachschub melden“ und „Ausfall melden“), liest nur die eigenen Meldungen, korrigiert keine und
/// legt nie eine Nachforderung an.
#[tokio::test]
async fn tablet_meldet_nachschub_aber_fordert_nicht_nach() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let meldungen = format!("/api/incidents/{einsatz}/reports");
    let meldung = |inhalt: &str| {
        json!({
            "absender": "UHS Nord · Tablet 1",
            "empfaenger": "Einsatzleitung",
            "meldeweg": "sonstige",
            "meldungsart": "sonstige",
            "prioritaet": "dringend",
            "inhalt": inhalt,
            "ereigniszeit": "2026-12-09 10:00:00",
        })
    };

    let (s, v) = anfrage_json(&app, "POST", &meldungen, &admin, Some(&meldung("Lage"))).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &meldungen,
        &tablet,
        Some(&meldung(
            "Nachschub UHS Nord:\n– Kühlkompressen: aufgebraucht (0 von 20)",
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["prioritaet"], "dringend");
    let mid = v["id"].as_i64().unwrap();

    let (s, v) = anfrage(&app, "GET", &meldungen, &tablet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let inhalte: Vec<&str> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["inhalt"].as_str().unwrap())
        .collect();
    assert_eq!(
        inhalte,
        vec!["Nachschub UHS Nord:\n– Kühlkompressen: aufgebraucht (0 von 20)"],
        "nur die eigene Meldung"
    );

    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("{meldungen}/{mid}"),
        &tablet,
        Some(&json!({ "prioritaet": "sofort" })),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Tablet korrigiert keine Meldung");
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        &tablet,
        Some(&json!({ "art": "Kühlkompressen", "menge": 20 })),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Tablet fordert nicht nach");
}

/// LLH-1066, D10: ein Gerät korrigiert keine Meldung, auch nicht die eigene; die Route steht in
/// keiner Routenliste.
#[tokio::test]
async fn laptop_korrigiert_auch_die_eigene_meldung_nicht() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _sued, _tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let geraet = laptop(&app, &admin, einsatz, nord).await;
    let meldung = json!({
        "absender": "UHS Nord",
        "meldeweg": "persoenlich",
        "inhalt": "Decken knapp",
        "ereigniszeit": "2026-10-04 10:00:00",
    });
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/reports"),
        &geraet,
        Some(&meldung),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let mid = v["id"].as_i64().unwrap();

    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/reports/{mid}"),
        &geraet,
        Some(&json!({ "meldungsart": "lagemeldung" })),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

/// LFH-940, D5: die Gerätebindung steht im SQL, nicht hinter dem LIMIT. Sonst wäre die erste
/// Seite der Abgeschlossenen für das Gerät leer, obwohl es eigene erledigte Meldungen hat.
#[tokio::test]
async fn laptop_blaettert_nur_durch_eigene_abgeschlossene_meldungen() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _sued, _tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let geraet = laptop(&app, &admin, einsatz, nord).await;
    let meldungen = format!("/api/incidents/{einsatz}/reports");
    let meldung = |inhalt: String| {
        json!({
            "absender": "UHS Nord",
            "meldeweg": "persoenlich",
            "inhalt": inhalt,
            "ereigniszeit": "2026-10-04 10:00:00",
        })
    };
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &meldungen,
        &geraet,
        Some(&meldung("Eigene".into())),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let eigene = v["id"].as_i64().unwrap();
    for i in 0..3 {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &meldungen,
            &admin,
            Some(&meldung(format!("Fremd {i}"))),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }
    // Die eigene ist am frühesten erledigt und läge ohne Bindung im SQL nicht auf Seite 1.
    sqlx::query(
        "UPDATE meldung SET status = 'erledigt', \
         erledigt_at = CASE WHEN id = ? THEN '2026-10-04 11:00:00' ELSE '2026-10-04 12:00:00' END \
         WHERE einsatz_id = ?",
    )
    .bind(eigene)
    .bind(einsatz)
    .execute(&pool)
    .await
    .unwrap();

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("{meldungen}?phase=abgeschlossen&limit=1"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let seite: Vec<i64> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["id"].as_i64().unwrap())
        .collect();
    assert_eq!(
        seite,
        vec![eigene],
        "erste Seite des Geräts trägt seine Meldung"
    );
}

async fn lagemonitor(app: &axum::Router, cookie: &str, einsatz: i64) -> String {
    let (_, code) = kopplung(
        app,
        cookie,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor Stab"}),
    )
    .await;
    let a = koppeln(app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    a.cookie.expect("Sitzungscookie")
}

// Spec `lage-verdichtung`, „Abgeschlossene Patienten zählen nicht als Patienten“ (LLH-1332).
#[tokio::test]
async fn lagemonitor_zaehlt_abgeschlossene_nicht_als_patienten() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, _tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    let mut ids = Vec::new();
    for _ in 0..3 {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/persons"),
            &admin,
            Some(&json!({ "sichtung": "sk2" })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        ids.push(v["id"].as_i64().unwrap());
    }
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{}/whereabouts", ids[0]),
        &admin,
        Some(&json!({ "art": "transport", "transport_durch": "fremd",
                      "transportmittel": "RTW 3/83-2" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/situation-monitor"),
        &monitor,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["betroffene"]["sk2"], json!(2));
    assert_eq!(v["betroffene"]["patienten"], json!(2));
    assert_eq!(v["betroffene"]["abgeschlossen"], json!(1));
    assert_eq!(v["betroffene"]["gesamt"], json!(3));
}

/// LLH-1574 (Spec `lagemonitor`, „Hilfeleistungen in der Reihe Sanitätsdienst“): der Block
/// `sanitaetsdienst` steht nur mit der Wahl in der Antwort und zählt wie das Lagebild.
#[tokio::test]
async fn lagemonitor_zaehlt_hilfeleistungen_nur_in_der_reihe_sanitaetsdienst() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _sued, _tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    for _ in 0..2 {
        person_in(&app, &admin, einsatz, Some(nord)).await;
    }
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &admin,
        Some(&json!({"name": "Vermisstfrau", "status": "vermisst"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let lagebild = format!("/api/incidents/{einsatz}/situation-monitor");

    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(
        v.get("sanitaetsdienst").is_none(),
        "ohne Wahl kein Block: {v}"
    );

    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/situation-metric-selection"),
        &admin,
        Some(&json!({"gewaehlt": ["sanitaetsdienst"]})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    // Zwei Kontakte (die Vermisste zählt nicht), beide eben erfasst und in der UHS.
    assert_eq!(
        v["sanitaetsdienst"],
        json!({
            "kontakte": 2,
            "kontakte_letzte_stunde": 2,
            "in_versorgung": 2,
            "transporte": 0
        }),
        "{v}"
    );
}

/// Belegte Plätze, Plätze und Wartende einer UHS aus der Antwort des Lagemonitors.
fn uhs_belegung(lagebild: &Value, id: i64) -> (i64, i64, i64) {
    let uhs = lagebild["uhs"]
        .as_array()
        .unwrap()
        .iter()
        .find(|u| u["id"] == id)
        .unwrap();
    let zahl = |feld: &str| {
        uhs[feld]
            .as_i64()
            .unwrap_or_else(|| panic!("{feld} fehlt: {uhs}"))
    };
    (zahl("belegt"), zahl("plaetze"), zahl("wartend"))
}

/// LLH-2660: acht Personen in einer UHS mit fünf Plätzen, keine liegt: null belegt, acht wartend.
/// Vorher zählte jede Person der Stelle als belegter Platz („8 auf 5, überbelegt“).
#[tokio::test]
async fn lagemonitor_zaehlt_wartende_nicht_als_belegte_plaetze() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, _tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    let platz = |typ: &'static str, bezeichnung: String| {
        let (app, admin) = (app.clone(), admin.clone());
        async move {
            let (s, v) = anfrage_json(
                &app,
                "POST",
                &format!("/api/incidents/{einsatz}/uhs/{nord}/seats"),
                &admin,
                Some(&json!({"typ": typ, "bezeichnung": bezeichnung})),
            )
            .await;
            assert_eq!(s, StatusCode::CREATED, "{v}");
            v["id"].as_i64().unwrap()
        }
    };
    let mut plaetze = Vec::new();
    for i in 1..=5 {
        plaetze.push(platz("behandlungsplatz", format!("BHP {i}")).await);
    }
    let wartebereich = platz("wartebereich", "Wartebereich".into()).await;
    let mut personen = Vec::new();
    for _ in 0..8 {
        let p = person_in(&app, &admin, einsatz, Some(nord)).await;
        personen.push(p["id"].as_i64().unwrap());
    }
    let lagebild = format!("/api/incidents/{einsatz}/situation-monitor");
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(uhs_belegung(&v, nord), (0, 5, 8), "{v}");
    assert_eq!(uhs_belegung(&v, sued), (0, 0, 0), "{v}");

    // Zwei legen sich auf einen Platz, eine steht auf dem Platz des Wartebereichs und wartet weiter.
    for (person, platz) in [
        (personen[0], plaetze[0]),
        (personen[1], plaetze[1]),
        (personen[2], wartebereich),
    ] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
            &admin,
            Some(&json!({"art": "wechsel", "uhs_id": nord, "platz_id": platz})),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(uhs_belegung(&v, nord), (2, 5, 6), "{v}");
}

#[tokio::test]
async fn lagemonitor_antwort_traegt_keine_personen() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    for _ in 0..3 {
        person_in(&app, &admin, einsatz, Some(nord)).await;
    }
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &admin,
        Some(&json!({"name": "Vermisstfrau", "vorname": "Vera", "status": "vermisst"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let lagebild = format!("/api/incidents/{einsatz}/situation-monitor");

    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    // Drei Personen in der UHS Nord, keine auf einem Platz: sie warten (LLH-2660).
    assert_eq!(uhs_belegung(&v, nord), (0, 0, 3), "{v}");
    assert_eq!(uhs_belegung(&v, sued), (0, 0, 0), "{v}");
    assert_eq!(v["betroffene"]["gesamt"], json!(4));
    assert_eq!(v["betroffene"]["vermisst"], json!(1));
    // Keine Namen und keine Personenkennungen in der Antwort.
    let text = v.to_string();
    for name in ["Muster", "Max", "Vermisstfrau", "Vera"] {
        assert!(!text.contains(name), "Name {name} in der Antwort: {text}");
    }
    for schluessel in ["person_id", "personen", "registrier_nr", "name", "vorname"] {
        assert!(
            !text.contains(&format!("\"{schluessel}\"")),
            "Feld {schluessel} in der Antwort: {text}"
        );
    }

    // Auch der Einsatzkopf trägt keine Freitexte, die Personen nennen können.
    let kopf = format!("/api/incidents/{einsatz}");
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &kopf,
        &admin,
        Some(&json!({
            "sachverhalt": "Herr Muster gestürzt",
            "meldende_stelle": "Frau Vera",
            "einsatzort": "Musterweg 3, bei Familie Muster",
            "einsatzort_lat": 52.5,
            "einsatzort_lon": 13.4,
        })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage(&app, "GET", &kopf, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(
        v["sachverhalt"].is_null() && v["meldende_stelle"].is_null() && v["einsatzort"].is_null(),
        "{v}"
    );
    // Die Karte braucht nur den Punkt.
    assert_eq!(v["einsatzort_lat"], json!(52.5), "{v}");
    let (_, v) = anfrage(&app, "GET", &kopf, &admin, None).await;
    assert_eq!(
        v["sachverhalt"],
        json!("Herr Muster gestürzt"),
        "Personen sehen ihn"
    );

    // LLH-1168: der Einsatzleiter am Einsatzkopf geht an keine Gerätesitzung; kein Gerät liest
    // die Führungsstelle (D3b in
    // `openspec/changes/archive/2026-10-12-b1tfx66d-einsatzleiter-kommplan-einsatzliste/design.md`).
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/command-post"),
        &admin,
        Some(&json!({"einsatzleiter": {"art": "extern", "name": "KBM Weber"}})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for (wer, cookie) in [("Monitor", &monitor), ("Tablet", &tablet)] {
        let (s, v) = anfrage(&app, "GET", &kopf, cookie, None).await;
        assert_eq!(s, StatusCode::OK, "{wer}: {v}");
        assert!(v.get("einsatzleiter").is_none(), "{wer}: {v}");
        assert!(!v.to_string().contains("KBM Weber"), "{wer}: {v}");
    }
    let (_, v) = anfrage(&app, "GET", &kopf, &admin, None).await;
    assert_eq!(
        v["einsatzleiter"]["name"],
        json!("KBM Weber"),
        "Personen sehen ihn"
    );

    // Von den Geräten nur der Lagemonitor: das Tablet bekommt das verdichtete Lagebild nicht. Eine
    // Person mit Leserecht auf das Lagebild bekommt es für die Wand (LLH-2730,
    // `tests/lagemonitor_wand.rs`).
    let (s, _) = anfrage(&app, "GET", &lagebild, &tablet, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Tablet");

    // Der Monitor liest keine Personen und keine UHS-Detailseite und schreibt nichts.
    for (m, pfad, body) in [
        ("GET", format!("/api/incidents/{einsatz}/persons"), None),
        ("GET", format!("/api/incidents/{einsatz}/uhs/{nord}"), None),
        (
            "POST",
            format!("/api/incidents/{einsatz}/persons"),
            Some(json!({"name": "X"})),
        ),
        (
            "POST",
            format!("/api/incidents/{einsatz}/uhs/{nord}/status"),
            Some(json!({"status": "aufgeloest"})),
        ),
    ] {
        let (s, _) = anfrage_json(&app, m, &pfad, &monitor, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {pfad}");
    }
}

// ---------- Bediener am Gerät (LFH-1046) ----------

/// Ad-hoc-Kraft im Einsatz; liefert die Kennung in `einsatz_personal`.
async fn kraft(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel"),
        cookie,
        Some(&json!({"adhoc": {"name": name, "funktion": "Notärztin"}})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

/// POST mit Geräte-Cookie; liefert Status, Body und ob die Antwort ein Cookie setzt.
async fn post_roh(
    app: &axum::Router,
    cookie: &str,
    uri: &str,
    body: Value,
) -> (StatusCode, Value, bool) {
    let req = Request::builder()
        .method("POST")
        .uri(uri)
        .header(header::COOKIE, cookie)
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let setzt_cookie = resp.headers().contains_key(header::SET_COOKIE);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        setzt_cookie,
    )
}

/// System-Einträge des ETB als `(inhalt, erfasser_name)`.
async fn system_etb(app: &axum::Router, cookie: &str, einsatz: i64) -> Vec<(String, String)> {
    let (_, etb) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        cookie,
        None,
    )
    .await;
    etb.as_array()
        .unwrap()
        .iter()
        .filter(|e| e["typ"] == "system")
        .map(|e| {
            (
                e["inhalt"].as_str().unwrap().to_string(),
                e["erfasser_name"].as_str().unwrap().to_string(),
            )
        })
        .collect()
}

#[tokio::test]
async fn bestaetigte_sichtung_nennt_geraet_stelle_und_person() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let aerztin = kraft(&app, &admin, einsatz, "Dr. A. Muster").await;
    let p = person_in(&app, &geraet, einsatz, None).await;
    let pid = p["id"].as_i64().unwrap();

    let (s, v, setzt_cookie) = post_roh(
        &app,
        &geraet,
        &format!("/api/incidents/{einsatz}/persons/{pid}/triage"),
        json!({"kategorie": "sk2", "bestaetigt_personal_id": aerztin}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["bestaetigt_name"], "Dr. A. Muster");
    assert!(!setzt_cookie, "Die Bestätigung legt keine Sitzung an");

    let etb = system_etb(&app, &admin, einsatz).await;
    let eintrag = etb
        .iter()
        .find(|(t, _)| t.contains("Sichtung SK II"))
        .unwrap_or_else(|| panic!("{etb:?}"));
    assert!(
        eintrag.0.ends_with(", bestätigt: Dr. A. Muster"),
        "{eintrag:?}"
    );
    assert_eq!(eintrag.1, "UHS Nord · Tablet 1", "Erfasser ist das Gerät");

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{pid}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["sichtungen"][0]["bestaetigt_name"], "Dr. A. Muster");
}

#[tokio::test]
async fn bestaetigter_verbleib_und_erst_sichtung() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let aerztin = kraft(&app, &admin, einsatz, "Dr. A. Muster").await;

    let (s, p) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        Some(&json!({"sichtung": "sk1", "bestaetigt_personal_id": aerztin})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{p}");
    let pid = p["id"].as_i64().unwrap();

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/whereabouts"),
        &geraet,
        Some(&json!({"art": "transport", "bestaetigt_personal_id": aerztin})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["bestaetigt_name"], "Dr. A. Muster");

    let etb = system_etb(&app, &admin, einsatz).await;
    for wort in ["Sichtung SK I", "abtransportiert"] {
        let eintrag = etb
            .iter()
            .find(|(t, _)| t.contains(wort))
            .unwrap_or_else(|| panic!("{wort}: {etb:?}"));
        assert!(
            eintrag.0.ends_with(", bestätigt: Dr. A. Muster"),
            "{eintrag:?}"
        );
        assert_eq!(eintrag.1, "UHS Nord · Tablet 1");
    }

    let (_, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{pid}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(v["sichtungen"][0]["bestaetigt_name"], "Dr. A. Muster");
    assert_eq!(v["verbleib"][0]["bestaetigt_name"], "Dr. A. Muster");

    // Ohne Erst-Sichtung gibt es nichts zu bestätigen.
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        Some(&json!({"bestaetigt_personal_id": aerztin})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn sichtung_ohne_bestaetigung_bleibt_wie_bisher() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let pid = person_in(&app, &geraet, einsatz, None).await["id"]
        .as_i64()
        .unwrap();

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/triage"),
        &geraet,
        Some(&json!({"kategorie": "sk3"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert!(v.get("bestaetigt_name").is_none(), "{v}");
    let etb = system_etb(&app, &admin, einsatz).await;
    assert!(
        etb.iter()
            .any(|(t, e)| t.ends_with("Sichtung SK III") && e == "UHS Nord · Tablet 1"),
        "{etb:?}"
    );
}

#[tokio::test]
async fn bestaetigung_prueft_einsatz_und_sitzungsart() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let fremde_kraft = kraft(&app, &admin, anderer, "Fremd").await;
    let eigene_kraft = kraft(&app, &admin, einsatz, "Eigen").await;
    let pid = person_in(&app, &geraet, einsatz, None).await["id"]
        .as_i64()
        .unwrap();
    let anzahl = || async {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM person_sichtung WHERE person_id = ?")
            .bind(pid)
            .fetch_one(&pool)
            .await
            .unwrap()
    };

    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/triage"),
        &geraet,
        Some(&json!({"kategorie": "sk2", "bestaetigt_personal_id": fremde_kraft})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "Personal eines anderen Einsatzes"
    );
    assert_eq!(anzahl().await, 0, "keine Sichtung gespeichert");

    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/triage"),
        &admin,
        Some(&json!({"kategorie": "sk2", "bestaetigt_personal_id": eigene_kraft})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "Personensitzung");
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/whereabouts"),
        &admin,
        Some(&json!({"art": "vor_ort", "bestaetigt_personal_id": eigene_kraft})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "Personensitzung, Verbleib"
    );
    assert_eq!(anzahl().await, 0);
}

#[tokio::test]
async fn bestaetigung_erweitert_die_rechte_des_geraets_nicht() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let aerztin = kraft(&app, &admin, einsatz, "Dr. A. Muster").await;
    let pid = person_in(&app, &geraet, einsatz, None).await["id"]
        .as_i64()
        .unwrap();
    let (s, _, _) = post_roh(
        &app,
        &geraet,
        &format!("/api/incidents/{einsatz}/persons/{pid}/triage"),
        json!({"kategorie": "sk2", "bestaetigt_personal_id": aerztin}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);

    // Außerhalb der Ansicht weiter 403, die fremde UHS weiter 404, das Gerät bleibt das Gerät.
    for (methode, pfad) in [
        ("GET", format!("/api/incidents/{einsatz}/etb")),
        ("GET", format!("/api/incidents/{einsatz}/personnel")),
        ("GET", format!("/api/incidents/{einsatz}/persons/export")),
        // PASS-Liste (LLH-1198): nur die Einsatzleitung, nie ein Gerät.
        (
            "GET",
            format!("/api/incidents/{einsatz}/persons/export?profile=pass"),
        ),
        (
            "GET",
            format!("/api/incidents/{einsatz}/persons/print?profile=pass"),
        ),
        (
            "POST",
            format!("/api/incidents/{einsatz}/uhs/{nord}/status"),
        ),
    ] {
        let (s, v) = anfrage(&app, methode, &pfad, &geraet, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{methode} {pfad}: {v}");
    }
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs/{sued}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, v) = me(&app, &geraet).await;
    assert_eq!(s, StatusCode::OK);
    assert!(!v["geraet"].is_null(), "weiter eine Gerätesitzung: {v}");
}

/// LLH-1079: Eine entlassene Kraft steht nicht mehr zur Auswahl.
#[tokio::test]
async fn entlassene_kraft_fehlt_in_der_auswahl_der_bestaetigenden() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    kraft(&app, &admin, einsatz, "Zander").await;
    let weg = kraft(&app, &admin, einsatz, "Dr. A. Muster").await;
    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel/{weg}/stand-down"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let pfad = format!("/api/incidents/{einsatz}/persons/confirmers");
    let (s, v) = anfrage(&app, "GET", &pfad, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let namen: Vec<&str> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|b| b["name"].as_str().unwrap())
        .collect();
    assert_eq!(namen, ["Zander"]);
}

/// Wire-Zeitstempel `versatz_sek` von jetzt (UTC, `YYYY-MM-DD HH:MM:SS`).
fn zeit(versatz_sek: i64) -> String {
    (chrono::Utc::now() + chrono::Duration::seconds(versatz_sek))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string()
}

/// Verlegt die Alarmierung, die das Disponieren in die Kräfte-Zeitachse schreibt (Status
/// „alarmiert“ des Standardkatalogs), auf `at`.
async fn alarmiert_um(pool: &sqlx::SqlitePool, personal: i64, at: &str) {
    let r = sqlx::query(
        "UPDATE einsatz_kraft_zeitachse SET zeitpunkt_at = ? \
         WHERE personal_id = ? AND art = 'alarmierung'",
    )
    .bind(at)
    .bind(personal)
    .execute(pool)
    .await
    .unwrap();
    assert_eq!(
        r.rows_affected(),
        1,
        "das Disponieren schreibt eine Alarmierung"
    );
}

/// Ein Ereignis der Kräfte-Zeitachse einer Person, von Hand nachgetragen.
async fn zeitachse(pool: &sqlx::SqlitePool, einsatz: i64, personal: i64, art: &str, at: &str) {
    sqlx::query(
        "INSERT INTO einsatz_kraft_zeitachse \
            (einsatz_id, personal_id, art, zeitpunkt_at, quelle, erfasst_von) \
         VALUES (?, ?, ?, ?, 'nachtrag', (SELECT id FROM benutzer WHERE benutzername = 'admin'))",
    )
    .bind(einsatz)
    .bind(personal)
    .bind(art)
    .bind(at)
    .execute(pool)
    .await
    .unwrap();
}

/// Person, die vor 30 Minuten angelegt wurde: eine vorgemerkte Sichtung von vor 10 Minuten wird
/// nicht auf das Anlegen gekappt.
async fn person_seit_30_min(
    app: &axum::Router,
    pool: &sqlx::SqlitePool,
    geraet: &str,
    einsatz: i64,
) -> i64 {
    let pid = person_in(app, geraet, einsatz, None).await["id"]
        .as_i64()
        .unwrap();
    sqlx::query("UPDATE einsatz_person SET erfasst_at = ? WHERE id = ?")
        .bind(zeit(-1800))
        .bind(pid)
        .execute(pool)
        .await
        .unwrap();
    pid
}

/// LLH-1138, design.md D7: „Bestätigt von“ gilt zur Erfassungszeit. Eine Kraft, die laut
/// Kräfte-Zeitachse damals eingesetzt war und vor der Übertragung entlassen wurde, bestätigt die
/// vorgemerkte Sichtung weiter.
#[tokio::test]
async fn vorgemerkte_bestaetigung_gilt_zur_erfassungszeit() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let aerztin = kraft(&app, &admin, einsatz, "Dr. A. Muster").await;
    alarmiert_um(&pool, aerztin, &zeit(-1500)).await;
    let pid = person_seit_30_min(&app, &pool, &geraet, einsatz).await;
    let vorgemerkt = zeit(-600);
    // Schichtwechsel vor der Übertragung.
    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel/{aerztin}/stand-down"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/triage"),
        &geraet,
        Some(&json!({
            "kategorie": "sk2", "bestaetigt_personal_id": aerztin,
            "zeitpunkt_at": vorgemerkt, "client_id": "offline-best-1"
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["bestaetigt_name"], "Dr. A. Muster");

    // Derselbe Verbleib, nach der Entlassung erfasst, bestätigt sie nicht mehr.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/whereabouts"),
        &geraet,
        Some(&json!({"art": "vor_ort", "bestaetigt_personal_id": aerztin})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "nach der Entlassung erfasst: {v}");
}

/// LLH-2466: Bei der Maßnahme ist `zeitpunkt_at` die Durchführung, die seit LLH-2423 auch vor der
/// Alarmzeit liegen darf, also vor jeder Einsatzperiode der Kraft. Eine vorgemerkte Maßnahme mit
/// „Bestätigt von“ geht trotzdem durch, wenn die Kraft bei der Erfassung am Gerät (`erfasst_at`)
/// eingesetzt war und erst vor dem Nachsenden entlassen wurde. Ohne `erfasst_at` (vorgemerkt vor
/// LLH-2466) gilt nur die Durchführung, wie bisher 409; erfasst nach der Entlassung ebenso, und
/// eine Erfassung in der Zukunft gilt als jetzt.
#[tokio::test]
async fn vorgemerkte_massnahme_vor_der_alarmzeit_bestaetigt_zur_erfassung() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let aerztin = kraft(&app, &admin, einsatz, "Dr. A. Muster").await;
    alarmiert_um(&pool, aerztin, &zeit(-1500)).await;
    let pid = person_seit_30_min(&app, &pool, &geraet, einsatz).await;
    // Tourniquet am Fundort vor der Alarmierung, am Gerät erfasst, als die Kraft eingesetzt war.
    let durchgefuehrt = zeit(-3600);
    let vorgemerkt = zeit(-600);
    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel/{aerztin}/stand-down"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let pfad = format!("/api/incidents/{einsatz}/persons/{pid}/interventions");
    let senden = |body: serde_json::Value| {
        let (app, geraet, pfad) = (app.clone(), geraet.clone(), pfad.clone());
        async move { anfrage_json(&app, "POST", &pfad, &geraet, Some(&body)).await }
    };

    let (s, v) = senden(json!({
        "art": "blutstillung", "zeitpunkt_at": durchgefuehrt, "erfasst_at": vorgemerkt,
        "bestaetigt_personal_id": aerztin, "client_id": "offline-mn-1"
    }))
    .await;
    assert_eq!(s, StatusCode::CREATED, "zur Erfassung eingesetzt: {v}");
    assert_eq!(v["bestaetigt_name"], "Dr. A. Muster");
    assert_eq!(
        v["zeitpunkt_at"], durchgefuehrt,
        "die Durchführung bleibt die Zeit der Maßnahme"
    );

    let (s, v) = senden(json!({
        "art": "blutstillung", "zeitpunkt_at": durchgefuehrt,
        "bestaetigt_personal_id": aerztin, "client_id": "offline-mn-2"
    }))
    .await;
    assert_eq!(
        s,
        StatusCode::CONFLICT,
        "ohne Erfassung nur die Durchführung: {v}"
    );

    let (s, v) = senden(json!({
        "art": "blutstillung", "zeitpunkt_at": durchgefuehrt, "erfasst_at": zeit(0),
        "bestaetigt_personal_id": aerztin
    }))
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "nach der Entlassung erfasst: {v}");

    // Eine vorgehende Geräteuhr hält die Maßnahme nicht auf: gekappt auf jetzt, die Kraft ist
    // entlassen.
    let (s, v) = senden(json!({
        "art": "blutstillung", "erfasst_at": zeit(3600), "bestaetigt_personal_id": aerztin
    }))
    .await;
    assert_eq!(
        s,
        StatusCode::CONFLICT,
        "Erfassung in der Zukunft gilt als jetzt: {v}"
    );
    let (s, v) = senden(json!({"art": "blutstillung", "erfasst_at": "gestern"})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "unlesbar: {v}");
}

/// LLH-1138 (tasks.md 1.7): die Warteschlange des UHS-Tablets überträgt Sichtung, Verbleib und
/// Notiz nach einem Netzabbruch ein zweites Mal mit derselben `client_id`. Jeder Eintrag steht
/// genau einmal im Verlauf, Sichtung und Verbleib je einmal im ETB, mit dem Gerät als Erfasser.
#[tokio::test]
async fn replay_am_geraet_legt_jeden_eintrag_einmal_an() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let aerztin = kraft(&app, &admin, einsatz, "Dr. A. Muster").await;
    let pid = person_in(&app, &geraet, einsatz, Some(nord)).await["id"]
        .as_i64()
        .unwrap();
    // Anlegen und Eintritt vor 30 Minuten: der vorgemerkte Transport liegt danach.
    for sql in [
        "UPDATE einsatz_person SET erfasst_at = ? WHERE id = ?",
        "UPDATE person_uhs_belegung SET zeitpunkt_at = ? WHERE person_id = ?",
    ] {
        sqlx::query(sql)
            .bind(zeit(-1800))
            .bind(pid)
            .execute(&pool)
            .await
            .unwrap();
    }
    let basis = format!("/api/incidents/{einsatz}/persons/{pid}");
    let schritte = [
        (
            "triage",
            json!({"kategorie": "sk2", "bestaetigt_personal_id": aerztin,
                   "zeitpunkt_at": zeit(-900), "client_id": "tab-s"}),
        ),
        (
            "notes",
            json!({"text": "stabil", "zeitpunkt_at": zeit(-800), "client_id": "tab-n"}),
        ),
        (
            "whereabouts",
            json!({"art": "transport", "bestaetigt_personal_id": aerztin,
                   "zeitpunkt_at": zeit(-700), "client_id": "tab-v"}),
        ),
    ];
    for (pfad, body) in &schritte {
        let mut ids = Vec::new();
        for _ in 0..2 {
            let (s, v) = anfrage_json(
                &app,
                "POST",
                &format!("{basis}/{pfad}"),
                &geraet,
                Some(body),
            )
            .await;
            assert_eq!(s, StatusCode::CREATED, "{pfad}: {v}");
            ids.push(v["id"].clone());
        }
        assert_eq!(
            ids[0], ids[1],
            "{pfad}: der Replay liefert den gespeicherten Eintrag"
        );
    }
    let (_, d) = anfrage(&app, "GET", &basis, &admin, None).await;
    for feld in ["sichtungen", "notizen", "verbleib"] {
        assert_eq!(d[feld].as_array().unwrap().len(), 1, "{feld}: {d}");
    }
    assert_eq!(d["sichtungen"][0]["bestaetigt_name"], "Dr. A. Muster");
    assert!(
        d["aufenthalt"].is_null(),
        "der Transport nimmt die Person aus der UHS: {d}"
    );
    let etb = system_etb(&app, &admin, einsatz).await;
    for wort in ["Sichtung SK II", "abtransportiert", "verlässt"] {
        let treffer: Vec<_> = etb.iter().filter(|(t, _)| t.contains(wort)).collect();
        assert_eq!(treffer.len(), 1, "{wort}: {etb:?}");
        assert_eq!(treffer[0].1, "UHS Nord · Tablet 1");
    }
}

/// Laut Zeitachse war die Kraft zur Erfassungszeit schon entlassen: 409 wie bisher.
#[tokio::test]
async fn bestaetigung_nach_dem_einsatzende_der_kraft_ist_409() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let aerztin = kraft(&app, &admin, einsatz, "Dr. A. Muster").await;
    alarmiert_um(&pool, aerztin, &zeit(-1500)).await;
    zeitachse(&pool, einsatz, aerztin, "entlassung", &zeit(-1200)).await;
    sqlx::query(
        "UPDATE einsatz_personal SET beendet_at = ?, beendet_als = 'entlassen' WHERE id = ?",
    )
    .bind(zeit(-1200))
    .bind(aerztin)
    .execute(&pool)
    .await
    .unwrap();
    let pid = person_seit_30_min(&app, &pool, &geraet, einsatz).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{pid}/triage"),
        &geraet,
        Some(&json!({
            "kategorie": "sk2", "bestaetigt_personal_id": aerztin, "zeitpunkt_at": zeit(-600)
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
}

/// Rückfall „aktiv jetzt“ (design.md, Risiken): ohne Kräfte-Zeitachse lässt sich die Einsatzzeit
/// nicht bestimmen. Eine aktive Kraft bestätigt, eine entlassene nicht, auch wenn die Sichtung vor
/// der Entlassung erfasst wurde.
#[tokio::test]
async fn ohne_zeitachse_gilt_aktiv_jetzt() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let aktiv = kraft(&app, &admin, einsatz, "Zander").await;
    let weg = kraft(&app, &admin, einsatz, "Dr. A. Muster").await;
    // Ohne Zeitachse: ein Katalog ohne Zeitachsen-Marken schreibt beim Disponieren nichts.
    sqlx::query("DELETE FROM einsatz_kraft_zeitachse WHERE einsatz_id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let pid = person_seit_30_min(&app, &pool, &geraet, einsatz).await;
    let vorgemerkt = zeit(-600);
    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel/{weg}/stand-down"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let pfad = format!("/api/incidents/{einsatz}/persons/{pid}/triage");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &pfad,
        &geraet,
        Some(
            &json!({"kategorie": "sk2", "bestaetigt_personal_id": weg, "zeitpunkt_at": vorgemerkt}),
        ),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::CONFLICT,
        "entlassen, Einsatzzeit unbekannt: {v}"
    );
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &pfad,
        &geraet,
        Some(&json!({"kategorie": "sk2", "bestaetigt_personal_id": aktiv, "zeitpunkt_at": vorgemerkt})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "aktiv: {v}");
    assert_eq!(v["bestaetigt_name"], "Zander");
}

#[tokio::test]
async fn auswahl_der_bestaetigenden_nur_fuer_uhs_geraete() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let zander = kraft(&app, &admin, einsatz, "Zander").await;
    kraft(&app, &admin, einsatz, "Dr. A. Muster").await;
    // LLH-1239: die Einsatzfunktion kommt neben der Qualifikation mit.
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/personnel/{zander}"),
        &admin,
        Some(&json!({"einsatzfunktion": "Sprechfunker"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let pfad = format!("/api/incidents/{einsatz}/persons/confirmers");

    let (s, v) = anfrage(&app, "GET", &pfad, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let namen: Vec<&str> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|b| b["name"].as_str().unwrap())
        .collect();
    assert_eq!(namen, ["Dr. A. Muster", "Zander"]);
    assert_eq!(v[0]["funktion"], "Notärztin");
    assert!(v[0].get("einsatzfunktion").is_none(), "{v}");
    assert_eq!(v[1]["einsatzfunktion"], "Sprechfunker");
    assert_eq!(v[1]["funktion"], "Notärztin");

    let (s, _) = anfrage(&app, "GET", &pfad, &admin, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Personensitzung");

    let (_, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Wand"}),
    )
    .await;
    let monitor = koppeln(&app, &code, None).await.cookie.unwrap();
    let (s, _) = anfrage(&app, "GET", &pfad, &monitor, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Lagemonitor");
}

// ---------- Bereitstellungsraum (LFH-1042) ----------

/// Legt einen BR an (`geplant`); mit `aktiv` setzt die Einsatzleitung ihn in Betrieb.
async fn br_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, bez: &str, aktiv: bool) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas"),
        cookie,
        Some(&json!({"bezeichnung": bez})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let br = v["id"].as_i64().unwrap();
    if aktiv {
        let (s, v) = anfrage_json(
            app,
            "POST",
            &format!("/api/incidents/{einsatz}/staging-areas/{br}/status"),
            cookie,
            Some(&json!({"status": "aktiv"})),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
    }
    br
}

/// Ein gekoppeltes BR-Gerät: `(kopplung_id, geräte-cookie)`.
async fn br_geraet(app: &axum::Router, cookie: &str, einsatz: i64, br: i64) -> (i64, String) {
    let (id, code) = kopplung(
        app,
        cookie,
        einsatz,
        json!({"ansicht": "bereitstellungsraum", "stelle_id": br, "bezeichnung": "Tablet BR"}),
    )
    .await;
    let a = koppeln(app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    (id, a.cookie.expect("Sitzungscookie"))
}

async fn belegen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    br: i64,
    einheit: i64,
    art: &str,
) -> (StatusCode, Value) {
    anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas/{br}/occupancy"),
        cookie,
        Some(&json!({"objekt_typ": "einheit", "objekt_id": einheit, "art": art})),
    )
    .await
}

/// Das BR-Gerät kennt nur seinen Raum: Liste nur der eigene, ein fremder ist 404.
#[tokio::test]
async fn br_geraet_kennt_nur_den_eigenen_raum() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let schule = br_anlegen(&app, &admin, einsatz, "BR Schule", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;

    let (s, ich) = me(&app, &geraet).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(ich["geraet"]["stelle"], "BR Sportplatz");

    let liste = format!("/api/incidents/{einsatz}/staging-areas");
    let (s, v) = anfrage(&app, "GET", &liste, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ids: Vec<i64> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|b| b["id"].as_i64().unwrap())
        .collect();
    assert_eq!(ids, vec![sportplatz], "nur der eigene Raum");
    let (_, v) = anfrage(&app, "GET", &liste, &admin, None).await;
    assert_eq!(v.as_array().unwrap().len(), 2, "die Person sieht beide");

    let (s, v) = anfrage(&app, "GET", &format!("{liste}/{sportplatz}"), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["bezeichnung"], "BR Sportplatz");
    let (s, _) = anfrage(&app, "GET", &format!("{liste}/{schule}"), &geraet, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremder Raum");

    // Verlauf (LLH-1095, Spec `funktionsansichten`): der eigene 200 mit dem eigenen Eintritt,
    // ein Wechsel aus dem fremden Raum herein nennt dessen Bezeichnung, der fremde Verlauf 404.
    let lf = einheit_bilden(&app, &admin, einsatz, "LF Nord").await;
    let rtw = einheit_bilden(&app, &admin, einsatz, "RTW 1").await;
    let (s, v) = belegen(&app, &geraet, einsatz, sportplatz, lf, "eintritt").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = belegen(&app, &admin, einsatz, schule, rtw, "eintritt").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = belegen(&app, &geraet, einsatz, sportplatz, rtw, "wechsel").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("{liste}/{sportplatz}/history"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let eintraege = v.as_array().unwrap();
    assert_eq!(eintraege.len(), 2, "{v}");
    assert_eq!(eintraege[0]["art"], "wechsel_herein");
    assert_eq!(eintraege[0]["objekt_name"], "RTW 1");
    assert_eq!(eintraege[0]["herkunft"], "BR Schule");
    assert_eq!(eintraege[1]["art"], "eintritt");
    assert_eq!(eintraege[1]["objekt_name"], "LF Nord");
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("{liste}/{schule}/history"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremder Verlauf");
}

/// Anmelden (Eintritt, Wechsel herein) und Abmelden (Austritt) im eigenen Raum; in einen
/// fremden Raum bucht das Gerät nicht (404, wie beim Lesen).
#[tokio::test]
async fn br_geraet_meldet_kraefte_im_eigenen_raum_an_und_ab() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let schule = br_anlegen(&app, &admin, einsatz, "BR Schule", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let lf = einheit_bilden(&app, &admin, einsatz, "LF Nord").await;
    let rtw = einheit_bilden(&app, &admin, einsatz, "RTW 1").await;
    let detail = format!("/api/incidents/{einsatz}/staging-areas/{sportplatz}");

    let (s, v) = belegen(&app, &geraet, einsatz, sportplatz, lf, "eintritt").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (_, v) = anfrage(&app, "GET", &detail, &geraet, None).await;
    assert_eq!(v["einheiten"][0]["name"], "LF Nord", "{v}");

    // Ein Wechsel herein trägt den eigenen Raum als Ziel.
    let (s, v) = belegen(&app, &admin, einsatz, schule, rtw, "eintritt").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = belegen(&app, &geraet, einsatz, sportplatz, rtw, "wechsel").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    // In einen fremden Raum bucht das Gerät nichts, weder hinein noch hinaus.
    let (s, _) = belegen(&app, &geraet, einsatz, schule, lf, "wechsel").await;
    assert_eq!(s, StatusCode::NOT_FOUND, "Wechsel hinaus");
    let (s, _) = belegen(&app, &geraet, einsatz, schule, lf, "eintritt").await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremder Raum");

    let (s, v) = belegen(&app, &geraet, einsatz, sportplatz, lf, "austritt").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (_, v) = anfrage(&app, "GET", &detail, &geraet, None).await;
    let namen: Vec<&str> = v["einheiten"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["name"].as_str().unwrap())
        .collect();
    assert_eq!(namen, vec!["RTW 1"], "LF Nord ist abgerückt");

    let etb = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t == "LF Nord verlässt Bereitstellungsraum BR Sportplatz"),
        "{etb:?}"
    );
}

/// Das Gerät nimmt seinen Raum in Betrieb; auflösen, stornieren, anlegen und ändern bleibt bei
/// der Einsatzleitung.
#[tokio::test]
async fn br_geraet_nimmt_den_raum_in_betrieb_aber_loest_ihn_nicht_auf() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", false).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let raum = format!("/api/incidents/{einsatz}/staging-areas/{sportplatz}");

    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("{raum}/status"),
        &geraet,
        Some(&json!({"status": "aufgeloest"})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "auflösen aus geplant");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{raum}/status"),
        &geraet,
        Some(&json!({"status": "aktiv"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["status"], "aktiv");
    let etb = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t == "Bereitstellungsraum BR Sportplatz in Betrieb genommen"),
        "{etb:?}"
    );

    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("{raum}/status"),
        &geraet,
        Some(&json!({"status": "aufgeloest"})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "auflösen");

    for (m, pfad, body) in [
        ("DELETE", raum.clone(), None),
        ("PATCH", raum.clone(), Some(json!({"notiz": "x"}))),
        // LLH-1107: auch die Koordinate setzt nur die Leitung.
        (
            "PATCH",
            raum.clone(),
            Some(json!({"lat": 51.9, "lon": 8.8})),
        ),
        (
            "POST",
            format!("/api/incidents/{einsatz}/staging-areas"),
            Some(json!({"bezeichnung": "BR Neu"})),
        ),
    ] {
        let (s, _) = anfrage_json(&app, m, &pfad, &geraet, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {pfad}");
    }
    let (_, v) = anfrage(&app, "GET", &raum, &admin, None).await;
    assert_eq!(v["status"], "aktiv", "nichts aufgelöst");
    assert!(v.get("lat").is_none(), "nicht verortet: {v}");
}

/// Die Kräfte des Einsatzes liest das Gerät als Liste, ändern und abrufen kann es sie nicht; den
/// Rest des Einsatzes (ETB, Personen, Einsatzabschnitte) erreicht es nicht.
#[tokio::test]
async fn br_geraet_liest_die_kraefteliste_und_sonst_nichts() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let lf = einheit_bilden(&app, &admin, einsatz, "LF Nord").await;

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v[0]["name"], "LF Nord");
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/vehicles"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    for (m, pfad, body) in [
        (
            "PATCH",
            format!("/api/incidents/{einsatz}/units/{lf}"),
            Some(json!({"name": "LF Süd"})),
        ),
        (
            "PATCH",
            format!("/api/incidents/{einsatz}/units/{lf}/position"),
            Some(json!({"lat": 52.5, "lon": 13.4})),
        ),
        ("GET", format!("/api/incidents/{einsatz}/etb"), None),
        ("GET", format!("/api/incidents/{einsatz}/persons"), None),
        ("GET", format!("/api/incidents/{einsatz}/sectors"), None),
        ("GET", format!("/api/incidents/{einsatz}/uhs"), None),
    ] {
        let (s, _) = anfrage_json(&app, m, &pfad, &geraet, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {pfad}");
    }

    // Modulfreigaben und Zähler folgen der Ansicht; ein gebundenes Gerät bekommt keine
    // einsatzweiten Zähler, auch nicht für die Kräfteliste, die es liest.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/module-counts"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["einheiten"].is_null(), "{v}");
    assert!(
        v["meldungen"].is_null(),
        "kein einsatzweiter Meldungszähler: {v}"
    );
    assert!(v["personen"].is_null(), "{v}");
}

/// LLH-1252 (Entscheidung Ruben 22.10.2026): das BR-Gerät liest das Material seines Raums über
/// die Materialliste, serverseitig geschnitten; Material anderer Räume, anderer Orte und ohne Ort
/// fehlt, auch unter `?entlassene=1`. Zuordnen, Lösen, Status, Ausgeben und Erfassen bleiben der
/// Führungsstelle (nur lesen). Ein anderes Gerät liest die Materialliste nicht.
#[tokio::test]
async fn br_geraet_liest_nur_das_material_des_eigenen_raums() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let schule = br_anlegen(&app, &admin, einsatz, "BR Schule", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let material = format!("/api/incidents/{einsatz}/material");
    let posten = |body: Value| {
        let app = app.clone();
        let admin = admin.clone();
        let material = material.clone();
        async move {
            let (s, v) = anfrage_json(&app, "POST", &material, &admin, Some(&body)).await;
            assert_eq!(s, StatusCode::CREATED, "{v}");
            v["id"].as_i64().unwrap()
        }
    };
    let lichtmast =
        posten(json!({"adhoc": {"bezeichnung": "Lichtmast"}, "br_id": sportplatz})).await;
    posten(json!({"adhoc": {"bezeichnung": "Trage"}, "br_id": schule})).await;
    let frei = posten(json!({"adhoc": {"bezeichnung": "Stromerzeuger"}})).await;

    let ids = |v: &Value| -> Vec<i64> {
        v.as_array()
            .unwrap()
            .iter()
            .map(|m| m["id"].as_i64().unwrap())
            .collect()
    };
    let (s, v) = anfrage(&app, "GET", &material, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(ids(&v), vec![lichtmast], "nur der eigene Raum: {v}");
    assert_eq!(v[0]["bezeichnung"], "Lichtmast");
    let (_, v) = anfrage(&app, "GET", &material, &admin, None).await;
    assert_eq!(ids(&v).len(), 3, "die Person sieht alles: {v}");
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("{material}?entlassene=1"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(
        ids(&v).iter().all(|id| *id == lichtmast),
        "entlassene nur aus dem eigenen Raum: {v}"
    );
    // Die Freigabe des Moduls Material sieht das Gerät jetzt, Zähler gibt es dafür keine.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/module-access"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["material"]["zugriff"], true, "{v}");

    // Zuordnen, Lösen, Aufteilen und Erfassen bleiben der Führung (Buchen am Gerät seit
    // LLH-2555: `br_geraet_bucht_material_des_eigenen_raums`).
    for (m, pfad, body) in [
        (
            "PATCH",
            format!("{material}/{frei}"),
            Some(json!({"br_id": sportplatz})),
        ),
        (
            "PATCH",
            format!("{material}/{lichtmast}"),
            Some(json!({"br_id": null})),
        ),
        (
            "POST",
            format!("{material}/{lichtmast}/split"),
            Some(json!({"menge": 1})),
        ),
        ("POST", format!("{material}/{lichtmast}/stand-down"), None),
        (
            "POST",
            material.clone(),
            Some(json!({"adhoc": {"bezeichnung": "Funkgerät"}, "br_id": sportplatz})),
        ),
    ] {
        let (s, _) = anfrage_json(&app, m, &pfad, &geraet, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {pfad}");
    }
    let (_, v) = anfrage(&app, "GET", &material, &admin, None).await;
    let lm = v
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["id"] == lichtmast)
        .unwrap();
    assert_eq!(lm["br_id"], sportplatz, "nicht gelöst: {lm}");
    assert_eq!(lm["status"], "einsatzbereit", "{lm}");

    // Ein UHS-Tablet liest die Materialliste seit LLH-2536, aber nur seine UHS: das Material
    // des Raums fehlt.
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS 1").await;
    let (_, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "uhs-tablet", "stelle_id": uhs, "bezeichnung": "Tablet"}),
    )
    .await;
    let tablet = koppeln(&app, &code, None).await.cookie.unwrap();
    let (s, v) = anfrage(&app, "GET", &material, &tablet, None).await;
    assert_eq!(s, StatusCode::OK, "UHS-Tablet: {v}");
    assert_eq!(v, json!([]), "kein Material des Raums am UHS-Tablet");
}

/// LLH-2555 (Entwurf LLH-2298, Weg A): das BR-Gerät bucht am Material des eigenen Raums wie die
/// UHS-Geräte. Entnehmen und Zurücklegen über `movements` (mit Replay), „Letzte Buchungen“, Status
/// setzen und zurücknehmen, Bemerkung. Ein Posten in einem anderen Raum, an einer UHS oder ohne Ort
/// ist 404; Menge, Ausgabe, Art und Angaben ändert das Gerät nicht (403).
#[tokio::test]
async fn br_geraet_bucht_material_des_eigenen_raums() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let schule = br_anlegen(&app, &admin, einsatz, "BR Schule", true).await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS 1").await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let material = format!("/api/incidents/{einsatz}/material");
    let posten = |body: Value| {
        let app = app.clone();
        let admin = admin.clone();
        let material = material.clone();
        async move {
            let (s, v) = anfrage_json(&app, "POST", &material, &admin, Some(&body)).await;
            assert_eq!(s, StatusCode::CREATED, "{v}");
            v["id"].as_i64().unwrap()
        }
    };
    let saecke = posten(json!({
        "adhoc": {"bezeichnung": "Sandsack"}, "menge": 200, "art": "verbrauchsgut",
        "br_id": sportplatz
    }))
    .await;
    let pumpe = posten(json!({"adhoc": {"bezeichnung": "Tauchpumpe"}, "br_id": sportplatz})).await;
    let anderer_raum = posten(json!({
        "adhoc": {"bezeichnung": "Folie"}, "menge": 20, "art": "verbrauchsgut", "br_id": schule
    }))
    .await;
    let an_uhs = posten(json!({
        "adhoc": {"bezeichnung": "Rettungsdecke"}, "menge": 20, "art": "verbrauchsgut",
        "uhs_id": uhs
    }))
    .await;
    let frei = posten(json!({
        "adhoc": {"bezeichnung": "Absperrband"}, "menge": 10, "art": "verbrauchsgut"
    }))
    .await;

    // Entnehmen (mit Replay) und Zurücklegen.
    let bewegung = |em: i64| format!("{material}/{em}/movements");
    let entnahme = json!({"kind": "issue", "quantity": 30, "client_id": "br-1"});
    for _ in 0..2 {
        let (s, v) = anfrage_json(&app, "POST", &bewegung(saecke), &geraet, Some(&entnahme)).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        assert_eq!(v["material"]["ausgegeben"], 30, "Replay bucht einmal: {v}");
    }
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &bewegung(saecke),
        &geraet,
        Some(&json!({"kind": "return", "quantity": 5})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["material"]["ausgegeben"], 25, "{v}");
    let (s, v) = anfrage(&app, "GET", &bewegung(saecke), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v.as_array().unwrap().len(), 2, "{v}");
    assert_eq!(v[0]["kind"], "return", "{v}");

    // Die Führung sieht die Ausgabe.
    let (_, v) = anfrage(&app, "GET", &material, &admin, None).await;
    let zeile = v
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["id"] == saecke)
        .unwrap()
        .clone();
    assert_eq!(zeile["ausgegeben"], 25, "{zeile}");

    // Ein Posten anderswo (anderer Raum, UHS, ohne Ort) ist 404, lesen wie buchen wie Status.
    for em in [anderer_raum, an_uhs, frei] {
        let (s, _) = anfrage_json(
            &app,
            "POST",
            &bewegung(em),
            &geraet,
            Some(&json!({"kind": "issue", "quantity": 1})),
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "Bewegung an {em}");
        let (s, _) = anfrage(&app, "GET", &bewegung(em), &geraet, None).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "Letzte Buchungen an {em}");
        let (s, _) = anfrage_json(
            &app,
            "PATCH",
            &format!("{material}/{em}"),
            &geraet,
            Some(&json!({"status": "defekt"})),
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "Status an {em}");
    }

    // Gerät auf defekt setzen und zurücknehmen, Bemerkung setzen.
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{material}/{pumpe}"),
        &geraet,
        Some(&json!({"status": "defekt"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["status"], "defekt", "{v}");
    let beleg = v["status_ruecknahme"].clone();
    assert!(beleg.is_object(), "Beleg für Rückgängig: {v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{material}/{pumpe}/status/undo"),
        &geraet,
        Some(&beleg),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["status"], "einsatzbereit", "{v}");
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{material}/{pumpe}"),
        &geraet,
        Some(&json!({"bemerkung": "Schlauch undicht"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    // Was der Führung bleibt: 403.
    for body in [
        json!({"menge": 300}),
        json!({"ausgegeben": 10}),
        json!({"art": "geraet"}),
        json!({"bezeichnung": "Sandsack groß"}),
        json!({"br_id": schule}),
    ] {
        let (s, _) = anfrage_json(
            &app,
            "PATCH",
            &format!("{material}/{saecke}"),
            &geraet,
            Some(&body),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{body}");
    }
}

/// LLH-2536 (Entwurf LLH-2298, „Material im Feld“): UHS-Tablet und UHS-Laptop lesen die Posten
/// ihrer UHS, buchen Entnahmen und Rücklagen über `movements` (zwei Geräte addieren sich), lesen
/// „Letzte Buchungen“, setzen Status und Bemerkung und nehmen den eigenen Statuswechsel zurück.
/// Ein Posten anderswo ist 404; Menge, Ausgabe, Art, Angaben und Ort ändert kein Gerät (403),
/// Aufteilen, Herausnehmen und Erfassen fehlen in der Routenliste.
#[tokio::test]
async fn uhs_geraete_buchen_material_der_eigenen_uhs() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let laptop = laptop(&app, &admin, einsatz, nord).await;
    let material = format!("/api/incidents/{einsatz}/material");
    let posten = |body: Value| {
        let app = app.clone();
        let admin = admin.clone();
        let material = material.clone();
        async move {
            let (s, v) = anfrage_json(&app, "POST", &material, &admin, Some(&body)).await;
            assert_eq!(s, StatusCode::CREATED, "{v}");
            v["id"].as_i64().unwrap()
        }
    };
    let decken = posten(json!({
        "adhoc": {"bezeichnung": "Rettungsdecke"}, "menge": 50, "art": "verbrauchsgut",
        "uhs_id": nord
    }))
    .await;
    let pumpe = posten(json!({"adhoc": {"bezeichnung": "Absaugpumpe"}, "uhs_id": nord})).await;
    let fremd = posten(json!({
        "adhoc": {"bezeichnung": "Kühlkompresse"}, "menge": 20, "art": "verbrauchsgut",
        "uhs_id": sued
    }))
    .await;
    let frei = posten(json!({
        "adhoc": {"bezeichnung": "Verbandpäckchen"}, "menge": 40, "art": "verbrauchsgut"
    }))
    .await;

    // Lesen: nur die eigene UHS, Tablet wie Laptop.
    for geraet in [&tablet, &laptop] {
        let (s, v) = anfrage(&app, "GET", &material, geraet, None).await;
        assert_eq!(s, StatusCode::OK, "{v}");
        let mut ids: Vec<i64> = v
            .as_array()
            .unwrap()
            .iter()
            .map(|m| m["id"].as_i64().unwrap())
            .collect();
        ids.sort_unstable();
        assert_eq!(ids, vec![decken, pumpe], "nur die eigene UHS: {v}");
    }

    // Entnehmen: Tablet 3 (mit Replay), Laptop 2; beide addieren sich.
    let bewegung = |em: i64| format!("{material}/{em}/movements");
    let entnahme = json!({"kind": "issue", "quantity": 3, "client_id": "tablet-1"});
    for _ in 0..2 {
        let (s, v) = anfrage_json(&app, "POST", &bewegung(decken), &tablet, Some(&entnahme)).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        assert_eq!(v["material"]["ausgegeben"], 3, "Replay bucht einmal: {v}");
    }
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &bewegung(decken),
        &laptop,
        Some(&json!({"kind": "issue", "quantity": 2})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["material"]["ausgegeben"], 5, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &bewegung(decken),
        &tablet,
        Some(&json!({"kind": "return", "quantity": 1})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["material"]["ausgegeben"], 4, "{v}");

    // Die Führung sieht den Rest live in der Materialliste.
    let (_, v) = anfrage(&app, "GET", &material, &admin, None).await;
    let zeile = v
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["id"] == decken)
        .unwrap()
        .clone();
    assert_eq!(zeile["ausgegeben"], 4, "{zeile}");

    // Letzte Buchungen: neueste zuerst, mit dem Anzeigenamen des Geräts („Stelle · Gerät“).
    let (s, v) = anfrage(&app, "GET", &bewegung(decken), &tablet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let liste = v.as_array().unwrap();
    assert_eq!(liste.len(), 3, "{v}");
    assert_eq!(liste[0]["kind"], "return", "{v}");
    assert_eq!(liste[0]["booked_by"], "UHS Nord · Tablet 1", "{v}");
    assert_eq!(liste[1]["booked_by"], "UHS Nord · Laptop 1", "{v}");

    // Ein Posten anderswo (andere UHS, ohne Ort) ist 404, lesen wie buchen.
    for em in [fremd, frei] {
        let (s, _) = anfrage_json(
            &app,
            "POST",
            &bewegung(em),
            &tablet,
            Some(&json!({"kind": "issue", "quantity": 1})),
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "Bewegung an {em}");
        let (s, _) = anfrage(&app, "GET", &bewegung(em), &tablet, None).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "Letzte Buchungen an {em}");
        let (s, _) = anfrage_json(
            &app,
            "PATCH",
            &format!("{material}/{em}"),
            &tablet,
            Some(&json!({"status": "defekt"})),
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "Status an {em}");
    }

    // Status am Gerät setzen und zurücknehmen.
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{material}/{pumpe}"),
        &tablet,
        Some(&json!({"status": "defekt"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["status"], "defekt", "{v}");
    let beleg = v["status_ruecknahme"].clone();
    assert!(beleg.is_object(), "Beleg für Rückgängig: {v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{material}/{pumpe}/status/undo"),
        &tablet,
        Some(&beleg),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["status"], "einsatzbereit", "{v}");
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{material}/{pumpe}"),
        &laptop,
        Some(&json!({"bemerkung": "Akku schwach"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    // Was der Führung bleibt: 403.
    for body in [
        json!({"menge": 2}),
        json!({"ausgegeben": 10}),
        json!({"art": "geraet"}),
        json!({"bezeichnung": "Rettungsdecke groß"}),
        json!({"uhs_id": sued}),
        json!({"uhs_id": null}),
    ] {
        let (s, _) = anfrage_json(
            &app,
            "PATCH",
            &format!("{material}/{decken}"),
            &tablet,
            Some(&body),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{body}");
    }
    for (m, pfad, body) in [
        (
            "POST",
            format!("{material}/{decken}/split"),
            Some(json!({"menge": 1})),
        ),
        ("POST", format!("{material}/{decken}/stand-down"), None),
        (
            "POST",
            material.clone(),
            Some(json!({"adhoc": {"bezeichnung": "Trage"}, "uhs_id": nord})),
        ),
    ] {
        for geraet in [&tablet, &laptop] {
            let (s, _) = anfrage_json(&app, m, &pfad, geraet, body.as_ref()).await;
            assert_eq!(s, StatusCode::FORBIDDEN, "{m} {pfad}");
        }
    }
}

/// LLH-2537 (Entwurf LLH-2298, „Weitergeben am BR“): das BR-Gerät gibt Material des eigenen Raums
/// an eine Einheit im Raum weiter. 50 von 200 Sandsäcken teilen den Posten (die Führung sieht
/// beide Zeilen, das ETB den Wechsel), die ganze Menge wechselt nur den Ort. Eine Einheit
/// außerhalb des Raums ist kein Ziel (403), ein Posten außerhalb des Raums nicht vorhanden (404).
#[tokio::test]
async fn br_geraet_gibt_material_an_eine_einheit_im_raum_weiter() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let schule = br_anlegen(&app, &admin, einsatz, "BR Schule", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let material = format!("/api/incidents/{einsatz}/material");
    let posten = |body: Value| {
        let app = app.clone();
        let admin = admin.clone();
        let material = material.clone();
        async move {
            let (s, v) = anfrage_json(&app, "POST", &material, &admin, Some(&body)).await;
            assert_eq!(s, StatusCode::CREATED, "{v}");
            v["id"].as_i64().unwrap()
        }
    };
    let sandsaecke = posten(json!({
        "adhoc": {"bezeichnung": "Sandsäcke"}, "menge": 200, "br_id": sportplatz
    }))
    .await;
    let lichtmast = posten(json!({
        "adhoc": {"bezeichnung": "Lichtmast"}, "art": "geraet", "br_id": sportplatz
    }))
    .await;
    let fremd = posten(json!({
        "adhoc": {"bezeichnung": "Planen"}, "menge": 20, "br_id": schule
    }))
    .await;
    let bergung = einheit_bilden(&app, &admin, einsatz, "Bergungsgruppe 2").await;
    let draussen = einheit_bilden(&app, &admin, einsatz, "LF Nord").await;
    let nebenan = einheit_bilden(&app, &admin, einsatz, "RTW 1").await;
    let (s, v) = belegen(&app, &geraet, einsatz, sportplatz, bergung, "eintritt").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = belegen(&app, &admin, einsatz, schule, nebenan, "eintritt").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let weiter = |em: i64| format!("{material}/{em}/pass-on");

    // Ziel außerhalb des Raums: ohne Raum und im anderen Raum 403, nichts geschrieben.
    for einheit in [draussen, nebenan] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &weiter(sandsaecke),
            &geraet,
            Some(&json!({"quantity": 50, "einheit_id": einheit})),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "Einheit {einheit}: {v}");
    }
    // Quelle außerhalb des eigenen Raums: 404, auch mit einer Einheit dort.
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &weiter(fremd),
        &geraet,
        Some(&json!({"quantity": 5, "einheit_id": nebenan})),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremder Raum");
    // Mehr als der Rest: 409.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &weiter(sandsaecke),
        &geraet,
        Some(&json!({"quantity": 201, "einheit_id": bergung})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["error"], "Nur noch 200 von 200 übrig", "{v}");

    // 50 von 200 in einem Schritt: zwei Zeilen, 150 im Raum, 50 bei der Einheit.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &weiter(sandsaecke),
        &geraet,
        Some(&json!({"quantity": 50, "einheit_id": bergung})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v[0]["id"], sandsaecke, "{v}");
    assert_eq!(v[0]["menge"], 150, "{v}");
    assert_eq!(v[0]["br_id"], sportplatz, "{v}");
    assert_eq!(v[1]["menge"], 50, "{v}");
    assert_eq!(v[1]["einheit_id"], bergung, "{v}");
    assert!(v[1]["br_id"].is_null(), "{v}");

    // Das Gerät sieht danach nur noch den Teil im Raum; die Führung beide Zeilen.
    let (_, v) = anfrage(&app, "GET", &material, &geraet, None).await;
    let sand: Vec<&Value> = v
        .as_array()
        .unwrap()
        .iter()
        .filter(|m| m["bezeichnung"] == "Sandsäcke")
        .collect();
    assert_eq!(sand.len(), 1, "{v}");
    assert_eq!(sand[0]["menge"], 150);
    let (_, v) = anfrage(&app, "GET", &material, &admin, None).await;
    let mut sand: Vec<(i64, Value)> = v
        .as_array()
        .unwrap()
        .iter()
        .filter(|m| m["bezeichnung"] == "Sandsäcke")
        .map(|m| (m["menge"].as_i64().unwrap(), m["einheit_id"].clone()))
        .collect();
    sand.sort_by_key(|(menge, _)| *menge);
    assert_eq!(sand, vec![(50, json!(bergung)), (150, Value::Null)]);

    // Das Gerät (ganz): der Lichtmast wechselt nur den Ort, keine zweite Zeile.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &weiter(lichtmast),
        &geraet,
        Some(&json!({"quantity": 1, "einheit_id": bergung})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v.as_array().unwrap().len(), 1, "{v}");
    assert_eq!(v[0]["id"], lichtmast, "{v}");
    assert_eq!(v[0]["einheit_id"], bergung, "{v}");

    // ETB: der Wechsel mit Raum und Einheit, Erfasser ist das Gerät.
    let etb = system_etb(&app, &admin, einsatz).await;
    assert!(
        etb.iter().any(|(t, wer)| t
            == "Material «Sandsäcke» aufgeteilt: 200 → 150 + 50, davon 50: \
                Bereitstellungsraum «BR Sportplatz» → Einheit «Bergungsgruppe 2»"
            && wer == "BR Sportplatz · Tablet BR"),
        "{etb:?}"
    );
    assert!(
        etb.iter().any(|(t, _)| t
            == "Material «Lichtmast» (×1): Bereitstellungsraum «BR Sportplatz» → \
                Einheit «Bergungsgruppe 2»"),
        "{etb:?}"
    );
}

/// LLH-2537: eine Person gibt ebenfalls nur an eine Einheit im Raum des Postens weiter; eine
/// andere Einheit ist dort kein Gerätefall, sondern 422 mit Grund.
#[tokio::test]
async fn weitergeben_einer_person_prueft_den_raum_mit_grund() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let material = format!("/api/incidents/{einsatz}/material");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &material,
        &admin,
        Some(&json!({"adhoc": {"bezeichnung": "Decken"}, "menge": 10, "br_id": sportplatz})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let decken = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &material,
        &admin,
        Some(&json!({"adhoc": {"bezeichnung": "Funkgerät"}, "menge": 1})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let ohne_ort = v["id"].as_i64().unwrap();
    let draussen = einheit_bilden(&app, &admin, einsatz, "LF Nord").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{material}/{decken}/pass-on"),
        &admin,
        Some(&json!({"quantity": 3, "einheit_id": draussen})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(
        v["error"], "Die Einheit steht nicht in diesem Bereitstellungsraum",
        "{v}"
    );
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{material}/{ohne_ort}/pass-on"),
        &admin,
        Some(&json!({"quantity": 1, "einheit_id": draussen})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("{material}/{decken}/pass-on"),
        &admin,
        Some(&json!({"quantity": 0, "einheit_id": draussen})),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

/// LLH-1383 design.md D11: eine Nachforderung mit Ziel = eigener Raum bleibt der Führung. Das
/// BR-Gerät liest sie nicht, meldet ihr Eintreffen nicht und übernimmt sie nicht als Einheit; das
/// Eintreffen am Raum bucht es weiter über „Eintreffen buchen“.
#[tokio::test]
async fn br_geraet_sieht_keine_nachforderung_auch_mit_ziel_eigener_raum() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let nord = br_anlegen(&app, &admin, einsatz, "BR Nord", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, nord).await;
    let (s, n) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        &admin,
        Some(
            &json!({"art": "RTW", "anzahl": 1, "adressat_kategorie": "leitstelle",
                     "ziel_br_id": nord}),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{n}");
    let nid = n["id"].as_i64().unwrap();
    for stufe in ["zugesagt", "unterwegs"] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/resource-requests/{nid}/status"),
            &admin,
            Some(&json!({"status": stufe})),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{stufe}: {v}");
    }

    for (m, pfad, body) in [
        (
            "GET",
            format!("/api/incidents/{einsatz}/resource-requests"),
            None,
        ),
        (
            "POST",
            format!("/api/incidents/{einsatz}/resource-requests/{nid}/status"),
            Some(json!({"status": "eingetroffen"})),
        ),
        (
            "POST",
            format!("/api/incidents/{einsatz}/units/from-resource-request"),
            Some(
                json!({"nachforderung_id": nid, "einheiten": [{"name": "83-1"}],
                        "in_bereitstellungsraum": true}),
            ),
        ),
        (
            "POST",
            format!("/api/incidents/{einsatz}/resource-requests/{nid}/arrival"),
            Some(json!({"als": "melden"})),
        ),
    ] {
        let (s, _) = anfrage_json(&app, m, &pfad, &geraet, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {pfad}");
    }
    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        v[0]["status"], "unterwegs",
        "das Gerät hat nichts geschaltet"
    );
}

/// LLH-1387 (design.md D1–D4): das BR-Gerät liest die erwarteten Kräfte aus Nachforderungen mit
/// Ziel = eigener Raum als schmale Projektion ohne Freitexte (Art und Rufnamen ausgenommen), die
/// eines fremden Raums nicht (404); die Nachforderungsliste bleibt 403. Bucht es eine erwartete
/// Kraft mit Verweis, steht der Verweis an Einheit und Nachforderung; der Status bleibt, bis alle
/// angeforderten Kräfte gebucht sind, dann meldet die Buchung das Eintreffen (LLH-2296, auch am
/// Gerät des Raums).
#[tokio::test]
async fn br_geraet_sieht_erwartete_kraefte_des_eigenen_raums_und_bucht_mit_verweis() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let nord = br_anlegen(&app, &admin, einsatz, "BR Nord", true).await;
    let sued = br_anlegen(&app, &admin, einsatz, "BR Süd", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, nord).await;
    let mut ids = Vec::new();
    for ziel in [nord, sued] {
        let (s, n) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/resource-requests"),
            &admin,
            Some(
                &json!({"art": "RTW", "anzahl": 2, "adressat_kategorie": "leitstelle",
                         "adressat_bezeichnung": "ILS Nord", "begruendung": "Lage",
                         "bezeichnung": "Transport", "ziel_br_id": ziel}),
            ),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{n}");
        let nid = n["id"].as_i64().unwrap();
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/resource-requests/{nid}/commitment"),
            &admin,
            Some(&json!({"rufnamen": ["83-1", "83-2"]})),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
        ids.push(nid);
    }
    let pfad = |br: i64| format!("/api/incidents/{einsatz}/staging-areas/{br}/expected");

    let (s, v) = anfrage_json(&app, "GET", &pfad(nord), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let liste = v.as_array().unwrap();
    assert_eq!(liste.len(), 1, "nur die des eigenen Raums: {v}");
    assert_eq!(liste[0]["nachforderung_id"], ids[0]);
    assert_eq!(liste[0]["rufnamen"], json!(["83-1", "83-2"]));
    let mut alle = Vec::new();
    schluessel(&v, &mut alle);
    for frei in [
        "bezeichnung",
        "begruendung",
        "adressat_bezeichnung",
        "ziel_text",
        "abgelehnt_grund",
        "zurueckgezogen_grund",
        "erstellt_von_name",
    ] {
        assert!(!alle.iter().any(|k| k == frei), "{frei} am Gerät: {v}");
    }
    let (s, _) = anfrage_json(&app, "GET", &pfad(sued), &geraet, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremder Raum");
    let (s, _) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "die Liste bleibt der Führung");

    // Buchen mit Verweis: unangemeldet, die Einheit trägt ihn, die Nachforderung nennt sie.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas/{nord}/arrival"),
        &geraet,
        Some(
            &json!({"unangemeldet": {"fahrzeuge": [{"funkrufname": "83-1"}]},
                     "nachforderung_id": ids[0]}),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let neu = v["einheit_id"].as_i64().unwrap();
    // Eine Nachforderung eines fremden Raums verrät das Gerät nichts: 404.
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas/{nord}/arrival"),
        &geraet,
        Some(
            &json!({"unangemeldet": {"fahrzeuge": [{"funkrufname": "83-2"}]},
                     "nachforderung_id": ids[1]}),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let n = v
        .as_array()
        .unwrap()
        .iter()
        .find(|n| n["id"] == ids[0])
        .unwrap();
    assert_eq!(n["einheit_ids"], json!([neu]));
    assert_eq!(n["status"], "zugesagt", "erst eine von zwei Kräften");
    let (_, v) = anfrage_json(&app, "GET", &pfad(nord), &geraet, None).await;
    assert_eq!(v[0]["rufnamen"], json!(["83-2"]), "{v}");

    // Die zweite Kraft: die Buchung am Gerät meldet das Eintreffen, direkt aus „Zugesagt“.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas/{nord}/arrival"),
        &geraet,
        Some(
            &json!({"unangemeldet": {"fahrzeuge": [{"funkrufname": "83-2"}]},
                     "nachforderung_id": ids[0]}),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (_, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        &admin,
        None,
    )
    .await;
    let n = v
        .as_array()
        .unwrap()
        .iter()
        .find(|n| n["id"] == ids[0])
        .unwrap();
    assert_eq!(n["status"], "eingetroffen", "{n}");
    assert!(n["unterwegs_at"].is_null(), "keine Abfahrt gemeldet: {n}");
}

/// LLH-1300 (design.md D2/D3): das BR-Gerät findet Einheiten-Vorlagen über `…/stamm-treffer` am
/// eigenen Raum (fremder Raum 404), ohne den Stammdaten-Katalog lesen zu dürfen (403), und bucht
/// eine davon: die Einheit wird gebildet und steht im Raum, danach ist sie kein Treffer mehr.
#[tokio::test]
async fn br_geraet_findet_stamm_treffer_ohne_katalog_und_bucht_sie() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let nord = br_anlegen(&app, &admin, einsatz, "BR Nord", true).await;
    let sued = br_anlegen(&app, &admin, einsatz, "BR Süd", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, nord).await;
    let org: i64 = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();
    let typ: i64 = sqlx::query_scalar(
        "INSERT INTO einheit_typ (org_id, label) VALUES (?, 'Löschzug') RETURNING id",
    )
    .bind(org)
    .fetch_one(&pool)
    .await
    .unwrap();
    let vorlage: i64 = sqlx::query_scalar(
        "INSERT INTO einheit_vorlage (org_id, name, typ_id, funkrufname, bemerkung) \
         VALUES (?, 'Florian Musterstadt 1', ?, 'FL MUS 1', 'Schlüssel im Spind') RETURNING id",
    )
    .bind(org)
    .bind(typ)
    .fetch_one(&pool)
    .await
    .unwrap();
    let fz: i64 = sqlx::query_scalar(
        "INSERT INTO fahrzeug (org_id, funkrufname, fahrzeugtyp) VALUES (?, '1-44-1', 'HLF') \
         RETURNING id",
    )
    .bind(org)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO einheit_vorlage_fahrzeug (vorlage_id, fahrzeug_id) VALUES (?, ?)")
        .bind(vorlage)
        .bind(fz)
        .execute(&pool)
        .await
        .unwrap();
    let pfad = |br: i64, suche: &str| {
        format!("/api/incidents/{einsatz}/staging-areas/{br}/master-data-matches?suche={suche}")
    };

    let (s, v) = anfrage_json(
        &app,
        "GET",
        &pfad(nord, "Florian%20Musterstadt%201"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v.as_array().unwrap().len(), 1, "{v}");
    assert_eq!(v[0]["vorlage_id"], vorlage);
    assert_eq!(v[0]["fahrzeuge"], json!(["1-44-1"]));
    assert!(
        !v.to_string().contains("Spind"),
        "keine Bemerkung am Gerät: {v}"
    );
    let (s, v) = anfrage_json(&app, "GET", &pfad(nord, "fl"), &geraet, None).await;
    assert_eq!((s, v), (StatusCode::OK, json!([])), "zu kurz");
    let (s, _) = anfrage_json(&app, "GET", &pfad(sued, "florian"), &geraet, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremder Raum");
    for katalog in ["/api/unit-templates", "/api/vehicles"] {
        let (s, _) = anfrage_json(&app, "GET", katalog, &geraet, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{katalog}");
    }
    let (s, _) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units/from-template/{vorlage}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(
        s,
        StatusCode::FORBIDDEN,
        "Vorschau des Bildens bleibt der Führung"
    );

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas/{nord}/arrival"),
        &geraet,
        Some(&json!({"vorlage": {"vorlage_id": vorlage}, "client_id": "st-1"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["unangemeldet"], false);
    assert!(v.get("meldung_id").is_none(), "keine Meldung: {v}");
    let einheit = v["einheit_id"].as_i64().unwrap();
    let (br_id, name): (Option<i64>, String) =
        sqlx::query_as("SELECT aktueller_br_id, name FROM einsatz_einheit WHERE id = ?")
            .bind(einheit)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        (br_id, name.as_str()),
        (Some(nord), "Florian Musterstadt 1")
    );
    // Wiederholt gesendet: dieselbe Einheit, nichts doppelt.
    let (s, w) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas/{nord}/arrival"),
        &geraet,
        Some(&json!({"vorlage": {"vorlage_id": vorlage}, "client_id": "st-1"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{w}");
    assert_eq!(w["einheit_id"], einheit);
    let einheiten: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_einheit WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(einheiten, 1);
    // Jetzt im Einsatz: kein Treffer mehr, ein zweites Buchen ist 422.
    let (_, v) = anfrage_json(&app, "GET", &pfad(nord, "florian"), &geraet, None).await;
    assert_eq!(v, json!([]));
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas/{nord}/arrival"),
        &geraet,
        Some(&json!({"vorlage": {"vorlage_id": vorlage}})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
}

/// Meldungen an die Einsatzleitung wie am UHS-Laptop: anlegen und nur die eigenen lesen.
#[tokio::test]
async fn br_geraet_meldet_und_liest_nur_eigene_meldungen() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let meldungen = format!("/api/incidents/{einsatz}/reports");
    let meldung = |inhalt: &str| {
        json!({
            "absender": "BR Sportplatz",
            "meldeweg": "persoenlich",
            "inhalt": inhalt,
            "ereigniszeit": "2026-10-08 10:00:00",
        })
    };

    let (s, v) = anfrage_json(&app, "POST", &meldungen, &admin, Some(&meldung("Lage"))).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &meldungen,
        &geraet,
        Some(&meldung("Raum voll")),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage(&app, "GET", &meldungen, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let inhalte: Vec<&str> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["inhalt"].as_str().unwrap())
        .collect();
    assert_eq!(inhalte, vec!["Raum voll"], "nur die eigene Meldung");
}

/// Ein widerrufenes BR-Gerät verliert sofort jeden Zugriff.
#[tokio::test]
async fn widerrufenes_br_geraet_verliert_den_raum() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let (id, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let raum = format!("/api/incidents/{einsatz}/staging-areas/{sportplatz}");
    let (s, _) = anfrage(&app, "GET", &raum, &geraet, None).await;
    assert_eq!(s, StatusCode::OK);

    widerrufen(&app, &admin, einsatz, id).await;
    let (s, _) = anfrage(&app, "GET", &raum, &geraet, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

/// Der Live-Kanal des BR-Geräts trägt die Änderungen am Raum, aber kein ETB: eine Anmeldung durch
/// die Einsatzleitung erreicht das Tablet, ihr ETB-Eintrag nicht.
#[tokio::test]
async fn live_kanal_des_br_geraets_traegt_den_raum_ohne_etb() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let lf = einheit_bilden(&app, &admin, einsatz, "LF Nord").await;

    let mut br_strom = live_geraet(&app, &geraet, einsatz).await;
    let mut admin_strom = live_geraet(&app, &admin, einsatz).await;
    let (s, v) = belegen(&app, &admin, einsatz, sportplatz, lf, "eintritt").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    let mut beim_admin = Vec::new();
    strom_lesen(
        &mut admin_strom,
        &mut beim_admin,
        Duration::from_millis(500),
    )
    .await;
    assert!(
        beim_admin.iter().any(|e| e == "etb"),
        "Gegenprobe: {beim_admin:?}"
    );
    let mut beim_br = Vec::new();
    strom_lesen(&mut br_strom, &mut beim_br, Duration::from_millis(500)).await;
    assert!(
        beim_br.iter().any(|e| e == "bereitstellungsraum"),
        "{beim_br:?}"
    );
    assert!(!beim_br.iter().any(|e| e == "etb"), "{beim_br:?}");
}

/// Abruf aus dem Bereitstellungsraum (LLH-1085, Spec `funktionsansichten`, „Abruf sehen“,
/// „Ausrücken bestätigen“, „Abrufen am Gerät“): die Einsatzleitung ruft mit Ziel und Auftrag ab,
/// das Gerät erhält `bereitstellungsraum`, aber weder `etb` noch `auftrag`, sieht den Abruf im
/// Detail und bucht das Ausrücken als Austritt; Abrufen und Zurücknehmen sind 403, nichts
/// geschrieben, keine Benachrichtigung an das Gerät.
#[tokio::test]
async fn br_geraet_sieht_abruf_bestaetigt_ausruecken_ruft_nicht_ab() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/sectors"),
        &admin,
        Some(&json!({"name": "EA Deich"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let deich = v["id"].as_i64().unwrap();
    let hlf = einheit_bilden(&app, &admin, einsatz, "HLF 20").await;
    let lf = einheit_bilden(&app, &admin, einsatz, "LF Nord").await;
    for e in [hlf, lf] {
        let (s, v) = belegen(&app, &geraet, einsatz, sportplatz, e, "eintritt").await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }
    let raum = format!("/api/incidents/{einsatz}/staging-areas/{sportplatz}");
    let anzahl = || async {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM br_belegung WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap()
    };

    // Das Gerät ruft nicht ab und nimmt nicht zurück.
    let vorher = anzahl().await;
    for pfad in [format!("{raum}/dispatch"), format!("{raum}/dispatch/void")] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &pfad,
            &geraet,
            Some(&json!({"objekt_typ": "einheit", "objekt_id": lf})),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{pfad}: {v}");
    }
    assert_eq!(anzahl().await, vorher, "nichts geschrieben");

    let mut br_strom = live_geraet(&app, &geraet, einsatz).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{raum}/dispatch"),
        &admin,
        Some(
            &json!({"objekt_typ": "einheit", "objekt_id": hlf, "abschnitt_id": deich,
                     "auftrag_text": "Sandsackverbau"}),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let mut beim_br = Vec::new();
    strom_lesen(&mut br_strom, &mut beim_br, Duration::from_millis(500)).await;
    assert!(
        beim_br.iter().any(|e| e == "bereitstellungsraum"),
        "{beim_br:?}"
    );
    assert!(!beim_br.iter().any(|e| e == "etb"), "{beim_br:?}");
    assert!(!beim_br.iter().any(|e| e == "auftrag"), "{beim_br:?}");

    let (s, d) = anfrage(&app, "GET", &raum, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{d}");
    let zeile = d["einheiten"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == hlf)
        .unwrap()
        .clone();
    assert_eq!(zeile["abruf"]["ziel_anzeige"], "EA Deich", "{zeile}");

    // Ausrücken bestätigen ist der Austritt.
    let (s, v) = belegen(&app, &geraet, einsatz, sportplatz, hlf, "austritt").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let etb = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t == "HLF 20 rückt aus Bereitstellungsraum BR Sportplatz aus nach EA Deich"),
        "{etb:?}"
    );
    let geraet_benutzer: i64 =
        sqlx::query_scalar("SELECT erfasst_von FROM br_belegung WHERE id = ?")
            .bind(v["id"].as_i64().unwrap())
            .fetch_one(&pool)
            .await
            .unwrap();
    let an_geraet: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung WHERE benutzer_id = ?")
            .bind(geraet_benutzer)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(an_geraet, 0, "keine Benachrichtigung an das Gerät");
}

/// Spec-Szenario „Abgerufene Kraft verlegen“ am Gerät (LLH-1085, tasks.md 3.5): Das Gerät eines
/// anderen Raums holt eine abgerufene Kraft nicht per Wechsel herein (422, nichts geschrieben,
/// sie bleibt abgerufen im alten Raum); eine nicht abgerufene Kraft holt es herein.
#[tokio::test]
async fn br_geraet_holt_abgerufene_kraft_nicht_per_wechsel_herein() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let schule = br_anlegen(&app, &admin, einsatz, "BR Schule", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, schule).await;
    let hlf = einheit_bilden(&app, &admin, einsatz, "HLF 20").await;
    let lf = einheit_bilden(&app, &admin, einsatz, "LF Nord").await;
    for e in [hlf, lf] {
        let (s, v) = belegen(&app, &admin, einsatz, sportplatz, e, "eintritt").await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }
    let alt = format!("/api/incidents/{einsatz}/staging-areas/{sportplatz}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{alt}/dispatch"),
        &admin,
        Some(&json!({"objekt_typ": "einheit", "objekt_id": hlf})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let anzahl = || async {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM br_belegung WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap()
    };

    let vorher = anzahl().await;
    let (s, v) = belegen(&app, &geraet, einsatz, schule, hlf, "wechsel").await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(anzahl().await, vorher, "nichts geschrieben");
    let (_, d) = anfrage(&app, "GET", &alt, &admin, None).await;
    let zeile = d["einheiten"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == hlf)
        .cloned()
        .unwrap_or_else(|| panic!("HLF 20 bleibt im alten Raum: {d}"));
    assert!(zeile["abruf"].is_object(), "bleibt abgerufen: {zeile}");

    // Gegenprobe: dieselbe Buchung mit einer nicht abgerufenen Kraft gelingt.
    let (s, v) = belegen(&app, &geraet, einsatz, schule, lf, "wechsel").await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
}

// ---------- Kräfte der UHS (LFH-1045) ----------

/// Ad-hoc-Kraft im Einsatz (ohne UHS), disponiert von der Leitung; liefert die `ep_id`.
async fn uhs_kraft(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel"),
        cookie,
        Some(&json!({"adhoc": {"name": name, "staerke_position": "mannschaft"}})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

/// Die Stärke der UHS aus dem Detail, wie die Leitung sie sieht.
async fn uhs_staerke(app: &axum::Router, cookie: &str, einsatz: i64, uhs: i64) -> Value {
    let (s, v) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v["staerke"].clone()
}

#[tokio::test]
async fn laptop_pflegt_die_kraefte_nur_der_eigenen_uhs() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let geraet = laptop(&app, &admin, einsatz, nord).await;
    let kraefte = |uhs: i64| format!("/api/incidents/{einsatz}/uhs/{uhs}/forces");
    let frei = uhs_kraft(&app, &admin, einsatz, "Freie Kraft").await;
    let bei_sued = uhs_kraft(&app, &admin, einsatz, "Kraft Süd").await;
    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("{}/{bei_sued}", kraefte(sued)),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Leitung ordnet der UHS Süd zu");

    // Auswahl: nur Kräfte ohne UHS.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("{}/available", kraefte(nord)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ids: Vec<i64> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|k| k["id"].as_i64().unwrap())
        .collect();
    assert_eq!(ids, vec![frei], "{v}");

    // Freie Kraft zuordnen: Erfolg, Stärke der eigenen UHS steigt.
    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("{}/{frei}", kraefte(nord)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        uhs_staerke(&app, &geraet, einsatz, nord).await,
        json!({"fuehrer": 0, "unterfuehrer": 0, "mannschaft": 1})
    );
    let (_, detail) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs/{nord}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(detail["kraefte"][0]["name"], "Freie Kraft", "{detail}");

    // Eine Kraft der UHS Süd holt der Laptop nicht zu sich.
    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("{}/{bei_sued}", kraefte(nord)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert_eq!(
        uhs_staerke(&app, &admin, einsatz, sued).await["mannschaft"],
        json!(1),
        "bleibt an der UHS Süd"
    );

    // Fremde UHS: lesen und ändern 404.
    for (methode, pfad, body) in [
        ("GET", format!("{}/available", kraefte(sued)), None),
        ("PUT", format!("{}/{frei}", kraefte(sued)), None),
        ("DELETE", format!("{}/{bei_sued}", kraefte(sued)), None),
        (
            "POST",
            kraefte(sued),
            Some(json!({"name": "Spontan"}).to_string()),
        ),
    ] {
        let (s, _) = anfrage(&app, methode, &pfad, &geraet, body.as_deref()).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{methode} {pfad}");
    }

    // Ad hoc an der eigenen UHS erfassen, dann lösen.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &kraefte(nord),
        &geraet,
        Some(&json!({"name": "Spontanhelfer", "funktion": "Sanitäter", "staerke_position": "mannschaft"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let spontan = v["id"].as_i64().unwrap();
    assert_eq!(
        uhs_staerke(&app, &admin, einsatz, nord).await["mannschaft"],
        json!(2)
    );
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("{}/{spontan}", kraefte(nord)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);

    // Eine ganze Einheit zuordnen bleibt der Leitung.
    let einheit = common::einheit_bilden(&app, &admin, einsatz, "SEG 1").await;
    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("{}/unit/{einheit}", kraefte(nord)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    // Das Tablet erreicht keine dieser Routen und sieht keine Kräfte im Detail.
    for (methode, pfad, body) in [
        ("GET", format!("{}/available", kraefte(nord)), None),
        ("PUT", format!("{}/{frei}", kraefte(nord)), None),
        ("DELETE", format!("{}/{frei}", kraefte(nord)), None),
        (
            "POST",
            kraefte(nord),
            Some(json!({"name": "Spontan"}).to_string()),
        ),
    ] {
        let (s, _) = anfrage(&app, methode, &pfad, &tablet, body.as_deref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "Tablet {methode} {pfad}");
    }
    let (_, detail) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs/{nord}"),
        &tablet,
        None,
    )
    .await;
    assert_eq!(detail["kraefte"], json!([]), "{detail}");
}

/// Spec `lagemonitor`, „Zahl der offenen Sofortmeldungen“ (Change
/// `kcjecn9e-benachrichtigungskonzept`, D12): offen heißt unbestätigt und nicht erledigt; als
/// Sofortmeldung zählt die Meldungsart oder die Priorität „sofort“ (wie der Sofortalarm in
/// `routes/meldung.rs`). Die Antwort trägt nur die Zahl, keinen Text, Absender oder Empfänger.
#[tokio::test]
async fn lagemonitor_zaehlt_offene_sofortmeldungen_ohne_meldungsfelder() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    let lagebild = format!("/api/incidents/{einsatz}/situation-monitor");
    let meldungen = format!("/api/incidents/{einsatz}/reports");
    let offen = |v: &Value| v["sofortmeldungen_offen"].clone();

    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(offen(&v), json!(0), "{v}");

    let mut ids = Vec::new();
    for (art, prio, inhalt) in [
        ("sofortmeldung", "sofort", "Herr Geheimrat eingeklemmt"),
        ("lagemeldung", "sofort", "Gasgeruch bei Familie Verborgen"),
        (
            "sofortmeldung",
            "sofort",
            "Dritte Sofortmeldung, später erledigt",
        ),
        ("lagemeldung", "normal", "Lage ruhig"),
    ] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &meldungen,
            &admin,
            Some(&json!({
                "absender": "Melder Unbekannt",
                "empfaenger": "Empfaengerin Vertraulich",
                "meldeweg": "persoenlich",
                "inhalt": inhalt,
                "meldungsart": art,
                "prioritaet": prio,
                "ereigniszeit": "2026-10-04 10:00:00",
            })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        ids.push(v["id"].as_i64().unwrap());
    }
    // Erledigt ist nicht mehr offen, auch unbestätigt.
    sqlx::query("UPDATE meldung SET status = 'erledigt' WHERE id = ?")
        .bind(ids[2])
        .execute(&pool)
        .await
        .unwrap();

    // „Zwei offene Sofortmeldungen“.
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(offen(&v), json!(2), "{v}");
    // Nur die Zahl: kein Meldungstext, kein Absender, kein Empfänger, keine Meldungskennung.
    let text = v.to_string();
    for wort in [
        "Geheimrat",
        "Verborgen",
        "später erledigt",
        "Lage ruhig",
        "Melder Unbekannt",
        "Empfaengerin Vertraulich",
    ] {
        assert!(!text.contains(wort), "{wort} in der Antwort: {text}");
    }
    for schluessel in [
        "inhalt",
        "absender",
        "empfaenger",
        "meldung_id",
        "meldungen",
        "lfd_nr",
        "bearbeiter_name",
    ] {
        assert!(
            !text.contains(&format!("\"{schluessel}\"")),
            "Feld {schluessel} in der Antwort: {text}"
        );
    }

    // „Sofortmeldung bestätigt“: die Zahl sinkt.
    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("{meldungen}/{}/confirm", ids[0]),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(offen(&v), json!(1), "{v}");

    // Ein anderer Einsatz zählt nicht mit.
    let anderer = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{anderer}/reports"),
        &admin,
        Some(&json!({
            "absender": "Fremd",
            "meldeweg": "persoenlich",
            "inhalt": "Fremde Sofortmeldung",
            "meldungsart": "sofortmeldung",
            "prioritaet": "sofort",
            "ereigniszeit": "2026-10-04 10:00:00",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (_, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(offen(&v), json!(1), "{v}");
}

#[tokio::test]
async fn lagemonitor_zeigt_kraefte_je_uhs_nur_als_zahl() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, _tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    for name in ["Kraftmann", "Kraftfrau", "Kraftkind", "Kraftopa"] {
        let ep = uhs_kraft(&app, &admin, einsatz, name).await;
        let (s, _) = anfrage(
            &app,
            "PUT",
            &format!("/api/incidents/{einsatz}/uhs/{nord}/forces/{ep}"),
            &admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK);
    }
    // Eine Kraft ohne Stärke-Position zählt mit, als Mannschaft (LLH-1234).
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel"),
        &admin,
        Some(&json!({"adhoc": {"name": "Kraftohne"}})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let ohne = v["id"].as_i64().unwrap();
    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/uhs/{nord}/forces/{ohne}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/situation-monitor"),
        &monitor,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let uhs = v["uhs"].as_array().unwrap();
    let zahl = |id: i64| uhs.iter().find(|u| u["id"] == id).unwrap()["kraefte"].clone();
    assert_eq!(zahl(nord), json!(5));
    assert_eq!(zahl(sued), json!(0));
    let text = v.to_string();
    assert!(!text.contains("Kraft"), "Name in der Antwort: {text}");
    assert!(!text.contains("\"funktion\""), "{text}");
}

/// LLH-1153, Spec `funktionsansichten`, „Lagemonitor zeigt Gefahrenzonen und Abschnittsflächen“:
/// die Antwort des Monitors trägt die Gefahrenzonen des Einsatzes und die Flächen der Abschnitte,
/// ohne Bezirke, Skizzen, Freitexte und Leiter. `/zonen` und `/abschnitte` bleiben gesperrt.
#[tokio::test]
async fn lagemonitor_zeigt_gefahrenzonen_und_abschnittsflaechen() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    let basis = format!("/api/incidents/{einsatz}");
    for typ in ["absperrbereich", "evakuierungsbezirk", "freie_skizze"] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("{basis}/zones"),
            &admin,
            Some(&json!({
                "typ": typ,
                "geometrie_typ": "Polygon",
                "geometrie": ZONE_POLY,
                "label": "Garten Familie Muster",
                "notiz": "Herr Muster wartet am Tor",
            })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{typ}: {v}");
    }
    let leiter = uhs_kraft(&app, &admin, einsatz, "Leitmann").await;
    let mut abschnitte = Vec::new();
    for (name, kurz) in [("EA Nord", "EA-N"), ("EA Süd", "EA-S")] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("{basis}/sectors"),
            &admin,
            Some(&json!({
                "name": name,
                "kurzbezeichnung": kurz,
                "leiter_id": leiter,
                "bemerkung": "Herr Muster koordiniert",
            })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{name}: {v}");
        abschnitte.push(v["id"].as_i64().unwrap());
    }
    // Nur Nord hat eine Fläche; Süd fehlt auf der Karte.
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{basis}/sectors/{}/area", abschnitte[0]),
        &admin,
        Some(&json!({"flaeche_geojson": ZONE_POLY})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("{basis}/situation-monitor"),
        &monitor,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(namen(&v["zonen"], "typ"), ["absperrbereich"]);
    assert_eq!(v["zonen"][0]["geometrie"], json!(ZONE_POLY));
    let flaechen = v["abschnitte"].as_array().unwrap();
    assert_eq!(flaechen.len(), 1, "{v}");
    assert_eq!(flaechen[0]["id"], json!(abschnitte[0]));
    assert_eq!(flaechen[0]["bezeichnung"], json!("EA Nord"));
    assert_eq!(flaechen[0]["kurzbezeichnung"], json!("EA-N"));
    assert_eq!(flaechen[0]["flaeche_geojson"], json!(ZONE_POLY));
    let text = v.to_string();
    for wort in ["Muster", "Leitmann"] {
        assert!(!text.contains(wort), "{wort} in der Antwort: {text}");
    }
    for schluessel in [
        "label",
        "notiz",
        "leiter_id",
        "leiter_name",
        "bemerkung",
        "name",
    ] {
        assert!(
            !text.contains(&format!("\"{schluessel}\"")),
            "Feld {schluessel} in der Antwort: {text}"
        );
    }

    // Die Listen der Personen tragen Notizen und Leiter; der Monitor liest sie nicht.
    for pfad in ["zones", "sectors", "hazard-areas"] {
        let (s, _) = anfrage(&app, "GET", &format!("{basis}/{pfad}"), &monitor, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{pfad}");
    }
}

// Spec `lagemonitor`, „Gefahrenzonen mit Name und Warnstufe“ und „Zonen ohne Freitext“ (LLH-1746):
// eine Gefahrengebiet-Zone trägt Bezeichnung, höchste Warnstufe und Bestätigung ihres Gebiets,
// aber weder Beschriftung noch Notiz der Zone noch den Namen dessen, der bestätigt hat.
#[tokio::test]
async fn lagemonitor_zeigt_gefahrengebiet_mit_stufe_ohne_freitext_der_zone() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    sqlx::query(
        "UPDATE benutzer SET anzeigename = 'Beurteiler Brandt' WHERE benutzername = 'admin'",
    )
    .execute(&pool)
    .await
    .unwrap();
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    let basis = format!("/api/incidents/{einsatz}");
    let mut zonen = Vec::new();
    for typ in ["gefahrengebiet", "absperrbereich"] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("{basis}/zones"),
            &admin,
            Some(&json!({
                "typ": typ,
                "geometrie_typ": "Polygon",
                "geometrie": ZONE_POLY,
                "label": "Haus Muster",
                "notiz": "Herr Muster wartet",
            })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{typ}: {v}");
        zonen.push(v);
    }
    let gebiet = zonen[0]["gefahrengebiet_id"]
        .as_i64()
        .expect("Gebiet zur Zone");
    let gebiet_pfad = format!("{basis}/hazard-areas/{gebiet}");
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &gebiet_pfad,
        &admin,
        Some(&json!({"label": "Hangrutsch Kirchberg"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for (objekt, stufe) in [("menschen", "mittel"), ("sachwerte", "hoch")] {
        let (s, v) = anfrage_json(
            &app,
            "PUT",
            &format!("{gebiet_pfad}/matrix/rating"),
            &admin,
            Some(&json!({"gefahrentyp": "einsturz", "schutzobjekt": objekt, "warnstufe": stufe})),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
    }

    let lagebild = format!("{basis}/situation-monitor");
    let zone_von = |v: &Value, id: &Value| {
        v["zonen"]
            .as_array()
            .unwrap()
            .iter()
            .find(|z| &z["id"] == id)
            .cloned()
            .unwrap_or_else(|| panic!("Zone {id} fehlt: {v}"))
    };
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let gefahr = zone_von(&v, &zonen[0]["id"]);
    assert_eq!(
        gefahr["gebiet"],
        json!({"bezeichnung": "Hangrutsch Kirchberg", "warnstufe": "hoch", "bestaetigt": false}),
        "{v}"
    );
    let absperrung = zone_von(&v, &zonen[1]["id"]);
    assert!(absperrung.get("gebiet").is_none(), "{absperrung}");

    let (s, b) = anfrage(
        &app,
        "POST",
        &format!("{gebiet_pfad}/assessment"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{b}");
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        zone_von(&v, &zonen[0]["id"])["gebiet"]["bestaetigt"],
        json!(true)
    );

    // Ein Gebiet ohne Bezeichnung (Zone ohne Beschriftung gezeichnet): `bezeichnung` fehlt, statt
    // als `null` hinauszugehen (`src/AGENTS.md`, Optionalität ehrlich machen).
    let (s, ohne) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/zones"),
        &admin,
        Some(&json!({
            "typ": "gefahrengebiet",
            "geometrie_typ": "Polygon",
            "geometrie": ZONE_POLY,
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{ohne}");
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ohne_namen = zone_von(&v, &ohne["id"]);
    let gebiet_ohne = ohne_namen["gebiet"].as_object().expect("Gebiet zur Zone");
    assert!(!gebiet_ohne.contains_key("bezeichnung"), "{ohne_namen}");
    assert_eq!(gebiet_ohne["warnstufe"], json!("keine"));

    let text = v.to_string();
    for wort in ["Muster", "Brandt"] {
        assert!(!text.contains(wort), "{wort} in der Antwort: {text}");
    }
    for schluessel in [
        "label",
        "notiz",
        "beurteilt_von",
        "beurteilt_von_name",
        "beurteilt_at",
    ] {
        assert!(
            !text.contains(&format!("\"{schluessel}\"")),
            "Feld {schluessel} in der Antwort: {text}"
        );
    }
}

// ---------- Betreuungsstelle (LFH-1041) ----------

/// Legt eine Betreuungsstelle in Betrieb an.
async fn betreuungsstelle_anlegen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    bez: &str,
) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/care/positions"),
        cookie,
        Some(&json!({"bezeichnung": bez, "art": "notunterkunft", "kapazitaet_personen": 80})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let stelle = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/care/positions/{stelle}"),
        cookie,
        Some(&json!({"status": "in_betrieb"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    stelle
}

/// Zwei Betreuungsstellen und ein Gerät an der ersten: `(einsatz, nord, sued, kopplung, gerät)`.
async fn zwei_stellen_mit_geraet(app: &axum::Router, admin: &str) -> (i64, i64, i64, i64, String) {
    let einsatz = einsatz_anlegen(app, admin).await;
    let nord = betreuungsstelle_anlegen(app, admin, einsatz, "NU Turnhalle Nord").await;
    let sued = betreuungsstelle_anlegen(app, admin, einsatz, "NU Schule Süd").await;
    let (id, code) = kopplung(
        app,
        admin,
        einsatz,
        json!({"ansicht": "betreuungsstelle", "stelle_id": nord, "bezeichnung": "Tablet NU"}),
    )
    .await;
    let a = koppeln(app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    (einsatz, nord, sued, id, a.cookie.expect("Sitzungscookie"))
}

async fn belegung_melden(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    stelle: i64,
    belegt: i64,
) -> (StatusCode, Value) {
    anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/care/positions/{stelle}/occupancies"),
        cookie,
        Some(&json!({"belegt": belegt})),
    )
    .await
}

/// Person mit Verbleib „Notunterkunft“ an `stelle`, angelegt von der Einsatzleitung.
async fn person_in_stelle(app: &axum::Router, admin: &str, einsatz: i64, stelle: i64) -> i64 {
    let person = person_in(app, admin, einsatz, None).await["id"]
        .as_i64()
        .unwrap();
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/whereabouts"),
        admin,
        Some(&json!({"art": "notunterkunft", "betreuungsstelle_id": stelle})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    person
}

#[tokio::test]
async fn betreuungsstelle_kennt_nur_die_eigene_stelle() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, _, geraet) = zwei_stellen_mit_geraet(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/evacuation/districts"),
        &admin,
        Some(
            &json!({"bezeichnung": "Uferstraße", "plan_personen": 40, "plan_erhebung": "gezaehlt"}),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/care"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ids: Vec<i64> = v["stellen"]
        .as_array()
        .unwrap()
        .iter()
        .map(|st| st["id"].as_i64().unwrap())
        .collect();
    assert_eq!(ids, vec![nord], "nur die eigene Stelle");
    assert!(v.get("bezirke").is_none(), "keine Bezirke: {v}");
    // Bezirke sind das Modul Evakuierung (LLH-1034); das Gerät erreicht es nicht.
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/evacuation"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(
        s,
        StatusCode::FORBIDDEN,
        "Evakuierung ist für das Gerät gesperrt"
    );

    // Melden und Meldeverlauf: eigene Stelle ja, fremde 404.
    let (s, v) = belegung_melden(&app, &geraet, einsatz, nord, 12).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let eigene_meldung = v["meldung_id"].as_i64().unwrap();
    let (s, _) = belegung_melden(&app, &geraet, einsatz, sued, 3).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "Meldung an fremde Stelle");
    for (stelle, erwartet) in [(nord, StatusCode::OK), (sued, StatusCode::NOT_FOUND)] {
        let (s, v) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/care/positions/{stelle}/occupancies"),
            &geraet,
            None,
        )
        .await;
        assert_eq!(s, erwartet, "Meldeverlauf {stelle}: {v}");
    }

    // Zurücknehmen: die Meldung einer fremden Stelle gibt es für das Gerät nicht.
    let (s, v) = belegung_melden(&app, &admin, einsatz, sued, 5).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let fremde_meldung = v["meldung_id"].as_i64().unwrap();
    for (meldung, erwartet) in [
        (fremde_meldung, StatusCode::NOT_FOUND),
        (eigene_meldung, StatusCode::OK),
    ] {
        let (s, v) = anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/care/occupancies/{meldung}/undo"),
            &geraet,
            None,
        )
        .await;
        assert_eq!(s, erwartet, "Rücknahme {meldung}: {v}");
    }

    // Kopfzahl, Bezirke und Stammdaten der Stelle bleiben verboten.
    for (m, p, body) in [
        (
            "GET",
            format!("/api/incidents/{einsatz}/care/occupancy"),
            None,
        ),
        (
            "PATCH",
            format!("/api/incidents/{einsatz}/care/positions/{nord}"),
            Some(json!({"status": "geschlossen"})),
        ),
        (
            "POST",
            format!("/api/incidents/{einsatz}/care/positions"),
            Some(json!({"bezeichnung": "NU West", "art": "notunterkunft"})),
        ),
        (
            "POST",
            format!("/api/incidents/{einsatz}/care/positions/{nord}/annul"),
            None,
        ),
    ] {
        let (s, v) = anfrage_json(&app, m, &p, &geraet, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {p}: {v}");
    }

    // Die Zähler zählen den ganzen Einsatz und fehlen deshalb am Gerät.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/module-counts"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for modul in ["betreuung", "personen", "meldungen"] {
        assert!(v.get(modul).is_none(), "{modul}: {v}");
    }
}

/// Registrierliste drucken (LLH-1616, Spec `betreuung-registrierung`, „Registrierliste drucken am
/// Gerät“): die eigene Stelle mit Eintrag des Gerätekontos, eine fremde 403 ohne Eintrag, ein
/// UHS-Gerät erreicht den Abruf nicht.
#[tokio::test]
async fn betreuungsstelle_druckt_nur_die_eigene_registrierliste() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, kopplung_id, geraet) = zwei_stellen_mit_geraet(&app, &admin).await;
    let person = person_in_stelle(&app, &admin, einsatz, nord).await;
    let pfad = |stelle: i64| {
        format!("/api/incidents/{einsatz}/care/positions/{stelle}/registrations/print")
    };
    let eintraege = || async {
        sqlx::query_as::<_, (Option<i64>, i64)>(
            "SELECT person_id, benutzer_id FROM person_zugriff_audit \
             WHERE einsatz_id = ? AND art = 'registrierliste'",
        )
        .bind(einsatz)
        .fetch_all(&pool)
        .await
        .unwrap()
    };

    let (s, v) = anfrage_json(&app, "GET", &pfad(sued), &geraet, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert!(
        eintraege().await.is_empty(),
        "fremde Stelle protokolliert nichts"
    );

    let (s, v) = anfrage_json(&app, "GET", &pfad(nord), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["ohne_haushalt"][0]["id"], person);
    let konto: i64 = sqlx::query_scalar("SELECT benutzer_id FROM geraet_kopplung WHERE id = ?")
        .bind(kopplung_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(eintraege().await, vec![(Some(person), konto)]);

    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (_, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "uhs-laptop", "stelle_id": uhs, "bezeichnung": "Laptop"}),
    )
    .await;
    let laptop = koppeln(&app, &code, None)
        .await
        .cookie
        .expect("Sitzungscookie");
    let (s, _) = anfrage_json(&app, "GET", &pfad(nord), &laptop, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert_eq!(eintraege().await.len(), 1);
}

#[tokio::test]
async fn aufnahme_an_der_betreuungsstelle_bringt_in_die_eigene_stelle() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, _, geraet) = zwei_stellen_mit_geraet(&app, &admin).await;
    let (s, v) = belegung_melden(&app, &admin, einsatz, nord, 40).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    let aufgenommen = person_in(&app, &geraet, einsatz, None).await;
    assert_eq!(aufgenommen["status"], "betroffen", "{aufgenommen}");
    assert_eq!(aufgenommen["aktuelle_verbleib_art"], "notunterkunft");
    assert_eq!(aufgenommen["aktuelle_verbleib_betreuungsstelle_id"], nord);
    let aufgenommen = aufgenommen["id"].as_i64().unwrap();

    // Eine Person der anderen Stelle sieht das Gerät nicht.
    let fremd = person_in_stelle(&app, &admin, einsatz, sued).await;
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ids: Vec<i64> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["id"].as_i64().unwrap())
        .collect();
    assert_eq!(ids, vec![aufgenommen]);
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{fremd}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "Person der anderen Stelle");

    // Die Mengenmeldung bleibt führend; die Aufnahme steht nur in „davon namentlich“.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/care"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["stellen"][0]["belegung"]["belegt"], 40, "{v}");
    assert_eq!(v["namentlich"], json!([{"stelle_id": nord, "anzahl": 1}]));

    // Keine Erst-Sichtung, kein Anlass (LLH-1566), keine UHS, keine vermisste Person, keine
    // Maßnahme und kein leichter Fall (LLH-1572).
    for body in [
        json!({"name": "A", "sichtung": "SK3"}),
        json!({"name": "B", "uhs_id": 1}),
        json!({"name": "D", "anlass": "verletzung"}),
        json!({"name": "E", "massnahmen": ["kuehlung"]}),
        json!({"name": "F", "entlassen": true}),
    ] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/persons"),
            &geraet,
            Some(&body),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{body}: {v}");
    }
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        Some(&json!({"name": "C", "status": "vermisst"})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");

    // Sichtung und Anlass über die eigene Route gibt es am Gerät ebenfalls nicht.
    for (route, body) in [
        ("triage", json!({"kategorie": "SK3"})),
        ("reason", json!({"anlass": "psychisch"})),
    ] {
        let (s, _) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/persons/{aufgenommen}/{route}"),
            &geraet,
            Some(&body),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{route}");
    }
}

/// LLH-1330: eine ohne Netz vorgemerkte Aufnahme an der Betreuungsstelle trägt ihre
/// Erfassungszeit in der Anlage, im Verbleib und in dessen ETB-Eintrag.
#[tokio::test]
async fn vorgemerkte_aufnahme_an_der_betreuungsstelle_traegt_ihre_erfassungszeit() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, _sued, _, geraet) = zwei_stellen_mit_geraet(&app, &admin).await;
    let zeit = |sek: i64| {
        (chrono::Utc::now() + chrono::Duration::seconds(sek))
            .format("%Y-%m-%d %H:%M:%S")
            .to_string()
    };
    sqlx::query("UPDATE einsatz SET begonnen_at = ? WHERE id = ?")
        .bind(zeit(-3600))
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let vorgemerkt = zeit(-1200);
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &geraet,
        Some(&json!({"name": "Muster", "zeitpunkt_at": vorgemerkt, "client_id": "nu-1"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["erfasst_at"], vorgemerkt.as_str());
    let p = v["id"].as_i64().unwrap();
    let (s, d) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{d}");
    assert_eq!(d["verbleib"][0]["zeitpunkt_at"], vorgemerkt.as_str(), "{d}");
    let (_, etb) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        &admin,
        None,
    )
    .await;
    let zeilen: Vec<&Value> = etb
        .as_array()
        .unwrap()
        .iter()
        .filter(|z| {
            z["typ"] == "system" && z["inhalt"].as_str().unwrap().starts_with("Person R-001")
        })
        .collect();
    assert_eq!(zeilen.len(), 2, "erfasst und Verbleib: {zeilen:?}");
    for z in zeilen {
        assert_eq!(z["ereigniszeit"], vorgemerkt.as_str(), "{z}");
    }
}

#[tokio::test]
async fn betreuungsstelle_bringt_in_keine_fremde_notunterkunft() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, _, geraet) = zwei_stellen_mit_geraet(&app, &admin).await;
    let person = person_in_stelle(&app, &admin, einsatz, nord).await;
    let verbleib = |body: Value| {
        let app = app.clone();
        let geraet = geraet.clone();
        async move {
            anfrage_json(
                &app,
                "POST",
                &format!("/api/incidents/{einsatz}/persons/{person}/whereabouts"),
                &geraet,
                Some(&body),
            )
            .await
        }
    };

    let (s, v) = verbleib(json!({"art": "notunterkunft", "betreuungsstelle_id": sued})).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "fremde Stelle: {v}");
    let (s, v) = verbleib(json!({"art": "notunterkunft", "ziel": "Turnhalle Ost"})).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Notunterkunft ohne Stelle: {v}");
    let (s, v) = verbleib(json!({"art": "notunterkunft", "betreuungsstelle_id": nord})).await;
    assert_eq!(s, StatusCode::CREATED, "eigene Stelle: {v}");
    let (s, v) = verbleib(json!({"art": "entlassung"})).await;
    assert_eq!(s, StatusCode::CREATED, "Entlassung: {v}");

    // Nach der Entlassung sieht das Gerät die Person weiterhin, wie die UHS nach dem Austritt.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{person}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

#[tokio::test]
async fn widerrufene_betreuungsstelle_verliert_jeden_zugriff() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _, kopplung_id, geraet) = zwei_stellen_mit_geraet(&app, &admin).await;
    let (s, _) = belegung_melden(&app, &geraet, einsatz, nord, 1).await;
    assert_eq!(s, StatusCode::CREATED);

    widerrufen(&app, &admin, einsatz, kopplung_id).await;
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/care"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let (s, _) = belegung_melden(&app, &geraet, einsatz, nord, 2).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

// ---------- Verpflegung (LFH-1044) ----------

/// Ein gekoppeltes Verpflegungsgerät (einsatzweit, ohne Stelle): `(kopplung_id, geräte-cookie)`.
async fn verpflegungsgeraet(app: &axum::Router, cookie: &str, einsatz: i64) -> (i64, String) {
    let (id, code) = kopplung(
        app,
        cookie,
        einsatz,
        json!({"ansicht": "verpflegung", "bezeichnung": "Ausgabe Deich"}),
    )
    .await;
    let a = koppeln(app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    (id, a.cookie.expect("Sitzungscookie"))
}

/// Legt das Zeitfenster „Mittag“ mit 250 EP Bedarf an; liefert seine Kennung.
async fn mittag(app: &axum::Router, cookie: &str, einsatz: i64) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/catering/time-slots"),
        cookie,
        Some(&json!({
            "bezeichnung": "Mittag",
            "von_at": "2026-10-08T12:00:00Z",
            "bis_at": "2026-10-08T13:30:00Z",
            "bedarf_kraefte": 180,
            "bedarf_betreute": 70,
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

/// Sammelt alle Objektschlüssel einer Antwort, rekursiv.
fn schluessel(v: &Value, alle: &mut Vec<String>) {
    match v {
        Value::Object(o) => {
            for (k, w) in o {
                alle.push(k.clone());
                schluessel(w, alle);
            }
        }
        Value::Array(a) => a.iter().for_each(|w| schluessel(w, alle)),
        _ => {}
    }
}

/// Legt eine Verpflegungsstelle an und setzt sie auf `status` (`geplant` bleibt so).
async fn verpflegungsstelle(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    bezeichnung: &str,
    status: &str,
) -> i64 {
    let basis = format!("/api/incidents/{einsatz}/catering/positions");
    let (s, v) = anfrage_json(
        app,
        "POST",
        &basis,
        cookie,
        Some(&json!({"bezeichnung": bezeichnung, "art": "feldkueche"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let sid = v["id"].as_i64().unwrap();
    let schritte: &[&str] = match status {
        "geplant" => &[],
        "aktiv" => &["aktiv"],
        "aufgeloest" => &["aktiv", "aufgeloest"],
        _ => panic!("Status {status}"),
    };
    for st in schritte {
        let (s, v) = anfrage_json(
            app,
            "POST",
            &format!("{basis}/{sid}/status"),
            cookie,
            Some(&json!({"status": st})),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
    }
    sid
}

/// Ein Verpflegungsgerät an der Verpflegungsstelle `stelle` (LLH-1048): `(kopplung_id, cookie)`.
async fn verpflegungsgeraet_an(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    stelle: i64,
) -> (i64, String) {
    let (id, code) = kopplung(
        app,
        cookie,
        einsatz,
        json!({"ansicht": "verpflegung", "stelle_id": stelle, "bezeichnung": "Tresen"}),
    )
    .await;
    let a = koppeln(app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    (id, a.cookie.expect("Sitzungscookie"))
}

/// `geraet_gekoppelt` der Stelle `sid` in `GET …/catering`, gelesen als `cookie`.
async fn stelle_gekoppelt(app: &axum::Router, cookie: &str, einsatz: i64, sid: i64) -> Value {
    let (s, v) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/catering"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v["stellen"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == sid)
        .unwrap_or_else(|| panic!("Stelle {sid} fehlt: {v}"))["geraet_gekoppelt"]
        .clone()
}

/// LLH-1048 Teil II: Eine geplante Verpflegungsstelle, an der ein Gerät hängt, lässt sich nicht
/// stornieren (409 „Gerät gekoppelt“), auch solange der Code noch nicht eingelöst ist. Sonst
/// sähe das Gerät danach nur die einsatzweiten Zeitfenster, und jede Buchung wäre 422. Die Stelle
/// nennt das in `geraet_gekoppelt`, damit die Oberfläche „Stornieren“ mit Grund sperrt. Nach dem
/// Widerruf geht das Storno.
#[tokio::test]
async fn stelle_mit_gekoppeltem_geraet_ist_nicht_stornierbar() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kueche = verpflegungsstelle(&app, &admin, einsatz, "Feldküche", "geplant").await;
    let turnhalle = verpflegungsstelle(&app, &admin, einsatz, "Turnhalle", "geplant").await;
    assert_eq!(stelle_gekoppelt(&app, &admin, einsatz, kueche).await, false);

    // Wartend (Code noch nicht eingelöst) bindet die Stelle schon.
    let (wartend, _code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "verpflegung", "stelle_id": turnhalle, "bezeichnung": "Tresen 2"}),
    )
    .await;
    let (kid, geraet) = verpflegungsgeraet_an(&app, &admin, einsatz, kueche).await;
    assert_eq!(stelle_gekoppelt(&app, &admin, einsatz, kueche).await, true);
    assert_eq!(
        stelle_gekoppelt(&app, &admin, einsatz, turnhalle).await,
        true
    );
    // Das Gerät liest seine eigene Stelle mit demselben Feld.
    assert_eq!(stelle_gekoppelt(&app, &geraet, einsatz, kueche).await, true);

    for sid in [kueche, turnhalle] {
        let (s, v) = anfrage(
            &app,
            "DELETE",
            &format!("/api/incidents/{einsatz}/catering/positions/{sid}"),
            &admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::CONFLICT, "Stelle {sid}: {v}");
        assert!(
            v["error"].as_str().unwrap().contains("Gerät gekoppelt"),
            "Stelle {sid}: {v}"
        );
    }
    // Die Stellen stehen unverändert.
    assert_eq!(stelle_gekoppelt(&app, &admin, einsatz, kueche).await, true);

    widerrufen(&app, &admin, einsatz, kid).await;
    widerrufen(&app, &admin, einsatz, wartend).await;
    assert_eq!(stelle_gekoppelt(&app, &admin, einsatz, kueche).await, false);
    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/catering/positions/{kueche}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
}

/// Zählt die anstehenden `verpflegung`-Ereignisse am Abo und leert es; prüft die Nutzlast.
fn verpflegung_ereignisse(
    rx: &mut tokio::sync::broadcast::Receiver<lifeline_hub::live::LiveNachricht>,
    einsatz: i64,
) -> usize {
    let mut n = 0;
    while let Ok(m) = rx.try_recv() {
        if m.event == lifeline_hub::live::LiveEvent::Verpflegung {
            assert_eq!(m.data, json!({ "einsatz_id": einsatz }).to_string());
            n += 1;
        }
    }
    n
}

/// LLH-1316: Anlegen, Einlösen und Widerrufen einer Kopplung an einer Verpflegungsstelle melden
/// je ein `verpflegung`, damit die Stellenliste `geraet_gekoppelt` (und damit „Stornieren“) live
/// nachzieht. Ein zweiter Widerruf ändert nichts und meldet nichts; eine Kopplung ohne
/// Verpflegungsstelle (einsatzweit, andere Ansicht) meldet keins.
#[tokio::test]
async fn kopplung_an_verpflegungsstelle_meldet_sich_live() {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kueche = verpflegungsstelle(&app, &admin, einsatz, "Feldküche", "geplant").await;
    let mut rx = live.abonniere(einsatz);

    let (kid, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "verpflegung", "stelle_id": kueche, "bezeichnung": "Tresen"}),
    )
    .await;
    assert_eq!(verpflegung_ereignisse(&mut rx, einsatz), 1, "anlegen");
    assert_eq!(stelle_gekoppelt(&app, &admin, einsatz, kueche).await, true);

    let a = koppeln(&app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    assert_eq!(verpflegung_ereignisse(&mut rx, einsatz), 1, "einlösen");

    widerrufen(&app, &admin, einsatz, kid).await;
    assert_eq!(verpflegung_ereignisse(&mut rx, einsatz), 1, "widerrufen");
    assert_eq!(stelle_gekoppelt(&app, &admin, einsatz, kueche).await, false);
    widerrufen(&app, &admin, einsatz, kid).await;
    assert_eq!(
        verpflegung_ereignisse(&mut rx, einsatz),
        0,
        "zweiter Widerruf"
    );

    // Ohne Verpflegungsstelle: weder einsatzweit noch eine andere Ansicht.
    let (weit, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "verpflegung", "bezeichnung": "Ausgabe Deich"}),
    )
    .await;
    let a = koppeln(&app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    widerrufen(&app, &admin, einsatz, weit).await;
    let (monitor, _) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    widerrufen(&app, &admin, einsatz, monitor).await;
    assert_eq!(verpflegung_ereignisse(&mut rx, einsatz), 0, "ohne Stelle");
}

/// LLH-1814: Das Wiederöffnen widerruft jede noch offene Kopplung (Spec `einsatz-abschluss`,
/// „Kopplung bleibt beendet“). Trug eine davon eine Verpflegungsstelle, meldet es `verpflegung`
/// wie jeder andere Widerruf (LLH-1316), sonst zeigte die Stellenliste weiter „Gerät gekoppelt“.
/// Ohne Kopplung an einer Stelle meldet es keins.
#[tokio::test]
async fn wiederoeffnen_mit_kopplung_an_verpflegungsstelle_meldet_sich_live() {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let wieder_oeffnen = |einsatz: i64| {
        let app = app.clone();
        let admin = admin.clone();
        async move {
            for (pfad, body) in [
                ("close", None),
                ("reopen", Some(json!({ "grund": "Versehen" }))),
            ] {
                let (s, v) = anfrage_json(
                    &app,
                    "POST",
                    &format!("/api/incidents/{einsatz}/{pfad}"),
                    &admin,
                    body.as_ref(),
                )
                .await;
                assert_eq!(s, StatusCode::OK, "{pfad}: {v}");
            }
        }
    };

    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kueche = verpflegungsstelle(&app, &admin, einsatz, "Feldküche", "geplant").await;
    verpflegungsgeraet_an(&app, &admin, einsatz, kueche).await;
    let mut rx = live.abonniere(einsatz);
    wieder_oeffnen(einsatz).await;
    assert_eq!(
        verpflegung_ereignisse(&mut rx, einsatz),
        1,
        "Stelle gekoppelt"
    );
    assert_eq!(stelle_gekoppelt(&app, &admin, einsatz, kueche).await, false);

    let ohne = einsatz_anlegen(&app, &admin).await;
    kopplung(
        &app,
        &admin,
        ohne,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    let mut rx = live.abonniere(ohne);
    wieder_oeffnen(ohne).await;
    assert_eq!(verpflegung_ereignisse(&mut rx, ohne), 0, "ohne Stelle");
}

/// LLH-1316: Läuft eine Kopplung an einer Verpflegungsstelle ab, meldet der Takt des Planers
/// genau einmal `verpflegung` (Fenster `(letzter Takt, jetzt]`), auch wenn ein Takt dazwischen
/// an der Abfrage scheitert. Abgelaufene Kopplungen ohne Stelle oder schon widerrufene melden
/// nichts.
#[tokio::test]
async fn ablauf_einer_kopplung_an_verpflegungsstelle_meldet_sich_live() {
    use lifeline_hub::geraet::ablauf::AblaufFenster;
    let (app, pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kueche = verpflegungsstelle(&app, &admin, einsatz, "Feldküche", "geplant").await;
    let (kid, _geraet) = verpflegungsgeraet_an(&app, &admin, einsatz, kueche).await;
    let (weit, _) = verpflegungsgeraet(&app, &admin, einsatz).await;
    let turnhalle = verpflegungsstelle(&app, &admin, einsatz, "Turnhalle", "geplant").await;
    let (widerrufen_id, _) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "verpflegung", "stelle_id": turnhalle, "bezeichnung": "Tresen 2"}),
    )
    .await;
    widerrufen(&app, &admin, einsatz, widerrufen_id).await;
    let mut rx = live.abonniere(einsatz);

    let jetzt = chrono::Utc::now();
    let vorhin = lifeline_hub::zeit::formatiere_utc(jetzt - chrono::Duration::seconds(5));
    for id in [kid, weit, widerrufen_id] {
        sqlx::query("UPDATE geraet_kopplung SET laeuft_ab_at = ? WHERE id = ?")
            .bind(&vorhin)
            .bind(id)
            .execute(&pool)
            .await
            .unwrap();
    }
    assert_eq!(stelle_gekoppelt(&app, &admin, einsatz, kueche).await, false);

    // Takte wie im Planer, je 30 s: der vor dem Ablauf sieht nichts, der danach meldet ihn
    // einmal, der nächste nicht noch einmal.
    let takt = chrono::Duration::seconds(30);
    let mut fenster = AblaufFenster::ab(jetzt - takt * 2);
    assert_eq!(fenster.takt(&pool, &live, jetzt - takt).await.unwrap(), 0);
    assert_eq!(
        verpflegung_ereignisse(&mut rx, einsatz),
        0,
        "vor dem Ablauf"
    );
    assert_eq!(fenster.takt(&pool, &live, jetzt).await.unwrap(), 1);
    assert_eq!(verpflegung_ereignisse(&mut rx, einsatz), 1, "Ablauf");
    assert_eq!(fenster.takt(&pool, &live, jetzt + takt).await.unwrap(), 0);
    assert_eq!(verpflegung_ereignisse(&mut rx, einsatz), 0, "nächster Takt");

    // Scheitert die Abfrage, bleibt das Fenster stehen: der nächste Takt meldet den Ablauf nach.
    let mut fenster = AblaufFenster::ab(jetzt - takt);
    sqlx::query("ALTER TABLE geraet_kopplung RENAME TO geraet_kopplung_weg")
        .execute(&pool)
        .await
        .unwrap();
    assert!(fenster.takt(&pool, &live, jetzt).await.is_err());
    sqlx::query("ALTER TABLE geraet_kopplung_weg RENAME TO geraet_kopplung")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        verpflegung_ereignisse(&mut rx, einsatz),
        0,
        "Fehler meldet nichts"
    );
    assert_eq!(fenster.takt(&pool, &live, jetzt + takt).await.unwrap(), 1);
    assert_eq!(
        verpflegung_ereignisse(&mut rx, einsatz),
        1,
        "nach dem Fehler"
    );
}

/// LLH-1048 (LLH-1024 F7): Die Verpflegung bindet wahlweise. Ohne Stelle koppelt das Gerät
/// einsatzweit wie bisher; mit Stelle nur an eine geplante oder aktive Verpflegungsstelle des
/// eigenen Einsatzes, und es trägt deren Namen.
#[tokio::test]
async fn verpflegungsgeraet_bindet_wahlweise_an_eine_verpflegungsstelle() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen_mit(&app, &admin, "Anderer").await;

    // Ohne Stelle: einsatzweit wie bisher.
    let (_, geraet) = verpflegungsgeraet(&app, &admin, einsatz).await;
    let (s, ich) = me(&app, &geraet).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(ich["geraet"]["ansicht"], "verpflegung");
    assert!(ich["geraet"]["stelle_id"].is_null(), "{ich}");

    let fremd = verpflegungsstelle(&app, &admin, anderer, "Küche Anderswo", "aktiv").await;
    let storniert = verpflegungsstelle(&app, &admin, einsatz, "Fehlanlage", "geplant").await;
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/catering/positions/{storniert}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let aufgeloest = verpflegungsstelle(&app, &admin, einsatz, "Alte Küche", "aufgeloest").await;
    let uhs = uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    for (stelle, erwartet) in [
        (fremd, StatusCode::NOT_FOUND),
        (storniert, StatusCode::CONFLICT),
        (aufgeloest, StatusCode::UNPROCESSABLE_ENTITY),
        // Eine UHS ist keine Verpflegungsstelle.
        (uhs + 1000, StatusCode::NOT_FOUND),
    ] {
        let (s, v) = anlegen(
            &app,
            &admin,
            einsatz,
            json!({"ansicht": "verpflegung", "stelle_id": stelle, "bezeichnung": "Tresen"}),
        )
        .await;
        assert_eq!(s, erwartet, "Stelle {stelle}: {v}");
    }

    // Eine geplante Stelle nimmt die Kopplung (ein vergessenes „In Betrieb nehmen“ blockiert
    // den Tresen nicht, wie beim Buchen).
    let kueche =
        verpflegungsstelle(&app, &admin, einsatz, "Feldküche BR Sportplatz", "geplant").await;
    let (s, v) = anlegen(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "verpflegung", "stelle_id": kueche, "bezeichnung": "Tresen"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["kopplung"]["stelle_id"], kueche);
    assert_eq!(v["kopplung"]["stelle"], "Feldküche BR Sportplatz");
    assert_eq!(
        v["kopplung"]["anzeigename"],
        "Feldküche BR Sportplatz · Tresen"
    );
    assert!(v["kopplung"]["uhs_id"].is_null(), "{v}");
    let a = koppeln(&app, v["code"]["code"].as_str().unwrap(), None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    let (s, ich) = me(&app, &a.cookie.unwrap()).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(ich["geraet"]["stelle_id"], kueche);
    assert_eq!(ich["geraet"]["stelle"], "Feldküche BR Sportplatz");
    let etb = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t.contains("Feldküche BR Sportplatz · Tresen") && t.contains("Verpflegung")),
        "{etb:?}"
    );
}

/// Ein Zeitfenster mit Beginn `stunde` Uhr (UTC) am 08.10., Bedarf 100, an diesen Stellen.
async fn zeitfenster_an(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    bezeichnung: &str,
    stunde: u32,
    stellen: &[i64],
) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/catering/time-slots"),
        cookie,
        Some(&json!({
            "bezeichnung": bezeichnung,
            "von_at": format!("2026-10-08T{stunde:02}:00:00Z"),
            "bis_at": format!("2026-10-08T{stunde:02}:45:00Z"),
            "bedarf_kraefte": 100,
            "bedarf_betreute": 0,
            "stelle_ids": stellen,
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

fn kennungen(v: &Value, feld: &str) -> Vec<i64> {
    v.as_array()
        .unwrap()
        .iter()
        .map(|x| x[feld].as_i64().unwrap())
        .collect()
}

/// LLH-1048: Ein Gerät an der Feldküche sieht die Zeitfenster der Feldküche und die
/// einsatzweiten, im Einzelnen nur die Ausgaben der Feldküche und den Rest als Summe je Einheit
/// (`verpflegt_anderswo`, Feldmenge gepinnt). Es bucht jede Ausgabe an der Feldküche (ohne
/// Angabe setzt der Server sie, eine andere Stelle ist 403), ein Zeitfenster nur fremder Stellen
/// gibt es für es nicht (404), fremde Ausgaben nimmt es nicht zurück (404). Ein Replay bleibt
/// stabil.
#[tokio::test]
async fn verpflegungsgeraet_an_einer_stelle_sieht_und_bucht_nur_dort() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let basis = format!("/api/incidents/{einsatz}/catering");
    let kueche = verpflegungsstelle(&app, &admin, einsatz, "Feldküche", "aktiv").await;
    let turnhalle = verpflegungsstelle(&app, &admin, einsatz, "Turnhalle", "aktiv").await;
    let z_kueche = zeitfenster_an(&app, &admin, einsatz, "Früh", 6, &[kueche]).await;
    let z_turnhalle = zeitfenster_an(&app, &admin, einsatz, "Vormittag", 9, &[turnhalle]).await;
    let z_einsatzweit = zeitfenster_an(&app, &admin, einsatz, "Mittag", 12, &[]).await;
    let z_beide = zeitfenster_an(&app, &admin, einsatz, "Abend", 18, &[turnhalle, kueche]).await;
    let gruppe1 = einheit_bilden(&app, &admin, einsatz, "1. Gruppe").await;
    let gruppe2 = einheit_bilden(&app, &admin, einsatz, "2. Gruppe").await;

    let buche = |cookie: String, zid: i64, body: Value| {
        let app = app.clone();
        let pfad = format!("{basis}/time-slots/{zid}/distributions");
        async move { anfrage_json(&app, "POST", &pfad, &cookie, Some(&body)).await }
    };
    // Die Leitung bucht am Abend an beiden Stellen und ohne Stelle.
    for body in [
        json!({"menge": 30, "verpflegungsstelle_id": turnhalle, "einheit_id": gruppe1}),
        json!({"menge": 10, "einheit_id": gruppe1}),
        json!({"menge": 5, "verpflegungsstelle_id": turnhalle, "einheit_id": gruppe2}),
        json!({"menge": 3, "verpflegungsstelle_id": turnhalle}),
        json!({"menge": 7, "verpflegungsstelle_id": kueche, "einheit_id": gruppe2}),
    ] {
        let (s, v) = buche(admin.clone(), z_beide, body).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }
    let (s, v) = buche(
        admin.clone(),
        z_beide,
        json!({"menge": 99, "verpflegungsstelle_id": turnhalle, "einheit_id": gruppe2}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let zurueck = v["ausgabe_id"].as_i64().unwrap();
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("{basis}/distributions/{zurueck}/undo"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);

    let (_, geraet) = verpflegungsgeraet_an(&app, &admin, einsatz, kueche).await;
    let (s, v) = anfrage(&app, "GET", &basis, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        kennungen(&v["zeitfenster"], "id"),
        vec![z_kueche, z_einsatzweit, z_beide],
        "nur eigene und einsatzweite Zeitfenster"
    );
    assert_eq!(
        kennungen(&v["stellen"], "id"),
        vec![kueche],
        "nur die eigene Stelle"
    );
    let abend = &v["zeitfenster"][2];
    assert_eq!(abend["stelle_ids"], json!([kueche]), "{abend}");
    assert_eq!(kennungen(&abend["je_stelle"], "stelle_id"), vec![kueche]);
    let ausgaben = abend["ausgaben"].as_array().unwrap();
    assert_eq!(ausgaben.len(), 1, "nur die Ausgabe an der Küche: {abend}");
    assert_eq!(ausgaben[0]["menge"], 7);
    // Soll und Ist bleiben am Zeitfenster.
    assert_eq!(abend["ausgegeben"]["gesamt"], 55, "{abend}");
    assert_eq!(abend["fehlmenge"]["gesamt"], 45, "{abend}");
    assert_eq!(
        abend["verpflegt_anderswo"],
        json!([
            {"einheit_id": gruppe1, "menge": 40},
            {"einheit_id": gruppe2, "menge": 5},
        ]),
        "Summe je Einheit, ohne Zurückgenommenes und ohne Empfänger"
    );
    for eintrag in abend["verpflegt_anderswo"].as_array().unwrap() {
        let mut felder: Vec<&str> = eintrag
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        felder.sort_unstable();
        assert_eq!(felder, ["einheit_id", "menge"], "Feldmenge gepinnt");
    }
    assert_eq!(v["zeitfenster"][0]["verpflegt_anderswo"], json!([]));
    // Die Empfängerliste bleibt einsatzweit.
    assert_eq!(
        v["empfaenger"]["einheiten"].as_array().unwrap().len(),
        2,
        "{v}"
    );

    // Ein Zeitfenster nur der Turnhalle gibt es für das Gerät nicht.
    let (s, v) = buche(geraet.clone(), z_turnhalle, json!({"menge": 4})).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
    // Eine andere Stelle ist 403, auch an einem gemeinsamen Zeitfenster.
    let (s, v) = buche(
        geraet.clone(),
        z_beide,
        json!({"menge": 4, "verpflegungsstelle_id": turnhalle}),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    // Ohne Angabe setzt der Server die eigene Stelle.
    let (s, v) = buche(geraet.clone(), z_einsatzweit, json!({"menge": 4})).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let eigene = v["ausgabe_id"].as_i64().unwrap();
    let gebucht = v["zeitfenster"]["ausgaben"].as_array().unwrap();
    assert_eq!(gebucht.len(), 1, "{v}");
    assert_eq!(gebucht[0]["id"], eigene);
    assert_eq!(gebucht[0]["verpflegungsstelle_id"], kueche);
    let (s, v) = buche(
        geraet.clone(),
        z_kueche,
        json!({"menge": 2, "verpflegungsstelle_id": kueche}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (_, alles) = anfrage(&app, "GET", &basis, &admin, None).await;
    assert_eq!(
        alles["zeitfenster"][1]["ausgaben"]
            .as_array()
            .unwrap()
            .len(),
        0,
        "an der Turnhalle nichts gebucht: {alles}"
    );
    assert_eq!(
        alles["zeitfenster"][2]["ausgaben"][0]["verpflegungsstelle_id"],
        kueche
    );

    // Replay mit `client_id` bleibt stabil, auch wenn das Zeitfenster inzwischen nur noch an
    // der Turnhalle gilt.
    let (s, v) = buche(
        geraet.clone(),
        z_einsatzweit,
        json!({"menge": 6, "client_id": "tresen-1"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let erste = v["ausgabe_id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{basis}/time-slots/{z_einsatzweit}"),
        &admin,
        Some(&json!({"stelle_ids": [turnhalle]})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = buche(
        geraet.clone(),
        z_einsatzweit,
        json!({"menge": 6, "client_id": "tresen-1"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Replay: {v}");
    assert_eq!(v["ausgabe_id"], erste);
    let (s, v) = buche(
        geraet.clone(),
        z_einsatzweit,
        json!({"menge": 6, "client_id": "tresen-2"}),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::NOT_FOUND,
        "neu, aber nicht mehr an der Stelle: {v}"
    );

    // Zurücknehmen: nur Ausgaben der eigenen Stelle.
    let (_, alles) = anfrage(&app, "GET", &basis, &admin, None).await;
    let abend = alles["zeitfenster"]
        .as_array()
        .unwrap()
        .iter()
        .find(|z| z["id"] == z_beide)
        .unwrap();
    for a in abend["ausgaben"].as_array().unwrap() {
        if a["verpflegungsstelle_id"] == kueche || a["zurueckgenommen_at"].is_string() {
            continue;
        }
        let (s, v) = anfrage(
            &app,
            "POST",
            &format!("{basis}/distributions/{}/undo", a["id"]),
            &geraet,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND, "fremde Ausgabe {a}: {v}");
    }
    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("{basis}/distributions/{eigene}/undo"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(
        v["zeitfenster"]["ausgaben"][0]["zurueckgenommen_at"].is_string(),
        "{v}"
    );

    // Ein einsatzweites Gerät sieht weiter alles.
    let (_, offen) = verpflegungsgeraet(&app, &admin, einsatz).await;
    let (s, v) = anfrage(&app, "GET", &basis, &offen, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["zeitfenster"].as_array().unwrap().len(), 4);
    assert_eq!(v["stellen"].as_array().unwrap().len(), 2);
    let (s, v) = buche(
        offen.clone(),
        z_turnhalle,
        json!({"menge": 1, "verpflegungsstelle_id": turnhalle}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["zeitfenster"]["verpflegt_anderswo"], json!([]));
}

/// LLH-1048: Wird die Stelle aufgelöst, bleibt die Kopplung wie bei den anderen Stellengeräten
/// bestehen. Das Gerät liest weiter; eine Ausgabe nach der Auflösung ist 409, eine offline davor
/// gezählte kommt an (Regel der Stelle, LLH-1040 D3).
#[tokio::test]
async fn verpflegungsgeraet_an_aufgeloester_stelle() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let basis = format!("/api/incidents/{einsatz}/catering");
    let kueche = verpflegungsstelle(&app, &admin, einsatz, "Feldküche", "aktiv").await;
    let zf = zeitfenster_an(&app, &admin, einsatz, "Mittag", 12, &[kueche]).await;
    let (_, geraet) = verpflegungsgeraet_an(&app, &admin, einsatz, kueche).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/positions/{kueche}/status"),
        &admin,
        Some(&json!({"status": "aufgeloest"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, ich) = me(&app, &geraet).await;
    assert_eq!(s, StatusCode::OK, "Kopplung bleibt");
    assert_eq!(ich["geraet"]["stelle_id"], kueche);
    let (s, v) = anfrage(&app, "GET", &basis, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["stellen"][0]["status"], "aufgeloest");
    assert_eq!(kennungen(&v["zeitfenster"], "id"), vec![zf]);

    let pfad = format!("{basis}/time-slots/{zf}/distributions");
    let (s, v) = anfrage_json(&app, "POST", &pfad, &geraet, Some(&json!({"menge": 5}))).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &pfad,
        &geraet,
        Some(&json!({"menge": 5, "zeitpunkt_at": "2026-01-01T12:00:00Z"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "vor der Auflösung gezählt: {v}");
    assert_eq!(
        v["zeitfenster"]["ausgaben"][0]["verpflegungsstelle_id"],
        kueche
    );
}

/// Das Gerät liest Zeitfenster mit Deckung, bucht Portionen und nimmt eine Buchung zurück; das
/// Planen der Zeitfenster bleibt bei der Führung. Die Antwort trägt keine Namen.
#[tokio::test]
async fn verpflegungsgeraet_bucht_und_nimmt_zurueck_aber_plant_nicht() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let zf = mittag(&app, &admin, einsatz).await;
    let (_, geraet) = verpflegungsgeraet(&app, &admin, einsatz).await;
    let basis = format!("/api/incidents/{einsatz}/catering");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/time-slots/{zf}/distributions"),
        &admin,
        Some(&json!({"menge": 100, "ort": "Küche"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/time-slots/{zf}/distributions"),
        &geraet,
        Some(&json!({"menge": 40, "ort": "Deich"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let ausgabe = v["ausgabe_id"].as_i64().unwrap();
    assert_eq!(v["zeitfenster"]["ausgegeben"]["gesamt"], 140, "{v}");
    assert_eq!(v["zeitfenster"]["fehlmenge"]["gesamt"], 110, "{v}");

    let (s, v) = anfrage(&app, "GET", &basis, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["zeitfenster"][0]["bezeichnung"], "Mittag");
    assert_eq!(v["zeitfenster"][0]["ausgaben"].as_array().unwrap().len(), 2);
    // Keine Namen und keine Urheber, weder der Person noch des Geräts.
    let anzeigename: String =
        sqlx::query_scalar("SELECT anzeigename FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(&pool)
            .await
            .unwrap();
    let text = v.to_string();
    assert!(!text.contains(&anzeigename), "Name in der Antwort: {text}");
    let mut alle = Vec::new();
    schluessel(&v, &mut alle);
    assert!(
        !alle
            .iter()
            .any(|k| k.contains("name") || k.contains("_von") || k.contains("benutzer")),
        "{alle:?}"
    );

    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("{basis}/distributions/{ausgabe}/undo"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["zeitfenster"]["ausgegeben"]["gesamt"], 100, "{v}");

    // Nachforderungen liegen außerhalb der Ansicht: auch keine Buchung auf eine (sonst verriete
    // 404 gegen 201, welche es gibt).
    let (s, nf) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        &admin,
        Some(&json!({
            "art": "Verpflegung",
            "bezeichnung": "Verpflegung 60 EP",
            "anzahl": 60,
            "adressat_kategorie": "leitstelle",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{nf}");
    let nid = nf["id"].as_i64().unwrap();
    for n in [nid, nid + 1000] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("{basis}/time-slots/{zf}/distributions"),
            &geraet,
            Some(&json!({"menge": 5, "nachforderung_id": n})),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "Nachforderung {n}: {v}");
    }
    let (_, v) = anfrage(&app, "GET", &basis, &admin, None).await;
    assert_eq!(v["zeitfenster"][0]["ausgegeben"]["gesamt"], 100, "{v}");

    for (m, pfad, body) in [
        (
            "POST",
            format!("{basis}/time-slots"),
            Some(json!({
                "bezeichnung": "Abend",
                "von_at": "2026-10-08T18:00:00Z",
                "bis_at": "2026-10-08T19:00:00Z",
                "bedarf_kraefte": 10,
                "bedarf_betreute": 0,
            })),
        ),
        (
            "PATCH",
            format!("{basis}/time-slots/{zf}"),
            Some(json!({"bedarf_kraefte": 1})),
        ),
        ("DELETE", format!("{basis}/time-slots/{zf}"), None),
        // Tag aus der Vorlage und Verpflegungsplan (LLH-1058 D12).
        (
            "POST",
            format!("{basis}/time-slots/from-template"),
            Some(json!({
                "tag_von_at": "2026-10-07T22:00:00Z",
                "tag_bis_at": "2026-10-08T22:00:00Z",
                "zeitfenster": [{
                    "bezeichnung": "Abend",
                    "von_at": "2026-10-08T18:00:00Z",
                    "bis_at": "2026-10-08T19:00:00Z",
                    "bedarf_kraefte": 10,
                    "bedarf_betreute": 0,
                }],
            })),
        ),
        ("GET", "/api/catering-templates".to_string(), None),
    ] {
        let (s, _) = anfrage_json(&app, m, &pfad, &geraet, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {pfad}");
    }
    let (_, v) = anfrage(&app, "GET", &basis, &admin, None).await;
    assert_eq!(
        v["zeitfenster"].as_array().unwrap().len(),
        1,
        "nichts geplant"
    );
    assert_eq!(v["zeitfenster"][0]["bedarf"]["gesamt"], 250);
}

/// LLH-1040 D12: Das Verpflegungsgerät liest die Stellen mit `GET …/catering` (ohne
/// Benutzerkennungen) und bucht an einer Stelle; Stellen planen und Zeitfenster zuordnen bleibt
/// der Führung.
#[tokio::test]
async fn verpflegungsgeraet_liest_stellen_und_bucht_an_stelle() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let zf = mittag(&app, &admin, einsatz).await;
    let basis = format!("/api/incidents/{einsatz}/catering");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/positions"),
        &admin,
        Some(&json!({
            "bezeichnung": "Feldküche BR Sportplatz",
            "art": "feldkueche",
            "standort": "Am Sportplatz 2",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let sid = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/positions/{sid}/status"),
        &admin,
        Some(&json!({"status": "aktiv"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (_, geraet) = verpflegungsgeraet(&app, &admin, einsatz).await;

    let (s, v) = anfrage(&app, "GET", &basis, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let stellen = v["stellen"].as_array().unwrap();
    assert_eq!(stellen.len(), 1, "{v}");
    assert_eq!(stellen[0]["bezeichnung"], "Feldküche BR Sportplatz");
    assert_eq!(stellen[0]["status"], "aktiv");
    let mut alle = Vec::new();
    schluessel(&v, &mut alle);
    assert!(
        !alle
            .iter()
            .any(|k| k.contains("name") || k.contains("_von") || k.contains("benutzer")),
        "{alle:?}"
    );

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/time-slots/{zf}/distributions"),
        &geraet,
        Some(&json!({"menge": 40, "verpflegungsstelle_id": sid})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["zeitfenster"]["je_stelle"][0]["stelle_id"], sid, "{v}");
    assert_eq!(v["zeitfenster"]["je_stelle"][0]["ausgegeben"]["gesamt"], 40);

    for (m, pfad, body) in [
        (
            "POST",
            format!("{basis}/positions"),
            Some(json!({"bezeichnung": "Ausgabe Deich", "art": "zufuehrung"})),
        ),
        (
            "PATCH",
            format!("{basis}/positions/{sid}"),
            Some(json!({"bezeichnung": "Küche"})),
        ),
        ("DELETE", format!("{basis}/positions/{sid}"), None),
        (
            "POST",
            format!("{basis}/positions/{sid}/status"),
            Some(json!({"status": "aufgeloest"})),
        ),
        (
            "PATCH",
            format!("{basis}/time-slots/{zf}"),
            Some(json!({"stelle_ids": [sid]})),
        ),
    ] {
        let (s, _) = anfrage_json(&app, m, &pfad, &geraet, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {pfad}");
    }
    let (_, v) = anfrage(&app, "GET", &basis, &admin, None).await;
    assert_eq!(v["stellen"].as_array().unwrap().len(), 1, "{v}");
    assert_eq!(v["stellen"][0]["bezeichnung"], "Feldküche BR Sportplatz");
    assert_eq!(v["stellen"][0]["status"], "aktiv");
    assert_eq!(
        v["zeitfenster"][0]["stelle_ids"].as_array().unwrap().len(),
        0,
        "nichts zugeordnet"
    );
}

/// Personal, Betreuung, Nachforderungen, Personen und ETB erreicht das Gerät nicht; Modulzähler
/// und Freigaben folgen der Ansicht, ohne einsatzweiten Meldungs- oder Personenzähler.
#[tokio::test]
async fn verpflegungsgeraet_liest_kein_personal_und_keine_nachforderungen() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    mittag(&app, &admin, einsatz).await;
    let (_, geraet) = verpflegungsgeraet(&app, &admin, einsatz).await;
    let e = format!("/api/incidents/{einsatz}");

    for (m, pfad, body) in [
        ("GET", format!("{e}/personnel"), None),
        ("GET", format!("{e}/care"), None),
        ("GET", format!("{e}/resource-requests"), None),
        (
            "POST",
            format!("{e}/resource-requests"),
            Some(json!({
                "art": "Verpflegung",
                "bezeichnung": "Essensportionen",
                "anzahl": 20,
                "adressat_kategorie": "leitstelle",
            })),
        ),
        ("GET", format!("{e}/persons"), None),
        ("GET", format!("{e}/etb"), None),
        ("GET", format!("{e}/uhs"), None),
        ("GET", format!("{e}/units"), None),
        ("GET", format!("{e}/situation-monitor"), None),
    ] {
        let (s, _) = anfrage_json(&app, m, &pfad, &geraet, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {pfad}");
    }

    let (s, v) = anfrage(&app, "GET", &format!("{e}/module-access"), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["verpflegung"]["zugriff"], true, "{v}");
    assert_eq!(v["meldungen"]["zugriff"], true, "{v}");
    assert_eq!(v["nachforderungen"]["zugriff"], false, "{v}");
    assert_eq!(v["personal"]["zugriff"], false, "{v}");

    let (s, v) = anfrage(&app, "GET", &format!("{e}/module-counts"), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(
        v["meldungen"].is_null(),
        "kein einsatzweiter Meldungszähler: {v}"
    );
    assert!(v["personen"].is_null(), "{v}");
    assert!(v["personal"].is_null(), "{v}");
}

/// Eine Unterdeckung meldet das Gerät der Einsatzleitung; es liest nur die eigenen Meldungen.
#[tokio::test]
async fn verpflegungsgeraet_meldet_und_liest_nur_eigene_meldungen() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, geraet) = verpflegungsgeraet(&app, &admin, einsatz).await;
    let meldungen = format!("/api/incidents/{einsatz}/reports");
    let meldung = |inhalt: &str| {
        json!({
            "absender": "Verpflegung · Ausgabe Deich",
            "meldeweg": "persoenlich",
            "inhalt": inhalt,
            "prioritaet": "sofort",
            "ereigniszeit": "2026-10-08 12:30:00",
        })
    };

    let (s, v) = anfrage_json(&app, "POST", &meldungen, &admin, Some(&meldung("Lage"))).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &meldungen,
        &geraet,
        Some(&meldung("Unterdeckung Mittag: 20 EP fehlen")),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let mid = v["id"].as_i64().unwrap();

    // Die Einsatzleitung nimmt die Meldung an sich und bestätigt sie: ihr Name erreicht das
    // Gerät trotzdem nicht.
    let (admin_id, anzeigename): (i64, String) =
        sqlx::query_as("SELECT id, anzeigename FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(&pool)
            .await
            .unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{meldungen}/{mid}/assign"),
        &admin,
        Some(&json!({"bearbeiter_id": admin_id})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("{meldungen}/{mid}/confirm"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["bestaetigt_von_name"], anzeigename.as_str(), "{v}");

    let (s, v) = anfrage(&app, "GET", &meldungen, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let liste = v.as_array().unwrap();
    let inhalte: Vec<&str> = liste
        .iter()
        .map(|m| m["inhalt"].as_str().unwrap())
        .collect();
    assert_eq!(inhalte, vec!["Unterdeckung Mittag: 20 EP fehlen"]);
    assert_eq!(liste[0]["ist_bestaetigt"], true, "{v}");
    assert!(liste[0]["bearbeiter_name"].is_null(), "{v}");
    assert!(liste[0]["bestaetigt_von_name"].is_null(), "{v}");
    assert!(
        !v.to_string().contains(&anzeigename),
        "Name in der Antwort: {v}"
    );
}

/// Der Einsatzkopf kommt beim Verpflegungsgerät ohne Freitexte, die Personen nennen können
/// (wie beim Lagemonitor).
#[tokio::test]
async fn verpflegungsgeraet_liest_den_einsatzkopf_ohne_personenbezug() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}"),
        &admin,
        Some(&json!({
            "sachverhalt": "Anrufer Max Muster meldet Wasser im Keller",
            "meldende_stelle": "Max Muster",
            "einsatzort": "Deichstraße 4",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (_, geraet) = verpflegungsgeraet(&app, &admin, einsatz).await;
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["sachverhalt"].is_null(), "{v}");
    assert!(v["meldende_stelle"].is_null(), "{v}");
    assert!(v["einsatzort"].is_null(), "{v}");
    assert!(!v.to_string().contains("Muster"), "{v}");
}

/// Ein widerrufenes Verpflegungsgerät verliert sofort jeden Zugriff.
#[tokio::test]
async fn widerrufenes_verpflegungsgeraet_verliert_jeden_zugriff() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let zf = mittag(&app, &admin, einsatz).await;
    let (id, geraet) = verpflegungsgeraet(&app, &admin, einsatz).await;
    let basis = format!("/api/incidents/{einsatz}/catering");
    let (s, _) = anfrage(&app, "GET", &basis, &geraet, None).await;
    assert_eq!(s, StatusCode::OK);

    widerrufen(&app, &admin, einsatz, id).await;
    let (s, _) = anfrage(&app, "GET", &basis, &geraet, None).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/time-slots/{zf}/distributions"),
        &geraet,
        Some(&json!({"menge": 5})),
    )
    .await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

/// Der Live-Kanal des Verpflegungsgeräts trägt Verpflegung, aber kein ETB: das Anlegen eines
/// Zeitfensters (mit ETB-Eintrag) erreicht das Gerät nur als Verpflegungsereignis.
#[tokio::test]
async fn live_kanal_des_verpflegungsgeraets_traegt_verpflegung_ohne_etb() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, geraet) = verpflegungsgeraet(&app, &admin, einsatz).await;

    let mut geraet_strom = live_geraet(&app, &geraet, einsatz).await;
    let mut admin_strom = live_geraet(&app, &admin, einsatz).await;
    mittag(&app, &admin, einsatz).await;

    let mut beim_admin = Vec::new();
    strom_lesen(
        &mut admin_strom,
        &mut beim_admin,
        Duration::from_millis(500),
    )
    .await;
    assert!(
        beim_admin.iter().any(|e| e == "etb"),
        "Gegenprobe: {beim_admin:?}"
    );
    let mut beim_geraet = Vec::new();
    strom_lesen(
        &mut geraet_strom,
        &mut beim_geraet,
        Duration::from_millis(500),
    )
    .await;
    assert!(
        beim_geraet.iter().any(|e| e == "verpflegung"),
        "{beim_geraet:?}"
    );
    assert!(!beim_geraet.iter().any(|e| e == "etb"), "{beim_geraet:?}");
}

/// Bildet „2. Gruppe“ mit dem Einheitsführer „Adalbert Zugführer“, dem Mitglied „Mechthild
/// Mitglied“ und einer Mobilnummer (LLH-1134); liefert die Kennung der Einheit.
async fn gruppe_mit_personal(app: &axum::Router, admin: &str, einsatz: i64) -> i64 {
    let gruppe = einheit_bilden(app, admin, einsatz, "2. Gruppe").await;
    let fuehrer =
        common::stammpersonal_disponieren(app, admin, einsatz, "Adalbert Zugführer").await;
    let mitglied =
        common::stammpersonal_disponieren(app, admin, einsatz, "Mechthild Mitglied").await;
    for ep in [fuehrer, mitglied] {
        let (s, v) = anfrage(
            app,
            "PUT",
            &format!("/api/incidents/{einsatz}/units/{gruppe}/personnel/{ep}"),
            admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    }
    let (s, v) = anfrage_json(
        app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{gruppe}"),
        admin,
        Some(&json!({
            "fuehrer_id": fuehrer,
            "verbindungen": [{"mittel": "mobil", "wert": "0171 4711815"}],
        })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["fuehrer_name"], "Adalbert Zugführer", "Vorbedingung");
    gruppe
}

/// LLH-1055 D3, Spec `funktionsansichten` „Empfängerliste ohne Führernamen“ und „Keine
/// Einheitenliste“: Das Verpflegungsgerät liest die Empfängerliste mit Einheitenname und Stärke,
/// aber ohne Führer-, Mitgliedernamen und Verbindungen; `GET …/units` bleibt 403.
#[tokio::test]
async fn verpflegungsgeraet_liest_empfaenger_ohne_personennamen() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let gruppe = gruppe_mit_personal(&app, &admin, einsatz).await;
    let (_, geraet) = verpflegungsgeraet(&app, &admin, einsatz).await;

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/catering"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let e = &v["empfaenger"]["einheiten"][0];
    assert_eq!(e["id"], gruppe);
    assert_eq!(e["name"], "2. Gruppe");
    assert_eq!(
        e["ist"],
        json!({"fuehrer": 0, "unterfuehrer": 0, "mannschaft": 2})
    );
    let text = v.to_string();
    for verboten in ["Adalbert", "Mechthild", "4711815"] {
        assert!(!text.contains(verboten), "{verboten:?} in {text}");
    }
    let mut alle = Vec::new();
    schluessel(&v, &mut alle);
    for verboten in [
        "fuehrer_id",
        "fuehrer_name",
        "verbindungen",
        "personal_mitglieder",
    ] {
        assert!(!alle.iter().any(|k| k == verboten), "{verboten}: {alle:?}");
    }
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "keine Einheitenliste am Gerät");
}

/// LLH-1055 D2, Spec `funktionsansichten` „Buchen an eine Einheit“: Das Verpflegungsgerät bucht
/// 9 EP an die „2. Gruppe“; die Ausgabe trägt die Einheit, die Antwort keinen Personennamen.
#[tokio::test]
async fn verpflegungsgeraet_bucht_an_einheit() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let zf = mittag(&app, &admin, einsatz).await;
    let gruppe = gruppe_mit_personal(&app, &admin, einsatz).await;
    let (_, geraet) = verpflegungsgeraet(&app, &admin, einsatz).await;

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/catering/time-slots/{zf}/distributions"),
        &geraet,
        Some(&json!({"menge": 9, "einheit_id": gruppe})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["zeitfenster"]["ausgaben"][0]["einheit_id"], gruppe, "{v}");
    assert_eq!(v["zeitfenster"]["ausgegeben"]["gesamt"], 9);
    let text = v.to_string();
    for verboten in ["Adalbert", "Mechthild"] {
        assert!(!text.contains(verboten), "{verboten:?} in {text}");
    }
}

/// LLH-1055 D4, Spec „Einheit kommt live dazu“: Eine neue Einheit erreicht das Gerät als
/// `einheit`, ein umbenannter Abschnitt als `abschnitt`; `personal` nicht. Das Modul `einheiten`
/// bleibt ihm verschlossen.
#[tokio::test]
async fn live_kanal_des_verpflegungsgeraets_traegt_einheit() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/sectors"),
        &admin,
        Some(&json!({"name": "Deich"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let deich = v["id"].as_i64().unwrap();
    let (_, geraet) = verpflegungsgeraet(&app, &admin, einsatz).await;

    let mut geraet_strom = live_geraet(&app, &geraet, einsatz).await;
    let mut admin_strom = live_geraet(&app, &admin, einsatz).await;
    einheit_bilden(&app, &admin, einsatz, "4. Gruppe").await;
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/sectors/{deich}"),
        &admin,
        Some(&json!({"name": "Deich Nord"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    common::stammpersonal_disponieren(&app, &admin, einsatz, "Anna Kraft").await;

    let mut beim_admin = Vec::new();
    strom_lesen(
        &mut admin_strom,
        &mut beim_admin,
        Duration::from_millis(500),
    )
    .await;
    assert!(
        beim_admin.iter().any(|e| e == "personal"),
        "Gegenprobe: {beim_admin:?}"
    );
    let mut beim_geraet = Vec::new();
    strom_lesen(
        &mut geraet_strom,
        &mut beim_geraet,
        Duration::from_millis(500),
    )
    .await;
    assert!(
        beim_geraet.iter().any(|e| e == "einheit"),
        "{beim_geraet:?}"
    );
    assert!(
        beim_geraet.iter().any(|e| e == "abschnitt"),
        "{beim_geraet:?}"
    );
    assert!(
        !beim_geraet.iter().any(|e| e == "personal"),
        "{beim_geraet:?}"
    );
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

/// LLH-1075 (Spec `funktionsansichten`, design.md D7): das BR-Gerät bucht das Eintreffen einer
/// erwarteten und einer unangemeldeten Kraft am eigenen Raum und sieht seine Meldung; am fremden
/// Raum 404 ohne Anlage; es liest die Perioden der Einheiten; Übernehmen und Abweisen bleiben der
/// Führung (403); die Wiederholung einer fremden Erfassung ist 409; das Abschnittsgerät bucht
/// kein Eintreffen.
#[tokio::test]
async fn br_geraet_bucht_eintreffen_am_eigenen_raum() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let schule = br_anlegen(&app, &admin, einsatz, "BR Schule", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let lf = einheit_bilden(&app, &admin, einsatz, "LF Nord").await;
    let pfad = |br: i64| format!("/api/incidents/{einsatz}/staging-areas/{br}/arrival");
    let einheiten = || async {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM einsatz_einheit WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap()
    };
    sqlx::query("DELETE FROM benachrichtigung")
        .execute(&pool)
        .await
        .unwrap();

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &pfad(sportplatz),
        &geraet,
        Some(&json!({"kraft": {"objekt_typ": "einheit", "objekt_id": lf}})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "bekannt: {v}");
    assert_eq!(v["zeitachse"], "geschrieben");

    let vorher = einheiten().await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &pfad(schule),
        &geraet,
        Some(&json!({"unangemeldet": {"fahrzeuge": [{"funkrufname": "FL 9"}]}})),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremder Raum");
    assert_eq!(einheiten().await, vorher, "nichts angelegt");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &pfad(sportplatz),
        &geraet,
        Some(&json!({
            "unangemeldet": {"fahrzeuge": [{"funkrufname": "FL-MUS 1-44-1"}]},
            "client_id": "g1"
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "unangemeldet: {v}");
    let neu = v["einheit_id"].as_i64().unwrap();
    let meldung = v["meldung_id"].as_i64().unwrap();
    let (s, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/reports"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    assert!(
        liste.as_array().unwrap().iter().any(|m| m["id"] == meldung),
        "die eigene Meldung steht in der Liste des Geräts: {liste}"
    );
    let geraet_benutzer: i64 =
        sqlx::query_scalar("SELECT erfasst_von_id FROM meldung WHERE id = ?")
            .bind(meldung)
            .fetch_one(&pool)
            .await
            .unwrap();
    let an_geraet: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung WHERE benutzer_id = ?")
            .bind(geraet_benutzer)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(an_geraet, 0, "keine Benachrichtigung an das Gerät");

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units/timeline"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    for aktion in ["take-over", "reject"] {
        let (s, _) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/units/{neu}/{aktion}"),
            &geraet,
            Some(&json!({})),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{aktion}");
    }

    // Die Erfassung einer Person mit derselben client_id gibt das Gerät nicht heraus (409).
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &pfad(sportplatz),
        &admin,
        Some(&json!({
            "kraft": {"objekt_typ": "einheit", "objekt_id": einheit_bilden(&app, &admin, einsatz, "RTW 1").await},
            "client_id": "p1"
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &pfad(sportplatz),
        &geraet,
        Some(&json!({"kraft": {"objekt_typ": "einheit", "objekt_id": lf}, "client_id": "p1"})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "fremde Wiederholung am Gerät");

    // Abschnittsgerät: kein Eintreffen (403).
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/sectors"),
        &admin,
        Some(&json!({"name": "Nord"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (_, ea) = abschnittsgeraet(&app, &admin, einsatz, v["id"].as_i64().unwrap()).await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &pfad(sportplatz),
        &ea,
        Some(&json!({"kraft": {"objekt_typ": "einheit", "objekt_id": lf}})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Abschnittsgerät");
}

// ---------- PAT-Kern am UHS-Gerät (Change y18v58dt-pat-kern) ----------

/// Was ein PAT-Kern-Schreibweg am Gerät ergibt: der Einsatz, die Person der eigenen UHS und die
/// Antwort des Tablets.
struct PatKernAmGeraet {
    app: axum::Router,
    admin: String,
    einsatz: i64,
    person: i64,
    /// Eine Person der UHS Süd.
    fremde: i64,
    /// Sitzung des Tablets der UHS Nord.
    tablet: String,
    antwort: Value,
}

/// Ein Schreibweg unter `…/personen/{pid}/{weg}` am Gerät (Specs `funktionsansichten`,
/// `geraete-kopplung`): Tablet und Laptop der UHS Nord schreiben an einer Person ihrer UHS, das
/// Tablet mit „Bestätigt von“; eine Person der UHS Süd ist 404, Betreuungsstelle und Lagemonitor
/// bekommen 403, auch an einer Person, die sie sonst sehen.
async fn pat_kern_am_geraet(weg: &str, body: Value) -> PatKernAmGeraet {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let laptop = laptop(&app, &admin, einsatz, nord).await;
    let aerztin = kraft(&app, &admin, einsatz, "Dr. A. Muster").await;
    let eigene = person_in(&app, &tablet, einsatz, None).await["id"]
        .as_i64()
        .unwrap();
    let fremde = person_in(&app, &admin, einsatz, Some(sued)).await["id"]
        .as_i64()
        .unwrap();
    let pfad = |p: i64| format!("/api/incidents/{einsatz}/persons/{p}/{weg}");

    let mut bestaetigt = body.clone();
    bestaetigt["bestaetigt_personal_id"] = json!(aerztin);
    let (s, antwort) = anfrage_json(&app, "POST", &pfad(eigene), &tablet, Some(&bestaetigt)).await;
    assert_eq!(s, StatusCode::CREATED, "Tablet: {antwort}");
    assert_eq!(antwort["bestaetigt_name"], "Dr. A. Muster", "{antwort}");
    let (s, v) = anfrage_json(&app, "POST", &pfad(eigene), &laptop, Some(&body)).await;
    assert_eq!(s, StatusCode::CREATED, "Laptop: {v}");
    let (s, v) = anfrage_json(&app, "POST", &pfad(fremde), &tablet, Some(&body)).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremde UHS: {v}");

    let stelle = betreuungsstelle_anlegen(&app, &admin, einsatz, "NU Turnhalle").await;
    let (_, code) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "betreuungsstelle", "stelle_id": stelle, "bezeichnung": "Tablet NU"}),
    )
    .await;
    let betreuung = koppeln(&app, &code, None)
        .await
        .cookie
        .expect("Sitzungscookie");
    let in_stelle = person_in_stelle(&app, &admin, einsatz, stelle).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    for (geraet, p, name) in [
        (&betreuung, in_stelle, "Betreuungsstelle"),
        (&monitor, eigene, "Lagemonitor"),
    ] {
        let (s, v) = anfrage_json(&app, "POST", &pfad(p), geraet, Some(&body)).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{name}: {v}");
    }
    PatKernAmGeraet {
        app,
        admin,
        einsatz,
        person: eigene,
        fremde,
        tablet,
        antwort,
    }
}

/// LLH-1325 (Spec `personen-transport`, „Transport am UHS-Gerät“): das Tablet legt den Transport
/// fest; der ETB-Eintrag nennt das Gerät als Erfasser und die bestätigende Person.
#[tokio::test]
async fn transport_am_uhs_geraet() {
    let lage = pat_kern_am_geraet("transport", json!({"prioritaet": "sofort"})).await;
    let etb = system_etb(&lage.app, &lage.admin, lage.einsatz).await;
    let eintraege: Vec<_> = etb
        .iter()
        .filter(|(t, _)| t.contains("Transportpriorität"))
        .collect();
    assert_eq!(
        eintraege.len(),
        1,
        "der Laptop wiederholt dieselbe Priorität: {etb:?}"
    );
    assert_eq!(
        eintraege[0].0,
        "Person R-001: Transportpriorität sofort, bestätigt: Dr. A. Muster"
    );
    assert_eq!(eintraege[0].1, "UHS Nord · Tablet 1");
    let (_, d) = anfrage(
        &lage.app,
        "GET",
        &format!("/api/incidents/{}/persons/{}", lage.einsatz, lage.person),
        &lage.admin,
        None,
    )
    .await;
    assert_eq!(d["transporte"][1]["id"], lage.antwort["id"]);
    assert_eq!(d["transporte"][1]["bestaetigt_name"], "Dr. A. Muster");
}

/// LLH-1324 (Spec `personen-massnahmen`, „Maßnahmen am UHS-Gerät“): das Tablet erfasst eine
/// bestätigte Maßnahme und hebt sie auf; eine Maßnahme einer fremden UHS bleibt 404.
#[tokio::test]
async fn massnahme_am_uhs_geraet() {
    let lage = pat_kern_am_geraet("interventions", json!({"art": "sauerstoff"})).await;
    let (_, d) = anfrage(
        &lage.app,
        "GET",
        &format!("/api/incidents/{}/persons/{}", lage.einsatz, lage.person),
        &lage.admin,
        None,
    )
    .await;
    let bestaetigt = d["massnahmen"]
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["id"] == lage.antwort["id"])
        .unwrap_or_else(|| panic!("{d}"));
    assert_eq!(bestaetigt["bestaetigt_name"], "Dr. A. Muster");
    let etb = system_etb(&lage.app, &lage.admin, lage.einsatz).await;
    assert!(
        etb.iter().all(|(t, _)| !t.contains("sauerstoff")),
        "kein ETB: {etb:?}"
    );

    let aufheben = |p: i64, m: &Value| {
        format!(
            "/api/incidents/{}/persons/{p}/interventions/{m}/void",
            lage.einsatz
        )
    };
    // Eine Maßnahme an der Person der UHS Süd hebt das Tablet nicht auf.
    let (s, fremd) = anfrage_json(
        &lage.app,
        "POST",
        &format!(
            "/api/incidents/{}/persons/{}/interventions",
            lage.einsatz, lage.fremde
        ),
        &lage.admin,
        Some(&json!({"art": "zugang"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{fremd}");
    let (s, v) = anfrage(
        &lage.app,
        "POST",
        &aufheben(lage.fremde, &fremd["id"]),
        &lage.tablet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremde UHS: {v}");
    let (s, v) = anfrage(
        &lage.app,
        "POST",
        &aufheben(lage.person, &lage.antwort["id"]),
        &lage.tablet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["aufgehoben_at"].is_string(), "{v}");
}

// ---------- Einheitengerät (LLH-1579) ----------

/// Ein an `einheit` gekoppeltes Einheitengerät: `(kopplung_id, geräte-cookie)`.
async fn einheitengeraet(
    app: &axum::Router,
    admin: &str,
    einsatz: i64,
    einheit: i64,
) -> (i64, String) {
    let (id, code) = kopplung(
        app,
        admin,
        einsatz,
        json!({"ansicht": "einheit", "stelle_id": einheit, "bezeichnung": "Handy"}),
    )
    .await;
    let a = koppeln(app, &code, None).await;
    assert_eq!(a.status, StatusCode::OK, "{:?}", a.body);
    a.cookie.map(|c| (id, c)).expect("Sitzungscookie")
}

/// Liest die Einheit, kein Abschnitt, nichts Einsatzweites. Selbstsicht nennt die Einheit.
#[tokio::test]
async fn einheitengeraet_sieht_nur_die_eigene_einheit() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let basis = format!("/api/incidents/{}", l.einsatz);

    let (s, ich) = me(&app, &geraet).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(ich["geraet"]["ansicht"], "einheit");
    assert_eq!(ich["geraet"]["stelle_id"], l.zug_ost);
    assert_eq!(ich["geraet"]["stelle"], "2. Zug");

    let (s, v) = anfrage(&app, "GET", &format!("{basis}/units"), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(namen(&v, "name"), ["2. Zug"]);

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("{basis}/module-counts"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for modul in ["einheiten", "einsatzabschnitte", "auftraege", "meldungen"] {
        assert!(v.get(modul).is_none(), "kein Zähler {modul}: {v}");
    }

    // Nicht gelistet: 403. Keine Abschnitte, keine Befehle, keine Karte in dieser Stufe.
    for (m, p) in [
        ("GET", format!("{basis}/sectors")),
        ("GET", format!("{basis}/orders")),
        ("GET", format!("{basis}/zones")),
        ("GET", format!("{basis}/etb")),
        ("GET", format!("{basis}/personnel")),
        ("PATCH", format!("{basis}/units/{}", l.zug_ost)),
        ("DELETE", format!("{basis}/units/{}", l.zug_ost)),
        ("POST", format!("{basis}/tasks")),
    ] {
        let (s, _) = anfrage(&app, m, &p, &geraet, Some("{}")).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{m} {p}");
    }
}

/// Nur Aufträge mit der eigenen Einheit als Empfänger, nicht die ihres Abschnitts (F4). Quittung
/// nur an der eigenen Zeile, Vollzug am eigenen Auftrag, Abnehmen gar nicht.
#[tokio::test]
async fn einheitengeraet_quittiert_nur_auftraege_an_die_eigene_einheit() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let basis = format!("/api/incidents/{}/tasks", l.einsatz);

    let an_abschnitt = auftrag_an(
        &app,
        &admin,
        l.einsatz,
        "Deich sichern",
        json!([{"empfaenger_typ": "abschnitt", "abschnitt_id": l.ost}]),
    )
    .await;
    let an_zug = auftrag_an(
        &app,
        &admin,
        l.einsatz,
        "Pumpe aufbauen",
        json!([{"empfaenger_typ": "einheit", "einheit_id": l.zug_ost}]),
    )
    .await;
    let gemischt = auftrag_an(
        &app,
        &admin,
        l.einsatz,
        "Sandsäcke füllen",
        json!([
            {"empfaenger_typ": "einheit", "einheit_id": l.zug_nord},
            {"empfaenger_typ": "einheit", "einheit_id": l.zug_ost},
        ]),
    )
    .await;
    let id = |v: &Value| v["id"].as_i64().unwrap();
    let zeile = |v: &Value, einheit: i64| {
        v["empfaenger"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["einheit_id"] == einheit)
            .unwrap()["id"]
            .as_i64()
            .unwrap()
    };

    let (s, v) = anfrage(&app, "GET", &basis, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let mut texte: Vec<&str> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["auftrag_text"].as_str().unwrap())
        .collect();
    texte.sort();
    assert_eq!(texte, ["Pumpe aufbauen", "Sandsäcke füllen"]);
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("{basis}/{}", id(&an_abschnitt)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(
        s,
        StatusCode::NOT_FOUND,
        "Auftrag an den Abschnitt der Einheit"
    );

    let quittieren = |aid: i64, zid: i64| format!("{basis}/{aid}/recipients/{zid}/acknowledge");
    let (s, v) = anfrage(
        &app,
        "POST",
        &quittieren(id(&gemischt), zeile(&gemischt, l.zug_ost)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, _) = anfrage(
        &app,
        "POST",
        &quittieren(id(&gemischt), zeile(&gemischt, l.zug_nord)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "Zeile einer anderen Einheit");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/{}/execution", id(&an_zug)),
        &geraet,
        Some(&json!({"status": "vollzogen", "vollzugsmeldung": "Pumpe läuft"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    // Veraltete Liste am Handy: „In Bearbeitung“ holt den vollzogenen Auftrag nicht zurück.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/{}/execution", id(&an_zug)),
        &geraet,
        Some(&json!({"status": "in_arbeit"})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let (_, v) = anfrage(
        &app,
        "GET",
        &format!("{basis}/{}", id(&an_zug)),
        &geraet,
        None,
    )
    .await;
    assert_eq!(v["vollzug_status"], "vollzogen", "{v}");
    assert!(v["vollzogen_at"].is_string(), "{v}");
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/{}/execution", id(&an_abschnitt)),
        &geraet,
        Some(&json!({"status": "in_arbeit"})),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("{basis}/{}/accept", id(&an_zug)),
        &geraet,
        Some("{}"),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

/// Handstatus der eigenen Einheit: gesetzt mit ETB, eine fremde Einheit ist 404, „kein Status“
/// bleibt der Führung (403).
#[tokio::test]
async fn einheitengeraet_setzt_nur_den_eigenen_status() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let basis = format!("/api/incidents/{}/units", l.einsatz);

    let (s, stati) = anfrage(&app, "GET", "/api/vehicle-statuses", &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{stati}");
    let status = &stati.as_array().unwrap()[0];
    let status_id = status["id"].as_i64().unwrap();

    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("{basis}/{}/status", l.zug_ost),
        &geraet,
        Some(&json!({"status_id": status_id})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["status"]["quelle"], "hand");
    assert_eq!(v["status"]["status"]["status_id"], status_id);
    assert!(v["status"]["seit"].is_string(), "mit seit: {v}");
    let etb = system_etb_inhalte(&app, &admin, l.einsatz).await;
    assert!(
        etb.iter().any(|t| t.contains("Einheit «2. Zug»: Status")
            && t.contains(status["label"].as_str().unwrap())),
        "ETB nennt den Wechsel: {etb:?}"
    );

    let (s, _) = anfrage_json(
        &app,
        "PUT",
        &format!("{basis}/{}/status", l.zug_nord),
        &geraet,
        Some(&json!({"status_id": status_id})),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremde Einheit");
    let (s, _) = anfrage_json(
        &app,
        "PUT",
        &format!("{basis}/{}/status", l.zug_ost),
        &geraet,
        Some(&json!({"status_id": null})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::FORBIDDEN,
        "Status löschen ist Sache der Führung"
    );
}

/// Das Einheitengerät nimmt den eigenen Wechsel zurück (LLH-1986), auch zu „kein Status“; einen
/// Wechsel einer fremden Einheit nicht (404).
#[tokio::test]
async fn einheitengeraet_nimmt_eigenen_handstatus_zurueck() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let basis = format!("/api/incidents/{}/units", l.einsatz);
    let (_, stati) = anfrage(&app, "GET", "/api/vehicle-statuses", &geraet, None).await;
    let status_id = stati.as_array().unwrap()[0]["id"].as_i64().unwrap();

    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("{basis}/{}/status", l.zug_ost),
        &geraet,
        Some(&json!({"status_id": status_id})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let beleg = v["status_ruecknahme"].clone();
    assert!(beleg["vorher_status_id"].is_null(), "{v}");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/{}/status/undo", l.zug_nord),
        &geraet,
        Some(&beleg),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremde Einheit: {v}");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/{}/status/undo", l.zug_ost),
        &geraet,
        Some(&beleg),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["status"]["quelle"], "ohne", "zurück auf kein Status: {v}");
}

/// Absender ist fest die eigene Einheit (Rückmeldung); ein Ort darf an jeder Art Meldung stehen
/// (F9). Gelesen werden nur die eigenen Meldungen.
#[tokio::test]
async fn einheitengeraet_meldet_als_einheit_mit_standort() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let meldungen = format!("/api/incidents/{}/reports", l.einsatz);
    let meldung = |extra: Value| {
        let mut m = json!({
            "absender": "2. Zug · Handy",
            "meldeweg": "sonstige",
            "meldungsart": "sonstige",
            "inhalt": "Pumpe läuft",
            "ereigniszeit": "2026-11-06 10:00:00",
        });
        m.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        m
    };

    // Fremde Meldung der Führung: das Gerät sieht sie nicht.
    let (s, v) = anfrage_json(&app, "POST", &meldungen, &admin, Some(&meldung(json!({})))).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &meldungen,
        &geraet,
        Some(&meldung(json!({"lat": 50.11, "lon": 8.68}))),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["einheit_id"], l.zug_ost, "ohne Angabe die eigene Einheit");
    assert_eq!(v["abschnitt_id"], Value::Null);
    assert_eq!(v["lat"], 50.11);
    assert_eq!(v["lon"], 8.68);
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &meldungen,
        &geraet,
        Some(&meldung(json!({"einheit_id": l.zug_ost}))),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["einheit_id"], l.zug_ost);
    assert!(v.get("lat").is_none(), "ohne Ort keiner: {v}");

    for bezug in [
        json!({"einheit_id": l.zug_nord}),
        json!({"abschnitt_id": l.ost}),
    ] {
        let (s, v) = anfrage_json(&app, "POST", &meldungen, &geraet, Some(&meldung(bezug))).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    }

    let (s, v) = anfrage(&app, "GET", &meldungen, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v.as_array().unwrap().len(), 2, "nur die eigenen: {v}");
}

/// Der Standort vom Einheitengerät gehört der Meldung (F9): Korrekturen außerhalb der Lage lassen
/// ihn stehen, die Übernahme in die Lage (Route wie Korrektur) verortet sie mit ihm, und erst wer
/// sie wieder aus der Lage nimmt, nimmt ihn mit (D5).
#[tokio::test]
async fn standort_vom_einheitengeraet_ueberdauert_korrektur_und_uebernahme() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let meldungen = format!("/api/incidents/{}/reports", l.einsatz);
    let erfassen = || async {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &meldungen,
            &geraet,
            Some(&json!({
                "absender": "2. Zug · Handy",
                "meldeweg": "sonstige",
                "meldungsart": "sonstige",
                "inhalt": "Pumpe läuft",
                "ereigniszeit": "2026-11-06 10:00:00",
                "lat": 50.11,
                "lon": 8.68,
            })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v["id"].as_i64().unwrap()
    };
    let korrigieren = |id: i64, body: Value| {
        let (app, admin, pfad) = (app.clone(), admin.clone(), format!("{meldungen}/{id}"));
        async move {
            let (s, v) = anfrage_json(&app, "PATCH", &pfad, &admin, Some(&body)).await;
            assert_eq!(s, StatusCode::OK, "{v}");
            v
        }
    };
    let ort = |v: &Value| (v["lat"].clone(), v["lon"].clone());
    let da = (json!(50.11), json!(8.68));

    // Korrektur außerhalb der Lage, dann Übernahme per Korrektur, dann Rücknahme.
    let id = erfassen().await;
    let v = korrigieren(id, json!({"prioritaet": "dringend"})).await;
    assert_eq!(ort(&v), da, "{v}");
    let v = korrigieren(id, json!({"lagerelevant": true})).await;
    assert_eq!(v["lagerelevant"], true, "{v}");
    assert_eq!(ort(&v), da, "{v}");
    let v = korrigieren(id, json!({"lagerelevant": false})).await;
    assert_eq!(ort(&v), (Value::Null, Value::Null), "{v}");

    // Übernahme über die eigene Route behält ihn ebenso.
    let id = erfassen().await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{meldungen}/{id}/situation-relevant"),
        &admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(ort(&v), da, "{v}");
}

/// Ein Ort an einer Meldung, die keine Lagemeldung ist, bleibt den anderen Absendern verwehrt.
#[tokio::test]
async fn ort_ohne_lagemeldung_nur_vom_einheitengeraet() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, abschnitt) = abschnittsgeraet(&app, &admin, l.einsatz, l.nord).await;
    let body = json!({
        "absender": "EA Nord",
        "meldeweg": "sonstige",
        "meldungsart": "sonstige",
        "inhalt": "Lage ruhig",
        "ereigniszeit": "2026-11-06 10:00:00",
        "lat": 50.11,
        "lon": 8.68,
    });
    let meldungen = format!("/api/incidents/{}/reports", l.einsatz);
    for cookie in [&admin, &abschnitt] {
        let (s, v) = anfrage_json(&app, "POST", &meldungen, cookie, Some(&body)).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    }
}

/// Gekoppelt wird nur an eine aktive Einheit des eigenen Einsatzes.
#[tokio::test]
async fn einheitengeraet_nur_an_aktive_einheit() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let anderer_abschnitt = abschnitt_anlegen(&app, &admin, anderer, "EA West", None).await;
    let fremde = einheit_anlegen(&app, &admin, anderer, "4. Zug", anderer_abschnitt).await;

    let (s, v) = anlegen(
        &app,
        &admin,
        l.einsatz,
        json!({"ansicht": "einheit", "stelle_id": fremde, "bezeichnung": "Handy"}),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
    let (s, v) = anlegen(
        &app,
        &admin,
        l.einsatz,
        json!({"ansicht": "einheit", "bezeichnung": "Handy"}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "ohne Einheit: {v}");

    // Mit Spur (ein Auftrag) bleibt die Einheit als aufgelöst stehen.
    auftrag_an(
        &app,
        &admin,
        l.einsatz,
        "Pumpe aufbauen",
        json!([{"empfaenger_typ": "einheit", "einheit_id": l.zug_sued}]),
    )
    .await;
    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{}/units/{}", l.einsatz, l.zug_sued),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    let (s, v) = anlegen(
        &app,
        &admin,
        l.einsatz,
        json!({"ansicht": "einheit", "stelle_id": l.zug_sued, "bezeichnung": "Handy"}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
}

/// Löst die Einsatzleitung die Einheit auf, endet ihr Handy wie bei einem Widerruf: 401, ETB nennt
/// das Gerät. Auch eine spurlos gelöschte Einheit nimmt ihr Gerät mit.
#[tokio::test]
async fn aufgeloeste_einheit_beendet_ihre_kopplung() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (mit_spur_id, mit_spur) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let (ohne_spur_id, ohne_spur) = einheitengeraet(&app, &admin, l.einsatz, l.zug_sued).await;
    auftrag_an(
        &app,
        &admin,
        l.einsatz,
        "Pumpe aufbauen",
        json!([{"empfaenger_typ": "einheit", "einheit_id": l.zug_ost}]),
    )
    .await;

    for einheit in [l.zug_ost, l.zug_sued] {
        let (s, v) = anfrage(
            &app,
            "DELETE",
            &format!("/api/incidents/{}/units/{einheit}", l.einsatz),
            &admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    }
    for geraet in [&mit_spur, &ohne_spur] {
        let (s, _) = me(&app, geraet).await;
        assert_eq!(
            s,
            StatusCode::UNAUTHORIZED,
            "das Gerät verliert sofort jeden Zugriff"
        );
    }
    for kopplung_id in [mit_spur_id, ohne_spur_id] {
        let widerrufen: Option<String> =
            sqlx::query_scalar("SELECT widerrufen_at FROM geraet_kopplung WHERE id = ?")
                .bind(kopplung_id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert!(widerrufen.is_some(), "Kopplung {kopplung_id} widerrufen");
    }
    let noch_da: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_einheit WHERE id = ?")
        .bind(l.zug_sued)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        noch_da, 0,
        "die spurlose Einheit ist gelöscht, die Kopplung steht"
    );
    let etb = system_etb_inhalte(&app, &admin, l.einsatz).await;
    for name in ["2. Zug", "3. Zug"] {
        assert!(
            etb.iter().any(|t| t.contains("Handy")
                && t.contains("(Einheit) widerrufen")
                && t.contains(&format!("«{name}» aufgelöst"))),
            "ETB nennt das Gerät von {name}: {etb:?}"
        );
    }
}

// ---------- Kontakt am Einheitengerät (LLH-1580) ----------

/// Ein Kontakt am Einheitengerät: Anlass, Ausgang und Fundort, nie Personalien (Entwurf K5).
fn kontakt(extra: Value) -> Value {
    let mut k = json!({
        "status": "betroffen",
        "anlass": "hitze_kaelte",
        "massnahmen": ["kuehlung"],
        "antreff_ort": "Bühne 2",
        "antreff_lat": 50.11,
        "antreff_lon": 8.68,
    });
    k.as_object_mut()
        .unwrap()
        .extend(extra.as_object().unwrap().clone());
    k
}

/// Entlassen schreibt einen Eintrag mit der Einheit; die versorgende Einheit setzt der Server.
/// Das Gerät sieht nur die Personen seiner Einheit, ohne Personalien, auch wenn die Führung sie
/// ergänzt; eine fremde Person ist 404, ein Detail gibt es am Handy nicht (K4/K5).
#[tokio::test]
async fn einheitengeraet_erfasst_kontakt_und_sieht_nur_eigene_ohne_namen() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let personen = format!("/api/incidents/{}/persons", l.einsatz);

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &personen,
        &geraet,
        Some(&kontakt(json!({"entlassen": true}))),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let eigene = v["id"].as_i64().unwrap();
    assert_eq!(v["versorgende_einheit_id"], l.zug_ost, "fest die eigene");
    assert_eq!(v["aktuelle_verbleib_art"], "entlassung");
    assert_eq!(v["anlass"], "hitze_kaelte");
    assert_eq!(v["antreff_ort"], "Bühne 2");

    // Die Führung ergänzt den Namen und legt eine Person einer anderen Einheit an.
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{personen}/{eigene}"),
        &admin,
        Some(&json!({"name": "Meier", "alter_geschaetzt": 34})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &personen,
        &admin,
        Some(&json!({"name": "Fremd", "versorgende_einheit_id": l.zug_nord})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let fremde = v["id"].as_i64().unwrap();

    let (s, v) = anfrage(&app, "GET", &personen, &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let liste = v.as_array().unwrap();
    assert_eq!(liste.len(), 1, "nur die eigene: {v}");
    assert_eq!(liste[0]["id"], eigene);
    assert_eq!(liste[0]["name"], Value::Null, "ohne Namen: {v}");
    assert_eq!(liste[0]["alter_geschaetzt"], Value::Null);
    assert_eq!(liste[0]["anlass"], "hitze_kaelte");

    for p in [
        format!("{personen}/{eigene}"),
        format!("{personen}/{fremde}"),
    ] {
        let (s, _) = anfrage(&app, "GET", &p, &geraet, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "kein Detail am Handy: {p}");
    }
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("{personen}/{fremde}/whereabouts"),
        &geraet,
        Some(&json!({"art": "entlassung"})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    let etb = system_etb_inhalte(&app, &admin, l.einsatz).await;
    let reg = etb
        .iter()
        .filter(|t| t.contains("von 2. Zug"))
        .collect::<Vec<_>>();
    assert_eq!(reg.len(), 1, "ein Eintrag je Kontakt: {etb:?}");
    assert!(
        reg[0].ends_with("von 2. Zug versorgt und entlassen"),
        "{reg:?}"
    );
    assert!(
        !etb.iter()
            .any(|t| t.contains("Hitze") || t.contains("Kühlung")),
        "nichts Medizinisches im ETB: {etb:?}"
    );
}

/// Ein Replay derselben `client_id` am Handy bleibt ohne Personalien, auch wenn die Führung sie
/// inzwischen ergänzt hat, und die `client_id` einer Person einer anderen Einheit ist 404.
#[tokio::test]
async fn einheitengeraet_replay_ohne_personalien_und_nur_eigene() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let personen = format!("/api/incidents/{}/persons", l.einsatz);

    let eigener = kontakt(json!({"entlassen": true, "client_id": "kontakt-1"}));
    let (s, v) = anfrage_json(&app, "POST", &personen, &geraet, Some(&eigener)).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let id = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{personen}/{id}"),
        &admin,
        Some(&json!({"name": "Meier", "alter_geschaetzt": 34})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, v) = anfrage_json(&app, "POST", &personen, &geraet, Some(&eigener)).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["id"], id, "Replay legt nichts neu an");
    assert_eq!(v["name"], Value::Null, "ohne Namen: {v}");
    assert_eq!(v["alter_geschaetzt"], Value::Null);

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &personen,
        &admin,
        Some(&json!({
            "name": "Fremd",
            "versorgende_einheit_id": l.zug_nord,
            "client_id": "fremd-1",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &personen,
        &geraet,
        Some(&kontakt(json!({"entlassen": true, "client_id": "fremd-1"}))),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremde client_id: {v}");
}

/// Personalien, Sichtung oder eine fremde versorgende Einheit vom Handy sind 403 (F6, K5); kein
/// oder mehr als ein Ausgang ist 422.
#[tokio::test]
async fn einheitengeraet_kontakt_ohne_personalien_und_mit_einem_ausgang() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, l.einsatz, "UHS Bühne").await;
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let personen = format!("/api/incidents/{}/persons", l.einsatz);

    for extra in [
        json!({"name": "Meier"}),
        json!({"alter_geschaetzt": 34}),
        json!({"notiz": "x"}),
        json!({"zustand": "blass"}),
        json!({"sichtung": "sk3"}),
        json!({"versorgende_einheit_id": l.zug_nord}),
    ] {
        let (s, v) = anfrage_json(&app, "POST", &personen, &geraet, Some(&kontakt(extra))).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    }
    for extra in [
        json!({}),
        json!({"entlassen": false}),
        json!({"entlassen": true, "uhs_id": uhs}),
        json!({"entlassen": true, "rtw": true}),
        json!({"uhs_id": uhs, "rtw": true}),
        // Ein Kontakt ist versorgt, nicht gesucht: ohne Anlass, damit die Status-Regel greift.
        json!({"rtw": true, "client_id": "v-1", "status": "vermisst", "anlass": null, "massnahmen": null}),
    ] {
        let (s, v) = anfrage_json(&app, "POST", &personen, &geraet, Some(&kontakt(extra))).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    }
    // Eine RTW-Anforderung gibt es nur am Einheitengerät.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &personen,
        &admin,
        Some(&kontakt(json!({"rtw": true}))),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
}

/// „Zur UHS“ bucht in den Eingang einer aktiven UHS, auch wenn das Gerät nicht an sie gebunden
/// ist; die UHS sieht den Kontakt sofort. Eine nicht aktive UHS steht nicht zur Wahl (K3).
#[tokio::test]
async fn einheitengeraet_bringt_kontakt_zur_uhs() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, l.einsatz, "UHS Bühne").await;
    // Eine stornierte UHS behält ihren Status, steht aber nicht zur Wahl.
    let storniert = uhs_anlegen(&app, &admin, l.einsatz, "UHS Fehleingabe").await;
    sqlx::query("UPDATE uhs SET storniert_at = '2026-11-08 10:00:00' WHERE id = ?")
        .bind(storniert)
        .execute(&pool)
        .await
        .unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{}/uhs", l.einsatz),
        &admin,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "UHS geplant"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let geplant = v["id"].as_i64().unwrap();
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let basis = format!("/api/incidents/{}", l.einsatz);

    let (s, v) = anfrage(&app, "GET", &format!("{basis}/persons/uhs"), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v, json!([{"id": uhs, "bezeichnung": "UHS Bühne"}]));

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/persons"),
        &geraet,
        Some(&kontakt(json!({"uhs_id": geplant}))),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "nur aktive: {v}");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/persons"),
        &geraet,
        Some(&kontakt(json!({"uhs_id": uhs}))),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let pid = v["id"].as_i64().unwrap();
    assert_eq!(v["aktuelle_uhs_id"], uhs);
    assert_eq!(v["versorgende_einheit_id"], l.zug_ost);

    // Das UHS-Tablet sieht ihn im Eingang.
    let (_, code) = kopplung(
        &app,
        &admin,
        l.einsatz,
        json!({"ansicht": "uhs-tablet", "uhs_id": uhs, "bezeichnung": "Tablet"}),
    )
    .await;
    let tablet = koppeln(&app, &code, None).await.cookie.expect("Cookie");
    let (s, v) = anfrage(&app, "GET", &format!("{basis}/persons"), &tablet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v.as_array().unwrap().iter().any(|p| p["id"] == pid), "{v}");

    let etb = system_etb_inhalte(&app, &admin, l.einsatz).await;
    let eintraege: Vec<_> = etb.iter().filter(|t| t.contains("R-")).collect();
    assert_eq!(eintraege.len(), 1, "ein Eintrag: {etb:?}");
    assert!(
        eintraege[0].ends_with("von 2. Zug in UHS Bühne gebracht"),
        "{eintraege:?}"
    );
}

/// „RTW nötig“: Person und Sofortmeldung der eigenen Einheit in einem Schritt, Text vom Server,
/// Bestätigungspflicht, Bezug über `meldung_id`; das Gerät sieht die Meldung. Aus der
/// Offline-Warteschlange 422 (K1/K2).
#[tokio::test]
async fn einheitengeraet_fordert_rtw_als_sofortmeldung_an() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let basis = format!("/api/incidents/{}", l.einsatz);

    let (_, ich) = me(&app, &geraet).await;
    let benutzer = ich["benutzer"]["id"]
        .as_i64()
        .or(ich["id"].as_i64())
        .unwrap_or(1);
    let (s, v) = anfrage_mit_offline_queue_benutzer(
        &app,
        "POST",
        &format!("{basis}/persons"),
        &geraet,
        Some(&kontakt(json!({"rtw": true, "client_id": "k-1"})).to_string()),
        benutzer,
    )
    .await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "ohne Netz über Funk: {v}"
    );

    // Ohne `client_id` keine RTW-Anforderung: eine Wiederholung legte sonst eine zweite an.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/persons"),
        &geraet,
        Some(&kontakt(json!({"rtw": true}))),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");

    let (s, person) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/persons"),
        &geraet,
        Some(&kontakt(json!({"rtw": true, "client_id": "rtw-0"}))),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{person}");
    let meldung_id = person["meldung_id"]
        .as_i64()
        .expect("Bezug auf die Meldung");
    // Ein Replay derselben Anforderung liefert sie, ohne zweite Person oder zweite Meldung; er
    // stellt die Zustellung erneut sicher (idempotent).
    let erneut = kontakt(json!({"rtw": true, "client_id": "rtw-1"}));
    let (s, erste) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/persons"),
        &geraet,
        Some(&erneut),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{erste}");
    let (s, zweite) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/persons"),
        &geraet,
        Some(&erneut),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{zweite}");
    assert_eq!(zweite["id"], erste["id"]);
    assert_eq!(zweite["meldung_id"], erste["meldung_id"]);
    assert_eq!(zweite["rtw_angefordert"], true);
    assert_eq!(person["versorgung"], "offen");
    assert_eq!(person["rtw_angefordert"], true, "{person}");
    let reg = format!("R-{:03}", person["registrier_nr"].as_i64().unwrap());

    let (s, v) = anfrage(&app, "GET", &format!("{basis}/reports"), &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let m = v
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["id"] == meldung_id)
        .expect("das Gerät sieht seine RTW-Meldung")
        .clone();
    assert_eq!(
        m["inhalt"],
        format!("RTW angefordert, Reg.-Nr. {reg}, Ort: Bühne 2")
    );
    assert_eq!(m["meldungsart"], "sofortmeldung");
    assert_eq!(m["prioritaet"], "sofort");
    assert_eq!(m["bestaetigung_pflicht"], true);
    assert!(m["bestaetigung_frist_at"].is_string(), "{m}");
    assert_eq!(m["einheit_id"], l.zug_ost);
    assert_eq!(m["absender"], "2. Zug · Handy");
    assert_eq!(m["lat"], 50.11);
    for wort in ["Hitze", "hitze", "Kühlung", "kuehlung"] {
        assert!(!m["inhalt"].as_str().unwrap().contains(wort), "{m}");
    }

    let etb = system_etb_inhalte(&app, &admin, l.einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t == &format!("Person {reg} von 2. Zug erfasst")),
        "{etb:?}"
    );
}

// ---------- Zeilenabruf für den Live-Abgleich (LLH-1682) ----------

/// Das Tablet gleicht seine Personenliste zeilenweise ab: die Person seiner UHS bekommt es, eine
/// Person, die es in der Liste nicht sähe, ist 404 wie im Detail.
#[tokio::test]
async fn tablet_ruft_zeile_nur_fuer_personen_der_eigenen_uhs_ab() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let eigene = person_in(&app, &admin, einsatz, Some(nord)).await["id"]
        .as_i64()
        .unwrap();
    let fremde = person_in(&app, &admin, einsatz, Some(sued)).await["id"]
        .as_i64()
        .unwrap();

    let (s, zeile) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{eigene}/row"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{zeile}");
    assert_eq!(zeile["id"], eigene);
    assert_eq!(zeile["name"], "Muster");

    let (s, antwort) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{fremde}/row"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    // Unterscheidbar vom 404 einer unbekannten Route: nur dieser nimmt die Person heraus.
    assert_eq!(antwort["grund"], "nicht_in_liste", "{antwort}");
}

/// Der Stand einer Person (LLH-1832) gilt am Tablet wie das Detail: die eigene UHS ja, eine
/// Person, die es nicht sähe, ist 404.
#[tokio::test]
async fn tablet_ruft_stand_nur_fuer_personen_der_eigenen_uhs_ab() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let eigene = person_in(&app, &admin, einsatz, Some(nord)).await["id"]
        .as_i64()
        .unwrap();
    let fremde = person_in(&app, &admin, einsatz, Some(sued)).await["id"]
        .as_i64()
        .unwrap();
    let (s, stand) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{eigene}/state"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{stand}");
    assert!(stand["storniert_at"].is_null(), "{stand}");
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{fremde}/state"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

/// Am Einheitengerät trägt die Zeile wie die Liste keine Personalien; eine Person einer anderen
/// Einheit ist 404 (LLH-1580 K5).
#[tokio::test]
async fn einheitengeraet_ruft_zeile_ohne_personalien_ab() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let l = abschnittslage(&app, &admin).await;
    let (_, geraet) = einheitengeraet(&app, &admin, l.einsatz, l.zug_ost).await;
    let personen = format!("/api/incidents/{}/persons", l.einsatz);
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &personen,
        &admin,
        Some(&json!({"name": "Meier", "versorgende_einheit_id": l.zug_ost})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let eigene = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &personen,
        &admin,
        Some(&json!({"name": "Fremd", "versorgende_einheit_id": l.zug_nord})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let fremde = v["id"].as_i64().unwrap();

    let (s, zeile) = anfrage(
        &app,
        "GET",
        &format!("{personen}/{eigene}/row"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{zeile}");
    assert_eq!(zeile["id"], eigene);
    assert_eq!(zeile["name"], Value::Null, "ohne Namen: {zeile}");

    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("{personen}/{fremde}/row"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

/// Delta-Spec `lagemonitor`, „Alarmzeile ohne Personenbezug“ (LLH-1743, design.md D5): der Block
/// `alarm` trägt Zahlen und nur Namen von Einheiten und Abschnitten. Auftrags-, Meldungs- und
/// Erinnerungstexte, Absender und Empfänger stehen nicht in der Antwort.
#[tokio::test]
async fn lagemonitor_alarm_traegt_zahlen_und_nur_einheits_und_abschnittsnamen() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let basis = format!("/api/incidents/{einsatz}");
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    let lagebild = format!("{basis}/situation-monitor");

    // Ruhige Lage: alles 0, Listen leer, kein Zeitpunkt der ältesten Sofortmeldung.
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        v["alarm"],
        json!({
            "sofort_offen": 0, "dringend_offen": 0, "bestaetigung_ueberfaellig": 0,
            "auftraege_ueberfaellig": 0, "erinnerungen_faellig": 0,
            "nachforderungen_ueberfaellig": 0,
            "rueckmeldung_ueberfaellig": [], "abschnitte_kritisch": [], "ausfall": [],
            "dienst_zu_lang": [], "ruhe_zu_kurz": [], "ausgeblendet": []
        }),
        "{v}"
    );

    // Ein kritischer Abschnitt (ohne Fläche: er fehlt in `abschnitte`, nicht im Alarm), ein
    // angespannter (nie im Alarm).
    for (name, zustand) in [("UHS Turnhalle", "kritisch"), ("EA Süd", "angespannt")] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("{basis}/sectors"),
            &admin,
            Some(&json!({ "name": name, "lagezustand": zustand })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }
    // Zwei Einheiten: der Logistiktrupp hat sich vor zwei Stunden zuletzt gemeldet (überfällig
    // nach der Vorgabefrist von 60 min), der Sanitätszug eben.
    let mut einheiten = Vec::new();
    for name in ["Logistiktrupp", "Sanitätszug"] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("{basis}/units"),
            &admin,
            Some(&json!({ "name": name })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        einheiten.push(v["id"].as_i64().unwrap());
    }
    let vor_zwei_stunden = (chrono::Utc::now() - chrono::Duration::minutes(120))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string();
    let eben = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
    for (einheit, zeit, art, prio, inhalt) in [
        (
            einheiten[0],
            &vor_zwei_stunden,
            "rueckmeldung",
            "normal",
            "Herr Geheim verletzt",
        ),
        (
            einheiten[1],
            &eben,
            "rueckmeldung",
            "dringend",
            "Material knapp bei Frau Still",
        ),
    ] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("{basis}/reports"),
            &admin,
            Some(&json!({
                "absender": "Melder Unbekannt", "empfaenger": "Empfaengerin Vertraulich",
                "meldeweg": "funk", "inhalt": inhalt, "meldungsart": art, "prioritaet": prio,
                "ereigniszeit": zeit, "einheit_id": einheit,
            })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }
    // Eine offene Sofortmeldung.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/reports"),
        &admin,
        Some(&json!({
            "absender": "Melder Unbekannt", "meldeweg": "funk",
            "inhalt": "Familie Verborgen eingeschlossen", "meldungsart": "sofortmeldung",
            "prioritaet": "sofort", "ereigniszeit": eben,
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let sofort_eingang = v["eingang_at"].as_str().unwrap().to_string();
    // Ein überfälliger Auftrag und eine fällige Erinnerung mit Freitext.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/tasks"),
        &admin,
        Some(&json!({
            "auftrag_text": "Herrn Muster abholen",
            "empfaenger": [{ "empfaenger_typ": "funktion", "funktion_text": "Abschnitt Nord" }],
            "frist_at": "2026-06-01 10:00:00",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/reminders"),
        &admin,
        Some(&json!({ "titel": "Frau Notiz anrufen", "faellig_at": "2026-06-11 10:00" })),
    )
    .await;
    assert!(s.is_success(), "{v}");

    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let a = &v["alarm"];
    assert_eq!(a["sofort_offen"], json!(1), "{v}");
    assert_eq!(a["sofort_aelteste_at"], json!(sofort_eingang), "{v}");
    assert_eq!(a["dringend_offen"], json!(1), "{v}");
    assert_eq!(a["auftraege_ueberfaellig"], json!(1), "{v}");
    // Der überfällige Auftrag legt selbst eine Erinnerung an die Quittierfrist an; sie zählt am
    // Auftrag, nicht als Erinnerung (LLH-1908). Es bleibt die selbst angelegte „Frau Notiz
    // anrufen“. Die Zahl ist die des Modulzählers.
    let (_, z) = anfrage(&app, "GET", &format!("{basis}/module-counts"), &admin, None).await;
    assert_eq!(
        a["erinnerungen_faellig"], z["erinnerungen"]["faellig"],
        "{z}"
    );
    assert_eq!(a["erinnerungen_faellig"], json!(1), "{v}");
    assert_eq!(a["abschnitte_kritisch"], json!(["UHS Turnhalle"]), "{v}");
    let rueck = a["rueckmeldung_ueberfaellig"].as_array().unwrap();
    assert_eq!(rueck.len(), 1, "{v}");
    assert_eq!(rueck[0]["einheit"], json!("Logistiktrupp"), "{v}");
    // Fällig seit 60 min (120 min alt, Frist 60 min); eine Minute Spiel für den Testlauf.
    let seit = rueck[0]["seit_min"].as_i64().unwrap();
    assert!((59..=61).contains(&seit), "{v}");
    // Dieselbe Zahl wie der Modulzähler.
    assert_eq!(z["meldungen"]["sofort_offen"], a["sofort_offen"], "{z}");
    assert_eq!(v["sofortmeldungen_offen"], a["sofort_offen"], "{v}");

    let text = v.to_string();
    for wort in [
        "Geheim",
        "Frau Still",
        "Verborgen",
        "Herrn Muster",
        "Frau Notiz",
        "Melder Unbekannt",
        "Empfaengerin Vertraulich",
        "Abschnitt Nord",
    ] {
        assert!(!text.contains(wort), "{wort} in der Antwort: {text}");
    }
    let _ = &pool;
}

/// Delta-Spec `lagemonitor`, „Alarmzeile ohne Personenbezug“, Szenario „Ausfall auf dem Monitor“
/// (LLH-1929): der Block `alarm` nennt die Einheit mit Ausfall, nicht die Person.
#[tokio::test]
async fn lagemonitor_alarm_nennt_ausfall_ohne_personennamen() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let basis = format!("/api/incidents/{einsatz}");
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    let mut einheiten = Vec::new();
    for name in ["Sanitätszug", "Logistiktrupp"] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("{basis}/units"),
            &admin,
            Some(&json!({ "name": name })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        einheiten.push(v["id"].as_i64().unwrap());
    }
    let krank: i64 = sqlx::query_scalar(
        "INSERT INTO personal_status (org_id, label, kategorie) \
         SELECT org_id, 'krank', 'nicht_verfuegbar' FROM einsatz WHERE id = ? RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name, einheit_id, status_id) \
         VALUES (?, 'Anna Muster', ?, ?)",
    )
    .bind(einsatz)
    .bind(einheiten[1])
    .bind(krank)
    .execute(&pool)
    .await
    .unwrap();

    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("{basis}/situation-monitor"),
        &monitor,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["alarm"]["ausfall"], json!(["Logistiktrupp"]), "{v}");
    assert!(!v.to_string().contains("Anna Muster"), "{v}");
}

/// Blendet `modul` im Einsatz aus (Override `sichtbar: false`, LLH-1964).
async fn modul_ausblenden(app: &axum::Router, admin: &str, einsatz: i64, modul: &str) {
    let (s, v) = anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/{modul}"),
        admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert!(s.is_success(), "{modul} ausblenden: {s} {v}");
}

/// Krankes Personal an `einheit` (Ausfall nach der Regel des Meldebilds).
async fn krankes_personal(pool: &sqlx::SqlitePool, einsatz: i64, einheit: i64) {
    let krank: i64 = sqlx::query_scalar(
        "INSERT INTO personal_status (org_id, label, kategorie) \
         SELECT org_id, 'krank', 'nicht_verfuegbar' FROM einsatz WHERE id = ? RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_personal (einsatz_id, snap_name, einheit_id, status_id) \
         VALUES (?, 'Anna Muster', ?, ?)",
    )
    .bind(einsatz)
    .bind(einheit)
    .bind(krank)
    .execute(pool)
    .await
    .unwrap();
}

/// LLH-1964 (Beispiel der Aufgabe): ist Material im Einsatz ausgeblendet, fehlt der Ausfall durch
/// defektes Material auch auf dem Monitor, wie im Überblick; der Ausfall durch Personal bleibt.
#[tokio::test]
async fn lagemonitor_alarm_laesst_ausgeblendetes_material_weg() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let basis = format!("/api/incidents/{einsatz}");
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    let mut einheiten = Vec::new();
    for name in ["Sanitätszug", "Logistiktrupp"] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("{basis}/units"),
            &admin,
            Some(&json!({ "name": name })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        einheiten.push(v["id"].as_i64().unwrap());
    }
    krankes_personal(&pool, einsatz, einheiten[1]).await;
    sqlx::query(
        "INSERT INTO einsatz_material (einsatz_id, snap_bezeichnung, art, menge, status, einheit_id) \
         VALUES (?, 'Trage', 'geraet', 1, 'defekt', ?)",
    )
    .bind(einsatz)
    .bind(einheiten[0])
    .execute(&pool)
    .await
    .unwrap();
    let lagebild = format!("{basis}/situation-monitor");

    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        v["alarm"]["ausfall"],
        json!(["Sanitätszug", "Logistiktrupp"]),
        "{v}"
    );

    modul_ausblenden(&app, &admin, einsatz, "material").await;
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["alarm"]["ausfall"], json!(["Logistiktrupp"]), "{v}");
    assert_eq!(v["alarm"]["ausgeblendet"], json!([]), "{v}");
}

/// LLH-1964: ausgeblendete Quellen liest der Server nicht, liefert 0 bzw. leer und nennt sie in
/// `ausgeblendet`. Die Kachel „Sofortmeldungen“ behält ihre eigene Zählung.
#[tokio::test]
async fn lagemonitor_alarm_nennt_ausgeblendete_quellen() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let basis = format!("/api/incidents/{einsatz}");
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/sectors"),
        &admin,
        Some(&json!({ "name": "UHS Turnhalle", "lagezustand": "kritisch" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/units"),
        &admin,
        Some(&json!({ "name": "Logistiktrupp" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    krankes_personal(&pool, einsatz, v["id"].as_i64().unwrap()).await;
    let eben = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/reports"),
        &admin,
        Some(&json!({
            "absender": "Melder", "meldeweg": "funk", "inhalt": "eingeschlossen",
            "meldungsart": "sofortmeldung", "prioritaet": "sofort", "ereigniszeit": eben,
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/tasks"),
        &admin,
        Some(&json!({
            "auftrag_text": "abholen",
            "empfaenger": [{ "empfaenger_typ": "funktion", "funktion_text": "Abschnitt Nord" }],
            "frist_at": "2026-06-01 10:00:00",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let lagebild = format!("{basis}/situation-monitor");
    let (_, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(v["alarm"]["sofort_offen"], json!(1), "{v}");
    assert_eq!(v["alarm"]["auftraege_ueberfaellig"], json!(1), "{v}");
    assert_eq!(
        v["alarm"]["abschnitte_kritisch"],
        json!(["UHS Turnhalle"]),
        "{v}"
    );
    assert_eq!(v["alarm"]["ausfall"], json!(["Logistiktrupp"]), "{v}");

    for modul in [
        "auftraege",
        "meldungen",
        "einheiten",
        "einsatzabschnitte",
        "personen",
    ] {
        modul_ausblenden(&app, &admin, einsatz, modul).await;
    }
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let a = &v["alarm"];
    assert_eq!(
        a["ausgeblendet"],
        json!([
            "meldungen",
            "auftraege",
            "vermisst",
            "kritisch",
            "rueckmeldung",
            "ausfall",
            "dienst"
        ]),
        "{v}"
    );
    assert_eq!(a["dienst_zu_lang"], json!([]), "{v}");
    assert_eq!(a["ruhe_zu_kurz"], json!([]), "{v}");
    assert_eq!(a["sofort_offen"], json!(0), "{v}");
    assert!(a.get("sofort_aelteste_at").is_none(), "{v}");
    assert_eq!(a["auftraege_ueberfaellig"], json!(0), "{v}");
    assert_eq!(a["abschnitte_kritisch"], json!([]), "{v}");
    assert_eq!(a["ausfall"], json!([]), "{v}");
    // Seit LLH-2072 fehlt auch die Kachel: der Server liest die Sofortmeldungen nicht mehr.
    assert_eq!(v["sofortmeldungen_offen"], json!(0), "{v}");
    assert_eq!(
        v["ausgeblendet"],
        json!(["betroffene", "meldungen", "kraefte"]),
        "{v}"
    );
}

/// LLH-2072: Kacheln, deren Modul im Einsatz ausgeblendet ist, liest der Server nicht; er liefert
/// sie als 0 bzw. leer und nennt sie in `ausgeblendet`. Ohne Ausblendung fehlt das Feld.
#[tokio::test]
async fn lagemonitor_kacheln_lassen_ausgeblendete_module_weg() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let basis = format!("/api/incidents/{einsatz}");
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    uhs_anlegen(&app, &admin, einsatz, "UHS Nord").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/persons"),
        &admin,
        Some(&json!({"name": "Vermisstfrau", "status": "vermisst"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/units"),
        &admin,
        Some(&json!({ "name": "Logistiktrupp" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let eben = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{basis}/reports"),
        &admin,
        Some(&json!({
            "absender": "Melder", "meldeweg": "funk", "inhalt": "eingeschlossen",
            "meldungsart": "sofortmeldung", "prioritaet": "sofort", "ereigniszeit": eben,
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let lagebild = format!("{basis}/situation-monitor");

    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v.get("ausgeblendet").is_none(), "{v}");
    assert_eq!(v["betroffene"]["vermisst"], json!(1), "{v}");
    assert_eq!(v["sofortmeldungen_offen"], json!(1), "{v}");
    assert_eq!(v["kraefte"]["einheiten"], json!(1), "{v}");
    assert_eq!(v["uhs"].as_array().unwrap().len(), 1, "{v}");

    for modul in ["personen", "meldungen", "unfallhilfsstellen", "einheiten"] {
        modul_ausblenden(&app, &admin, einsatz, modul).await;
    }
    let (s, v) = anfrage(&app, "GET", &lagebild, &monitor, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        v["ausgeblendet"],
        json!(["betroffene", "meldungen", "kraefte", "uhs"]),
        "{v}"
    );
    assert_eq!(v["betroffene"]["vermisst"], json!(0), "{v}");
    assert_eq!(v["betroffene"]["gesamt"], json!(0), "{v}");
    assert_eq!(v["sofortmeldungen_offen"], json!(0), "{v}");
    assert_eq!(v["kraefte"]["einheiten"], json!(0), "{v}");
    assert_eq!(v["uhs"], json!([]), "{v}");
}

/// LLH-2072: die Kachel „Kräfte“ fehlt wie die Kennzahl im Lagebild (`kraefteZustand`), sobald
/// Personal oder Einheiten ausgeblendet ist, auch wenn das andere sichtbar bleibt.
#[tokio::test]
async fn lagemonitor_kraefte_fehlt_schon_wenn_nur_einheiten_ausgeblendet() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    modul_ausblenden(&app, &admin, einsatz, "einheiten").await;
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/situation-monitor"),
        &monitor,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["ausgeblendet"], json!(["kraefte"]), "{v}");
}

/// Delta-Spec `lagemonitor`, „Sofortmeldungen erreichen den Monitor sofort“ (LLH-1743, D7): der
/// Live-Kanal des Monitors trägt `sofortmeldung` als Signal ohne Inhalt, aber kein `meldung`.
#[tokio::test]
async fn lagemonitor_bekommt_sofortmeldung_im_live_kanal_ohne_inhalt() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    let body = live_geraet(&app, &monitor, einsatz).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/reports"),
        &admin,
        Some(&json!({
            "absender": "Melder Unbekannt", "meldeweg": "funk",
            "inhalt": "Familie Verborgen eingeschlossen", "meldungsart": "sofortmeldung",
            "prioritaet": "sofort", "ereigniszeit": "2026-10-04 10:00:00",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let gelesen = common::sse_anfang_lesen(body, 500).await;
    assert!(gelesen.contains("event: sofortmeldung"), "{gelesen}");
    assert!(gelesen.contains("data: {}"), "{gelesen}");
    assert!(!gelesen.contains("event: meldung\n"), "{gelesen}");
    assert!(!gelesen.contains("meldung_id"), "{gelesen}");
    assert!(!gelesen.contains("Verborgen"), "{gelesen}");
}

/// Spec `live-abgleich`, „Gerät ohne Modulrechte“ (LLH-1935): der Lagemonitor bekommt das
/// Lebenszeichen wie jede andere Verbindung, obwohl sein Strom nach Ansicht gefiltert ist.
#[tokio::test]
async fn lagemonitor_bekommt_das_lebenszeichen() {
    let (app, _pool, _live) =
        common::setup_mit_stromgrenzen(lifeline_hub::live::strom::StromGrenzen {
            heartbeat: Duration::from_millis(50),
            ..Default::default()
        })
        .await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let monitor = lagemonitor(&app, &admin, einsatz).await;
    let mut body = live_geraet(&app, &monitor, einsatz).await;
    let gelesen = common::sse_lesen_fuer(&mut body, Duration::from_millis(300)).await;
    assert!(gelesen.contains("event: heartbeat\ndata: {}"), "{gelesen}");
}

// ---------- Rücknahme am Gerät (LLH-1924, Review) ----------

/// Das UHS-Tablet nimmt ein Austragen aus der eigenen UHS zurück, eines aus einer fremden nicht.
#[tokio::test]
async fn tablet_nimmt_nur_das_eigene_austragen_zurueck() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _nord, sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let p = person_in(&app, &geraet, einsatz, None).await;
    let pid = p["id"].as_i64().unwrap();
    let belegung = format!("/api/incidents/{einsatz}/persons/{pid}/uhs-occupancy");
    let austragen = |cookie: String| {
        let app = app.clone();
        let belegung = belegung.clone();
        async move {
            let (s, v) = anfrage_json(
                &app,
                "POST",
                &belegung,
                &cookie,
                Some(&json!({"art": "austritt"})),
            )
            .await;
            assert_eq!(s, StatusCode::CREATED, "{v}");
            v["id"].as_i64().unwrap()
        }
    };

    let aus = austragen(geraet.clone()).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{belegung}/{aus}/undo"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "eigene UHS: {v}");

    // Die Einsatzleitung verlegt sie nach Süd und trägt sie dort aus: das Tablet nimmt das nicht
    // zurück.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &belegung,
        &admin,
        Some(&json!({"art": "wechsel", "uhs_id": sued})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let aus = austragen(admin.clone()).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{belegung}/{aus}/undo"),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "fremde UHS: {v}");
}

/// Das BR-Gerät nimmt ein Austragen im eigenen Raum zurück; ein Austritt im fremden Raum ist 404.
#[tokio::test]
async fn br_geraet_nimmt_nur_das_eigene_austragen_zurueck() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let sportplatz = br_anlegen(&app, &admin, einsatz, "BR Sportplatz", true).await;
    let schule = br_anlegen(&app, &admin, einsatz, "BR Schule", true).await;
    let (_, geraet) = br_geraet(&app, &admin, einsatz, sportplatz).await;
    let lf = einheit_bilden(&app, &admin, einsatz, "LF Nord").await;
    let rtw = einheit_bilden(&app, &admin, einsatz, "RTW 1").await;
    let zurueck = |br: i64, id: &Value| {
        format!("/api/incidents/{einsatz}/staging-areas/{br}/occupancy/{id}/undo")
    };

    belegen(&app, &geraet, einsatz, sportplatz, lf, "eintritt").await;
    let (s, aus) = belegen(&app, &geraet, einsatz, sportplatz, lf, "austritt").await;
    assert_eq!(s, StatusCode::CREATED, "{aus}");
    let (s, v) = anfrage(
        &app,
        "POST",
        &zurueck(sportplatz, &aus["id"]),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "eigener Raum: {v}");

    belegen(&app, &admin, einsatz, schule, rtw, "eintritt").await;
    let (s, aus) = belegen(&app, &admin, einsatz, schule, rtw, "austritt").await;
    assert_eq!(s, StatusCode::CREATED, "{aus}");
    let (s, _) = anfrage(&app, "POST", &zurueck(schule, &aus["id"]), &geraet, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "fremder Raum");
}

/// Das Rückgängig nach „Abziehen“ nennt auch am Laptop die UHS, an der die Kraft inzwischen
/// steht (409); ohne den Schalter bleibt es 403.
#[tokio::test]
async fn laptop_rueckgaengig_nach_abziehen_nennt_die_andere_uhs() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, sued, _tablet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let geraet = laptop(&app, &admin, einsatz, nord).await;
    let (s, k) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{nord}/forces"),
        &geraet,
        Some(&json!({"name": "Ben Sani"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{k}");
    let kraft =
        |uhs: i64, q: &str| format!("/api/incidents/{einsatz}/uhs/{uhs}/forces/{}{q}", k["id"]);
    let (s, _) = anfrage(&app, "DELETE", &kraft(nord, ""), &geraet, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, _) = anfrage(&app, "PUT", &kraft(sued, ""), &admin, None).await;
    assert_eq!(s, StatusCode::OK);

    let (s, v) = anfrage(&app, "PUT", &kraft(nord, "?nur_wenn_frei=1"), &geraet, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["error"], "Ben Sani steht inzwischen an UHS «UHS Süd»");
    let (s, _) = anfrage(&app, "PUT", &kraft(nord, ""), &geraet, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

/// Geräte bleiben still (LLH-1946, Entwurf D2): ein Gerätestrom bekommt keine Präsenz, auch
/// nicht den Stand beim Verbinden; die Personensitzung daneben schon (Positivkontrolle).
#[tokio::test]
async fn geraetestrom_bekommt_keine_praesenz() {
    use lifeline_hub::live::praesenz::{PraesenzEintrag, PraesenzObjekt};
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let eid = einsatz_anlegen(&app, &admin).await;
    let uhs = uhs_anlegen(&app, &admin, eid, "BHP 1").await;
    let (_, geraet) = tablet(&app, &admin, eid, uhs).await;
    live.praesenz_setzen(
        eid,
        PraesenzEintrag {
            objekt: PraesenzObjekt::Einsatz,
            einheit_id: None,
            felder: vec!["stichwort".into()],
            benutzer_id: 1,
            von: "Anna".into(),
            fenster: "f1".into(),
        },
    )
    .unwrap();

    let mut ereignisse = Vec::new();
    let mut body = live_geraet(&app, &geraet, eid).await;
    strom_lesen(&mut body, &mut ereignisse, Duration::from_millis(400)).await;
    assert!(
        !ereignisse.iter().any(|e| e == "praesenz"),
        "{ereignisse:?}"
    );

    let mut ereignisse = Vec::new();
    let mut body = live_geraet(&app, &admin, eid).await;
    strom_lesen(&mut body, &mut ereignisse, Duration::from_millis(400)).await;
    assert!(ereignisse.iter().any(|e| e == "praesenz"), "{ereignisse:?}");
}

/// Ein Gerät meldet keine Präsenz (LLH-1946, Entwurf D4): die Routen stehen in keiner Liste einer
/// Funktionsansicht und sind damit verboten.
#[tokio::test]
async fn geraet_darf_keine_praesenz_melden() {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let eid = einsatz_anlegen(&app, &admin).await;
    let einheit = einheit_bilden(&app, &admin, eid, "Trupp 1").await;
    let uhs = uhs_anlegen(&app, &admin, eid, "BHP 1").await;
    let (_, geraet) = tablet(&app, &admin, eid, uhs).await;
    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{eid}/presence"),
        &geraet,
        Some(r#"{"objekt":"einsatz","felder":["stichwort"],"fenster":"t"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{eid}/units/{einheit}/presence"),
        &geraet,
        Some(r#"{"felder":["bemerkung"],"fenster":"t"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert!(live.praesenz_stand(eid).eintraege.is_empty());
}

/// LLH-2550: das UHS-Tablet liest die PZC-Listen (Paneel „Transport festlegen“) und im Detail die
/// Liste, die im Einsatz gilt, denn die Einstellungen des Einsatzes liest es nicht. Die Listen
/// stehen in `ALLE_GERAETE` (gleiche Daten für alle, kein Personenbezug), also liest sie auch ein
/// Lagemonitor; die Liste des Einsatzes nennt ihm nur das Personendetail, das er nicht liest.
#[tokio::test]
async fn tablet_liest_die_pzc_listen_und_die_liste_des_einsatzes() {
    let (app, _pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, nord, _sued, geraet) = zwei_uhs_mit_tablet(&app, &admin).await;
    let (s, v) = anfrage(&app, "GET", "/api/pzc-lists", &geraet, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["default_key"], "ost-1.1");
    let p = person_in(&app, &admin, einsatz, Some(nord)).await;
    let (s, d) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{}", p["id"]),
        &geraet,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{d}");
    assert_eq!(d["gueltige_pzc_liste"], "ost-1.1");

    let (_, monitor) = kopplung(
        &app,
        &admin,
        einsatz,
        json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor"}),
    )
    .await;
    let monitor = koppeln(&app, &monitor, None).await.cookie.unwrap();
    let (s, _) = anfrage(&app, "GET", "/api/pzc-lists", &monitor, None).await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{}", p["id"]),
        &monitor,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}
