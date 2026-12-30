//! Alarmübernahme (LLH-1192, Design-Doc
//! `docs/superpowers/specs/2026-12-24-sbpvrbkj-alarmuebernahme-design.md`): Alarmmeldungen aus
//! Einwurf und signierter Route werden Einsatzvorschläge; ein Mensch nimmt sie an, verknüpft sie
//! oder verwirft sie. Durch den ganzen Router.

use std::net::SocketAddr;

use axum::body::{to_bytes, Body};
use axum::extract::ConnectInfo;
use axum::http::{header, Request, StatusCode};
use lifeline_hub::app::RouterOptionen;
use lifeline_machine_client::Credentials;
use serde_json::{json, Value};
use tower::ServiceExt;

use crate::common;
use common::maschine::{angebunden, jetzt, schluessel, signiert_mit_body};
use common::{anfrage_json, benutzer_anlegen, login_cookie, setup_mit_optionen};

const ALARME: &str = "/api/v1/alarms";
const VORSCHLAEGE: &str = "/api/incident-suggestions";
const ZUGAENGE: &str = "/api/admin/intake-credentials";
const IP: &str = "198.51.100.31";

/// Einwürfe auch ohne TLS, weil `oneshot` keine Verbindung hat.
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

async fn setup() -> (axum::Router, sqlx::SqlitePool, String) {
    let (app, pool) = setup_mit_optionen(OHNE_TLS).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    (app, pool, admin)
}

async fn liefern(app: &axum::Router, cred: &Credentials, body: &[u8]) -> (StatusCode, Value) {
    let jti = uuid::Uuid::new_v4().simple().to_string();
    let (s, _, v) =
        signiert_mit_body(app, cred, "POST", ALARME, body.to_vec(), jetzt(), &jti, IP).await;
    (s, v)
}

fn alarm(external_id: &str, kind: &str) -> Vec<u8> {
    serde_json::to_vec(&json!({
        "external_id": external_id,
        "kind": kind,
        "einsatznummer": "4711",
        "stichwort": "TH 1",
        "meldung": "ÜBUNG – Starkregen Musterstadt",
        "ort": { "strasse": "Hauptstraße", "hausnummer": "1", "gemeinde": "Musterstadt" },
        "koordinate": { "system": "utm", "zone": "32U", "easting": 601487, "northing": 5669252 }
    }))
    .unwrap()
}

async fn einwerfen(app: &axum::Router, schluessel: &str, body: &str) -> StatusCode {
    let mut req = Request::builder()
        .method("POST")
        .uri(format!("/api/v1/intake/{schluessel}/alarm"))
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let addr: SocketAddr = "198.51.100.32:4000".parse().unwrap();
    req.extensions_mut().insert(ConnectInfo(addr));
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let _ = to_bytes(resp.into_body(), usize::MAX).await;
    status
}

#[tokio::test]
async fn signierte_route_legt_an_schreibt_fort_und_beendet() {
    let (app, _pool, admin) = setup().await;
    let cred = angebunden(
        &app,
        &admin,
        json!(["alarmmeldungen:write"]),
        &schluessel(31),
        IP,
    )
    .await;

    let (s, v) = liefern(&app, &cred, &alarm("E-1", "neu")).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["state"], "offen");
    assert_eq!(v["interpretation"], "vorschlag");
    let id = v["id"].as_i64().unwrap();

    // Dieselbe Meldung noch einmal: Wiederholung, derselbe Vorschlag.
    let (s, v) = liefern(&app, &cred, &alarm("E-1", "neu")).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["id"], id);

    let (s, v) = liefern(&app, &cred, &alarm("E-1", "nachtrag")).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["interpretation"], "vorschlag");

    let (s, liste) = anfrage_json(&app, "GET", VORSCHLAEGE, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    let items = liste["items"].as_array().unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["stichwort"], "TH 1");
    assert_eq!(items[0]["source"]["kind"], "maschine");
    assert_eq!(items[0]["message_count"], 2);
    let lat = items[0]["lat"].as_f64().unwrap();
    assert!((lat - 51.16569).abs() < 1e-4, "{lat}");

    let ende = serde_json::to_vec(&json!({ "external_id": "E-1", "kind": "abschluss" })).unwrap();
    let (s, v) = liefern(&app, &cred, &ende).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "beendet");
    assert_eq!(v["interpretation"], "beendet");
    let (_, liste) = anfrage_json(&app, "GET", VORSCHLAEGE, &admin, None).await;
    assert!(liste["items"].as_array().unwrap().is_empty(), "{liste}");
}

#[tokio::test]
async fn signierte_route_prueft_streng() {
    let (app, _pool, admin) = setup().await;
    let cred = angebunden(
        &app,
        &admin,
        json!(["alarmmeldungen:write"]),
        &schluessel(32),
        IP,
    )
    .await;
    let (s, v) = liefern(&app, &cred, b"{kein json").await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    let leer = serde_json::to_vec(&json!({ "external_id": "E-2" })).unwrap();
    let (s, v) = liefern(&app, &cred, &leer).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let falsch = serde_json::to_vec(&json!({ "stichwort": "TH", "kind": "irgendwas" })).unwrap();
    let (s, v) = liefern(&app, &cred, &falsch).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert!(v["error"].as_str().unwrap().contains("kind"), "{v}");
}

#[tokio::test]
async fn ohne_anlegerecht_gibt_es_keine_vorschlaege() {
    let (app, _pool, admin) = setup().await;
    benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let cred = angebunden(
        &app,
        &admin,
        json!(["alarmmeldungen:write"]),
        &schluessel(33),
        IP,
    )
    .await;
    let (_, v) = liefern(&app, &cred, &alarm("E-3", "neu")).await;
    let id = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(&app, "GET", VORSCHLAEGE, &frieda, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = anfrage_json(&app, "GET", &format!("{VORSCHLAEGE}/{id}"), &frieda, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("{VORSCHLAEGE}/{id}/discard"),
        &frieda,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn annehmen_legt_genau_einen_einsatz_an() {
    let (app, pool, admin) = setup().await;
    let cred = angebunden(
        &app,
        &admin,
        json!(["alarmmeldungen:write"]),
        &schluessel(34),
        IP,
    )
    .await;
    let (_, v) = liefern(&app, &cred, &alarm("E-4", "neu")).await;
    let id = v["id"].as_i64().unwrap();
    let body =
        json!({ "bezeichnung": "Starkregen", "stichwort": "TH 1", "einsatzvorschlag_id": id });

    let (s, einsatz) = anfrage_json(&app, "POST", "/api/incidents", &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::CREATED, "{einsatz}");
    let einsatz_id = einsatz["id"].as_i64().unwrap();
    let (s, nochmal) = anfrage_json(&app, "POST", "/api/incidents", &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::CONFLICT, "{nochmal}");
    let anzahl: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM einsatz WHERE bezeichnung = 'Starkregen'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(anzahl, 1);

    let (s, d) = anfrage_json(&app, "GET", &format!("{VORSCHLAEGE}/{id}"), &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{d}");
    assert_eq!(d["vorschlag"]["state"], "angenommen");
    assert_eq!(d["vorschlag"]["incident_id"], einsatz_id);
    assert_eq!(d["verlauf"].as_array().unwrap().len(), 1);
    let etb = common::system_etb_inhalte(&app, &admin, einsatz_id).await;
    assert!(
        etb.iter()
            .any(|t| t.starts_with("Einsatz aus Alarmmeldung angelegt")),
        "{etb:?}"
    );
    let aktionen: Vec<String> =
        sqlx::query_scalar("SELECT aktion FROM admin_audit WHERE aktion LIKE 'einsatzvorschlag_%'")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(aktionen, vec!["einsatzvorschlag_angenommen".to_string()]);

    // Ein unbekannter Vorschlag legt nichts an.
    let fremd = json!({ "bezeichnung": "Starkregen", "einsatzvorschlag_id": 999_999 });
    let (s, _) = anfrage_json(&app, "POST", "/api/incidents", &admin, Some(&fremd)).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn verwerfen_und_danach_nicht_mehr_verknuepfen() {
    let (app, _pool, admin) = setup().await;
    let einsatz_id = common::einsatz_anlegen_mit(&app, &admin, "Stadtfest").await;
    let cred = angebunden(
        &app,
        &admin,
        json!(["alarmmeldungen:write"]),
        &schluessel(35),
        IP,
    )
    .await;
    let (_, v) = liefern(&app, &cred, &alarm("E-5", "neu")).await;
    let id = v["id"].as_i64().unwrap();
    let (_, v) = liefern(&app, &cred, &alarm("E-6", "neu")).await;
    let zweiter = v["id"].as_i64().unwrap();

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{VORSCHLAEGE}/{id}/discard"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "verworfen");
    let link = json!({ "einsatz_id": einsatz_id });
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("{VORSCHLAEGE}/{id}/link"),
        &admin,
        Some(&link),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{VORSCHLAEGE}/{zweiter}/link"),
        &admin,
        Some(&link),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "verknuepft");
    let etb = common::system_etb_inhalte(&app, &admin, einsatz_id).await;
    assert!(
        etb.iter()
            .any(|t| t.starts_with("Alarmmeldung mit dem Einsatz verknüpft")),
        "{etb:?}"
    );
}

#[tokio::test]
async fn einwurf_ohne_freigabe_legt_nur_ab_mit_freigabe_entsteht_ein_vorschlag() {
    let (app, pool, admin) = setup().await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        ZUGAENGE,
        &admin,
        Some(&json!({ "name": "Leitstelle", "scope": "alarmmeldungen:write" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let zugang = v["zugang"]["id"].as_str().unwrap().to_string();
    let schluessel = v["schluessel"].as_str().unwrap().to_string();
    assert_eq!(v["zugang"]["profil"], "normalform");

    let meldung = r#"{"external_id":"W-1","stichwort":"B 2","meldung":"ÜBUNG – Brand"}"#;
    assert_eq!(
        einwerfen(&app, &schluessel, meldung).await,
        StatusCode::NO_CONTENT
    );
    let (_, liste) = anfrage_json(&app, "GET", VORSCHLAEGE, &admin, None).await;
    assert!(liste["items"].as_array().unwrap().is_empty(), "{liste}");
    let (_, zugaenge) = anfrage_json(&app, "GET", ZUGAENGE, &admin, None).await;
    assert_eq!(zugaenge["zugaenge"][0]["letzte_deutung"], "ohne_freigabe");

    // Eine Freigabe in der Zukunft gibt es nicht.
    let zukunft = json!({ "freigabe": { "stelle": "Leitstelle Musterkreis", "am": "2099-01-01" } });
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("{ZUGAENGE}/{zugang}"),
        &admin,
        Some(&zukunft),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let freigabe =
        json!({ "freigabe": { "stelle": "Leitstelle Musterkreis", "am": "2026-12-01" } });
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{ZUGAENGE}/{zugang}"),
        &admin,
        Some(&freigabe),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["freigabe"]["stelle"], "Leitstelle Musterkreis");

    let zweite = r#"{"external_id":"W-2","stichwort":"B 2","meldung":"ÜBUNG – Brand"}"#;
    assert_eq!(
        einwerfen(&app, &schluessel, zweite).await,
        StatusCode::NO_CONTENT
    );
    let (_, liste) = anfrage_json(&app, "GET", VORSCHLAEGE, &admin, None).await;
    let items = liste["items"].as_array().unwrap();
    assert_eq!(items.len(), 1, "{liste}");
    assert_eq!(items[0]["external_id"], "W-2");
    assert_eq!(items[0]["source"]["kind"], "einwurf");

    let aktionen: Vec<String> = sqlx::query_scalar(
        "SELECT aktion FROM admin_audit WHERE aktion LIKE 'einwurf_zugang_freigabe%'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        aktionen,
        vec!["einwurf_zugang_freigabe_vermerkt".to_string()]
    );

    let entfernen = json!({ "freigabe": null });
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{ZUGAENGE}/{zugang}"),
        &admin,
        Some(&entfernen),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["freigabe"].is_null(), "{v}");
}

#[tokio::test]
async fn probealarm_geht_ohne_freigabe_und_meldet_sich_nicht() {
    let (app, pool, admin) = setup().await;
    let (_, v) = anfrage_json(
        &app,
        "POST",
        ZUGAENGE,
        &admin,
        Some(&json!({ "name": "BOSWatch", "scope": "alarmmeldungen:write" })),
    )
    .await;
    let zugang = v["zugang"]["id"].as_str().unwrap().to_string();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("{ZUGAENGE}/{zugang}/test-alarm"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["is_test"], true);
    assert_eq!(v["source"]["kind"], "probe");
    let hinweise: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung WHERE art = 'einsatzvorschlag'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(hinweise, 0);

    // Ein Zugang für Positionen hat keinen Probealarm.
    let (_, v) = anfrage_json(
        &app,
        "POST",
        ZUGAENGE,
        &admin,
        Some(&json!({ "name": "OsmAnd", "scope": "positionen:write" })),
    )
    .await;
    let positionen = v["zugang"]["id"].as_str().unwrap().to_string();
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("{ZUGAENGE}/{positionen}/test-alarm"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn neuer_vorschlag_meldet_sich_bei_den_anlegeberechtigten() {
    let (app, pool, admin) = setup().await;
    benutzer_anlegen(&app, &admin, "fiona", "fuehrungskraft").await;
    benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    let cred = angebunden(
        &app,
        &admin,
        json!(["alarmmeldungen:write"]),
        &schluessel(36),
        IP,
    )
    .await;
    let (s, _) = liefern(&app, &cred, &alarm("E-7", "neu")).await;
    assert_eq!(s, StatusCode::CREATED);
    let empfaenger: Vec<String> = sqlx::query_scalar(
        "SELECT b.benutzername FROM benachrichtigung n JOIN benutzer b ON b.id = n.benutzer_id \
         WHERE n.art = 'einsatzvorschlag' ORDER BY b.benutzername",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert!(empfaenger.contains(&"fiona".to_string()), "{empfaenger:?}");
    assert!(
        !empfaenger.contains(&"frieda".to_string()),
        "{empfaenger:?}"
    );
}

/// Rückmeldungen und Verfügbarkeit aus Divera (LLH-2739): Zahlen am Vorschlag, im Einsatz und als
/// Verfügbarkeit, nur für Anlegeberechtigte bzw. Leser des Einsatzes.
#[tokio::test]
async fn divera_zaehlung_am_vorschlag_im_einsatz_und_als_verfuegbarkeit() {
    let (app, pool, admin) = setup().await;
    let org: i64 = sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&pool)
        .await
        .unwrap();
    let stand = json!({
        "namen": {},
        "verfuegbarkeit": {
            "status": [{"name": "Verfügbar", "anzahl": 6}, {"name": "Nicht verfügbar", "anzahl": 2}],
            "qualifikationen": [{"name": "Sanitäter", "anzahl": 3}],
            "geaendert_at": "2026-12-30T15:00:00Z"
        }
    });
    sqlx::query(
        "INSERT INTO adapter (id, org_id, art, name, intervall_s, einstellungen, art_stand) \
         VALUES ('d1', ?1, 'divera', 'Divera Musterstadt', 60, '{\"zaehlen\":\"an\"}', ?2), \
                ('d2', ?1, 'divera', 'Divera ohne Zählung', 60, '{}', ?2)",
    )
    .bind(org)
    .bind(stand.to_string())
    .execute(&pool)
    .await
    .unwrap();

    let cred = angebunden(
        &app,
        &admin,
        json!(["alarmmeldungen:write"]),
        &schluessel(39),
        IP,
    )
    .await;
    let (_, v) = liefern(&app, &cred, &alarm("E-9", "neu")).await;
    let id = v["id"].as_i64().unwrap();
    let rueck = json!({
        "status": [{"name": "Komme", "anzahl": 8}, {"name": "Später", "anzahl": 3}],
        "beantwortet": 12,
        "alarmiert": 40,
        "geaendert_at": "2026-12-30T15:01:00Z"
    });
    sqlx::query("UPDATE einsatzvorschlag SET rueckmeldungen = ? WHERE id = ?")
        .bind(rueck.to_string())
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();

    let (s, liste) = anfrage_json(&app, "GET", VORSCHLAEGE, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    let zeile = liste["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|z| z["id"] == id)
        .unwrap();
    assert_eq!(zeile["rueckmeldungen"]["beantwortet"], 12);

    // Verfügbarkeit nur vom Adapter mit eingeschalteter Zählung.
    let (s, verf) = anfrage_json(&app, "GET", "/api/availability", &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{verf}");
    let items = verf["items"].as_array().unwrap();
    assert_eq!(items.len(), 1, "{verf}");
    assert_eq!(items[0]["name"], "Divera Musterstadt");
    assert_eq!(items[0]["verfuegbarkeit"]["status"][0]["anzahl"], 6);

    // Angenommen: die Zahlen stehen im Einsatz.
    let body = json!({ "bezeichnung": "Starkregen", "einsatzvorschlag_id": id });
    let (s, einsatz) = anfrage_json(&app, "POST", "/api/incidents", &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::CREATED, "{einsatz}");
    let einsatz_id = einsatz["id"].as_i64().unwrap();
    let pfad = format!("/api/incidents/{einsatz_id}/alarm-responses");
    let (s, r) = anfrage_json(&app, "GET", &pfad, &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r[0]["vorschlag_id"], id);
    assert_eq!(r[0]["rueckmeldungen"]["status"][0]["name"], "Komme");
    assert_eq!(r[0]["rueckmeldungen"]["alarmiert"], 40);

    // Ohne Anlegerecht keine Verfügbarkeit, ohne Mitgliedschaft keine Rückmeldungen.
    benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let (s, _) = anfrage_json(&app, "GET", "/api/availability", &frieda, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = anfrage_json(&app, "GET", &pfad, &frieda, None).await;
    assert!(
        s == StatusCode::FORBIDDEN || s == StatusCode::NOT_FOUND,
        "{s}"
    );
}
