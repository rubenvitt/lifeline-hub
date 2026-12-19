//! Gemeinsame Helfer der Tests mit zwei gekoppelten Instanzen (LLH-1493): je Instanz eigene DB
//! und eigener HTTP-Server auf Loopback.

#![allow(dead_code)]

use crate::common;
use axum::http::StatusCode;
use lifeline_hub::auth::unterschrift::pruefen::test_authenticator::SoftwarePasskey;
use lifeline_hub::auth::unterschrift::repo as unterschrift;
use serde_json::{json, Value};

pub const RP: &str = "hub.example.org";
pub const ORIGIN: &str = "https://hub.example.org";

pub struct Instanz {
    pub app: axum::Router,
    pub pool: sqlx::SqlitePool,
    pub adresse: String,
    pub admin: String,
    pub _server: tokio::task::JoinHandle<()>,
    /// Nur bei [`instanz_tls`]: der Server, neu startbar mit neuem Zertifikat ([`zertifikat_neu`]).
    pub tls: Option<TlsServer>,
}

pub struct TlsServer {
    /// Hält den Port über den Neustart hinweg gebunden (LLH-2618): ein Duplikat des Lauschers,
    /// das der jeweils laufende Server nicht besitzt. Ein Port, der zwischen zwei Binds frei
    /// wird, kann in der Zwischenzeit an einen parallelen Test gehen (`AddrInUse`).
    lauscher: std::net::TcpListener,
    handle: std::sync::Mutex<axum_server::Handle<std::net::SocketAddr>>,
}

/// Ein Loopback-Lauscher auf freiem Port, fertig für [`tls_starten`]. Der Port bleibt gebunden,
/// bis der Lauscher (und jede Kopie per `try_clone`) fällt; nie freigeben und neu binden.
pub fn lauscher() -> std::net::TcpListener {
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    l.set_nonblocking(true).unwrap();
    l
}

/// Startet den Router per TLS auf dem schon gebundenen `lauscher` mit dem PEM-Paar; liefert
/// den Handle zum Beenden.
pub async fn tls_starten(
    app: axum::Router,
    lauscher: std::net::TcpListener,
    cert: String,
    key: String,
) -> axum_server::Handle<std::net::SocketAddr> {
    let config =
        axum_server::tls_rustls::RustlsConfig::from_pem(cert.into_bytes(), key.into_bytes())
            .await
            .unwrap();
    let handle = axum_server::Handle::new();
    let h = handle.clone();
    tokio::spawn(async move {
        axum_server::from_tcp_rustls(lauscher, config)
            .unwrap()
            .handle(h)
            .serve(app.into_make_service_with_connect_info::<std::net::SocketAddr>())
            .await
            .unwrap();
    });
    handle.listening().await.expect("TLS-Server lauscht");
    handle
}

pub async fn instanz() -> Instanz {
    let (app, pool) = common::setup_mit_pool().await;
    instanz_aus(app, pool).await
}

/// Eine Instanz aus einem fertigen Router (etwa mit eigenem Live-Verteiler).
pub async fn instanz_aus(app: axum::Router, pool: sqlx::SqlitePool) -> Instanz {
    lifeline_hub::auth::unterschrift::set_rp(RP.into(), ORIGIN.into());
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let adresse = format!("http://{}", listener.local_addr().unwrap());
    let router = app.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    Instanz {
        app,
        pool,
        adresse,
        admin,
        _server: server,
        tls: None,
    }
}

/// Eine Instanz, die selbst TLS spricht, mit einem selbstsignierten rcgen-Zertifikat (LLH-1497):
/// kein Betriebssystem vertraut ihm. Der Fingerabdruck steht wie nach dem Start in der DB.
pub async fn instanz_tls() -> Instanz {
    let (app, pool) = common::setup_mit_pool().await;
    lifeline_hub::auth::unterschrift::set_rp(RP.into(), ORIGIN.into());
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let (cert, key) =
        lifeline_hub::tls::rcgen_pem(&["localhost".into(), "127.0.0.1".into()]).unwrap();
    let fp = lifeline_hub::instanz::identitaet::tls_fingerabdruck_pem(cert.as_bytes()).unwrap();
    lifeline_hub::instanz::identitaet::save_tls_zertifikat(&pool, Some(&fp))
        .await
        .unwrap();
    let lauscher = lauscher();
    let addr = lauscher.local_addr().unwrap();
    let behalten = lauscher.try_clone().unwrap();
    let handle = tls_starten(app.clone(), lauscher, cert, key).await;
    Instanz {
        app,
        pool,
        adresse: format!("https://{addr}"),
        admin,
        _server: tokio::spawn(async {}),
        tls: Some(TlsServer {
            lauscher: behalten,
            handle: std::sync::Mutex::new(handle),
        }),
    }
}

/// Startet eine [`instanz_tls`] mit einem neuen Zertifikat neu (wie nach einem IP-Wechsel):
/// offene Verbindungen enden, der neue Fingerabdruck steht in der DB; liefert ihn. Der Port
/// bleibt dabei gebunden: Der neue Server übernimmt ein Duplikat desselben Lauschers.
pub async fn zertifikat_neu(i: &Instanz) -> String {
    let tls = i.tls.as_ref().expect("nur an instanz_tls");
    let alt = tls.handle.lock().unwrap().clone();
    alt.shutdown();
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    let (cert, key) =
        lifeline_hub::tls::rcgen_pem(&["localhost".into(), "127.0.0.1".into()]).unwrap();
    let fp = lifeline_hub::instanz::identitaet::tls_fingerabdruck_pem(cert.as_bytes()).unwrap();
    lifeline_hub::instanz::identitaet::save_tls_zertifikat(&i.pool, Some(&fp))
        .await
        .unwrap();
    let lauscher = tls.lauscher.try_clone().unwrap();
    let neu = tls_starten(i.app.clone(), lauscher, cert, key).await;
    *tls.handle.lock().unwrap() = neu;
    fp
}

/// Stellt an `aussteller` einen Code der Art „vor Ort“ aus; liefert ihn.
pub async fn code_vor_ort(aussteller: &Instanz) -> String {
    let (s, v) = common::anfrage_json(
        &aussteller.app,
        "POST",
        "/api/admin/instance/codes",
        &aussteller.admin,
        Some(&json!({"art": "vor_ort"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["art"], "vor_ort");
    v["code"].as_str().unwrap().to_string()
}

/// Löst `code` an `einloeser` mit der Adresse von `aussteller` ein; liefert Status und Antwort.
pub async fn einloesen(
    einloeser: &Instanz,
    aussteller: &Instanz,
    code: &str,
) -> (StatusCode, Value) {
    common::anfrage_json(
        &einloeser.app,
        "POST",
        "/api/admin/instance/redeem",
        &einloeser.admin,
        Some(&json!({"adresse": aussteller.adresse, "code": code})),
    )
    .await
}

/// Zwei ELW vor Ort: `elw1` stellt aus (TLS, selbstsigniert), `elw2` löst ein und meldet sich.
pub async fn vor_ort() -> (Instanz, Instanz) {
    let elw1 = instanz_tls().await;
    let elw2 = instanz().await;
    schluessel(&elw1).await;
    let code = code_vor_ort(&elw1).await;
    let (s, v) = einloesen(&elw2, &elw1, &code).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    (elw1, elw2)
}

pub async fn schluessel(i: &Instanz) {
    let p = SoftwarePasskey::new("a", [1u8; 32]);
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
            bezeichnung: "Stick A",
        },
    )
    .await
    .unwrap();
}

pub async fn koppeln(hub: &Instanz, elw: &Instanz) {
    common::referenzschema_vorwaermen().await;
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        &hub.admin,
        Some(&json!({"adresse": hub.adresse})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let code = v["code"].as_str().unwrap();
    let (s, v) = common::anfrage_json(
        &elw.app,
        "POST",
        "/api/admin/instance/redeem",
        &elw.admin,
        Some(&json!({"adresse": hub.adresse, "code": code})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
}

pub async fn gekoppelt() -> (Instanz, Instanz) {
    let hub = instanz().await;
    let elw = instanz().await;
    schluessel(&hub).await;
    koppeln(&hub, &elw).await;
    (hub, elw)
}

pub async fn melden(elw: &Instanz) {
    sqlx::query("UPDATE instanz_kopplung SET naechste_meldung_at = NULL")
        .execute(&elw.pool)
        .await
        .unwrap();
    lifeline_hub::instanz::melden::run_durchlauf(&elw.pool)
        .await
        .unwrap();
    // Eine gescheiterte Meldung zählt der Lauf still als Fehlversuch; im Testprotokoll steht der
    // Grund, sonst zeigt erst eine spätere Abfrage `RowNotFound` (LLH-2351).
    let fehler: Vec<Option<String>> = sqlx::query_scalar(
        "SELECT letzter_fehler FROM instanz_kopplung WHERE letzter_fehler IS NOT NULL",
    )
    .fetch_all(&elw.pool)
    .await
    .unwrap();
    for f in fehler.into_iter().flatten() {
        eprintln!("melden: Meldung gescheitert: {f}");
    }
}

pub async fn exec(pool: &sqlx::SqlitePool, sql: &str) {
    sqlx::query(sqlx::AssertSqlSafe(sql.to_string()))
        .execute(pool)
        .await
        .unwrap();
}

pub async fn eine<T>(pool: &sqlx::SqlitePool, sql: &str) -> T
where
    T: Send + Unpin + for<'r> sqlx::Decode<'r, sqlx::Sqlite> + sqlx::Type<sqlx::Sqlite>,
{
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql.to_string()))
        .fetch_one(pool)
        .await
        .unwrap()
}

pub async fn kopplung_elw(elw: &Instanz) -> Value {
    let (s, v) = common::anfrage(&elw.app, "GET", "/api/admin/instance", &elw.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v["kopplungen"][0].clone()
}

pub async fn lokale_id(elw: &Instanz, tabelle: &str, spalte: &str, wert: &str) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT id FROM {tabelle} WHERE {spalte} = ?"
    )))
    .bind(wert)
    .fetch_one(&elw.pool)
    .await
    .unwrap()
}

/// Legt ein Konto über die Benutzerverwaltung an (`common::benutzer_anlegen` kennt nur eine
/// Instanz je Testprozess).
pub async fn konto(i: &Instanz, name: &str) -> i64 {
    let (s, v) = common::anfrage_json(
        &i.app,
        "POST",
        "/api/users",
        &i.admin,
        Some(&json!({"anzeigename": name, "benutzername": name,
                     "passwort": format!("{name}-pw-123"), "org_rolle": "keine"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

/// Ein laufender Helfer am ELW mit Personenposition, wie die App sie schriebe (LLH-2162).
pub async fn elw_helfer_mit_position(elw: &Instanz) -> i64 {
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let person = common::stammpersonal_disponieren(&elw.app, &elw.admin, e, "Erika M.").await;
    let einheit = common::einheit_bilden(&elw.app, &elw.admin, e, "San-Trupp 2").await;
    let benutzer: i64 = eine(
        &elw.pool,
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, aktiv) \
         VALUES (1, 'Erika', 'helfer-erika', 'x', 1) RETURNING id",
    )
    .await;
    exec(
        &elw.pool,
        &format!(
            "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
             erstellt_von, laeuft_ab_at, helfer_zustand, anzeigename, einheit_id, person_id, \
             person_gewuenscht, ortungsgeraet) VALUES ({e}, {benutzer}, 'helfer', 'Erika', 1, \
             '2099-01-01 00:00:00', 'aktiv', 'Erika', {einheit}, {person}, 1, 1)"
        ),
    )
    .await;
    exec(
        &elw.pool,
        &format!(
            "UPDATE einsatz_personal SET lat = 50.1, lon = 8.6, position_quelle = 'helfer', \
             position_aktualisiert_at = datetime('now') WHERE id = {person}"
        ),
    )
    .await;
    person
}

pub async fn personen_lat(elw: &Instanz, person: i64) -> Option<f64> {
    eine(
        &elw.pool,
        &format!("SELECT lat FROM einsatz_personal WHERE id = {person}"),
    )
    .await
}

/// Ein ETB-Antrag, wie ihn eine Gegenstelle schickt, mit frei gewähltem Konto (LLH-2183).
pub fn etb_antrag(
    id: i64,
    kennung: &str,
    client_id: &str,
    konto: lifeline_hub::instanz::spiegel::paket::KontoAngabe,
) -> lifeline_hub::instanz::spiegel::paket::Antrag {
    lifeline_hub::instanz::spiegel::paket::Antrag {
        id,
        kennung: kennung.into(),
        art: "etb".into(),
        methode: "POST".into(),
        pfad_vorlage: "/api/incidents/{id}/etb".into(),
        pfad_parameter: Default::default(),
        daten: json!({ "typ": "meldung", "inhalt": client_id, "von": "Stab", "an": "EL",
                       "client_id": client_id }),
        konto,
        client_id: Some(client_id.into()),
        erfasst_at: "2026-11-30T10:00:00Z".into(),
        ursprung: Default::default(),
    }
}

/// Führt einen Antrag an `i` über die Kopplung der Art `art` aus und liefert die Quittung.
pub async fn antrag_ausfuehren(
    i: &Instanz,
    art: &str,
    meldend: bool,
    a: &lifeline_hub::instanz::spiegel::paket::Antrag,
) -> lifeline_hub::instanz::spiegel::paket::AntragQuittung {
    let id: i64 = sqlx::query_scalar("SELECT id FROM instanz_kopplung WHERE art = ?")
        .bind(art)
        .fetch_one(&i.pool)
        .await
        .unwrap();
    let kopplung = lifeline_hub::instanz::repo::load_kopplung(&i.pool, id)
        .await
        .unwrap();
    lifeline_hub::instanz::spiegel::antrag::ausfuehren(&i.pool, &i.app, &kopplung, meldend, a)
        .await
        .unwrap()
        .expect("Quittung")
}
