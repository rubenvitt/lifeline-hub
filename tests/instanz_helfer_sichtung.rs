//! Sichtungen der Helfer-App an einen Einsatz, den ein ELW führt (Zunder LLH-2450, ADR-0184):
//! zwei echte Instanzen, das ELW meldet sich beim Hub. Die Schalter der Fähigkeiten gelten
//! prozessweit, deshalb ein eigenes Test-Binary und die Tests nacheinander.

mod common;

use axum::http::StatusCode;
use lifeline_hub::auth::unterschrift::pruefen::test_authenticator::SoftwarePasskey;
use lifeline_hub::auth::unterschrift::repo as unterschrift;
use lifeline_hub::helfer::vermittlung::helfer_vermittlung_fuer_tests;
use lifeline_hub::helfer::vermittlung::sichtung::helfer_sichtung_fuer_tests;
use serde_json::{json, Value};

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
    common::referenzschema_vorwaermen().await;
    lifeline_hub::auth::unterschrift::set_rp(RP.into(), ORIGIN.into());
    let (app, pool, _live) = common::setup_mit_pool_und_live().await;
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

/// Hub mit Unterschriftsschlüssel stellt den Code aus, das ELW löst ihn ein und meldet sich
/// künftig (wie `tests/instanz_helfer_vermittlung.rs`).
async fn gekoppelt() -> (Instanz, Instanz) {
    let hub = instanz().await;
    let elw = instanz().await;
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

async fn durchlauf(elw: &Instanz) {
    lifeline_hub::instanz::spiegel::takt::durchlauf(&elw.pool, Some(&elw.app), true)
        .await
        .unwrap();
}

/// Ein Einsatz des ELW, am Hub gespiegelt; beide Fähigkeiten an.
struct Lage {
    hub: Instanz,
    elw: Instanz,
    /// Der Spiegel am Hub.
    spiegel: i64,
    /// Der Einsatz am ELW.
    einsatz: i64,
}

async fn lage() -> Lage {
    helfer_vermittlung_fuer_tests(true);
    helfer_sichtung_fuer_tests(true);
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    let einsatz = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    durchlauf(&elw).await;
    let spiegel: i64 = sqlx::query_scalar("SELECT einsatz_id FROM einsatz_spiegel")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    Lage {
        hub,
        elw,
        spiegel,
        einsatz,
    }
}

/// Anfrage ohne Cookie, optional mit dem Geräteschlüssel als Bearer.
async fn roh(
    app: &axum::Router,
    methode: &str,
    uri: &str,
    key: Option<&str>,
    body: Option<Value>,
) -> (StatusCode, Value) {
    use tower::ServiceExt;
    let mut req = axum::http::Request::builder()
        .method(methode)
        .uri(uri)
        .header(axum::http::header::CONTENT_TYPE, "application/json");
    if let Some(k) = key {
        req = req.header(axum::http::header::AUTHORIZATION, format!("Bearer {k}"));
    }
    let body = body.map_or(axum::body::Body::empty(), |b| {
        axum::body::Body::from(b.to_string())
    });
    let resp = app.clone().oneshot(req.body(body).unwrap()).await.unwrap();
    let status = resp.status();
    let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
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
        Some(json!({"code": v["code"], "name": "Max M.", "device_name": "Handy", "shared": false})),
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

fn iso(t: chrono::DateTime<chrono::Utc>) -> String {
    t.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

/// Zwei Patienten, je eine Sichtung; die Uhr des Handys geht `versatz_min` Minuten nach.
fn sendung(versatz_min: i64) -> Value {
    let uhr = chrono::Utc::now() - chrono::Duration::minutes(versatz_min);
    let at = iso(uhr - chrono::Duration::minutes(3));
    json!({
        "sent_at": iso(uhr),
        "triaged_by": "J. Muster",
        "patients": [
            {"client_id": "p1", "number": "101", "number_kind": "pat", "note": "Bein",
             "triages": [{"client_id": "s1", "category": "sk1", "at": at}]},
            {"client_id": "p2", "number": "102", "number_kind": "pat",
             "triages": [{"client_id": "s2", "category": "sk3", "at": at}]},
        ],
    })
}

async fn personen(elw: &Instanz, einsatz: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_person WHERE einsatz_id = ?")
        .bind(einsatz)
        .fetch_one(&elw.pool)
        .await
        .unwrap()
}

async fn etb_helfer_app(elw: &Instanz, einsatz: i64) -> Vec<String> {
    common::system_etb_inhalte(&elw.app, &elw.admin, einsatz)
        .await
        .into_iter()
        .filter(|t| t.starts_with("Helfer-App"))
        .collect()
}

async fn offen_am_elw(elw: &Instanz) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM helfer_sichtung_fern")
        .fetch_one(&elw.pool)
        .await
        .unwrap()
}

/// Die Liste „An Hub senden“: der Spiegel ist `relayable`, bleibt aber `sendable: false`.
#[tokio::test]
async fn spiegel_mit_faehigkeit_ist_weiterreichbar() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let (s, v) = roh(
        &l.hub.app,
        "GET",
        "/api/helper-devices/me/triage/incidents",
        Some(&key),
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let ziel = v
        .as_array()
        .unwrap()
        .iter()
        .find(|z| z["id"] == l.spiegel)
        .unwrap_or_else(|| panic!("Spiegel fehlt: {v}"));
    assert_eq!(ziel["sendable"], false, "{ziel}");
    assert_eq!(ziel["relayable"], true, "{ziel}");
    assert_eq!(ziel["reachable"], true, "{ziel}");

    // Ein ELW vor LLH-2450 nennt die Fähigkeit nicht: gesperrt wie bisher.
    helfer_sichtung_fuer_tests(false);
    melden(&l.elw).await;
    helfer_sichtung_fuer_tests(true);
    let (_, v) = roh(
        &l.hub.app,
        "GET",
        "/api/helper-devices/me/triage/incidents",
        Some(&key),
        None,
    )
    .await;
    let ziel = v
        .as_array()
        .unwrap()
        .iter()
        .find(|z| z["id"] == l.spiegel)
        .unwrap();
    assert_eq!(ziel["relayable"], false, "{ziel}");
    let (s, v) = roh(
        &l.hub.app,
        "POST",
        &format!("/api/helper-devices/me/incidents/{}/triage", l.spiegel),
        Some(&key),
        Some(sendung(0)),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "relayed_incident", "{v}");
}

/// Der Weg über den Geräteschlüssel: 202, das ELW legt an, die Wiederholung bekommt die Quittung
/// des ELW. Erfasser am ELW ist das Konto der Helfergeräte dieses Hubs.
#[tokio::test]
async fn geraet_sendet_ueber_den_hub_an_das_elw() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let pfad = format!("/api/helper-devices/me/incidents/{}/triage", l.spiegel);
    let (s, v) = roh(&l.hub.app, "POST", &pfad, Some(&key), Some(sendung(0))).await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    assert_eq!(v, json!({"status": "relayed"}));
    // Die Wiederholung vor dem Abgleich: weiter 202, nichts doppelt.
    let (s, _) = roh(&l.hub.app, "POST", &pfad, Some(&key), Some(sendung(2))).await;
    assert_eq!(s, StatusCode::ACCEPTED);
    assert_eq!(personen(&l.elw, l.einsatz).await, 0);

    durchlauf(&l.elw).await;
    assert_eq!(personen(&l.elw, l.einsatz).await, 2, "am ELW angelegt");
    assert_eq!(
        etb_helfer_app(&l.elw, l.einsatz).await.len(),
        1,
        "ein ETB-Eintrag je Stück"
    );
    assert_eq!(
        offen_am_elw(&l.elw).await,
        0,
        "Antwort im selben Abgleich quittiert"
    );
    let konto: String = sqlx::query_scalar(
        "SELECT b.anzeigename FROM helfer_sichtung_konto k JOIN benutzer b ON b.id = k.benutzer_id",
    )
    .fetch_one(&l.elw.pool)
    .await
    .unwrap();
    assert!(konto.starts_with("Helfergeräte über "), "{konto}");

    let (s, v) = roh(&l.hub.app, "POST", &pfad, Some(&key), Some(sendung(5))).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let q = v["patients"].as_array().unwrap();
    assert_eq!(q.len(), 2, "{v}");
    assert_eq!(q[0]["client_id"], "p1");
    assert_eq!(q[0]["result"], "new", "{v}");
    assert!(
        q[0]["registration_number"]
            .as_str()
            .unwrap()
            .starts_with('R'),
        "R-Nummer des ELW: {v}"
    );
    // Die Quittung bleibt; ein weiterer Abgleich legt nichts doppelt an.
    durchlauf(&l.elw).await;
    assert_eq!(personen(&l.elw, l.einsatz).await, 2);
    let (s, _) = roh(&l.hub.app, "POST", &pfad, Some(&key), Some(sendung(0))).await;
    assert_eq!(s, StatusCode::OK);
}

/// Lehnt das ELW ein Stück ab (hier: ein Stück, das seine Prüfung nicht besteht), bekommt die
/// Wiederholung die Ablehnung statt einer Quittung; angelegt ist nichts.
#[tokio::test]
async fn ablehnung_des_elw_kommt_als_dieselbe_antwort() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let pfad = format!("/api/helper-devices/me/incidents/{}/triage", l.spiegel);
    let (s, _) = roh(&l.hub.app, "POST", &pfad, Some(&key), Some(sendung(0))).await;
    assert_eq!(s, StatusCode::ACCEPTED);
    sqlx::query(
        "UPDATE helfer_sichtung_ausgang \
         SET daten = json_set(daten, '$.patients[0].triages[0].category', 'xx')",
    )
    .execute(&l.hub.pool)
    .await
    .unwrap();
    durchlauf(&l.elw).await;
    assert_eq!(personen(&l.elw, l.einsatz).await, 0, "nichts angelegt");
    let (s, v) = roh(&l.hub.app, "POST", &pfad, Some(&key), Some(sendung(0))).await;
    assert_eq!(
        s,
        StatusCode::BAD_REQUEST,
        "das ELW lehnt das Stück mit unbekannter Kategorie ab: {v}"
    );
    assert_eq!(v["reason"], "rejected", "{v}");
}

/// Die vermittelte Kopplung („Ich bin dabei“ am Hub, am ELW bestätigt) sendet über ihre Sitzung;
/// Erfasser am ELW ist ihr Stellvertreter-Konto, der Name ihr Anzeigename.
#[tokio::test]
async fn vermittelte_kopplung_sendet_an_das_elw() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let cookie = beitreten_cookie(&l, &key).await;
    durchlauf(&l.elw).await;
    let gid: i64 = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE instanz_kopplung_id IS NOT NULL ORDER BY id DESC",
    )
    .fetch_one(&l.elw.pool)
    .await
    .unwrap();

    // Unbestätigt: 403 wie bisher, nichts eingereiht.
    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "POST",
        "/api/devices/me/triage",
        &cookie,
        Some(&sendung(0)),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");

    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/helpers/{gid}/confirm", l.einsatz),
        &l.elw.admin,
        Some(&json!({"is_tracker": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;

    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "POST",
        "/api/devices/me/triage",
        &cookie,
        Some(&sendung(0)),
    )
    .await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    durchlauf(&l.elw).await;
    assert_eq!(personen(&l.elw, l.einsatz).await, 2);
    let etb = etb_helfer_app(&l.elw, l.einsatz).await;
    assert!(etb[0].starts_with("Helfer-App (Max M.)"), "{etb:?}");
    let ohne_konto: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM helfer_sichtung_konto")
        .fetch_one(&l.elw.pool)
        .await
        .unwrap();
    assert_eq!(ohne_konto, 0, "das Konto der fernen Kopplung, kein eigenes");

    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "POST",
        "/api/devices/me/triage",
        &cookie,
        Some(&sendung(0)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"].as_array().unwrap().len(), 2, "{v}");

    // Beendet die Leitung am ELW die Kopplung, lehnt das ELW eine neue Sendung ab.
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/helpers/{gid}/revoke", l.einsatz),
        &l.elw.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let mut neu = sendung(0);
    neu["patients"][0]["client_id"] = json!("p9");
    neu["patients"][0]["triages"][0]["client_id"] = json!("s9");
    let (s, _) = common::anfrage_json(
        &l.hub.app,
        "POST",
        "/api/devices/me/triage",
        &cookie,
        Some(&neu),
    )
    .await;
    if s == StatusCode::ACCEPTED {
        durchlauf(&l.elw).await;
        let (s, v) = common::anfrage_json(
            &l.hub.app,
            "POST",
            "/api/devices/me/triage",
            &cookie,
            Some(&neu),
        )
        .await;
        assert_ne!(s, StatusCode::OK, "keine Übernahme nach dem Ende: {v}");
    }
    assert_eq!(personen(&l.elw, l.einsatz).await, 2, "nichts mehr angelegt");
}

/// „Ich bin dabei“ am Hub mit dem Gerät `key`; liefert das Sitzungscookie der vermittelten
/// Kopplung.
async fn beitreten_cookie(l: &Lage, key: &str) -> String {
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
                .body(axum::body::Body::from(
                    json!({"profile": {"name": "Max M."}}).to_string(),
                ))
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

const P1: &str = "aaaaaaaa-0000-4000-8000-000000000001";
const P2: &str = "aaaaaaaa-0000-4000-8000-000000000002";
const S1: &str = "bbbbbbbb-0000-4000-8000-000000000001";
const S2: &str = "bbbbbbbb-0000-4000-8000-000000000002";

/// Wie [`sendung`], aber mit UUIDs als Kennungen, wie das Abholen des Stands sie verlangt.
fn sendung_uuid(p: [&str; 2], s: [&str; 2], nummern: [&str; 2]) -> Value {
    let mut v = sendung(0);
    for i in 0..2 {
        v["patients"][i]["client_id"] = json!(p[i]);
        v["patients"][i]["number"] = json!(nummern[i]);
        v["patients"][i]["triages"][0]["client_id"] = json!(s[i]);
    }
    v
}

fn stand_body(p: [&str; 2], s: [&str; 2]) -> Value {
    json!({"patients": [
        {"client_id": p[0], "triage_ids": [s[0]]},
        {"client_id": p[1], "triage_ids": [s[1]]},
    ]})
}

/// Je Patient der Antwort (nach `client_id`).
fn je_patient(v: &Value) -> std::collections::HashMap<String, Value> {
    v["patients"]
        .as_array()
        .unwrap_or_else(|| panic!("keine Patienten: {v}"))
        .iter()
        .map(|p| (p["client_id"].as_str().unwrap().to_string(), p.clone()))
        .collect()
}

async fn person_am_elw(elw: &Instanz, einsatz: i64, client_id: &str) -> (i64, i64) {
    sqlx::query_as(
        "SELECT id, registrier_nr FROM einsatz_person WHERE einsatz_id = ? AND client_id = ?",
    )
    .bind(einsatz)
    .bind(client_id)
    .fetch_one(&elw.pool)
    .await
    .unwrap()
}

/// Den Stand eines Einsatzes, den ein ELW führt, liest der Hub aus seinem Spiegel (LLH-2608):
/// Nachsichtung und Storno am ELW kommen nach dem nächsten Abgleich an, über den Geräteschlüssel
/// wie über die vermittelte Kopplung. Ist das ELW länger still, 202; ohne Fähigkeit 409 wie beim
/// Senden.
#[tokio::test]
async fn stand_kommt_aus_dem_spiegel() {
    let _g = NACHEINANDER.lock().await;
    let l = lage().await;
    let key = helfergeraet(&l.hub).await;
    let senden = format!("/api/helper-devices/me/incidents/{}/triage", l.spiegel);
    let stand = format!(
        "/api/helper-devices/me/incidents/{}/triage/state",
        l.spiegel
    );
    let body = sendung_uuid([P1, P2], [S1, S2], ["101", "102"]);
    let (s, v) = roh(&l.hub.app, "POST", &senden, Some(&key), Some(body.clone())).await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    durchlauf(&l.elw).await;
    durchlauf(&l.elw).await;
    let (s, v) = roh(&l.hub.app, "POST", &senden, Some(&key), Some(body)).await;
    assert_eq!(s, StatusCode::OK, "{v}");

    // Gleich nach der Quittung: die eigene Sichtung, Registriernummer des ELW.
    let (s, v) = roh(
        &l.hub.app,
        "POST",
        &stand,
        Some(&key),
        Some(stand_body([P1, P2], [S1, S2])),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let je = je_patient(&v);
    assert_eq!(je.len(), 2, "{v}");
    let (person1, nr1) = person_am_elw(&l.elw, l.einsatz, P1).await;
    let (person2, _) = person_am_elw(&l.elw, l.einsatz, P2).await;
    assert_eq!(je[P1]["registration_number"], format!("R-{nr1:03}"), "{v}");
    assert_eq!(je[P1]["category"], "sk1", "{v}");
    assert_eq!(je[P1]["own"], true, "{v}");
    assert_eq!(je[P2]["cancelled"], false, "{v}");

    // Am ELW nachgesichtet und storniert; nach dem Abgleich steht es im Spiegel.
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/persons/{person1}/triage", l.einsatz),
        &l.elw.admin,
        Some(&json!({"kategorie": "sk2"})),
    )
    .await;
    assert!(s.is_success(), "{v}");
    sqlx::query("UPDATE einsatz_person SET storniert_at = datetime('now') WHERE id = ?")
        .bind(person2)
        .execute(&l.elw.pool)
        .await
        .unwrap();
    durchlauf(&l.elw).await;
    let (s, v) = roh(
        &l.hub.app,
        "POST",
        &stand,
        Some(&key),
        Some(stand_body([P1, P2], [S1, S2])),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let je = je_patient(&v);
    assert_eq!(je[P1]["category"], "sk2", "Nachsichtung des ELW: {v}");
    assert_eq!(je[P1]["own"], false, "{v}");
    assert_eq!(je[P2]["cancelled"], true, "Storno des ELW: {v}");
    assert_eq!(je[P2]["accepts_triage"], false, "{v}");

    // Die vermittelte Kopplung holt über ihre Sitzung ab, sobald das ELW sie bestätigt hat.
    let cookie = beitreten_cookie(&l, &key).await;
    durchlauf(&l.elw).await;
    let gid: i64 = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE instanz_kopplung_id IS NOT NULL ORDER BY id DESC",
    )
    .fetch_one(&l.elw.pool)
    .await
    .unwrap();
    let (s, v) = common::anfrage_json(
        &l.elw.app,
        "POST",
        &format!("/api/incidents/{}/helpers/{gid}/confirm", l.einsatz),
        &l.elw.admin,
        Some(&json!({"is_tracker": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    durchlauf(&l.elw).await;
    const P3: &str = "aaaaaaaa-0000-4000-8000-000000000003";
    const P4: &str = "aaaaaaaa-0000-4000-8000-000000000004";
    const S3: &str = "bbbbbbbb-0000-4000-8000-000000000003";
    const S4: &str = "bbbbbbbb-0000-4000-8000-000000000004";
    let body = sendung_uuid([P3, P4], [S3, S4], ["103", "104"]);
    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "POST",
        "/api/devices/me/triage",
        &cookie,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    durchlauf(&l.elw).await;
    durchlauf(&l.elw).await;
    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "POST",
        "/api/devices/me/triage/state",
        &cookie,
        Some(&stand_body([P3, P4], [S3, S4])),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let je = je_patient(&v);
    assert_eq!(je.len(), 2, "{v}");
    assert_eq!(je[P3]["own"], true, "{v}");

    // Das ELW hat sich länger als eine Minute nicht gemeldet: 202, kein alter Stand.
    sqlx::query("UPDATE instanz_kopplung SET zuletzt_gesehen_at = datetime('now', '-2 minutes')")
        .execute(&l.hub.pool)
        .await
        .unwrap();
    let (s, v) = roh(
        &l.hub.app,
        "POST",
        &stand,
        Some(&key),
        Some(stand_body([P1, P2], [S1, S2])),
    )
    .await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    assert_eq!(v, json!({"status": "relayed"}));
    let (s, v) = common::anfrage_json(
        &l.hub.app,
        "POST",
        "/api/devices/me/triage/state",
        &cookie,
        Some(&stand_body([P3, P4], [S3, S4])),
    )
    .await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");

    // Ein ELW vor LLH-2450 (ohne Fähigkeit): 409 wie beim Senden.
    helfer_sichtung_fuer_tests(false);
    melden(&l.elw).await;
    helfer_sichtung_fuer_tests(true);
    let (s, v) = roh(
        &l.hub.app,
        "POST",
        &stand,
        Some(&key),
        Some(stand_body([P1, P2], [S1, S2])),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "relayed_incident", "{v}");
}
