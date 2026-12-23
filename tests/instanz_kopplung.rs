//! Instanzkopplung (LLH-1490, Specs `instanz-kopplung` und `org-admin-unterschrift`): zwei echte
//! Instanzen im selben Testprozess, je mit eigener DB und eigenem HTTP-Server auf Loopback. „Hub“
//! stellt den Code aus, „ELW“ löst ihn ein und meldet sich.

mod common;

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use lifeline_hub::auth::unterschrift::pruefen::test_authenticator::SoftwarePasskey;
use lifeline_hub::auth::unterschrift::repo as unterschrift;
use lifeline_hub::instanz::identitaet::{self, Identitaet};
use lifeline_hub::instanz::signatur::{self, AnfrageDraft};
use serde_json::{json, Value};
use std::net::SocketAddr;
use tower::ServiceExt;

const RP: &str = "hub.example.org";
const ORIGIN: &str = "https://hub.example.org";

struct Instanz {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    adresse: String,
    admin: String,
    server: tokio::task::JoinHandle<()>,
}

impl Instanz {
    /// Hält den Server an: die Instanz ist danach nicht mehr erreichbar.
    async fn stoppen(&mut self) {
        let server = std::mem::replace(&mut self.server, tokio::spawn(async {}));
        server.abort();
        let _ = server.await;
    }
}

async fn instanz() -> Instanz {
    instanz_mit(false).await
}

/// Eine Instanz mit eigenem Server. `mit_adressen`: der Server reicht die Gegenstelle durch, damit
/// die IP-Sperre greift (nur der Test dafür, sie ist prozessweit).
async fn instanz_mit(mit_adressen: bool) -> Instanz {
    common::referenzschema_vorwaermen().await;
    lifeline_hub::auth::unterschrift::set_rp(RP.into(), ORIGIN.into());
    let (app, pool) = common::setup_mit_pool().await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let adresse = format!("http://{}", listener.local_addr().unwrap());
    let router = app.clone();
    let server = tokio::spawn(async move {
        if mit_adressen {
            axum::serve(
                listener,
                router.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .await
            .unwrap();
        } else {
            axum::serve(listener, router).await.unwrap();
        }
    });
    Instanz {
        app,
        pool,
        adresse,
        admin,
        server,
    }
}

/// Registriert für den Admin (id 1, Org 1) einen Unterschriftsschlüssel direkt im Speicher (ohne
/// Browser-Zeremonie, die braucht einen echten Authenticator).
async fn schluessel(i: &Instanz, p: &SoftwarePasskey, bezeichnung: &str) -> i64 {
    let mut conn = i.pool.acquire().await.unwrap();
    let oeff = p.oeffentlich();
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
            bezeichnung,
        },
    )
    .await
    .unwrap()
}

/// Stellt am Hub einen Standardcode aus, gebunden an `adresse`, über die der Test einlöst
/// (LLH-2233).
async fn code(hub: &Instanz, adresse: &str) -> String {
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &hub.admin,
        Some(&json!({"adresse": adresse})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["code"].as_str().unwrap().to_string()
}

async fn einloesen(elw: &Instanz, adresse: &str, code: &str) -> (StatusCode, Value) {
    common::anfrage_json(
        &elw.app,
        "POST",
        "/api/admin/instance/redeem",
        &elw.admin,
        Some(&json!({"adresse": adresse, "code": code})),
    )
    .await
}

async fn uebersicht(i: &Instanz) -> Value {
    let (s, v) = common::anfrage(&i.app, "GET", "/api/admin/instance", &i.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

/// Eine zweite Org mit eigenem Admin (Passwort `<name>pw1`).
async fn org_admin(pool: &sqlx::SqlitePool, org: &str, name: &str) -> (i64, i64) {
    let (org_id, id) =
        common::fremde_org_anlegen(pool, org, name, &format!("{name}pw1"), "keine").await;
    sqlx::query("UPDATE benutzer SET system_rolle = 'admin' WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await
        .unwrap();
    (org_id, id)
}

/// Hub mit Schlüssel, ELW gekoppelt.
async fn gekoppelt() -> (Instanz, Instanz) {
    let hub = instanz().await;
    let elw = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick A").await;
    let c = code(&hub, &hub.adresse).await;
    let (s, v) = einloesen(&elw, &hub.adresse, &c).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    (hub, elw)
}

async fn aktionen(pool: &sqlx::SqlitePool) -> Vec<String> {
    sqlx::query_scalar("SELECT aktion FROM admin_audit ORDER BY id")
        .fetch_all(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn koppeln_tauscht_schluessel_und_meldet_sich() {
    let (hub, elw) = gekoppelt().await;
    let hub_u = uebersicht(&hub).await;
    let elw_u = uebersicht(&elw).await;

    let k_elw = &elw_u["kopplungen"][0];
    assert_eq!(k_elw["richtung"], "meldet_sich");
    assert_eq!(k_elw["zustand"], "aktiv");
    assert_eq!(k_elw["gegenueber_fingerabdruck"], hub_u["fingerabdruck"]);
    assert_eq!(k_elw["gegenueber_adresse"], hub.adresse.as_str());
    assert_eq!(k_elw["org"]["fremde_org_name"], "Test-Orga");

    // Die erste Meldung hat die Kopplung am Hub aktiv gemacht.
    let k_hub = &hub_u["kopplungen"][0];
    assert_eq!(k_hub["richtung"], "wird_gemeldet");
    assert_eq!(k_hub["zustand"], "aktiv");
    assert_eq!(k_hub["gegenueber_fingerabdruck"], elw_u["fingerabdruck"]);
    assert!(k_hub["zuletzt_gesehen_at"].is_string());
    assert!(k_hub.get("gegenueber_adresse").is_none());

    // Der ELW kennt den Unterschriftsschlüssel des Hub-Admins.
    let fremde: Vec<&Value> = elw_u["schluessel"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|s| s["herkunft"] == "gegenueber")
        .collect();
    assert_eq!(fremde.len(), 1);
    assert_eq!(
        fremde[0]["fingerabdruck"],
        hub_u["schluessel"][0]["fingerabdruck"]
    );
    assert_eq!(fremde[0]["zustand"], "gueltig");

    assert!(aktionen(&hub.pool)
        .await
        .contains(&"instanz_code_eingeloest".to_string()));
    assert!(aktionen(&elw.pool)
        .await
        .contains(&"instanz_gekoppelt".to_string()));
    let akteur: Option<i64> = sqlx::query_scalar(
        "SELECT akteur_id FROM admin_audit WHERE aktion = 'instanz_code_eingeloest'",
    )
    .fetch_one(&hub.pool)
    .await
    .unwrap();
    assert_eq!(akteur, None, "vom Gegenüber ausgelöst, ohne Person");
}

#[tokio::test]
async fn code_nur_fuer_admin_mit_unterschriftsschluessel() {
    let hub = instanz().await;
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &hub.admin,
        Some(&json!({"adresse": hub.adresse})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert!(v["error"]
        .as_str()
        .unwrap()
        .contains("Unterschriftsschlüssel"));

    common::benutzer_anlegen(&hub.app, &hub.admin, "helfer", "keine").await;
    let helfer = common::login_cookie(&hub.app, "helfer", "helferpw1").await;
    let (s, _) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &helfer,
        Some(&json!({"adresse": hub.adresse})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = common::anfrage(&hub.app, "GET", "/api/admin/instance", &helfer, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

/// LLH-2233: Ein Standardcode wird an die Adresse gebunden, unter der die andere Instanz ihn
/// einlöst; ohne sie gibt es keinen.
#[tokio::test]
async fn standardcode_ohne_adresse_ist_400() {
    let hub = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick").await;
    let (s, v) = common::anfrage(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    assert!(v["error"].as_str().unwrap().contains("Adresse"), "{v}");
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &hub.admin,
        Some(&json!({"adresse": "  "})),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM instanz_kopplungscode")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn standardcode_mit_ungueltiger_adresse_ist_400() {
    let hub = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick").await;
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &hub.admin,
        Some(&json!({"adresse": "ftp://hub.example.org"})),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
}

#[tokio::test]
async fn standardcode_bindet_die_normalisierte_adresse() {
    let hub = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick").await;
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &hub.admin,
        Some(&json!({"adresse": "https://Hub.Example.org:443/"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["adresse"], "https://hub.example.org");
    let gespeichert: Option<String> =
        sqlx::query_scalar("SELECT adresse FROM instanz_kopplungscode")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert_eq!(gespeichert.as_deref(), Some("https://hub.example.org"));
}

/// Die Nachlieferung teilt sich eine Grenze über alle Orgs der Antwort; was nicht passt, folgt
/// mit der nächsten Meldung. Ohne gemeinsame Grenze lehnte der ELW die Antwort ab.
#[tokio::test]
async fn nachlieferung_ueber_mehrere_orgs_bleibt_in_der_grenze() {
    let max = lifeline_hub::auth::unterschrift::repo::LIEFERUNGEN_MAX as i64;
    let (hub, elw) = gekoppelt().await;
    let c = code_org_y(&hub).await;
    org_admin(&elw.pool, "Y am ELW", "elwy").await;
    let elw_y = common::login_cookie(&elw.app, "elwy", "elwypw1").await;
    let (s, v) = common::anfrage_json(
        &elw.app,
        "POST",
        "/api/admin/instance/redeem",
        &elw_y,
        Some(&json!({"adresse": hub.adresse, "code": c})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    // Je Org mehr als die halbe Grenze an Widerrufen, die nachzuliefern sind.
    let orgs: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT o.org_id, b.id FROM instanz_kopplung_org o \
         JOIN benutzer b ON b.org_id = o.org_id AND b.system_rolle = 'admin'",
    )
    .fetch_all(&hub.pool)
    .await
    .unwrap();
    assert_eq!(orgs.len(), 2);
    let je_org = max / 2 + 5;
    // Über dem höchsten Stand des Hubs: der folgt der Uhr (LLH-1853).
    let basis: i64 = sqlx::query_scalar("SELECT MAX(stand) FROM unterschrift_schluessel")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    for (org_id, benutzer_id) in &orgs {
        for n in 0..je_org {
            sqlx::query(
                "INSERT INTO unterschrift_schluessel (org_id, herkunft, benutzer_id, \
                 benutzer_name, credential_id, alg, schluessel, rp_id, origin, bezeichnung, \
                 fingerabdruck, zustand, stand) VALUES (?, 'lokal', ?, 'x', ?, 'es256', 'AAAA', \
                 'r', 'o', 'Stick', 'fp', 'widerrufen', ?)",
            )
            .bind(org_id)
            .bind(benutzer_id)
            .bind(format!("w{org_id}-{n}"))
            .bind(basis + 1 + n)
            .execute(&hub.pool)
            .await
            .unwrap();
        }
    }
    let fehler = || async {
        sqlx::query_scalar::<_, Option<String>>("SELECT letzter_fehler FROM instanz_kopplung")
            .fetch_one(&elw.pool)
            .await
            .unwrap()
    };
    elw_meldet(&elw).await;
    assert_eq!(fehler().await, None);
    elw_meldet(&elw).await;
    assert_eq!(fehler().await, None);
    let staende: Vec<i64> =
        sqlx::query_scalar("SELECT unterschrift_stand FROM instanz_kopplung_org ORDER BY id")
            .fetch_all(&elw.pool)
            .await
            .unwrap();
    assert_eq!(
        staende,
        vec![basis + je_org; 2],
        "nach zwei Meldungen ist alles nachgeliefert"
    );
}

#[tokio::test]
async fn code_nur_bis_zur_grenze_gueltiger_schluessel() {
    let hub = instanz().await;
    let (admin_id, org_id): (i64, i64) =
        sqlx::query_as("SELECT id, org_id FROM benutzer WHERE system_rolle = 'admin' LIMIT 1")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    for n in 0..=lifeline_hub::auth::unterschrift::repo::LIEFERUNGEN_MAX as i64 {
        sqlx::query(
            "INSERT INTO unterschrift_schluessel (org_id, herkunft, benutzer_id, benutzer_name, \
             credential_id, alg, schluessel, rp_id, origin, bezeichnung, fingerabdruck, \
             zustand, stand) VALUES (?, 'lokal', ?, 'admin', ?, 'es256', 'AAAA', 'r', 'o', \
             'Stick', 'fp', 'gueltig', ?)",
        )
        .bind(org_id)
        .bind(admin_id)
        .bind(format!("c{n}"))
        .bind(n + 1)
        .execute(&hub.pool)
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
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert!(
        v["error"]
            .as_str()
            .unwrap()
            .contains(&lifeline_hub::auth::unterschrift::repo::LIEFERUNGEN_MAX.to_string()),
        "{v}"
    );
}

/// Der Grundstock geht bis zur Grenze vollständig über, auch nach der ersten Meldung. Wird die
/// Grenze zwischen Ausstellen und Einlösen überschritten, scheitert das Koppeln ganz, statt einen
/// Teil zu übernehmen.
#[tokio::test]
async fn grundstock_bis_zur_grenze_geht_ganz_durch_und_darueber_scheitert_das_koppeln() {
    let max = lifeline_hub::auth::unterschrift::repo::LIEFERUNGEN_MAX;
    let gueltige_fremde = |pool: sqlx::SqlitePool| async move {
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM unterschrift_schluessel WHERE herkunft = 'gegenueber' \
             AND zustand = 'gueltig'",
        )
        .fetch_one(&pool)
        .await
        .unwrap()
    };
    let hub = instanz().await;
    let elw = instanz().await;
    for n in 0..max {
        let p = SoftwarePasskey::new(&format!("k{n}"), [n as u8 + 1; 32]);
        schluessel(&hub, &p, "Stick").await;
    }
    let c = code(&hub, &hub.adresse).await;
    let (s, v) = einloesen(&elw, &hub.adresse, &c).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(gueltige_fremde(elw.pool.clone()).await, max as i64);
    elw_meldet(&elw).await;
    assert_eq!(gueltige_fremde(elw.pool.clone()).await, max as i64);

    let hub = instanz().await;
    let elw = instanz().await;
    for n in 0..max {
        let p = SoftwarePasskey::new(&format!("k{n}"), [n as u8 + 1; 32]);
        schluessel(&hub, &p, "Stick").await;
    }
    let c = code(&hub, &hub.adresse).await;
    schluessel(&hub, &SoftwarePasskey::new("zuviel", [250; 32]), "Stick").await;
    let (s, v) = einloesen(&elw, &hub.adresse, &c).await;
    assert_ne!(s, StatusCode::CREATED, "{v}");
    assert_eq!(gueltige_fremde(elw.pool.clone()).await, 0);
    assert!(uebersicht(&elw).await["kopplungen"]
        .as_array()
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn code_gilt_einmal_und_nicht_abgelaufen() {
    let hub = instanz().await;
    let elw = instanz().await;
    let elw2 = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick").await;
    let c = code(&hub, &hub.adresse).await;
    assert_eq!(
        einloesen(&elw, &hub.adresse, &c).await.0,
        StatusCode::CREATED
    );
    let (s, v) = einloesen(&elw2, &hub.adresse, &c).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");

    let c = code(&hub, &hub.adresse).await;
    sqlx::query("UPDATE instanz_kopplungscode SET laeuft_ab_at = '2000-01-01 00:00:00' WHERE eingeloest_at IS NULL")
        .execute(&hub.pool)
        .await
        .unwrap();
    let (s, _) = einloesen(&elw2, &hub.adresse, &c).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        uebersicht(&elw2).await["kopplungen"]
            .as_array()
            .unwrap()
            .len(),
        0
    );

    // Falsche Form
    let (s, _) = einloesen(&elw2, &hub.adresse, "ABCD").await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = einloesen(&elw2, "http://hub.example.org", &c).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "http nur für Loopback");
}

#[tokio::test]
async fn zweite_org_erweitert_die_kopplung() {
    let (hub, elw) = gekoppelt().await;
    // Zweite Org am Hub mit eigenem Admin und Schlüssel
    let (org_hub2, _) = org_admin(&hub.pool, "DRK KV Süd", "hubsued").await;
    let hub_sued = common::login_cookie(&hub.app, "hubsued", "hubsuedpw1").await;
    let id_sued: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'hubsued'")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    {
        let p = SoftwarePasskey::new("sued", [3u8; 32]);
        let oeff = p.oeffentlich();
        let mut conn = hub.pool.acquire().await.unwrap();
        unterschrift::create_lokal(
            &mut conn,
            &unterschrift::NeuerSchluessel {
                org_id: org_hub2,
                benutzer_id: id_sued,
                benutzer_name: "Süd",
                credential_id: "sued",
                schluessel: &oeff,
                rp_id: RP,
                origin: ORIGIN,
                bezeichnung: "Stick",
            },
        )
        .await
        .unwrap();
    }
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &hub_sued,
        Some(&json!({"adresse": hub.adresse})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let c = v["code"].as_str().unwrap().to_string();
    // Zweite Org am ELW
    org_admin(&elw.pool, "DRK Süd", "elwsued").await;
    let elw_sued = common::login_cookie(&elw.app, "elwsued", "elwsuedpw1").await;
    let (s, v) = common::anfrage_json(
        &elw.app,
        "POST",
        "/api/admin/instance/redeem",
        &elw_sued,
        Some(&json!({"adresse": hub.adresse, "code": c})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["org"]["fremde_org_name"], "DRK KV Süd");

    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM instanz_kopplung")
        .fetch_one(&elw.pool)
        .await
        .unwrap();
    assert_eq!(n, 1, "eine Kopplung je Instanzpaar");
    let n: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM instanz_kopplung_org WHERE widerrufen_at IS NULL")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert_eq!(n, 2);
    // Jede Org sieht nur ihre Zuordnung.
    assert_eq!(
        uebersicht(&elw).await["kopplungen"][0]["org"]["fremde_org_name"],
        "Test-Orga"
    );
}

/// Code einer zweiten Org am Hub (mit eigenem Admin und Schlüssel).
async fn code_zweite_org(hub: &Instanz, adresse: &str) -> String {
    let (org_hub2, id_sued) = org_admin(&hub.pool, "DRK KV Süd", "hubsued").await;
    let hub_sued = common::login_cookie(&hub.app, "hubsued", "hubsuedpw1").await;
    {
        let p = SoftwarePasskey::new("sued", [3u8; 32]);
        let oeff = p.oeffentlich();
        let mut conn = hub.pool.acquire().await.unwrap();
        unterschrift::create_lokal(
            &mut conn,
            &unterschrift::NeuerSchluessel {
                org_id: org_hub2,
                benutzer_id: id_sued,
                benutzer_name: "Süd",
                credential_id: "sued",
                schluessel: &oeff,
                rp_id: RP,
                origin: ORIGIN,
                bezeichnung: "Stick",
            },
        )
        .await
        .unwrap();
    }
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &hub_sued,
        Some(&json!({"adresse": adresse})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["code"].as_str().unwrap().to_string()
}

/// Löst als Admin einer zweiten Org am ELW ein.
async fn einloesen_zweite_org(elw: &Instanz, adresse: &str, code: &str) -> (StatusCode, Value) {
    org_admin(&elw.pool, "DRK Süd", "elwsued").await;
    let elw_sued = common::login_cookie(&elw.app, "elwsued", "elwsuedpw1").await;
    common::anfrage_json(
        &elw.app,
        "POST",
        "/api/admin/instance/redeem",
        &elw_sued,
        Some(&json!({"adresse": adresse, "code": code})),
    )
    .await
}

async fn adresse_am_elw(elw: &Instanz) -> String {
    sqlx::query_scalar("SELECT gegenueber_adresse FROM instanz_kopplung")
        .fetch_one(&elw.pool)
        .await
        .unwrap()
}

/// Dieselbe Hub-Instanz, aber unter anderem Namen erreichbar (LLH-2181).
fn umgelenkt(adresse: &str) -> String {
    adresse.replace("127.0.0.1", "localhost")
}

#[tokio::test]
async fn eine_zweite_org_lenkt_die_kopplung_nicht_um() {
    let (hub, elw) = gekoppelt().await;
    let c = code_zweite_org(&hub, &umgelenkt(&hub.adresse)).await;
    let (s, v) = einloesen_zweite_org(&elw, &umgelenkt(&hub.adresse), &c).await;
    // Ein Zustand, kein Wettlauf: 422 (`src/AGENTS.md`, Statuscode-Konvention).
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert!(v["error"].as_str().unwrap().contains("schon unter"), "{v}");
    assert_eq!(adresse_am_elw(&elw).await, hub.adresse);
    assert!(!aktionen(&elw.pool)
        .await
        .contains(&"instanz_adresse_geaendert".to_string()));
}

#[tokio::test]
async fn allein_aendert_ein_neuer_code_die_adresse_mit_spur() {
    let (hub, elw) = gekoppelt().await;
    widerrufen(&elw).await;
    let neu = umgelenkt(&hub.adresse);
    let c = code(&hub, &neu).await;
    let (s, v) = einloesen(&elw, &neu, &c).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(adresse_am_elw(&elw).await, neu);
    assert!(aktionen(&elw.pool)
        .await
        .contains(&"instanz_adresse_geaendert".to_string()));
}

#[tokio::test]
async fn eine_widerrufene_fremde_org_haelt_die_adresse_nicht() {
    let (hub, elw) = gekoppelt().await;
    let c = code_zweite_org(&hub, &hub.adresse).await;
    let (s, v) = einloesen_zweite_org(&elw, &hub.adresse, &c).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    sqlx::query(
        "UPDATE instanz_kopplung_org SET widerrufen_at = '2026-11-30 10:00:00' \
         WHERE org_id <> 1",
    )
    .execute(&elw.pool)
    .await
    .unwrap();
    widerrufen(&elw).await;
    let neu = umgelenkt(&hub.adresse);
    let c = code(&hub, &neu).await;
    let (s, v) = einloesen(&elw, &neu, &c).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(adresse_am_elw(&elw).await, neu);
}

/// Was der Proxy [`mitte`] an der Einlöse-Anfrage oder ihrer Antwort verändert.
#[derive(Clone)]
enum Eingriff {
    /// Schlüssel des ELW in der Anfrage tauschen.
    AnfrageSchluessel,
    /// Schlüssel des Hubs in der Antwort tauschen.
    AntwortSchluessel,
    /// Nichts verändern: ein TLS-terminierender Proxy, der nur mitliest (LLH-2233).
    Durchreichen,
    /// Die Adresse in der Anfrage auf die gegebene umschreiben, damit der Hub nichts merkt
    /// (LLH-2233).
    AnfrageAdresse(String),
}

/// Ein Proxy zwischen ELW und Hub, der Anfrage oder Antwort nach `eingriff` verändert.
async fn mitte(ziel: String, eingriff: Eingriff) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let adresse = format!("http://{}", listener.local_addr().unwrap());
    let fremd = Identitaet::from_parts("mitte", [42u8; 32]).oeffentlich_b64();
    let app = axum::Router::new().route(
        "/api/instance/pair",
        axum::routing::post(move |body: axum::body::Bytes| {
            let ziel = ziel.clone();
            let fremd = fremd.clone();
            let eingriff = eingriff.clone();
            async move {
                let mut v: Value = serde_json::from_slice(&body).unwrap();
                match &eingriff {
                    Eingriff::AnfrageSchluessel => v["schluessel"] = json!(fremd),
                    Eingriff::AnfrageAdresse(a) => v["adresse"] = json!(a),
                    Eingriff::AntwortSchluessel | Eingriff::Durchreichen => {}
                }
                let resp = reqwest::Client::new()
                    .post(format!("{ziel}/api/instance/pair"))
                    .json(&v)
                    .send()
                    .await
                    .unwrap();
                let status = resp.status().as_u16();
                let kopf = resp
                    .headers()
                    .get("lifeline-instanz-antwort")
                    .map(|h| h.to_str().unwrap().to_string());
                // Die Bytes der Antwort unverändert, außer beim Tausch: ihre Signatur deckt sie.
                let mut rumpf = resp.bytes().await.unwrap().to_vec();
                if matches!(eingriff, Eingriff::AntwortSchluessel) && status == 200 {
                    let mut antwort: Value = serde_json::from_slice(&rumpf).unwrap();
                    antwort["schluessel"] = json!(fremd);
                    rumpf = antwort.to_string().into_bytes();
                }
                let mut r = axum::response::Response::builder().status(status);
                if let Some(k) = kopf {
                    r = r.header("lifeline-instanz-antwort", k);
                }
                r.body(Body::from(rumpf)).unwrap()
            }
        }),
    );
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    adresse
}

#[tokio::test]
async fn angreifer_in_der_mitte_faellt_auf() {
    let hub = instanz().await;
    let elw = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick").await;

    // Schlüssel des ELW in der Anfrage getauscht: der Hub lehnt ab.
    let proxy = mitte(hub.adresse.clone(), Eingriff::AnfrageSchluessel).await;
    let c = code(&hub, &proxy).await;
    let (s, v) = einloesen(&elw, &proxy, &c).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM instanz_kopplung")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    assert_eq!(n, 0);

    // Schlüssel des Hubs in der Antwort getauscht: der ELW lehnt ab.
    let proxy = mitte(hub.adresse.clone(), Eingriff::AntwortSchluessel).await;
    let c = code(&hub, &proxy).await;
    let (s, v) = einloesen(&elw, &proxy, &c).await;
    assert_eq!(s, StatusCode::BAD_GATEWAY, "{v}");
    assert!(v["error"].as_str().unwrap().contains("Prüfwert"), "{v}");
    assert_eq!(
        uebersicht(&elw).await["kopplungen"]
            .as_array()
            .unwrap()
            .len(),
        0
    );
    // Am Hub bleibt nur eine angebahnte Kopplung, die ohne erste Meldung verfällt.
    let zustand: String = sqlx::query_scalar("SELECT zustand FROM instanz_kopplung")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    assert_eq!(zustand, "angebahnt");
    lifeline_hub::instanz::repo::discard_angebahnte(&hub.pool, "2999-01-01 00:00:00")
        .await
        .unwrap();
    let zustand: String = sqlx::query_scalar("SELECT zustand FROM instanz_kopplung")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    assert_eq!(zustand, "widerrufen");
}

/// LLH-2233: Ein Proxy, der nur mitliest, fällt beim Hub auf, weil die Anfrage die benutzte
/// Adresse nennt; der Code bleibt offen und ist über die richtige Adresse einlösbar.
#[tokio::test]
async fn einloesen_ueber_fremde_adresse_ist_422_und_verbraucht_den_code_nicht() {
    let hub = instanz().await;
    let elw = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick").await;
    let c = code(&hub, &hub.adresse).await;
    let proxy = mitte(hub.adresse.clone(), Eingriff::Durchreichen).await;
    let (s, v) = einloesen(&elw, &proxy, &c).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let text = v["error"].as_str().unwrap();
    assert!(text.contains(&hub.adresse), "{v}");
    assert!(text.contains("Dieser Code gilt für die Adresse"), "{v}");
    // Hat die ausstellende Seite die falsche Adresse gebunden, hilft nur ein neuer Code.
    assert!(text.contains("neuen Code"), "{v}");
    assert!(uebersicht(&elw).await["kopplungen"]
        .as_array()
        .unwrap()
        .is_empty());
    let (s, v) = einloesen(&elw, &hub.adresse, &c).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
}

/// LLH-2233: Schreibt der Proxy die Adresse der Anfrage auf die echte um, merkt der Hub nichts;
/// die signierte Antwort nennt aber die echte Adresse, und der ELW koppelt nicht.
#[tokio::test]
async fn proxy_der_den_hinweis_umschreibt_faellt_beim_einloesenden_auf() {
    let hub = instanz().await;
    let elw = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick").await;
    let c = code(&hub, &hub.adresse).await;
    let proxy = mitte(
        hub.adresse.clone(),
        Eingriff::AnfrageAdresse(hub.adresse.clone()),
    )
    .await;
    let (s, v) = einloesen(&elw, &proxy, &c).await;
    assert_eq!(s, StatusCode::BAD_GATEWAY, "{v}");
    let text = v["error"].as_str().unwrap();
    assert!(text.contains("nennt sich erreichbar unter"), "{v}");
    assert!(text.contains(&hub.adresse), "{v}");
    assert!(uebersicht(&elw).await["kopplungen"]
        .as_array()
        .unwrap()
        .is_empty());
}

/// LLH-2233: Die Adressprüfung kommt vor der Abweisung `nur_vor_ort`, damit der zweite Versuch
/// nach einem Zertifikatsfehler die richtige Adresse nennt; eine unlesbare Adresse ist ebenso 422.
/// Beides verbraucht den Code nicht.
#[tokio::test]
async fn zweiter_versuch_nur_vor_ort_nennt_die_adresse() {
    let hub = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick").await;
    let c = code(&hub, &hub.adresse).await;
    let (s, v) = koppeln_roh_mit(
        &hub,
        &c,
        json!({"adresse": "https://andere.example", "nur_vor_ort": true}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert!(v["error"].as_str().unwrap().contains(&hub.adresse), "{v}");
    let (s, v) = koppeln_roh_mit(&hub, &c, json!({"adresse": "kein url"})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let offen: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM instanz_kopplungscode WHERE eingeloest_at IS NULL",
    )
    .fetch_one(&hub.pool)
    .await
    .unwrap();
    assert_eq!(offen, 1);
}

/// LLH-2233: Eine andere Schreibweise derselben Adresse im Hinweis trifft; der Hub normalisiert
/// ihn, bevor er vergleicht.
#[tokio::test]
async fn hinweis_in_anderer_schreibweise_trifft() {
    let hub = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick").await;
    let c = code(&hub, &hub.adresse).await;
    let laut = hub.adresse.replace("http://", "HTTP://") + "/";
    let (s, v) = koppeln_roh_mit(&hub, &c, json!({ "adresse": laut })).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["adresse"], hub.adresse.as_str());
}

#[tokio::test]
async fn durchprobieren_sperrt_die_quelle() {
    let hub = instanz_mit(true).await;
    let elw = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick").await;
    for _ in 0..10 {
        let (s, _) = einloesen(&elw, &hub.adresse, "AAAA-AAAA-AAAA-AAAA").await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    }
    let c = code(&hub, &hub.adresse).await;
    let (s, v) = einloesen(&elw, &hub.adresse, &c).await;
    assert_eq!(s, StatusCode::TOO_MANY_REQUESTS, "{v}");
}

// ── Signierte Anfragen ───────────────────────────────────────────────────────────────────────

/// Die Identität des ELW, wie sie in seiner DB steht.
async fn identitaet_von(i: &Instanz) -> Identitaet {
    identitaet::load_or_create(&i.pool).await.unwrap()
}

async fn melden_roh(
    hub: &Instanz,
    absender: &Identitaet,
    ziel: &str,
    body: &[u8],
    gesendet: &[u8],
    pfad: &str,
) -> StatusCode {
    let (token, _) = signatur::sign_anfrage(
        absender,
        &AnfrageDraft {
            ziel_kennung: ziel,
            methode: "POST",
            pfad,
            body,
        },
        chrono::Utc::now().timestamp(),
        true,
    );
    hub.app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/instance/check-in")
                .header(header::AUTHORIZATION, format!("Instanz {token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(gesendet.to_vec()))
                .unwrap(),
        )
        .await
        .unwrap()
        .status()
}

fn meldung(protokoll: u32) -> Vec<u8> {
    json!({"name": "ELW", "softwarestand": "9.9.9", "protokoll": protokoll, "orgs": []})
        .to_string()
        .into_bytes()
}

#[tokio::test]
async fn melden_nur_signiert_einmalig_und_unveraendert() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let hub_k = identitaet_von(&hub).await.kennung;
    let body = meldung(1);

    // Ohne Token
    let resp = hub
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/instance/check-in")
                .body(Body::from(body.clone()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);

    assert_eq!(
        melden_roh(&hub, &elw_i, &hub_k, &body, &body, "/api/instance/check-in").await,
        StatusCode::OK
    );
    // Veränderter Body
    let mut anders = body.clone();
    anders.push(b' ');
    assert_eq!(
        melden_roh(
            &hub,
            &elw_i,
            &hub_k,
            &body,
            &anders,
            "/api/instance/check-in"
        )
        .await,
        StatusCode::UNAUTHORIZED
    );
    // Anderer Pfad im Token
    assert_eq!(
        melden_roh(&hub, &elw_i, &hub_k, &body, &body, "/api/instance/other").await,
        StatusCode::UNAUTHORIZED
    );
    // Anderes Ziel
    assert_eq!(
        melden_roh(
            &hub,
            &elw_i,
            "andere-instanz",
            &body,
            &body,
            "/api/instance/check-in"
        )
        .await,
        StatusCode::UNAUTHORIZED
    );
    // Unbekannte Instanz
    let fremd = Identitaet::from_parts("unbekannt", [77u8; 32]);
    assert_eq!(
        melden_roh(&hub, &fremd, &hub_k, &body, &body, "/api/instance/check-in").await,
        StatusCode::UNAUTHORIZED
    );

    // Wiederholung derselben Anfrage
    let (token, _) = signatur::sign_anfrage(
        &elw_i,
        &AnfrageDraft {
            ziel_kennung: &hub_k,
            methode: "POST",
            pfad: "/api/instance/check-in",
            body: &body,
        },
        chrono::Utc::now().timestamp(),
        true,
    );
    let senden = || {
        hub.app.clone().oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/instance/check-in")
                .header(header::AUTHORIZATION, format!("Instanz {token}"))
                .body(Body::from(body.clone()))
                .unwrap(),
        )
    };
    assert_eq!(senden().await.unwrap().status(), StatusCode::OK);
    assert_eq!(senden().await.unwrap().status(), StatusCode::UNAUTHORIZED);
}

/// Ein Body, der sich merkt, ob ihn jemand gelesen hat (LLH-2182, INST-05).
fn beobachteter_body(inhalt: Vec<u8>) -> (Body, std::sync::Arc<std::sync::atomic::AtomicBool>) {
    let gelesen = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let merker = gelesen.clone();
    let strom = futures::stream::once(async move {
        merker.store(true, std::sync::atomic::Ordering::SeqCst);
        Ok::<_, std::io::Error>(axum::body::Bytes::from(inhalt))
    });
    (Body::from_stream(strom), gelesen)
}

/// Eine signierte Meldung an den Hub mit beobachtetem Body und gesetzter Gegenstelle.
async fn melden_von(
    hub: &Instanz,
    absender: &Identitaet,
    ziel: &str,
    quelle: std::net::IpAddr,
) -> (StatusCode, bool) {
    let body = meldung(1);
    let (token, _) = signatur::sign_anfrage(
        absender,
        &AnfrageDraft {
            ziel_kennung: ziel,
            methode: "POST",
            pfad: "/api/instance/check-in",
            body: &body,
        },
        chrono::Utc::now().timestamp(),
        true,
    );
    let (rumpf, gelesen) = beobachteter_body(body);
    let status = hub
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/instance/check-in")
                .header(header::AUTHORIZATION, format!("Instanz {token}"))
                .extension(axum::extract::ConnectInfo(SocketAddr::new(quelle, 4711)))
                .body(rumpf)
                .unwrap(),
        )
        .await
        .unwrap()
        .status();
    (status, gelesen.load(std::sync::atomic::Ordering::SeqCst))
}

#[tokio::test]
async fn falsche_signatur_einer_bekannten_instanz_liest_keinen_body() {
    let (hub, elw) = gekoppelt().await;
    let elw_k = identitaet_von(&elw).await.kennung;
    let hub_k = identitaet_von(&hub).await.kennung;
    // Bekannte Kennung, aber nicht ihr Schlüssel.
    let faelscher = Identitaet::from_parts(&elw_k, [77u8; 32]);
    let (status, gelesen) =
        melden_von(&hub, &faelscher, &hub_k, "198.51.100.181".parse().unwrap()).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(
        !gelesen,
        "der Body darf vor der Signaturprüfung nicht gelesen werden"
    );
    // Falsches Ziel bei gültiger Signatur: ebenso ohne Body.
    let echt = identitaet_von(&elw).await;
    let (status, gelesen) = melden_von(
        &hub,
        &echt,
        "andere-instanz",
        "198.51.100.181".parse().unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(!gelesen, "Ziel und Zeit stehen vor dem Body fest");
}

#[tokio::test]
async fn gefaelschte_anfragen_sperren_die_quelle_nicht_die_echte_instanz() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let hub_k = identitaet_von(&hub).await.kennung;
    let faelscher = Identitaet::from_parts(&elw_i.kennung, [78u8; 32]);
    let fremd: std::net::IpAddr = "198.51.100.182".parse().unwrap();
    for _ in 0..lifeline_hub::auth::rate_limit::MAX_FEHLVERSUCHE {
        let (status, _) = melden_von(&hub, &faelscher, &hub_k, fremd).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
    let (status, gelesen) = melden_von(&hub, &elw_i, &hub_k, fremd).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
    assert!(!gelesen, "eine gesperrte Quelle liest keinen Body");
    // Die echte Instanz von ihrer eigenen Adresse kommt weiter durch, ebenso die Anmeldung von
    // Menschen an der gesperrten Quelle.
    let (status, _) = melden_von(&hub, &elw_i, &hub_k, "198.51.100.183".parse().unwrap()).await;
    assert_eq!(status, StatusCode::OK);
    assert!(!lifeline_hub::auth::rate_limit::ist_gesperrt(fremd));
}

#[tokio::test]
async fn falsche_uhr_der_echten_instanz_sperrt_ihre_quelle_nicht() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let hub_k = identitaet_von(&hub).await.kennung;
    let quelle: std::net::IpAddr = "198.51.100.184".parse().unwrap();
    let body = meldung(1);
    for _ in 0..=lifeline_hub::auth::rate_limit::MAX_FEHLVERSUCHE {
        let (token, _) = signatur::sign_anfrage(
            &elw_i,
            &AnfrageDraft {
                ziel_kennung: &hub_k,
                methode: "POST",
                pfad: "/api/instance/check-in",
                body: &body,
            },
            chrono::Utc::now().timestamp() - 3_600,
            true,
        );
        let status = hub
            .app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/instance/check-in")
                    .header(header::AUTHORIZATION, format!("Instanz {token}"))
                    .extension(axum::extract::ConnectInfo(SocketAddr::new(quelle, 4711)))
                    .body(Body::from(body.clone()))
                    .unwrap(),
            )
            .await
            .unwrap()
            .status();
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
    let (status, _) = melden_von(&hub, &elw_i, &hub_k, quelle).await;
    assert_eq!(status, StatusCode::OK, "eine falsche Uhr ist kein Angriff");
}

/// Schickt eine Meldung mit fertigem Token und beobachtetem Body von `quelle`.
async fn melden_mit_token_von(
    hub: &Instanz,
    token: Option<&str>,
    body: Vec<u8>,
    quelle: std::net::IpAddr,
) -> (StatusCode, bool) {
    let (rumpf, gelesen) = beobachteter_body(body);
    let mut anfrage = Request::builder()
        .method("POST")
        .uri("/api/instance/check-in")
        .extension(axum::extract::ConnectInfo(SocketAddr::new(quelle, 4711)));
    if let Some(t) = token {
        anfrage = anfrage.header(header::AUTHORIZATION, format!("Instanz {t}"));
    }
    let status = hub
        .app
        .clone()
        .oneshot(anfrage.body(rumpf).unwrap())
        .await
        .unwrap()
        .status();
    (status, gelesen.load(std::sync::atomic::Ordering::SeqCst))
}

/// Jede Art Ablehnung vor einer gültigen Signatur zählt (LLH-2182): ohne Token, unbekannte
/// Kennung, fremdes Ziel. Je ein Drittel; fiele eine Art aus der Zählung, käme die Quelle nicht
/// auf die Grenze.
#[tokio::test]
async fn ohne_token_unbekannte_kennung_und_fremdes_ziel_zaehlen() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let hub_k = identitaet_von(&hub).await.kennung;
    let fremd = Identitaet::from_parts("unbekannt", [79u8; 32]);
    let quelle: std::net::IpAddr = "198.51.100.185".parse().unwrap();
    let max = lifeline_hub::auth::rate_limit::MAX_FEHLVERSUCHE;
    for i in 0..max {
        let body = meldung(1);
        let status = match i % 3 {
            0 => melden_mit_token_von(&hub, None, body, quelle).await.0,
            1 => melden_von(&hub, &fremd, &hub_k, quelle).await.0,
            _ => melden_von(&hub, &elw_i, "andere-instanz", quelle).await.0,
        };
        assert_eq!(status, StatusCode::UNAUTHORIZED, "Versuch {i}");
    }
    let (status, _) = melden_von(&hub, &elw_i, &hub_k, quelle).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
}

/// Was nur die echte Gegenstelle mit gültiger Signatur auslösen kann, zählt nicht: falscher Pfad
/// und Wiederholung. Eine Wiederholung liest den Body nicht mehr (LLH-2182): Ein mitgeschnittenes
/// Token belegt so keinen Speicher.
#[tokio::test]
async fn pfad_und_wiederholung_zaehlen_nicht_und_eine_wiederholung_liest_keinen_body() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let hub_k = identitaet_von(&hub).await.kennung;
    let quelle: std::net::IpAddr = "198.51.100.186".parse().unwrap();
    let max = lifeline_hub::auth::rate_limit::MAX_FEHLVERSUCHE;
    let body = meldung(1);
    let (falscher_pfad, _) = token_fuer(&elw_i, &hub_k, "/api/instance/other", &body);
    for _ in 0..=max {
        let (status, _) =
            melden_mit_token_von(&hub, Some(&falscher_pfad), body.clone(), quelle).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
    let (token, _) = token_fuer(&elw_i, &hub_k, "/api/instance/check-in", &body);
    let (status, _) = melden_mit_token_von(&hub, Some(&token), body.clone(), quelle).await;
    assert_eq!(status, StatusCode::OK);
    for _ in 0..=max {
        let (status, gelesen) =
            melden_mit_token_von(&hub, Some(&token), body.clone(), quelle).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        assert!(!gelesen, "eine Wiederholung liest keinen Body");
    }
    let (status, _) = melden_von(&hub, &elw_i, &hub_k, quelle).await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn zu_alter_stand_zeigt_update_noetig() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let hub_k = identitaet_von(&hub).await.kennung;
    let body = meldung(lifeline_hub::instanz::PROTOKOLL + 2);
    assert_eq!(
        melden_roh(&hub, &elw_i, &hub_k, &body, &body, "/api/instance/check-in").await,
        StatusCode::OK
    );
    assert_eq!(
        uebersicht(&hub).await["kopplungen"][0]["protokoll"],
        "update_hier"
    );
}

/// Schickt eine signierte Anfrage mit fertigem Token an den Hub; liefert Status, Kopf der
/// Antwortsignatur und Body.
async fn senden_mit_token(
    hub: &Instanz,
    pfad: &str,
    token: &str,
    body: Vec<u8>,
) -> (StatusCode, Option<String>, Vec<u8>) {
    let resp = hub
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(pfad)
                .header(header::AUTHORIZATION, format!("Instanz {token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let kopf = resp
        .headers()
        .get(signatur::ANTWORT_KOPF)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let rumpf = axum::body::to_bytes(resp.into_body(), 1 << 20)
        .await
        .unwrap()
        .to_vec();
    (status, kopf, rumpf)
}

/// Prüft, dass die Fehlerantwort des Hubs signiert und an die Anfrage `jti` gebunden ist, und
/// liefert ihren Text.
async fn signierter_fehler(
    hub: &Instanz,
    elw: &Instanz,
    jti: &str,
    (status, kopf, rumpf): (StatusCode, Option<String>, Vec<u8>),
    erwartet: StatusCode,
) -> String {
    assert_eq!(status, erwartet);
    let kopf = kopf.unwrap_or_else(|| panic!("{erwartet} ohne Signatur"));
    let hub_i = identitaet_von(hub).await;
    let elw_i = identitaet_von(elw).await;
    // Die Antwort ist hybrid signiert (LLH-2653): die Anfrage trug `pv` 7.
    let schluessel = signatur::Pruefschluessel::gegenueber(
        &hub_i.oeffentlich_b64(),
        Some(&hub_i.oeffentlich_pq_b64()),
    )
    .unwrap();
    signatur::verify_antwort(
        &kopf,
        &schluessel,
        &hub_i.kennung,
        &elw_i.kennung,
        jti,
        status.as_u16(),
        &rumpf,
        chrono::Utc::now().timestamp(),
    )
    .unwrap();
    let v: Value = serde_json::from_slice(&rumpf).unwrap();
    v["error"].as_str().unwrap().to_string()
}

fn token_fuer(elw: &Identitaet, ziel: &str, pfad: &str, body: &[u8]) -> (String, String) {
    signatur::sign_anfrage(
        elw,
        &AnfrageDraft {
            ziel_kennung: ziel,
            methode: "POST",
            pfad,
            body,
        },
        chrono::Utc::now().timestamp(),
        true,
    )
}

/// LLH-2182, INST-08: Scheitert der Instanz-Eingang nach geprüfter Anfrage, geht die
/// Fehlerantwort signiert hinaus (ADR-0034), im bekannten `{error}`-Format.
#[tokio::test]
async fn fehlerantworten_nach_gepruefter_anfrage_sind_signiert() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let hub_k = identitaet_von(&hub).await.kennung;

    // 400: Body unlesbar.
    let body = b"{".to_vec();
    let (token, jti) = token_fuer(&elw_i, &hub_k, "/api/instance/check-in", &body);
    let antwort = senden_mit_token(&hub, "/api/instance/check-in", &token, body).await;
    let text = signierter_fehler(&hub, &elw, &jti, antwort, StatusCode::BAD_REQUEST).await;
    assert!(text.starts_with("Body unlesbar"), "{text}");

    // 403: Aussage über das Zertifikat gibt es nur über eine Direktkopplung.
    let body = b"{}".to_vec();
    let (token, jti) = token_fuer(&elw_i, &hub_k, "/api/instance/certificate", &body);
    let antwort = senden_mit_token(&hub, "/api/instance/certificate", &token, body).await;
    signierter_fehler(&hub, &elw, &jti, antwort, StatusCode::FORBIDDEN).await;

    // 426: Protokoll außerhalb des Fensters, auf einem anderen Weg als Melden.
    let body = b"{}".to_vec();
    let jetzt = chrono::Utc::now().timestamp();
    let claims = signatur::Anfrage {
        iss: elw_i.kennung.clone(),
        aud: hub_k.clone(),
        iat: jetzt,
        exp: jetzt + 30,
        jti: signatur::new_jti(),
        htm: "POST".into(),
        htu: "/api/instance/mirror".into(),
        bh: lifeline_hub::instanz::basis32::sha256_b64(&body),
        pv: lifeline_hub::instanz::PROTOKOLL + 2,
    };
    let b64 = lifeline_hub::instanz::basis32::b64;
    let eingabe = format!(
        "{}.{}",
        b64(&serde_json::to_vec(&json!({
            "alg": lifeline_hub::instanz::hybrid::ALG_HYBRID,
            "typ": signatur::TYP_ANFRAGE,
            "kid": elw_i.kennung
        }))
        .unwrap()),
        b64(&serde_json::to_vec(&claims).unwrap())
    );
    let token = format!(
        "{eingabe}.{}",
        b64(&elw_i.sign_hybrid(signatur::TYP_ANFRAGE, eingabe.as_bytes()))
    );
    let antwort = senden_mit_token(&hub, "/api/instance/mirror", &token, body).await;
    signierter_fehler(
        &hub,
        &elw,
        &claims.jti,
        antwort,
        StatusCode::UPGRADE_REQUIRED,
    )
    .await;

    // 413: gültig signiert, aber über der Grenze des Wegs.
    let body = vec![b' '; lifeline_hub::instanz::extractor::BODY_MAX + 1];
    let (token, jti) = token_fuer(&elw_i, &hub_k, "/api/instance/certificate", &body);
    let antwort = senden_mit_token(&hub, "/api/instance/certificate", &token, body).await;
    signierter_fehler(&hub, &elw, &jti, antwort, StatusCode::PAYLOAD_TOO_LARGE).await;
}

#[tokio::test]
async fn meldung_ueber_der_listengrenze_ist_400() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let hub_k = identitaet_von(&hub).await.kennung;
    let orgs: Vec<Value> = (0..=lifeline_hub::instanz::melden::ORGS_MAX)
        .map(|i| json!({"org": format!("x/{i}"), "unterschrift_stand": 0}))
        .collect();
    let body = json!({"name": "ELW", "softwarestand": "9.9.9", "protokoll": 1, "orgs": orgs})
        .to_string()
        .into_bytes();
    assert_eq!(
        melden_roh(&hub, &elw_i, &hub_k, &body, &body, "/api/instance/check-in").await,
        StatusCode::BAD_REQUEST
    );
}

// ── Widerruf ─────────────────────────────────────────────────────────────────────────────────

async fn widerrufen(i: &Instanz) -> Value {
    let id = uebersicht(i).await["kopplungen"][0]["id"].as_i64().unwrap();
    let (s, v) = common::anfrage(
        &i.app,
        "POST",
        &format!("/api/admin/instance/pairings/{id}/revoke"),
        &i.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

async fn elw_meldet(elw: &Instanz) {
    sqlx::query("UPDATE instanz_kopplung SET naechste_meldung_at = NULL")
        .execute(&elw.pool)
        .await
        .unwrap();
    lifeline_hub::instanz::melden::run_durchlauf(&elw.pool)
        .await
        .unwrap();
}

#[tokio::test]
async fn hub_widerruft_und_elw_erfaehrt_es_beim_melden() {
    let (hub, elw) = gekoppelt().await;
    assert_eq!(widerrufen(&hub).await["zustand"], "widerrufen");
    elw_meldet(&elw).await;
    let k = &uebersicht(&elw).await["kopplungen"][0];
    assert_eq!(k["zustand"], "vom_gegenueber_widerrufen");
    assert!(aktionen(&elw.pool)
        .await
        .contains(&"instanz_kopplung_vom_gegenueber_widerrufen".to_string()));
    let gemeldet: Option<String> =
        sqlx::query_scalar("SELECT widerruf_gemeldet_at FROM instanz_kopplung_org")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert!(gemeldet.is_some());
    // Danach meldet sich der ELW nicht mehr.
    let faellig =
        lifeline_hub::instanz::repo::list_faellige_meldungen(&elw.pool, "2999-01-01 00:00:00")
            .await
            .unwrap();
    assert!(faellig.is_empty());
}

#[tokio::test]
async fn elw_widerruft_und_hub_erfaehrt_es_sofort() {
    let (hub, elw) = gekoppelt().await;
    let w = widerrufen(&elw).await;
    assert_eq!(w["zustand"], "widerrufen", "{w}");
    let u = uebersicht(&hub).await;
    assert_eq!(
        u["kopplungen"][0]["zustand"], "vom_gegenueber_widerrufen",
        "{w}\n{u}"
    );
}

#[tokio::test]
async fn elw_widerruft_ohne_netz() {
    let (mut hub, elw) = gekoppelt().await;
    hub.stoppen().await;
    assert_eq!(widerrufen(&elw).await["zustand"], "widerrufen");
    assert_eq!(uebersicht(&hub).await["kopplungen"][0]["zustand"], "aktiv");
}

/// Ohne Netz bleibt der Widerruf offen und wird nachgestellt, bis die Gegenseite ihn quittiert;
/// danach ruht die Kopplung.
#[tokio::test]
async fn widerruf_ohne_netz_wird_nachgestellt() {
    let (hub, elw) = gekoppelt().await;
    let adresse: String = sqlx::query_scalar("SELECT gegenueber_adresse FROM instanz_kopplung")
        .fetch_one(&elw.pool)
        .await
        .unwrap();
    let setze_adresse = |a: String| {
        let pool = elw.pool.clone();
        async move {
            sqlx::query("UPDATE instanz_kopplung SET gegenueber_adresse = ?")
                .bind(a)
                .execute(&pool)
                .await
                .unwrap();
        }
    };
    // Netz weg: die letzte Meldung beim Widerruf scheitert.
    setze_adresse("http://127.0.0.1:9".into()).await;
    assert_eq!(widerrufen(&elw).await["zustand"], "widerrufen");
    elw_meldet(&elw).await;
    assert_eq!(uebersicht(&hub).await["kopplungen"][0]["zustand"], "aktiv");

    // Netz zurück: der nächste Durchlauf stellt den Widerruf zu.
    setze_adresse(adresse).await;
    elw_meldet(&elw).await;
    assert_eq!(
        uebersicht(&hub).await["kopplungen"][0]["zustand"],
        "vom_gegenueber_widerrufen"
    );
    assert_eq!(
        uebersicht(&elw).await["kopplungen"][0]["zustand"],
        "widerrufen"
    );
    let faellig =
        lifeline_hub::instanz::repo::list_faellige_meldungen(&elw.pool, "2999-01-01 00:00:00")
            .await
            .unwrap();
    assert!(faellig.is_empty(), "nach der Quittung keine Meldung mehr");
}

/// LLH-2182, INST-08: Lehnt die erreichte Seite signiert ab, steht ihr Grund an der Kopplung.
#[tokio::test]
async fn signierte_ablehnung_nennt_ihren_grund() {
    let (hub, elw) = gekoppelt().await;
    // Am Hub meldet sich diese Kopplung nicht mehr: Melden ist dort 403.
    sqlx::query(
        "UPDATE instanz_kopplung SET richtung = 'meldet_sich', \
         gegenueber_adresse = 'http://127.0.0.1:9'",
    )
    .execute(&hub.pool)
    .await
    .unwrap();
    elw_meldet(&elw).await;
    let fehler: Option<String> = sqlx::query_scalar("SELECT letzter_fehler FROM instanz_kopplung")
        .fetch_one(&elw.pool)
        .await
        .unwrap();
    assert_eq!(
        fehler.as_deref(),
        Some("abgelehnt (403): Keine Berechtigung")
    );
}

#[tokio::test]
async fn ausfall_des_gegenuebers_steht_an_der_kopplung() {
    let (mut hub, elw) = gekoppelt().await;
    hub.stoppen().await;
    elw_meldet(&elw).await;
    let k = &uebersicht(&elw).await["kopplungen"][0];
    assert!(
        k["letzter_fehler"]
            .as_str()
            .unwrap()
            .contains("nicht erreichbar"),
        "{k}"
    );
    assert_eq!(k["zustand"], "aktiv");
}

/// Eine Instanz eines Stands, der die Wege der Kopplung anders nennt (LLH-2053): jede API-Route
/// ist ihr unbekannt und antwortet wie der Fallback mit unsigniertem 404.
async fn fremder_stand() -> String {
    let router = axum::Router::new().fallback(|| async {
        (
            StatusCode::NOT_FOUND,
            axum::Json(json!({"error": "Nicht gefunden"})),
        )
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let adresse = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    adresse
}

/// Seit LLH-2053 heißen die Wege englisch, und das Protokoll sprang von 4 auf 6: Ein Gegenüber,
/// das zuletzt 4 meldete, liegt außerhalb des Fensters, und die Seite sagt das ohne Netz.
#[tokio::test]
async fn ein_gegenueber_mit_protokoll_4_braucht_ein_update() {
    let (hub, _elw) = gekoppelt().await;
    sqlx::query("UPDATE instanz_kopplung SET gegenueber_protokoll = 4")
        .execute(&hub.pool)
        .await
        .unwrap();
    assert_eq!(
        uebersicht(&hub).await["kopplungen"][0]["protokoll"],
        "update_gegenueber"
    );
}

#[tokio::test]
async fn melden_an_einen_anderen_stand_nennt_den_softwarestand() {
    let (_hub, elw) = gekoppelt().await;
    sqlx::query("UPDATE instanz_kopplung SET gegenueber_adresse = ?")
        .bind(fremder_stand().await)
        .execute(&elw.pool)
        .await
        .unwrap();
    elw_meldet(&elw).await;
    let k = &uebersicht(&elw).await["kopplungen"][0];
    assert!(
        k["letzter_fehler"]
            .as_str()
            .unwrap()
            .contains("anderen Softwarestand"),
        "{k}"
    );
}

#[tokio::test]
async fn einloesen_an_einem_anderen_stand_nennt_den_softwarestand() {
    let hub = instanz().await;
    let elw = instanz().await;
    schluessel(&hub, &SoftwarePasskey::new("a", [1u8; 32]), "Stick A").await;
    let c = code(&hub, &hub.adresse).await;
    let (s, v) = einloesen(&elw, &fremder_stand().await, &c).await;
    assert_eq!(s, StatusCode::BAD_GATEWAY, "{v}");
    assert!(
        v["error"]
            .as_str()
            .unwrap()
            .contains("anderen Softwarestand"),
        "{v}"
    );
}

#[tokio::test]
async fn instanz_ohne_kopplung_meldet_nichts() {
    let i = instanz().await;
    lifeline_hub::instanz::melden::run_durchlauf(&i.pool)
        .await
        .unwrap();
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM instanz_kopplung")
        .fetch_one(&i.pool)
        .await
        .unwrap();
    assert_eq!(n, 0);
}

// ── Unterschriftsschlüssel ───────────────────────────────────────────────────────────────────

async fn gegenzeichnen(hub: &Instanz, id: i64, mit: &SoftwarePasskey) -> (StatusCode, Value) {
    let (s, start) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/admin/instance/signing-keys/{id}/countersign/start"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{start}");
    let erklaerung = start["erklaerung"].as_str().unwrap();
    let assertion = mit.sign(erklaerung, ORIGIN, RP, 0x05);
    common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/admin/instance/signing-keys/{id}/countersign/finish"),
        &hub.admin,
        Some(&json!({"zeremonie": start["zeremonie"], "assertion": assertion})),
    )
    .await
}

fn gueltige_fremde(u: &Value) -> Vec<String> {
    u["schluessel"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|s| s["herkunft"] == "gegenueber" && s["zustand"] == "gueltig")
        .map(|s| s["fingerabdruck"].as_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn neuer_schluessel_braucht_gegenzeichnung_und_wird_nachgeliefert() {
    let (hub, elw) = gekoppelt().await;
    let a = SoftwarePasskey::new("a", [1u8; 32]);
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let id_b = schluessel(&hub, &b, "Stick B").await;
    let hub_u = uebersicht(&hub).await;
    let zeile_b = hub_u["schluessel"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == id_b)
        .unwrap()
        .clone();
    assert_eq!(zeile_b["zustand"], "wartet_auf_gegenzeichnung");

    // Ein wartender Schlüssel geht nicht hinaus.
    elw_meldet(&elw).await;
    assert_eq!(gueltige_fremde(&uebersicht(&elw).await).len(), 1);

    // Mit dem eigenen, noch wartenden Schlüssel kann man nicht gegenzeichnen.
    let (s, _) = gegenzeichnen(&hub, id_b, &b).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let (s, v) = gegenzeichnen(&hub, id_b, &a).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["zustand"], "gueltig");

    elw_meldet(&elw).await;
    // Am ELW wartet B auf die Bestätigung eines Admins dort (LLH-1605, R24).
    assert_eq!(gueltige_fremde(&uebersicht(&elw).await).len(), 1);
    let (id_elw, fp_b) = wartender(&elw).await;
    assert_eq!(fp_b, zeile_b["fingerabdruck"].as_str().unwrap());
    let (s, v) = bestaetigen(&elw, &elw.admin, id_elw, &ende(&fp_b)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let fremde = gueltige_fremde(&uebersicht(&elw).await);
    assert_eq!(fremde.len(), 2);
    assert!(fremde.contains(&fp_b));
    assert!(aktionen(&hub.pool)
        .await
        .contains(&"unterschrift_gegengezeichnet".to_string()));
}

/// Der wartende Schlüssel vom Gegenüber: id hier und Fingerabdruck.
async fn wartender(i: &Instanz) -> (i64, String) {
    let u = uebersicht(i).await;
    let s = u["schluessel"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["zustand"] == "wartet_auf_bestaetigung")
        .unwrap_or_else(|| panic!("kein wartender Schlüssel: {u}"))
        .clone();
    (
        s["id"].as_i64().unwrap(),
        s["fingerabdruck"].as_str().unwrap().to_string(),
    )
}

/// Die letzten vier Zeichen eines Fingerabdrucks.
fn ende(fp: &str) -> String {
    fp.replace('-', "")[fp.replace('-', "").len() - 4..].to_string()
}

async fn bestaetigen(i: &Instanz, wer: &str, id: i64, zeichen: &str) -> (StatusCode, Value) {
    common::anfrage_json(
        &i.app,
        "POST",
        &format!("/api/admin/instance/signing-keys/{id}/confirm"),
        wer,
        Some(&json!({"fingerabdruck_ende": zeichen})),
    )
    .await
}

/// Hub mit gekoppeltem ELW; am Hub ein zweiter Schlüssel B, von A gegengezeichnet und am ELW
/// nachgeliefert, wo er wartet.
async fn mit_wartendem_schluessel() -> (Instanz, Instanz, i64, String) {
    let (hub, elw) = gekoppelt().await;
    let id_b = schluessel(&hub, &SoftwarePasskey::new("b", [2u8; 32]), "Stick B").await;
    let (s, v) = gegenzeichnen(&hub, id_b, &SoftwarePasskey::new("a", [1u8; 32])).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    elw_meldet(&elw).await;
    let (id, fp) = wartender(&elw).await;
    (hub, elw, id, fp)
}

#[tokio::test]
async fn bestaetigen_verlangt_das_ende_des_fingerabdrucks() {
    let (_hub, elw, id, fp) = mit_wartendem_schluessel().await;
    let u = uebersicht(&elw).await;
    assert_eq!(u["kopplungen"][0]["wartende_schluessel"], 1, "{u}");
    // Die Anzeige nennt Unterzeichner, seinen Fingerabdruck und den Zeitpunkt der Erklärung.
    let zeile = u["schluessel"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == id)
        .unwrap();
    let fp_a = u["schluessel"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["zustand"] == "gueltig" && s["herkunft"] == "gegenueber")
        .unwrap()["fingerabdruck"]
        .clone();
    assert_eq!(zeile["gegengezeichnet_von"], "Admin", "{zeile}");
    assert_eq!(zeile["unterzeichner_fingerabdruck"], fp_a, "{zeile}");
    assert!(zeile["erklaert_at"].as_str().is_some(), "{zeile}");
    let pfad = format!("/api/admin/instance/signing-keys/{id}/confirm");
    // Ohne Feld oder leer: 400.
    let (s, _) = common::anfrage_json(&elw.app, "POST", &pfad, &elw.admin, Some(&json!({}))).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = bestaetigen(&elw, &elw.admin, id, " ").await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = bestaetigen(&elw, &elw.admin, id, &"A".repeat(17)).await;
    assert_eq!(
        s,
        StatusCode::BAD_REQUEST,
        "länger als jede sinnvolle Eingabe"
    );
    // Falsche Zeichen: 422, der Schlüssel wartet weiter.
    let falsch = if ende(&fp) == "0000" { "1111" } else { "0000" };
    let (s, v) = bestaetigen(&elw, &elw.admin, id, falsch).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert!(
        v["error"].as_str().unwrap().contains("Fingerabdruck"),
        "{v}"
    );
    assert_eq!(wartender(&elw).await.0, id);
    // Kein Admin: 403; Admin einer anderen Org: 404.
    common::benutzer_anlegen(&elw.app, &elw.admin, "helfer", "keine").await;
    let helfer = common::login_cookie(&elw.app, "helfer", "helferpw1").await;
    assert_eq!(
        bestaetigen(&elw, &helfer, id, &ende(&fp)).await.0,
        StatusCode::FORBIDDEN
    );
    org_admin(&elw.pool, "Fremde Org", "fremd").await;
    let fremd = common::login_cookie(&elw.app, "fremd", "fremdpw1").await;
    assert_eq!(
        bestaetigen(&elw, &fremd, id, &ende(&fp)).await.0,
        StatusCode::NOT_FOUND
    );
    // Richtig, auch klein geschrieben: gültig; ein zweites Mal: 422.
    let (s, v) = bestaetigen(&elw, &elw.admin, id, &ende(&fp).to_lowercase()).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["zustand"], "gueltig");
    assert_eq!(
        uebersicht(&elw).await["kopplungen"][0]["wartende_schluessel"],
        0
    );
    let (s, _) = bestaetigen(&elw, &elw.admin, id, &ende(&fp)).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    // Der Spureintrag nennt die Gegenstelle, gelesen in derselben Transaktion wie die Entscheidung.
    let detail: String = sqlx::query_scalar(
        "SELECT detail FROM admin_audit WHERE aktion = 'unterschrift_bestaetigt'",
    )
    .fetch_one(&elw.pool)
    .await
    .unwrap();
    let detail: serde_json::Value = serde_json::from_str(&detail).unwrap();
    assert!(
        detail["instanz_kennung"]
            .as_str()
            .is_some_and(|k| !k.is_empty()),
        "{detail}"
    );
    assert!(detail["fremde_org"].as_str().is_some(), "{detail}");
}

#[tokio::test]
async fn zurueckgewiesener_schluessel_bleibt_es_nach_der_naechsten_meldung() {
    let (_hub, elw, id, fp) = mit_wartendem_schluessel().await;
    let pfad = format!("/api/admin/instance/signing-keys/{id}/reject");
    let (s, v) = common::anfrage(&elw.app, "POST", &pfad, &elw.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["zustand"], "abgelehnt");
    elw_meldet(&elw).await;
    let u = uebersicht(&elw).await;
    let zeile = u["schluessel"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == id)
        .unwrap();
    assert_eq!(zeile["zustand"], "abgelehnt");
    // Nicht wartend: weder bestätigen noch noch einmal zurückweisen.
    assert_eq!(
        bestaetigen(&elw, &elw.admin, id, &ende(&fp)).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let (s, _) = common::anfrage(&elw.app, "POST", &pfad, &elw.admin, None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(aktionen(&elw.pool)
        .await
        .contains(&"unterschrift_zurueckgewiesen".to_string()));
}

#[tokio::test]
async fn untergeschobener_schluessel_wird_am_elw_verworfen() {
    let (hub, elw) = gekoppelt().await;
    // Ein kompromittierter Hub schreibt einen gültigen Schlüssel ohne Gegenzeichnung.
    sqlx::query(
        "INSERT INTO unterschrift_schluessel (org_id, herkunft, benutzer_id, benutzer_name, \
         credential_id, alg, schluessel, rp_id, origin, bezeichnung, fingerabdruck, zustand, stand) \
         VALUES (1, 'lokal', 1, 'Mallory', 'boese', 'es256', ?, ?, ?, 'boese', 'X', 'gueltig', \
         (SELECT MAX(stand) + 1 FROM unterschrift_schluessel))",
    )
    .bind(SoftwarePasskey::new("boese", [9u8; 32]).oeffentlich())
    .bind(RP)
    .bind(ORIGIN)
    .execute(&hub.pool)
    .await
    .unwrap();
    elw_meldet(&elw).await;
    let u = uebersicht(&elw).await;
    assert_eq!(gueltige_fremde(&u).len(), 1);
    assert!(
        u["kopplungen"][0]["hinweis"]
            .as_str()
            .unwrap()
            .contains("abgelehnt"),
        "{u}"
    );
    assert!(aktionen(&elw.pool)
        .await
        .contains(&"unterschrift_abgelehnt".to_string()));
}

#[tokio::test]
async fn letzter_schluessel_bleibt_solange_gekoppelt_und_widerruf_wandert() {
    let (hub, elw) = gekoppelt().await;
    let id_a: i64 =
        sqlx::query_scalar("SELECT id FROM unterschrift_schluessel WHERE credential_id = 'a'")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    let pfad = format!("/api/admin/instance/signing-keys/{id_a}/revoke");
    let (s, v) = common::anfrage(&hub.app, "POST", &pfad, &hub.admin, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");

    // Mit einem zweiten, gegengezeichneten Schlüssel geht es; der Widerruf erreicht den ELW.
    let id_b = schluessel(&hub, &SoftwarePasskey::new("b", [2u8; 32]), "B").await;
    assert_eq!(
        gegenzeichnen(&hub, id_b, &SoftwarePasskey::new("a", [1u8; 32]))
            .await
            .0,
        StatusCode::OK
    );
    let (s, v) = common::anfrage(&hub.app, "POST", &pfad, &hub.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["zustand"], "widerrufen");
    elw_meldet(&elw).await;
    let u = uebersicht(&elw).await;
    let widerrufen = u["schluessel"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|s| s["herkunft"] == "gegenueber" && s["zustand"] == "widerrufen")
        .count();
    assert_eq!(widerrufen, 1);
    // B kam in derselben Meldung, gegengezeichnet von A, als A noch galt; er wartet am ELW.
    assert!(gueltige_fremde(&u).is_empty());
    wartender(&elw).await;
}

/// Konten, deren Deaktivieren die Org ohne gültigen Schlüssel zurückließe (LLH-1605, D5).
async fn letzte_schluessel(i: &Instanz, wer: &str) -> Value {
    let (s, v) = common::anfrage(&i.app, "GET", "/api/admin/instance/last-keys", wer, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

/// Ein zweiter Admin in Org 1 (Passwort `zweitpw1`), direkt im Pool dieser Instanz: die
/// Helfer aus `common` wirken auf den Pool des zuletzt gebauten Routers. Liefert seine id.
async fn zweiter_admin(i: &Instanz) -> i64 {
    let hash = lifeline_hub::auth::password::hash("zweitpw1").unwrap();
    sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, \
         org_rolle) VALUES (1, 'Zweit', 'zweit', ?, 'admin', 'keine') RETURNING id",
    )
    .bind(&hash)
    .fetch_one(&i.pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn letzte_schluessel_nennt_nur_halter_bei_verteilender_kopplung() {
    // Ohne Kopplung ist niemand Halter des letzten Schlüssels.
    let ungekoppelt = instanz().await;
    schluessel(&ungekoppelt, &SoftwarePasskey::new("a", [1u8; 32]), "A").await;
    assert_eq!(
        letzte_schluessel(&ungekoppelt, &ungekoppelt.admin).await,
        json!([])
    );

    let (hub, _elw) = gekoppelt().await;
    let v = letzte_schluessel(&hub, &hub.admin).await;
    assert_eq!(v.as_array().unwrap().len(), 1, "{v}");
    assert_eq!(v[0]["benutzer_id"], 1);
    assert_eq!(v[0]["kopplungen"], json!(["Lifeline Hub"]), "{v}");
    // Ein Admin einer anderen Org sieht die Halter von Org 1 nicht.
    org_admin(&hub.pool, "Fremde Org", "fremd").await;
    let fremd = common::login_cookie(&hub.app, "fremd", "fremdpw1").await;
    assert_eq!(letzte_schluessel(&hub, &fremd).await, json!([]));
    // Mit einem gültigen Schlüssel eines zweiten Kontos ist niemand mehr der Letzte; ein
    // zweiter Schlüssel desselben Kontos ändert daran nichts.
    let id_a2 = schluessel(&hub, &SoftwarePasskey::new("a2", [5u8; 32]), "A2").await;
    assert_eq!(
        gegenzeichnen(&hub, id_a2, &SoftwarePasskey::new("a", [1u8; 32]))
            .await
            .0,
        StatusCode::OK
    );
    assert_eq!(
        letzte_schluessel(&hub, &hub.admin).await[0]["benutzer_id"],
        1
    );
    let zweit = zweiter_admin(&hub).await;
    let b = SoftwarePasskey::new("b", [2u8; 32]);
    let id_b = {
        let oeff = b.oeffentlich();
        let mut conn = hub.pool.acquire().await.unwrap();
        unterschrift::create_lokal(
            &mut conn,
            &unterschrift::NeuerSchluessel {
                org_id: 1,
                benutzer_id: zweit,
                benutzer_name: "Zweit",
                credential_id: "b",
                schluessel: &oeff,
                rp_id: RP,
                origin: ORIGIN,
                bezeichnung: "B",
            },
        )
        .await
        .unwrap()
    };
    assert_eq!(
        gegenzeichnen(&hub, id_b, &SoftwarePasskey::new("a", [1u8; 32]))
            .await
            .0,
        StatusCode::OK
    );
    assert_eq!(letzte_schluessel(&hub, &hub.admin).await, json!([]));
}

/// Deaktivieren hat Vorrang vor dem Schutz „letzter Schlüssel“; die Kopplung zeigt danach, dass
/// neu gekoppelt werden muss.
#[tokio::test]
async fn deaktivieren_des_letzten_schluesselhalters_gelingt() {
    let (hub, _elw) = gekoppelt().await;
    zweiter_admin(&hub).await;
    let zweit = common::login_cookie(&hub.app, "zweit", "zweitpw1").await;
    assert_eq!(
        uebersicht(&hub).await["kopplungen"][0]["ohne_gueltigen_schluessel"],
        false
    );
    let (s, v) = common::anfrage(&hub.app, "POST", "/api/users/1/deactivate", &zweit, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let zustand: String =
        sqlx::query_scalar("SELECT zustand FROM unterschrift_schluessel WHERE credential_id = 'a'")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert_eq!(zustand, "widerrufen");
    let (s, u) = common::anfrage(&hub.app, "GET", "/api/admin/instance", &zweit, None).await;
    assert_eq!(s, StatusCode::OK, "{u}");
    assert_eq!(u["kopplungen"][0]["ohne_gueltigen_schluessel"], true, "{u}");
    // Ein danach registrierter Schlüssel wartet auf eine Gegenzeichnung, die niemand leisten
    // kann; er ist nicht „der letzte gültige“ und lässt sich widerrufen.
    let zweit_id: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'zweit'")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    let id_z = {
        let p = SoftwarePasskey::new("z", [7u8; 32]);
        let oeff = p.oeffentlich();
        let mut conn = hub.pool.acquire().await.unwrap();
        unterschrift::create_lokal(
            &mut conn,
            &unterschrift::NeuerSchluessel {
                org_id: 1,
                benutzer_id: zweit_id,
                benutzer_name: "Zweit",
                credential_id: "z",
                schluessel: &oeff,
                rp_id: RP,
                origin: ORIGIN,
                bezeichnung: "Z",
            },
        )
        .await
        .unwrap()
    };
    let (s, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/admin/instance/signing-keys/{id_z}/revoke"),
        &zweit,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// Auch das Herabstufen des letzten Schlüsselhalters gelingt und widerruft seinen Schlüssel.
#[tokio::test]
async fn herabstufen_des_letzten_schluesselhalters_gelingt() {
    let (hub, _elw) = gekoppelt().await;
    zweiter_admin(&hub).await;
    let zweit = common::login_cookie(&hub.app, "zweit", "zweitpw1").await;
    let (s, v) = common::anfrage_json(
        &hub.app,
        "PATCH",
        "/api/users/1",
        &zweit,
        Some(&json!({"system_rolle": "keiner"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let zustand: String =
        sqlx::query_scalar("SELECT zustand FROM unterschrift_schluessel WHERE credential_id = 'a'")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert_eq!(zustand, "widerrufen");
}

#[tokio::test]
async fn deaktivieren_widerruft_die_schluessel_des_kontos() {
    let hub = instanz().await;
    // Zweiter Admin, damit der erste deaktiviert werden darf.
    common::benutzer_anlegen(&hub.app, &hub.admin, "zweit", "keine").await;
    let id: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'zweit'")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    sqlx::query("UPDATE benutzer SET system_rolle = 'admin' WHERE id = ?")
        .bind(id)
        .execute(&hub.pool)
        .await
        .unwrap();
    {
        let p = SoftwarePasskey::new("z", [4u8; 32]);
        let oeff = p.oeffentlich();
        let mut conn = hub.pool.acquire().await.unwrap();
        unterschrift::create_lokal(
            &mut conn,
            &unterschrift::NeuerSchluessel {
                org_id: 1,
                benutzer_id: id,
                benutzer_name: "zweit",
                credential_id: "z",
                schluessel: &oeff,
                rp_id: RP,
                origin: ORIGIN,
                bezeichnung: "Z",
            },
        )
        .await
        .unwrap();
    }
    let (s, _) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/users/{id}/deactivate"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let zustand: String =
        sqlx::query_scalar("SELECT zustand FROM unterschrift_schluessel WHERE credential_id = 'z'")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert_eq!(zustand, "widerrufen");
    assert!(aktionen(&hub.pool)
        .await
        .contains(&"unterschrift_widerrufen".to_string()));
}

#[tokio::test]
async fn registrieren_nur_fuer_admins() {
    let hub = instanz().await;
    common::benutzer_anlegen(&hub.app, &hub.admin, "helfer", "keine").await;
    let helfer = common::login_cookie(&hub.app, "helfer", "helferpw1").await;
    let (s, _) = common::anfrage(
        &hub.app,
        "POST",
        "/api/admin/instance/signing-keys/register/start",
        &helfer,
        Some(r#"{"bezeichnung":"Stick"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

// ── Befunde aus dem Review (08.11.2026) ──────────────────────────────────────────────────────

/// Löst einen Code am Hub direkt ein, als `als` (Kennung) mit dem Schlüssel `schluessel_von`,
/// ohne danach zu melden. Liefert den Status.
async fn koppeln_roh(
    hub: &Instanz,
    code: &str,
    als: &str,
    schluessel_von: &Identitaet,
    org: (&str, &str),
) -> StatusCode {
    use lifeline_hub::instanz::code as kcode;
    let c = kcode::normalize(code).unwrap();
    let a = kcode::derive(&c);
    let schluessel = schluessel_von.oeffentlich_b64();
    let t = kcode::transkript_einloeser(
        &a.suche,
        als,
        &schluessel,
        org.0,
        org.1,
        "Angreifer",
        "j-roh",
    );
    let body = json!({
        "suche": a.suche, "jti": "j-roh", "protokoll": 1, "kennung": als, "schluessel": schluessel,
        "name": "Angreifer", "softwarestand": "1", "org": {"kennung": org.0, "name": org.1},
        "pruefwert": kcode::pruefwert(&a.k_einloeser, &t),
    });
    hub.app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/instance/pair")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap()
        .status()
}

/// Löst `code` am Hub roh ein, als frische Instanz mit gültigem Prüfwert; `zusatz` ergänzt den
/// Body (etwa `adresse`, `nur_vor_ort`). Liefert Status und Antwort.
async fn koppeln_roh_mit(hub: &Instanz, code: &str, zusatz: Value) -> (StatusCode, Value) {
    use lifeline_hub::instanz::code as kcode;
    let ich = Identitaet::create();
    let c = kcode::normalize(code).unwrap();
    let a = kcode::derive(&c);
    let schluessel = ich.oeffentlich_b64();
    let t = kcode::transkript_einloeser(
        &a.suche,
        &ich.kennung,
        &schluessel,
        "roh/1",
        "Roh",
        "Roh",
        "j-roh-mit",
    );
    let mut body = json!({
        "suche": a.suche, "jti": "j-roh-mit", "protokoll": lifeline_hub::instanz::PROTOKOLL,
        "kennung": ich.kennung, "schluessel": schluessel, "name": "Roh", "softwarestand": "1",
        "org": {"kennung": "roh/1", "name": "Roh"}, "pruefwert": kcode::pruefwert(&a.k_einloeser, &t),
    });
    for (k, v) in zusatz.as_object().unwrap() {
        body[k] = v.clone();
    }
    let resp = hub
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/instance/pair")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

/// Org Y am Hub mit eigenem Admin und Schlüssel; liefert einen Code dieser Org.
async fn code_org_y(hub: &Instanz) -> String {
    let (org_y, id_y) = org_admin(&hub.pool, "Org Y", "yadmin").await;
    {
        let p = SoftwarePasskey::new("y", [6u8; 32]);
        let oeff = p.oeffentlich();
        let mut conn = hub.pool.acquire().await.unwrap();
        unterschrift::create_lokal(
            &mut conn,
            &unterschrift::NeuerSchluessel {
                org_id: org_y,
                benutzer_id: id_y,
                benutzer_name: "Y",
                credential_id: "y",
                schluessel: &oeff,
                rp_id: RP,
                origin: ORIGIN,
                bezeichnung: "Y",
            },
        )
        .await
        .unwrap();
    }
    let y = common::login_cookie(&hub.app, "yadmin", "yadminpw1").await;
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &y,
        Some(&json!({"adresse": hub.adresse})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["code"].as_str().unwrap().to_string()
}

#[tokio::test]
async fn fremder_schluessel_unter_bekannter_kennung_wird_abgelehnt() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let schluessel_vorher: String =
        sqlx::query_scalar("SELECT gegenueber_schluessel FROM instanz_kopplung")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    let c = code_org_y(&hub).await;
    let angreifer = Identitaet::from_parts("egal", [99u8; 32]);
    let s = koppeln_roh(&hub, &c, &elw_i.kennung, &angreifer, ("m/1", "M")).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let schluessel_nachher: String =
        sqlx::query_scalar("SELECT gegenueber_schluessel FROM instanz_kopplung")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert_eq!(schluessel_vorher, schluessel_nachher);
}

#[tokio::test]
async fn unbestaetigte_org_zuordnung_verfaellt() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let c = code_org_y(&hub).await;
    // Der echte ELW löst ein, verwirft aber die Antwort (meldet die Org nie).
    let s = koppeln_roh(&hub, &c, &elw_i.kennung, &elw_i, ("elw/9", "Org ELW Y")).await;
    assert_eq!(s, StatusCode::OK);
    lifeline_hub::instanz::repo::discard_angebahnte(&hub.pool, "2999-01-01 00:00:00")
        .await
        .unwrap();
    let aktiv: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM instanz_kopplung_org WHERE widerrufen_at IS NULL")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert_eq!(
        aktiv, 1,
        "nur die bestätigte Zuordnung der ersten Org bleibt"
    );
    assert_eq!(uebersicht(&hub).await["kopplungen"][0]["zustand"], "aktiv");
}

#[tokio::test]
async fn alter_offener_widerruf_zerstoert_die_neue_kopplung_nicht() {
    let (hub, elw) = gekoppelt().await;
    // ELW widerruft ohne Netz: Zeile bleibt ungemeldet.
    sqlx::query("UPDATE instanz_kopplung_org SET widerrufen_at = '2026-11-08 10:00:00'")
        .execute(&elw.pool)
        .await
        .unwrap();
    sqlx::query("UPDATE instanz_kopplung SET zustand = 'widerrufen'")
        .execute(&elw.pool)
        .await
        .unwrap();
    // Der Hub-Admin widerruft ebenfalls, dann wird neu gekoppelt.
    widerrufen(&hub).await;
    let c = code(&hub, &hub.adresse).await;
    let (s, v) = einloesen(&elw, &hub.adresse, &c).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["zustand"], "aktiv", "{v}");
    elw_meldet(&elw).await;
    assert_eq!(
        uebersicht(&hub).await["kopplungen"][0]["org"].get("widerrufen_at"),
        None
    );
    assert_eq!(uebersicht(&elw).await["kopplungen"][0]["zustand"], "aktiv");
}

#[tokio::test]
async fn schluessel_einer_widerrufenen_zuordnung_gelten_nicht_mehr() {
    let (hub, elw) = gekoppelt().await;
    widerrufen(&hub).await;
    elw_meldet(&elw).await;
    assert!(gueltige_fremde(&uebersicht(&elw).await).is_empty());
}

// ── Höchstens `ORGS_MAX` Orgs je Meldung (LLH-2019) ──────────────────────────────────────────

/// Legt an `i` `anzahl` Orgs ab `ab` an und bindet jede an die einzige Kopplung, aktiv oder als
/// ungemeldeten Widerruf.
async fn zuordnungen_auffuellen(i: &Instanz, ab: i64, anzahl: i64, widerrufen: bool) {
    let k: i64 = sqlx::query_scalar("SELECT id FROM instanz_kopplung")
        .fetch_one(&i.pool)
        .await
        .unwrap();
    for org in ab..ab + anzahl {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (?, ?)")
            .bind(org)
            .bind(format!("Füll-Org {org}"))
            .execute(&i.pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
             fremde_org_name, bestaetigt_at, widerrufen_at) \
             VALUES (?, ?, ?, 'Füll-Org', datetime('now'), CASE WHEN ? THEN datetime('now') END)",
        )
        .bind(k)
        .bind(org)
        .bind(format!("fuell/{org}"))
        .bind(widerrufen)
        .execute(&i.pool)
        .await
        .unwrap();
    }
}

/// Die erreichte Seite nimmt keine Zuordnung über `ORGS_MAX` an: Die Gegenstelle bekommt eine
/// klare Abweisung, und der Code bleibt gültig, bis wieder Platz ist.
#[tokio::test]
async fn koppeln_ueber_orgs_max_wird_klar_abgewiesen_und_verbraucht_den_code_nicht() {
    let (hub, elw) = gekoppelt().await;
    let max = lifeline_hub::instanz::melden::ORGS_MAX as i64;
    zuordnungen_auffuellen(&hub, 1000, max - 1, false).await;
    let elw_i = identitaet_von(&elw).await;
    let c = code_org_y(&hub).await;
    let s = koppeln_roh(&hub, &c, &elw_i.kennung, &elw_i, ("elw/9", "Org ELW Y")).await;
    assert_eq!(s, StatusCode::CONFLICT);
    sqlx::query(
        "UPDATE instanz_kopplung_org SET widerrufen_at = datetime('now') WHERE org_id = 1000",
    )
    .execute(&hub.pool)
    .await
    .unwrap();
    let s = koppeln_roh(&hub, &c, &elw_i.kennung, &elw_i, ("elw/9", "Org ELW Y")).await;
    assert_eq!(s, StatusCode::OK, "derselbe Code gilt noch");
}

/// Mehr offene Widerrufe, als eine Meldung tragen darf, gehen in Portionen: Jede Meldung kommt
/// an, und nur die gesendeten Widerrufe gelten als gemeldet.
#[tokio::test]
async fn offene_widerrufe_ueber_orgs_max_gehen_in_portionen() {
    let (hub, elw) = gekoppelt().await;
    let max = lifeline_hub::instanz::melden::ORGS_MAX as i64;
    zuordnungen_auffuellen(&elw, 1000, max + 10, true).await;
    let offen = || async {
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM instanz_kopplung_org \
             WHERE widerrufen_at IS NOT NULL AND widerruf_gemeldet_at IS NULL",
        )
        .fetch_one(&elw.pool)
        .await
        .unwrap()
    };
    elw_meldet(&elw).await;
    let fehler: Option<String> = sqlx::query_scalar("SELECT letzter_fehler FROM instanz_kopplung")
        .fetch_one(&elw.pool)
        .await
        .unwrap();
    assert_eq!(fehler, None);
    assert_eq!(offen().await, 10);
    elw_meldet(&elw).await;
    assert_eq!(offen().await, 0);
    assert_eq!(uebersicht(&hub).await["kopplungen"][0]["zustand"], "aktiv");
}

// ── Zurückgespielter Hub (LLH-1853) ──────────────────────────────────────────────────────────

/// Zustand und Fingerabdruck eines vom Hub übernommenen Schlüssels am ELW.
async fn fremder_am_elw(elw: &Instanz, credential_id: &str) -> Option<(String, String)> {
    sqlx::query_as(
        "SELECT zustand, fingerabdruck FROM unterschrift_schluessel \
         WHERE herkunft = 'gegenueber' AND credential_id = ?",
    )
    .bind(credential_id)
    .fetch_optional(&elw.pool)
    .await
    .unwrap()
}

/// Ein neuer Schlüssel am Hub, von A gegengezeichnet und am ELW nachgeliefert.
async fn neuer_gegengezeichnet(hub: &Instanz, p: &SoftwarePasskey, bezeichnung: &str) -> i64 {
    let id = schluessel(hub, p, bezeichnung).await;
    let (s, v) = gegenzeichnen(hub, id, &SoftwarePasskey::new("a", [1u8; 32])).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    id
}

/// Die bisherigen Stände an beiden Seiten liegen `sekunden` zurück: Zwischen der Sicherung des Hubs
/// und dem Zurückspielen vergeht Zeit, im Test nicht. Negativ = die Uhr des Hubs geht nach.
async fn staende_zurueck(hub: &Instanz, elw: &Instanz, sekunden: i64) {
    sqlx::query("UPDATE unterschrift_schluessel SET stand = stand - ? WHERE herkunft = 'lokal'")
        .bind(sekunden)
        .execute(&hub.pool)
        .await
        .unwrap();
    sqlx::query("UPDATE instanz_kopplung_org SET unterschrift_stand = unterschrift_stand - ?")
        .bind(sekunden)
        .execute(&elw.pool)
        .await
        .unwrap();
}

/// Der Hub spielt eine Sicherung von vor diesem Schlüssel zurück: er ist dort weg.
async fn verloren_am_hub(hub: &Instanz, id: i64) {
    sqlx::query("DELETE FROM unterschrift_schluessel WHERE id = ?")
        .bind(id)
        .execute(&hub.pool)
        .await
        .unwrap();
}

#[tokio::test]
async fn zurueckgespielt_hub_neuer_schluessel_erreicht_den_elw() {
    let (hub, elw) = gekoppelt().await;
    let b = neuer_gegengezeichnet(&hub, &SoftwarePasskey::new("b", [2u8; 32]), "Stick B").await;
    elw_meldet(&elw).await;
    assert!(fremder_am_elw(&elw, "b").await.is_some());
    staende_zurueck(&hub, &elw, 1000).await;
    verloren_am_hub(&hub, b).await;
    let c = neuer_gegengezeichnet(&hub, &SoftwarePasskey::new("c", [3u8; 32]), "Stick C").await;
    assert_eq!(c, b, "der Hub vergibt die id des verlorenen Schlüssels neu");
    elw_meldet(&elw).await;
    assert_eq!(
        fremder_am_elw(&elw, "c").await.map(|(z, _)| z).as_deref(),
        Some("wartet_auf_bestaetigung"),
        "der erste Schlüssel nach dem Zurückspielen kommt am ELW an"
    );
    assert_eq!(
        fremder_am_elw(&elw, "b").await.unwrap().0,
        "widerrufen",
        "den verlorenen Schlüssel führt der Hub nicht mehr"
    );
}

#[tokio::test]
async fn zurueckgespielt_hub_widerruf_erreicht_den_elw() {
    let (hub, elw) = gekoppelt().await;
    let b = neuer_gegengezeichnet(&hub, &SoftwarePasskey::new("b", [2u8; 32]), "Stick B").await;
    // Sicherung des Hubs: bis hier. C kommt danach und erreicht den ELW noch.
    let c = neuer_gegengezeichnet(&hub, &SoftwarePasskey::new("c", [3u8; 32]), "Stick C").await;
    elw_meldet(&elw).await;
    assert!(fremder_am_elw(&elw, "b").await.is_some());
    staende_zurueck(&hub, &elw, 1000).await;
    verloren_am_hub(&hub, c).await;
    let pfad = format!("/api/admin/instance/signing-keys/{b}/revoke");
    let (s, v) = common::anfrage(&hub.app, "POST", &pfad, &hub.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    elw_meldet(&elw).await;
    assert_eq!(
        fremder_am_elw(&elw, "b").await.unwrap().0,
        "widerrufen",
        "der Widerruf nach dem Zurückspielen erreicht den ELW"
    );
}

#[tokio::test]
async fn zurueckgespielt_hub_mit_nachgehender_uhr_widerruf_erreicht_den_elw() {
    let (hub, elw) = gekoppelt().await;
    let b = neuer_gegengezeichnet(&hub, &SoftwarePasskey::new("b", [2u8; 32]), "Stick B").await;
    let c = neuer_gegengezeichnet(&hub, &SoftwarePasskey::new("c", [3u8; 32]), "Stick C").await;
    elw_meldet(&elw).await;
    // Die verlorenen Stände liegen über der Uhr des Hubs (seine Uhr geht nach): D1 greift nicht.
    staende_zurueck(&hub, &elw, -10_000).await;
    verloren_am_hub(&hub, c).await;
    let pfad = format!("/api/admin/instance/signing-keys/{b}/revoke");
    let (s, v) = common::anfrage(&hub.app, "POST", &pfad, &hub.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    elw_meldet(&elw).await;
    assert_eq!(
        fremder_am_elw(&elw, "b").await.unwrap().0,
        "widerrufen",
        "das Netz (D2) stempelt neu"
    );
    let h = uebersicht(&hub).await["kopplungen"][0]["hinweis"]
        .as_str()
        .unwrap_or_default()
        .to_string();
    assert!(h.contains("Unterschriftsschlüssel"), "{h:?}");
}

#[tokio::test]
async fn unplausibler_unterschrift_stand_stempelt_nicht_neu() {
    let (hub, elw) = gekoppelt().await;
    let vorher: i64 = sqlx::query_scalar("SELECT MAX(stand) FROM unterschrift_schluessel")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    sqlx::query("UPDATE instanz_kopplung_org SET unterschrift_stand = ?")
        .bind(1_i64 << 40)
        .execute(&elw.pool)
        .await
        .unwrap();
    elw_meldet(&elw).await;
    let nachher: i64 = sqlx::query_scalar("SELECT MAX(stand) FROM unterschrift_schluessel")
        .fetch_one(&hub.pool)
        .await
        .unwrap();
    assert_eq!(nachher, vorher);
}

#[tokio::test]
async fn zurueckgespielt_elw_bekommt_den_schluessel_erneut() {
    let (hub, elw) = gekoppelt().await;
    // Sicherung des ELW: Er kennt nur A.
    let sicherung: i64 = sqlx::query_scalar("SELECT unterschrift_stand FROM instanz_kopplung_org")
        .fetch_one(&elw.pool)
        .await
        .unwrap();
    neuer_gegengezeichnet(&hub, &SoftwarePasskey::new("b", [2u8; 32]), "Stick B").await;
    elw_meldet(&elw).await;
    assert!(fremder_am_elw(&elw, "b").await.is_some());
    // Der ELW spielt die Sicherung zurück: B ist dort weg, der Stand wieder der alte.
    sqlx::query("DELETE FROM unterschrift_schluessel WHERE credential_id = 'b'")
        .execute(&elw.pool)
        .await
        .unwrap();
    sqlx::query("UPDATE instanz_kopplung_org SET unterschrift_stand = ?")
        .bind(sicherung)
        .execute(&elw.pool)
        .await
        .unwrap();
    elw_meldet(&elw).await;
    assert_eq!(
        fremder_am_elw(&elw, "b").await.map(|(z, _)| z).as_deref(),
        Some("wartet_auf_bestaetigung")
    );
}

// ── Zurückgespielter Hub verliert Schlüssel (LLH-1871) ───────────────────────────────────────

/// Der Hub spielt eine Sicherung von vor dem Schlüssel `credential_id` zurück: Er kennt ihn danach
/// nicht mehr.
async fn hub_verliert_schluessel(hub: &Instanz, credential_id: &str) {
    let n = sqlx::query(
        "DELETE FROM unterschrift_schluessel WHERE herkunft = 'lokal' AND credential_id = ?",
    )
    .bind(credential_id)
    .execute(&hub.pool)
    .await
    .unwrap()
    .rows_affected();
    assert_eq!(n, 1);
}

fn zustand_hier(u: &Value, id: i64) -> String {
    u["schluessel"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == id)
        .unwrap()["zustand"]
        .as_str()
        .unwrap()
        .to_string()
}

#[tokio::test]
async fn zurueckgespielt_hub_verlorener_schluessel_gilt_am_elw_nicht_mehr() {
    let (hub, elw, id, fp) = mit_wartendem_schluessel().await;
    let (s, v) = bestaetigen(&elw, &elw.admin, id, &ende(&fp)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(gueltige_fremde(&uebersicht(&elw).await).len(), 2);

    hub_verliert_schluessel(&hub, "b").await;
    elw_meldet(&elw).await;
    let u = uebersicht(&elw).await;
    assert_eq!(zustand_hier(&u, id), "widerrufen", "{u}");
    assert_eq!(gueltige_fremde(&u).len(), 1, "A gilt weiter");
    assert!(
        u["kopplungen"][0]["hinweis"]
            .as_str()
            .unwrap_or_default()
            .contains("Unterschriftsschlüssel nicht mehr"),
        "{u}"
    );
    let (grund, fingerabdruck): (Option<String>, Option<String>) = sqlx::query_as(
        "SELECT json_extract(detail, '$.grund'), json_extract(detail, '$.fingerabdruck') \
         FROM admin_audit WHERE aktion = 'unterschrift_widerrufen' AND akteur_id IS NULL",
    )
    .fetch_one(&elw.pool)
    .await
    .unwrap();
    assert!(grund.unwrap_or_default().contains("nicht mehr"));
    assert_eq!(fingerabdruck.as_deref(), Some(fp.as_str()));

    // Eine weitere Meldung ändert nichts mehr und schreibt keine zweite Spur.
    elw_meldet(&elw).await;
    let n: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM admin_audit WHERE aktion = 'unterschrift_widerrufen'",
    )
    .fetch_one(&elw.pool)
    .await
    .unwrap();
    assert_eq!(n, 1);
}

#[tokio::test]
async fn zurueckgespielt_hub_wartender_schluessel_faellt_und_ist_nicht_mehr_zu_bestaetigen() {
    let (hub, elw, id, fp) = mit_wartendem_schluessel().await;
    hub_verliert_schluessel(&hub, "b").await;
    elw_meldet(&elw).await;
    let u = uebersicht(&elw).await;
    assert_eq!(zustand_hier(&u, id), "widerrufen", "{u}");
    let (s, v) = bestaetigen(&elw, &elw.admin, id, &ende(&fp)).await;
    assert_ne!(s, StatusCode::OK, "{v}");
    assert_eq!(zustand_hier(&uebersicht(&elw).await, id), "widerrufen");
}

#[tokio::test]
async fn zurueckgespielt_hub_zurueckgewiesener_schluessel_bleibt_zurueckgewiesen() {
    let (hub, elw, id, _fp) = mit_wartendem_schluessel().await;
    let pfad = format!("/api/admin/instance/signing-keys/{id}/reject");
    let (s, v) = common::anfrage(&elw.app, "POST", &pfad, &elw.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    hub_verliert_schluessel(&hub, "b").await;
    elw_meldet(&elw).await;
    assert_eq!(zustand_hier(&uebersicht(&elw).await, id), "abgelehnt");
}

#[tokio::test]
async fn zurueckgespielt_hub_ablehnung_und_verlust_stehen_beide_an_der_kopplung() {
    let (hub, elw, id, _fp) = mit_wartendem_schluessel().await;
    hub_verliert_schluessel(&hub, "b").await;
    // Dieselbe Antwort trägt einen Schlüssel, den der ELW verwirft. Eine eigene id: Die frei
    // gewordene des verlorenen Schlüssels führte der Hub sonst wieder (LLH-1853).
    sqlx::query(
        "INSERT INTO unterschrift_schluessel (id, org_id, herkunft, benutzer_id, benutzer_name, \
         credential_id, alg, schluessel, rp_id, origin, bezeichnung, fingerabdruck, zustand, stand) \
         VALUES (999, 1, 'lokal', 1, 'Mallory', 'boese', 'es256', ?, ?, ?, 'boese', 'X', 'gueltig', 99)",
    )
    .bind(SoftwarePasskey::new("boese", [9u8; 32]).oeffentlich())
    .bind(RP)
    .bind(ORIGIN)
    .execute(&hub.pool)
    .await
    .unwrap();
    elw_meldet(&elw).await;
    let u = uebersicht(&elw).await;
    assert_eq!(zustand_hier(&u, id), "widerrufen", "{u}");
    let hinweis = u["kopplungen"][0]["hinweis"].as_str().unwrap_or_default();
    assert!(hinweis.contains("abgelehnt"), "{hinweis}");
    assert!(
        hinweis.contains("1 Unterschriftsschlüssel nicht mehr"),
        "{hinweis}"
    );
}

/// Ein Widerruf, der erst mit der nächsten Seite der Nachlieferung kommt, ist kein verlorener
/// Schlüssel: Solange die Nachlieferung ihr Budget füllt, geht kein Bestand.
#[tokio::test]
async fn widerruf_jenseits_der_ersten_seite_gilt_nicht_als_verloren() {
    let max = lifeline_hub::auth::unterschrift::repo::LIEFERUNGEN_MAX as i64;
    let (hub, elw, id, fp) = mit_wartendem_schluessel().await;
    let (s, v) = bestaetigen(&elw, &elw.admin, id, &ende(&fp)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for n in 0..max + 5 {
        sqlx::query(
            "INSERT INTO unterschrift_schluessel (org_id, herkunft, benutzer_id, benutzer_name, \
             credential_id, alg, schluessel, rp_id, origin, bezeichnung, fingerabdruck, zustand, \
             stand) VALUES (1, 'lokal', 1, 'x', ?, 'es256', 'AAAA', 'r', 'o', 'Stick', 'fp', \
             'widerrufen', ?)",
        )
        .bind(format!("w-{n}"))
        .bind(1000 + n)
        .execute(&hub.pool)
        .await
        .unwrap();
    }
    sqlx::query(
        "UPDATE unterschrift_schluessel SET zustand = 'widerrufen', \
         widerrufen_at = '2026-11-13 12:00:00', stand = 5000 WHERE credential_id = 'b'",
    )
    .execute(&hub.pool)
    .await
    .unwrap();
    elw_meldet(&elw).await;
    let u = uebersicht(&elw).await;
    assert_eq!(
        zustand_hier(&u, id),
        "gueltig",
        "erst die nächste Seite trägt den Widerruf"
    );
    elw_meldet(&elw).await;
    let u = uebersicht(&elw).await;
    assert_eq!(zustand_hier(&u, id), "widerrufen", "{u}");
    let hinweis = u["kopplungen"][0]["hinweis"].as_str().unwrap_or_default();
    assert!(!hinweis.contains("nicht mehr"), "{hinweis}");
    let n: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM admin_audit WHERE aktion = 'unterschrift_widerrufen'",
    )
    .fetch_one(&elw.pool)
    .await
    .unwrap();
    assert_eq!(
        n, 0,
        "ein gelieferter Widerruf ist keiner wegen des Bestands"
    );
}

async fn pq_schluessel_am(i: &Instanz) -> Option<String> {
    sqlx::query_scalar("SELECT gegenueber_schluessel_pq FROM instanz_kopplung")
        .fetch_one(&i.pool)
        .await
        .unwrap()
}

async fn melden_als(
    hub: &Instanz,
    elw_i: &Identitaet,
    hub_k: &str,
    body: &[u8],
    hybrid: bool,
) -> StatusCode {
    let (token, _) = signatur::sign_anfrage(
        elw_i,
        &AnfrageDraft {
            ziel_kennung: hub_k,
            methode: "POST",
            pfad: "/api/instance/check-in",
            body,
        },
        chrono::Utc::now().timestamp(),
        hybrid,
    );
    hub.app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/instance/check-in")
                .header(header::AUTHORIZATION, format!("Instanz {token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body.to_vec()))
                .unwrap(),
        )
        .await
        .unwrap()
        .status()
}

/// LLH-2653 (ADR-0191): Die erste Meldung tauscht die ML-DSA-Schlüssel in beide Richtungen; ab
/// dann nimmt der Hub vom ELW nur noch hybride Anfragen.
#[tokio::test]
async fn erste_meldung_tauscht_pq_schluessel_und_danach_gilt_nur_hybrid() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let hub_i = identitaet_von(&hub).await;
    assert_eq!(
        pq_schluessel_am(&hub).await,
        Some(elw_i.oeffentlich_pq_b64())
    );
    assert_eq!(
        pq_schluessel_am(&elw).await,
        Some(hub_i.oeffentlich_pq_b64())
    );

    let body = meldung(lifeline_hub::instanz::PROTOKOLL);
    assert_eq!(
        melden_als(&hub, &elw_i, &hub_i.kennung, &body, false).await,
        StatusCode::UNAUTHORIZED,
        "kein Rückfall auf EdDSA"
    );
    assert_eq!(
        melden_als(&hub, &elw_i, &hub_i.kennung, &body, true).await,
        StatusCode::OK
    );
}

/// Eine Kopplung von vor LLH-2653 (ML-DSA-Schlüssel unbekannt) nimmt im Übergang `EdDSA`. Einen
/// gemeldeten Schlüssel übernimmt sie erst, wenn die Meldung selbst hybrid mit ihm signiert ist;
/// einen fremden nie.
#[tokio::test]
async fn alte_kopplung_bekommt_den_pq_schluessel_ueber_die_meldung() {
    let (hub, elw) = gekoppelt().await;
    let elw_i = identitaet_von(&elw).await;
    let hub_k = identitaet_von(&hub).await.kennung;
    sqlx::query("UPDATE instanz_kopplung SET gegenueber_schluessel_pq = NULL")
        .execute(&hub.pool)
        .await
        .unwrap();

    let mit_pq = |pq: String| {
        let mut v: Value =
            serde_json::from_slice(&meldung(lifeline_hub::instanz::PROTOKOLL)).unwrap();
        v["schluessel_pq"] = json!(pq);
        v.to_string().into_bytes()
    };
    let eigene = mit_pq(elw_i.oeffentlich_pq_b64());
    assert_eq!(
        melden_als(&hub, &elw_i, &hub_k, &eigene, false).await,
        StatusCode::OK
    );
    assert_eq!(
        pq_schluessel_am(&hub).await,
        None,
        "EdDSA belegt den Schlüssel nicht"
    );

    let fremd = Identitaet::from_parts("fremd", [7u8; 32]);
    let fremde = mit_pq(fremd.oeffentlich_pq_b64());
    assert_eq!(
        melden_als(&hub, &elw_i, &hub_k, &fremde, true).await,
        StatusCode::OK
    );
    assert_eq!(
        pq_schluessel_am(&hub).await,
        None,
        "nicht mit dem gemeldeten Schlüssel signiert"
    );

    assert_eq!(
        melden_als(&hub, &elw_i, &hub_k, &eigene, true).await,
        StatusCode::OK
    );
    assert_eq!(
        pq_schluessel_am(&hub).await,
        Some(elw_i.oeffentlich_pq_b64())
    );
    assert_eq!(
        melden_als(&hub, &elw_i, &hub_k, &eigene, false).await,
        StatusCode::UNAUTHORIZED,
        "danach kein Rückfall"
    );
}
