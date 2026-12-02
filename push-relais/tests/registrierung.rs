use axum::{
    body::Body,
    extract::ConnectInfo,
    http::{header, Request, StatusCode},
    Router,
};
use http_body_util::BodyExt;
mod gemeinsam;
use push_relais::{
    api::{router, RelaisState},
    client_ip::ClientIpSource,
    speicher::{self, Pruefung},
};
use sqlx::SqlitePool;
use std::net::SocketAddr;
use tower::ServiceExt;

async fn aufbau() -> (Router, SqlitePool) {
    let pool = speicher::oeffnen(":memory:").await.unwrap();
    let app = router(RelaisState::neu(
        pool.clone(),
        10,
        ClientIpSource::Peer,
        gemeinsam::apns_client("http://127.0.0.1:9"),
        600,
    ));
    (app, pool)
}

fn registrierung(ip: &str) -> Request<Body> {
    let mut req = Request::post("/v1/server")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(r#"{ "version": "1.0.0" }"#))
        .unwrap();
    let adresse: SocketAddr = format!("{ip}:4000").parse().unwrap();
    req.extensions_mut().insert(ConnectInfo(adresse));
    req
}

async fn json(antwort: axum::response::Response) -> serde_json::Value {
    let bytes = antwort.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap()
}

#[tokio::test]
async fn registrierung_liefert_zugang_und_speichert_nur_den_hash() {
    let (app, pool) = aufbau().await;
    let antwort = app.oneshot(registrierung("10.0.0.1")).await.unwrap();
    assert_eq!(antwort.status(), StatusCode::OK);
    let body = json(antwort).await;
    let id = body["server_id"].as_str().unwrap();
    let geheimnis = body["geheimnis"].as_str().unwrap();
    assert!(!id.is_empty() && !geheimnis.is_empty());

    let (hash,): (String,) = sqlx::query_as("SELECT geheimnis_hash FROM server WHERE id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_ne!(hash, geheimnis);
    assert_eq!(hash.len(), 64);
    let treffer: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM server WHERE geheimnis_hash = ?")
        .bind(geheimnis)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(treffer, 0);
}

#[tokio::test]
async fn pruefen_erkennt_gueltig_unbekannt_gesperrt() {
    let (_, pool) = aufbau().await;
    let z = speicher::registrieren(&pool, Some("a@b.de"), "1.0.0")
        .await
        .unwrap();
    assert_eq!(
        speicher::pruefen(&pool, &z.server_id, &z.geheimnis)
            .await
            .unwrap(),
        Pruefung::Gueltig
    );
    assert_eq!(
        speicher::pruefen(&pool, &z.server_id, "falsch")
            .await
            .unwrap(),
        Pruefung::Unbekannt
    );
    assert_eq!(
        speicher::pruefen(&pool, "gibt-es-nicht", &z.geheimnis)
            .await
            .unwrap(),
        Pruefung::Unbekannt
    );
    assert!(speicher::sperren(&pool, &z.server_id).await.unwrap());
    assert_eq!(
        speicher::pruefen(&pool, &z.server_id, &z.geheimnis)
            .await
            .unwrap(),
        Pruefung::Gesperrt
    );
    assert!(speicher::entsperren(&pool, &z.server_id).await.unwrap());
    assert_eq!(
        speicher::pruefen(&pool, &z.server_id, &z.geheimnis)
            .await
            .unwrap(),
        Pruefung::Gueltig
    );
    assert!(!speicher::sperren(&pool, "gibt-es-nicht").await.unwrap());
}

#[tokio::test]
async fn registrierungen_sind_je_ip_begrenzt() {
    let (app, _) = aufbau().await;
    for _ in 0..10 {
        let a = app
            .clone()
            .oneshot(registrierung("10.0.0.2"))
            .await
            .unwrap();
        assert_eq!(a.status(), StatusCode::OK);
    }
    let a = app
        .clone()
        .oneshot(registrierung("10.0.0.2"))
        .await
        .unwrap();
    assert_eq!(a.status(), StatusCode::TOO_MANY_REQUESTS);
    // Eine andere IP ist unberührt.
    let a = app.oneshot(registrierung("10.0.0.3")).await.unwrap();
    assert_eq!(a.status(), StatusCode::OK);
}

/// Review B-I2: hinter dem Proxy zählt der Eintrag, den der eigene Proxy anhängt, also der
/// rechte. Den linken setzt der Client selbst; mit ihm umginge jeder die Grenze.
#[tokio::test]
async fn hinter_proxy_zaehlt_der_rechte_forwarded_for_eintrag() {
    let pool = speicher::oeffnen(":memory:").await.unwrap();
    let app = router(RelaisState::neu(
        pool,
        1,
        ClientIpSource::SingleProxy,
        gemeinsam::apns_client("http://127.0.0.1:9"),
        600,
    ));
    let mit_xff = |xff: &str| {
        let mut r = registrierung("127.0.0.1");
        r.headers_mut()
            .insert("x-forwarded-for", xff.parse().unwrap());
        r
    };
    let a = app
        .clone()
        .oneshot(mit_xff("198.51.100.1, 203.0.113.5"))
        .await
        .unwrap();
    assert_eq!(a.status(), StatusCode::OK);
    // Ein anderer, vom Client gesetzter linker Eintrag ändert nichts.
    let a = app
        .clone()
        .oneshot(mit_xff("198.51.100.2, 203.0.113.5"))
        .await
        .unwrap();
    assert_eq!(a.status(), StatusCode::TOO_MANY_REQUESTS);
    let a = app.clone().oneshot(mit_xff("203.0.113.5")).await.unwrap();
    assert_eq!(a.status(), StatusCode::TOO_MANY_REQUESTS);
    let a = app.oneshot(mit_xff("203.0.113.6")).await.unwrap();
    assert_eq!(a.status(), StatusCode::OK);
}

/// LLH-2209: HAProxy (`option forwardfor`) hängt seine Zeile als eigene `X-Forwarded-For`-Zeile
/// an. Gezählt wird der letzte Eintrag aller Zeilen zusammen, nicht die Zeile des Clients.
#[tokio::test]
async fn hinter_proxy_zaehlt_die_letzte_forwarded_for_zeile() {
    let pool = speicher::oeffnen(":memory:").await.unwrap();
    let app = router(RelaisState::neu(
        pool,
        1,
        ClientIpSource::SingleProxy,
        gemeinsam::apns_client("http://127.0.0.1:9"),
        600,
    ));
    let mit_zeilen = |client: &str, proxy: &str| {
        let mut r = registrierung("127.0.0.1");
        r.headers_mut()
            .append("x-forwarded-for", client.parse().unwrap());
        r.headers_mut()
            .append("x-forwarded-for", proxy.parse().unwrap());
        r
    };
    let a = app
        .clone()
        .oneshot(mit_zeilen("1.2.3.4", "5.6.7.8"))
        .await
        .unwrap();
    assert_eq!(a.status(), StatusCode::OK);
    // Eine andere Zeile des Clients ändert nichts: die Grenze gilt für 5.6.7.8.
    let a = app
        .clone()
        .oneshot(mit_zeilen("1.2.3.5", "5.6.7.8"))
        .await
        .unwrap();
    assert_eq!(a.status(), StatusCode::TOO_MANY_REQUESTS);
    // Eine andere Proxy-Adresse ist unberührt.
    let a = app.oneshot(mit_zeilen("1.2.3.4", "5.6.7.9")).await.unwrap();
    assert_eq!(a.status(), StatusCode::OK);
}

fn cloudflare() -> ClientIpSource {
    ClientIpSource::TrustedProxies {
        proxies: vec!["10.0.1.0/24".parse().unwrap()],
        cdn: vec![
            "173.245.48.0/20".parse().unwrap(),
            "2a06:98c0::/29".parse().unwrap(),
        ],
    }
}

/// LLH-2080: Ein eigener Cloudflare Worker setzt `X-Forwarded-For` selbst und schickt aus einem
/// Cloudflare-Bereich. Gezählt wird der Worker; ein anderer linker Eintrag umgeht die Grenze nicht.
#[tokio::test]
async fn worker_kann_die_grenze_nicht_umgehen() {
    let pool = speicher::oeffnen(":memory:").await.unwrap();
    let app = router(RelaisState::neu(
        pool,
        1,
        cloudflare(),
        gemeinsam::apns_client("http://127.0.0.1:9"),
        600,
    ));
    let anfrage = |xff: &str| {
        let mut r = registrierung("10.0.1.5");
        r.headers_mut()
            .insert("x-forwarded-for", xff.parse().unwrap());
        r
    };
    let a = app
        .clone()
        .oneshot(anfrage("198.51.100.1, 2a06:98c0:3600::103, 173.245.48.10"))
        .await
        .unwrap();
    assert_eq!(a.status(), StatusCode::OK);
    let a = app
        .oneshot(anfrage("198.51.100.2, 2a06:98c0:3600::103, 173.245.48.11"))
        .await
        .unwrap();
    assert_eq!(a.status(), StatusCode::TOO_MANY_REQUESTS);
}

/// LLH-2080: hinter Cloudflare und Traefik zählt der Client, nicht der Cloudflare-Knoten. Der
/// linke, vom Client gesetzte Eintrag zählt nicht; eine Gegenstelle außerhalb der Liste zählt
/// selbst, ihr Header nicht.
#[tokio::test]
async fn hinter_cloudflare_zaehlt_die_adresse_des_clients() {
    let pool = speicher::oeffnen(":memory:").await.unwrap();
    let app = router(RelaisState::neu(
        pool,
        1,
        cloudflare(),
        gemeinsam::apns_client("http://127.0.0.1:9"),
        600,
    ));
    let anfrage = |gegenstelle: &str, xff: &str| {
        let mut r = registrierung(gegenstelle);
        r.headers_mut()
            .insert("x-forwarded-for", xff.parse().unwrap());
        r
    };
    let status = |a: axum::response::Response| a.status();
    let a = app
        .clone()
        .oneshot(anfrage(
            "10.0.1.5",
            "198.51.100.1, 203.0.113.7, 173.245.48.10",
        ))
        .await
        .unwrap();
    assert_eq!(status(a), StatusCode::OK);
    // Derselbe Client über einen anderen Knoten, mit anderem gefälschtem Eintrag.
    let a = app
        .clone()
        .oneshot(anfrage(
            "10.0.1.5",
            "198.51.100.2, 203.0.113.7, 173.245.48.11",
        ))
        .await
        .unwrap();
    assert_eq!(status(a), StatusCode::TOO_MANY_REQUESTS);
    // Ein anderer Client über denselben Knoten ist unberührt.
    let a = app
        .clone()
        .oneshot(anfrage("10.0.1.5", "203.0.113.8, 173.245.48.10"))
        .await
        .unwrap();
    assert_eq!(status(a), StatusCode::OK);
    // Eine fremde Gegenstelle zählt selbst, ihr Header nicht.
    let a = app
        .clone()
        .oneshot(anfrage("192.0.2.1", "203.0.113.9"))
        .await
        .unwrap();
    assert_eq!(status(a), StatusCode::OK);
    let a = app
        .clone()
        .oneshot(anfrage("192.0.2.1", "203.0.113.10"))
        .await
        .unwrap();
    assert_eq!(status(a), StatusCode::TOO_MANY_REQUESTS);
    let a = app
        .oneshot(anfrage("192.0.2.2", "203.0.113.9"))
        .await
        .unwrap();
    assert_eq!(status(a), StatusCode::OK);
}

/// Review B-I2, LLH-2209: IPv6 zählt je /56. Ein /64 hat jeder Anschluss und jeder VPS, ein /56
/// oft auch; je /64 gezählt, holte ein Anschluss sich mit 256 Netzen das 256-Fache.
#[tokio::test]
async fn ipv6_zaehlt_je_56er_netz() {
    let (app, _) = aufbau().await;
    // Zwei /64 aus demselben /56 (2001:db8:1:200::/56) teilen sich die Grenze.
    for i in 1..=5 {
        let a = app
            .clone()
            .oneshot(registrierung(&format!("[2001:db8:1:200::{i:x}]")))
            .await
            .unwrap();
        assert_eq!(a.status(), StatusCode::OK);
        let a = app
            .clone()
            .oneshot(registrierung(&format!("[2001:db8:1:2ff::{i:x}]")))
            .await
            .unwrap();
        assert_eq!(a.status(), StatusCode::OK);
    }
    let a = app
        .clone()
        .oneshot(registrierung("[2001:db8:1:280:ffff::1]"))
        .await
        .unwrap();
    assert_eq!(a.status(), StatusCode::TOO_MANY_REQUESTS);
    // Das benachbarte /56 ist unberührt.
    let a = app
        .oneshot(registrierung("[2001:db8:1:300::1]"))
        .await
        .unwrap();
    assert_eq!(a.status(), StatusCode::OK);
}

/// LLH-2209 (HUEL-05): Über alle Adressen zusammen gelten höchstens 60 Registrierungen je
/// Stunde; wer über viele Netze Zugänge sammelt, stößt an diese Grenze. Die 429 sagt mit
/// `Retry-After`, wann das Fenster endet.
#[tokio::test]
async fn registrierungen_sind_insgesamt_begrenzt() {
    let (app, pool) = aufbau().await;
    for i in 0..60 {
        let a = app
            .clone()
            .oneshot(registrierung(&format!("10.1.{}.{}", i / 200, i % 200 + 1)))
            .await
            .unwrap();
        assert_eq!(a.status(), StatusCode::OK, "Registrierung {i}");
    }
    let a = app
        .clone()
        .oneshot(registrierung("10.2.0.1"))
        .await
        .unwrap();
    assert_eq!(a.status(), StatusCode::TOO_MANY_REQUESTS);
    let warten: u64 = a.headers()[header::RETRY_AFTER]
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    assert!((1..=3600).contains(&warten), "Retry-After {warten}");
    let zahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM server")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(zahl, 60);
}

/// LLH-2209: Die Gesamtgrenze ist einstellbar, ihr Fenster läuft ab, und eine Abweisung wegen
/// der Gesamtgrenze verbraucht nichts von der Grenze der Adresse.
#[tokio::test]
async fn gesamtgrenze_der_registrierungen_ist_einstellbar_und_laeuft_ab() {
    let pool = speicher::oeffnen(":memory:").await.unwrap();
    let app = router(
        RelaisState::neu(
            pool,
            2,
            ClientIpSource::Peer,
            gemeinsam::apns_client("http://127.0.0.1:9"),
            600,
        )
        .mit_registrierungen_gesamt(2, std::time::Duration::from_millis(300)),
    );
    let status = |ip: &'static str| {
        let app = app.clone();
        async move { app.oneshot(registrierung(ip)).await.unwrap().status() }
    };
    assert_eq!(status("10.3.0.1").await, StatusCode::OK);
    assert_eq!(status("10.3.0.2").await, StatusCode::OK);
    assert_eq!(status("10.3.0.1").await, StatusCode::TOO_MANY_REQUESTS);
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    // Die abgewiesene Registrierung zählte nicht für 10.3.0.1: eine weitere ist frei.
    assert_eq!(status("10.3.0.1").await, StatusCode::OK);
    assert_eq!(status("10.3.0.1").await, StatusCode::TOO_MANY_REQUESTS);
}

fn registrierung_mit(body: String) -> Request<Body> {
    let mut req = Request::post("/v1/server")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body))
        .unwrap();
    let adresse: SocketAddr = "10.0.0.9:4000".parse().unwrap();
    req.extensions_mut().insert(ConnectInfo(adresse));
    req
}

/// Review B-I2: Körper und Felder der Registrierung sind klein begrenzt; ein Angreifer schreibt
/// sonst Megabytes je Aufruf in die Datenbank.
#[tokio::test]
async fn registrierung_begrenzt_koerper_und_felder() {
    let (app, pool) = aufbau().await;
    let status = |body: serde_json::Value| {
        let app = app.clone();
        async move {
            app.oneshot(registrierung_mit(body.to_string()))
                .await
                .unwrap()
                .status()
        }
    };
    assert_eq!(
        status(serde_json::json!({ "version": "1.0.0", "kontakt": "x".repeat(5000) })).await,
        StatusCode::PAYLOAD_TOO_LARGE
    );
    assert_eq!(
        status(serde_json::json!({ "version": "1.0.0", "kontakt": "x".repeat(201) })).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        status(serde_json::json!({ "version": "1.0.0", "kontakt": "a@b.de\nX-Boese: 1" })).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        status(serde_json::json!({ "version": "1".repeat(65) })).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        status(serde_json::json!({ "version": "" })).await,
        StatusCode::BAD_REQUEST
    );
    let zahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM server")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(zahl, 0, "nichts gespeichert");
    assert_eq!(
        status(serde_json::json!({ "version": "1".repeat(64), "kontakt": "x".repeat(200) })).await,
        StatusCode::OK
    );
}

/// Legt einen Zugang an und setzt Anlage, letzte Sendung und Sperre relativ zu jetzt
/// (SQLite-Modifikator wie `-8 days`), im gespeicherten Format.
async fn zugang_mit(
    pool: &SqlitePool,
    erstellt: &str,
    zuletzt: Option<&str>,
    gesperrt: bool,
) -> String {
    let z = speicher::registrieren(pool, None, "1.0.0").await.unwrap();
    sqlx::query(
        "UPDATE server SET erstellt_at = strftime('%Y-%m-%dT%H:%M:%SZ','now',?), \
         zuletzt_at = CASE WHEN ? IS NULL THEN NULL \
                      ELSE strftime('%Y-%m-%dT%H:%M:%SZ','now',?) END WHERE id = ?",
    )
    .bind(erstellt)
    .bind(zuletzt)
    .bind(zuletzt)
    .bind(&z.server_id)
    .execute(pool)
    .await
    .unwrap();
    if gesperrt {
        assert!(speicher::sperren(pool, &z.server_id).await.unwrap());
    }
    z.server_id
}

async fn gibt_es(pool: &SqlitePool, server_id: &str) -> bool {
    sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM server WHERE id = ?")
        .bind(server_id)
        .fetch_one(pool)
        .await
        .unwrap()
        == 1
}

/// LLH-2209 (HUEL-05): Ein Zugang ohne jede Sendung verfällt 7 Tage nach der Anlage, einer mit
/// Sendung 365 Tage nach der letzten. Gesperrte verfallen nie, sonst meldete sich ein gesperrter
/// Server nach dem Verfall einfach neu an. Aufgeräumt wird bei der nächsten Registrierung.
#[tokio::test]
async fn registrierung_raeumt_verfallene_zugaenge_auf() {
    let (app, pool) = aufbau().await;
    let ohne_8_tage = zugang_mit(&pool, "-8 days", None, false).await;
    let ohne_7_tage_1_h = zugang_mit(&pool, "-169 hours", None, false).await;
    let ohne_6_tage_23_h = zugang_mit(&pool, "-167 hours", None, false).await;
    let ohne_6_tage = zugang_mit(&pool, "-6 days", None, false).await;
    let zuletzt_366 = zugang_mit(&pool, "-800 days", Some("-366 days"), false).await;
    let zuletzt_364 = zugang_mit(&pool, "-800 days", Some("-364 days"), false).await;
    let zuletzt_gestern = zugang_mit(&pool, "-30 days", Some("-1 days"), false).await;
    let gesperrt_ohne = zugang_mit(&pool, "-400 days", None, true).await;
    let gesperrt_zuletzt = zugang_mit(&pool, "-800 days", Some("-400 days"), true).await;

    let a = app.oneshot(registrierung("10.0.0.4")).await.unwrap();
    assert_eq!(a.status(), StatusCode::OK);

    for (id, bleibt, name) in [
        (&ohne_8_tage, false, "ohne Sendung, 8 Tage"),
        (&ohne_7_tage_1_h, false, "ohne Sendung, 7 Tage 1 Stunde"),
        (&ohne_6_tage_23_h, true, "ohne Sendung, 6 Tage 23 Stunden"),
        (&ohne_6_tage, true, "ohne Sendung, 6 Tage"),
        (&zuletzt_366, false, "letzte Sendung vor 366 Tagen"),
        (&zuletzt_364, true, "letzte Sendung vor 364 Tagen"),
        (&zuletzt_gestern, true, "letzte Sendung gestern"),
        (&gesperrt_ohne, true, "gesperrt, ohne Sendung"),
        (
            &gesperrt_zuletzt,
            true,
            "gesperrt, letzte Sendung vor 400 Tagen",
        ),
    ] {
        assert_eq!(gibt_es(&pool, id).await, bleibt, "{name}");
    }
}

/// LLH-2209: Die Fristen sind einstellbar; `verfallene_loeschen` nennt die Zahl der gelöschten.
#[tokio::test]
async fn verfall_mit_eigenen_fristen() {
    let (_, pool) = aufbau().await;
    let ohne_2_tage = zugang_mit(&pool, "-2 days", None, false).await;
    let zuletzt_11_tage = zugang_mit(&pool, "-20 days", Some("-11 days"), false).await;
    let zuletzt_9_tage = zugang_mit(&pool, "-20 days", Some("-9 days"), false).await;
    let fristen = speicher::Fristen {
        ohne_sendung: std::time::Duration::from_secs(86_400),
        nach_letzter_sendung: std::time::Duration::from_secs(10 * 86_400),
    };
    assert_eq!(
        speicher::verfallene_loeschen(&pool, &fristen)
            .await
            .unwrap(),
        2
    );
    assert!(!gibt_es(&pool, &ohne_2_tage).await);
    assert!(!gibt_es(&pool, &zuletzt_11_tage).await);
    assert!(gibt_es(&pool, &zuletzt_9_tage).await);
}

#[tokio::test]
async fn status_nennt_die_version() {
    let (app, _) = aufbau().await;
    let antwort = app
        .oneshot(Request::get("/v1/status").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(antwort.status(), StatusCode::OK);
    assert_eq!(json(antwort).await["version"], env!("CARGO_PKG_VERSION"));
}
