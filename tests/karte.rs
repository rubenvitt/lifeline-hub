use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use axum::response::Response;
use lifeline_hub::app::{build_router, AppState};
use lifeline_hub::config::default_offline_katalog;
use lifeline_hub::live::LiveHub;
use std::io::Write;
use tower::ServiceExt; // oneshot

mod common;
use common::login_cookie;

async fn pool() -> sqlx::SqlitePool {
    // db::test_pool() liefert einen bereits migrierten Test-Pool (wie alle tests/*.rs).
    lifeline_hub::db::test_pool().await
}

/// Hält den Katalog dieses Testprozesses frei vom echten Vorgabe-Manifest (LLH-1546): Ein Test,
/// der `/katalog` abruft, füllte sonst den prozessweiten Cache mit gebauten Einträgen, und ein
/// parallel laufender Update-Test sähe ein echtes Update. `.invalid` löst nie auf, der Abruf
/// scheitert sofort. Erster Aufruf gewinnt (`OnceLock`), jeder App-Bau ruft es vorab.
fn katalog_ohne_netz() {
    lifeline_hub::karte::init_karte_config(lifeline_hub::karte::KarteConfig {
        offline_katalog_manifest_url: Some(
            "https://manifest.invalid/offline-katalog-manifest.json".into(),
        ),
        ..Default::default()
    });
}

/// Baut den Router um einen vorhandenen Pool. `karten_dir` ist für die hier getesteten Pfade
/// belanglos (Tiles nutzen absolute Pfade bzw. den Traversal-Guard) → Wegwerf-Tempverzeichnis.
fn app_mit_pool(pool: sqlx::SqlitePool) -> axum::Router {
    app_mit(pool, lifeline_hub::db::test_karten_dir())
}

/// Wie [`app_mit_pool`], mit eigenem `karten_dir`.
fn app_mit(pool: sqlx::SqlitePool, karten_dir: std::path::PathBuf) -> axum::Router {
    katalog_ohne_netz();
    build_router(AppState {
        karten_dir,
        ..common::test_state(&pool, &LiveHub::new())
    })
}

/// Sitzung des Start-Admins direkt im Pool, als Cookie (LLH-2200): Kartenkonfiguration und
/// Fachebenen verlangen Sitzung oder Lagebild-Link. Legt den Start-Admin an, falls er fehlt.
async fn sitzung(pool: &sqlx::SqlitePool) -> String {
    let admin: Option<i64> =
        sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'admin'")
            .fetch_optional(pool)
            .await
            .unwrap();
    let admin = match admin {
        Some(id) => id,
        None => {
            common::start_admin(pool).await;
            sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'admin'")
                .fetch_one(pool)
                .await
                .unwrap()
        }
    };
    let token = lifeline_hub::auth::session::anlegen(
        pool,
        admin,
        None,
        lifeline_hub::auth::provider::Anmeldeweg::Passwort,
    )
    .await
    .unwrap();
    format!("{}={token}", lifeline_hub::auth::session::SESSION_COOKIE)
}

/// Bootstrappt eine Org + Admin und liefert (Router, Admin-Session-Cookie).
async fn admin_app() -> (axum::Router, String) {
    katalog_ohne_netz();
    let (app, _pool) =
        common::setup_mit_state(|s| s.karten_dir = lifeline_hub::db::test_karten_dir()).await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    (app, cookie)
}

/// Schickt eine Anfrage; `cookie`/`body` optional (JSON-Body setzt Content-Type).
async fn anfrage(
    app: &axum::Router,
    method: &str,
    uri: &str,
    cookie: Option<&str>,
    body: Option<&str>,
) -> Response {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(c) = cookie {
        builder = builder.header(header::COOKIE, c);
    }
    let rumpf = match body {
        Some(j) => {
            builder = builder.header(header::CONTENT_TYPE, "application/json");
            Body::from(j.to_string())
        }
        None => Body::empty(),
    };
    app.clone()
        .oneshot(builder.body(rumpf).unwrap())
        .await
        .unwrap()
}

async fn json(res: Response) -> serde_json::Value {
    let bytes = to_bytes(res.into_body(), usize::MAX).await.unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

// ===== /api/map/offline/tiles/{z}/{x}/{y} + /api/map/config (eingefrorener Frontend-Vertrag) =====

// ===== /api/map/offline/tiles/{z}/{x}/{y} (MBTiles, LFH-195) =====

/// Schreibt eine Mini-MBTiles-Fixture: `tiles`-Tabelle mit genau einer Kachel bei
/// TMS (z=1, tile_column=0, tile_row=1) = XYZ (z=1, x=0, y=0). Eigener SCHREIBBARER Pool
/// (die Datei existiert noch nicht) — der Produktionscode liest sie nur read-only.
async fn schreibe_fixture_mbtiles(pfad: &std::path::Path, daten: &[u8]) {
    use sqlx::sqlite::SqliteConnectOptions;
    let opts = SqliteConnectOptions::new()
        .filename(pfad)
        .create_if_missing(true);
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(opts)
        .await
        .unwrap();
    sqlx::query(
        "CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB)",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO tiles VALUES (1, 0, 1, ?1)")
        .bind(daten)
        .execute(&pool)
        .await
        .unwrap();
    pool.close().await;
}

/// Registriert + aktiviert eine Offline-Karte mit `pfad` (relativ zum `karten_dir`), sodass
/// `repo::aktive_offline_karte_pfad` sie liefert (Status wird von `registriere_offline_karte`
/// bereits als `bereit` angelegt).
async fn registriere_und_aktiviere(pool: &sqlx::SqlitePool, pfad: &str, format: &str) -> i64 {
    use lifeline_hub::karte::registry::repo;
    let karte = repo::registriere_offline_karte(
        pool,
        &repo::OfflineKarteEingabe {
            name: "Test-Shortbread".into(),
            pfad: pfad.into(),
            quell_url: None,
            lizenz: Some("© Test".into()),
            kachel_schema: "shortbread".into(),
            format: format.into(),
            sortier: 0,
        },
    )
    .await
    .unwrap();
    repo::aktiviere_offline_karte(pool, karte.id).await.unwrap();
    karte.id
}

#[tokio::test]
async fn offline_tiles_liefert_gzip_mvt_mit_tms_flip() {
    let pool = pool().await;
    let dir = tempfile::tempdir().unwrap();
    let dateiname = "karte-1.mbtiles";
    schreibe_fixture_mbtiles(&dir.path().join(dateiname), &[0xAB, 0xCD]).await;
    registriere_und_aktiviere(&pool, dateiname, "pbf").await;

    let app = app_mit(pool, dir.path().to_path_buf());

    // Vorhandene Kachel: XYZ (z=1,x=0,y=0) -> TMS row = (2^1-1)-0 = 1 -> Treffer.
    let req = Request::builder()
        .uri("/api/map/offline/tiles/1/0/0")
        .body(Body::empty())
        .unwrap();
    let res = app.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        res.headers().get(header::CONTENT_TYPE).unwrap(),
        "application/x-protobuf"
    );
    assert_eq!(res.headers().get(header::CONTENT_ENCODING).unwrap(), "gzip");
    let bytes = to_bytes(res.into_body(), usize::MAX).await.unwrap();
    assert_eq!(&bytes[..], &[0xAB, 0xCD]);

    // Fehlende Kachel -> 204.
    let req = Request::builder()
        .uri("/api/map/offline/tiles/1/1/1")
        .body(Body::empty())
        .unwrap();
    let res = app.oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn offline_tiles_raster_liefert_png_ohne_gzip_und_config_meldet_raster() {
    // LFH-185: eine aktive Raster-Karte (format='png') wird als image/png OHNE Content-Encoding
    // serviert, und /config gröbert das Format zu 'raster' (Frontend-Style-Wahl).
    let pool = pool().await;
    let dir = tempfile::tempdir().unwrap();
    let dateiname = "karte-1.mbtiles";
    // Blob mit PNG-Signatur — der Inhalt ist für die Header-Logik irrelevant (die kommt aus der
    // DB-format-Spalte), die Signatur hält es aber ehrlich.
    let png: &[u8] = &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01];
    schreibe_fixture_mbtiles(&dir.path().join(dateiname), png).await;
    registriere_und_aktiviere(&pool, dateiname, "png").await;

    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, dir.path().to_path_buf());

    // Raster-Kachel: image/png, KEIN gzip, Blob round-trippt.
    let req = Request::builder()
        .uri("/api/map/offline/tiles/1/0/0")
        .body(Body::empty())
        .unwrap();
    let res = app.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        res.headers().get(header::CONTENT_TYPE).unwrap(),
        "image/png"
    );
    assert!(
        res.headers().get(header::CONTENT_ENCODING).is_none(),
        "Raster-Blob trägt KEIN Content-Encoding (nicht gzip)"
    );
    let bytes = to_bytes(res.into_body(), usize::MAX).await.unwrap();
    assert_eq!(&bytes[..], png);

    // /config meldet offline_format='raster'.
    let req = Request::builder()
        .uri("/api/map/config")
        .header(header::COOKIE, &cookie)
        .body(Body::empty())
        .unwrap();
    let cfg = app.oneshot(req).await.unwrap();
    let v = json(cfg).await;
    assert_eq!(v["offline_format"].as_str(), Some("raster"));
}

#[tokio::test]
async fn offline_tiles_ohne_aktive_karte_liefert_204() {
    let pool = pool().await; // leere offline-Tabelle
    let app = app_mit_pool(pool);
    let req = Request::builder()
        .uri("/api/map/offline/tiles/1/0/0")
        .body(Body::empty())
        .unwrap();
    let res = app.oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn offline_tiles_ungueltiges_z_liefert_204_ohne_panic() {
    // z=99 würde `lies_tile`s `1i64 << z`-TMS-Flip absurd überlaufen lassen (Debug-Panic /
    // Release-Maskierung) — der Range-Guard muss VOR reader_fuer/lies_tile greifen. Mit einer
    // registrierten + aktiven Karte, damit der Guard tatsächlich geprüft wird (nicht nur der
    // frühere "keine aktive Karte"-204-Pfad).
    let pool = pool().await;
    let dir = tempfile::tempdir().unwrap();
    let dateiname = "karte-1.mbtiles";
    schreibe_fixture_mbtiles(&dir.path().join(dateiname), &[0xAB, 0xCD]).await;
    registriere_und_aktiviere(&pool, dateiname, "pbf").await;

    let app = app_mit(pool, dir.path().to_path_buf());
    let req = Request::builder()
        .uri("/api/map/offline/tiles/99/0/0")
        .body(Body::empty())
        .unwrap();
    let res = app.oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn config_endpoint_meldet_verfuegbarkeit() {
    let pool = pool().await;
    sqlx::query(
        "INSERT INTO karte_online_quelle (name, url, typ, attribution, sortier, aktiv) \
         VALUES (?, ?, 'vektor', ?, 0, 1)",
    )
    .bind("Online")
    .bind("https://tiles.example/style.json")
    .bind("© Test")
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO karte_offline_karte (name, pfad, status, aktiv_basemap) \
         VALUES ('DE', '/irrelevant.pmtiles', 'bereit', 1)",
    )
    .execute(&pool)
    .await
    .unwrap();

    let cookie = sitzung(&pool).await;
    let app = app_mit_pool(pool);
    let req = Request::builder()
        .uri("/api/map/config")
        .header(header::COOKIE, &cookie)
        .body(Body::empty())
        .unwrap();
    let res = app.oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["offline_verfuegbar"].as_bool(), Some(true));
    // offline_tiles_url ist jetzt REGION-ADRESSIERT (LFH-188, Kompat = erste sichtbare Region):
    // /api/map/offline/{id}/tiles/{z}/{x}/{y}?v=<Token> — Token dynamisch, id dynamisch.
    let offline_tiles_url = v["offline_tiles_url"].as_str().unwrap();
    assert!(
        offline_tiles_url.starts_with("/api/map/offline/")
            && offline_tiles_url.contains("/tiles/{z}/{x}/{y}?v="),
        "region-adressierte offline_tiles_url mit Cache-Bust-Token erwartet, war: {offline_tiles_url}"
    );
    // offline_regionen ist die Quelle der Wahrheit (LFH-188): genau die eine bereite Region, maxzoom 14.
    let regionen = v["offline_regionen"].as_array().unwrap();
    assert_eq!(regionen.len(), 1, "genau die eine bereite Region");
    assert_eq!(
        regionen[0]["maxzoom"].as_u64(),
        Some(14),
        "Regional-Pack maxzoom 14"
    );
    assert!(regionen[0]["tiles_url"]
        .as_str()
        .unwrap()
        .contains("/tiles/{z}/{x}/{y}?v="));
    assert_eq!(
        v["online_styles"][0]["url"].as_str(),
        Some("https://tiles.example/style.json")
    );
    assert_eq!(v["online_styles"][0]["typ"].as_str(), Some("vektor"));
}

/// Der statische `welt`-Tile-Pfad muss VOR der dynamischen `{karte_id}`-Route greifen (LFH-207) —
/// sonst würde „welt" am i64-Extractor scheitern (400) und die eingebettete Welt-Übersicht nie laden.
/// Ohne eingebettetes/extrahiertes Asset liefert der Handler `204` (Datei fehlt), NICHT `400`.
#[tokio::test]
async fn welt_tiles_route_greift_und_ist_204_ohne_asset() {
    let pool = pool().await;
    let app = app_mit_pool(pool);
    let req = Request::builder()
        .uri("/api/map/offline/world/tiles/2/1/1")
        .body(Body::empty())
        .unwrap();
    let res = app.oneshot(req).await.unwrap();
    assert_eq!(
        res.status(),
        StatusCode::NO_CONTENT,
        "welt-Route muss greifen (204 ohne Asset), nicht 400 am karte_id-Extractor"
    );
}

#[tokio::test]
async fn config_endpoint_blind_modus_ohne_konfiguration() {
    let pool = pool().await; // leere Registry → Karte startet blind
    let cookie = sitzung(&pool).await;
    let app = app_mit_pool(pool);
    let req = Request::builder()
        .uri("/api/map/config")
        .header(header::COOKIE, &cookie)
        .body(Body::empty())
        .unwrap();
    let res = app.oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["offline_verfuegbar"].as_bool(), Some(false));
    assert!(v["offline_tiles_url"].is_null());
    assert!(v["online_styles"].as_array().unwrap().is_empty());
}

/// Wie `app_mit_pool`, aber mit konfiguriertem karten-service (URL+Token) — für den
/// `karten_bau_verfuegbar`-Test (LFH-203). Die URL zeigt absichtlich ins Leere (127.0.0.1:1):
/// der Config-Handler prüft nur Anwesenheit, ruft den Service NICHT auf.
fn app_mit_pool_und_karten_service(pool: sqlx::SqlitePool) -> axum::Router {
    build_router(AppState {
        karten_service_url: Some("http://127.0.0.1:1".into()),
        karten_service_token: Some("t".into()),
        karten_dir: lifeline_hub::db::test_karten_dir(),
        ..common::test_state(&pool, &LiveHub::new())
    })
}

#[tokio::test]
async fn config_endpoint_meldet_karten_bau_verfuegbar_mit_service_konfiguration() {
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit_pool_und_karten_service(pool);
    let req = Request::builder()
        .uri("/api/map/config")
        .header(header::COOKIE, &cookie)
        .body(Body::empty())
        .unwrap();
    let res = app.oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["karten_bau_verfuegbar"].as_bool(), Some(true));
}

#[tokio::test]
async fn config_endpoint_meldet_karten_bau_nicht_verfuegbar_ohne_service_konfiguration() {
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit_pool(pool); // Standard-Helfer: karten_service_url/-token beide None
    let req = Request::builder()
        .uri("/api/map/config")
        .header(header::COOKIE, &cookie)
        .body(Body::empty())
        .unwrap();
    let res = app.oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["karten_bau_verfuegbar"].as_bool(), Some(false));
}

#[tokio::test]
async fn offline_registrieren_lehnt_absolute_und_traversal_pfade_ab() {
    // Pfade müssen relativ zum verwalteten karten_dir sein. Absolute/Traversal-Pfade würden über
    // den UNAUTHENTIFIZIERTEN Tile-Endpunkt beliebige Server-Dateien exponieren → schon bei der
    // Registrierung ablehnen (Primärschutz).
    let (app, cookie) = admin_app().await;
    for boese in [
        r#"{"name":"Abs","pfad":"/etc/passwd"}"#,
        r#"{"name":"Trav","pfad":"../geheim.pmtiles"}"#,
    ] {
        let res = anfrage(
            &app,
            "POST",
            "/api/map/offline-maps",
            Some(&cookie),
            Some(boese),
        )
        .await;
        assert_eq!(
            res.status(),
            StatusCode::BAD_REQUEST,
            "böser Pfad bei Registrierung abgelehnt: {boese}"
        );
    }
}

#[tokio::test]
async fn offline_tiles_lehnt_absoluten_pfad_in_db_ab() {
    // Defense-in-Depth: selbst wenn ein absoluter Pfad direkt in der DB landet (Umgehung der
    // Handler-Validierung), liefert offline_tiles() ihn NICHT über den unauthentifizierten
    // Endpunkt aus (kein Info-Leak/Blob-Zugriff auf beliebige Server-Dateien).
    let pool = pool().await;
    let mut datei = tempfile::NamedTempFile::new().unwrap();
    datei.write_all(b"GEHEIM").unwrap();
    let abs = datei.path().to_string_lossy().to_string();
    sqlx::query(
        "INSERT INTO karte_offline_karte (name, pfad, status, aktiv_basemap) \
         VALUES (?, ?, 'bereit', 1)",
    )
    .bind("Boese")
    .bind(&abs)
    .execute(&pool)
    .await
    .unwrap();
    let app = app_mit_pool(pool);
    let res = anfrage(&app, "GET", "/api/map/offline/tiles/1/0/0", None, None).await;
    assert_eq!(
        res.status(),
        StatusCode::NO_CONTENT,
        "absoluter Pfad wird nicht ausgeliefert"
    );
    drop(datei);
}

// ===== /api/map/overlays =====

#[tokio::test]
async fn fachebenen_unbekannte_quelle_ist_400() {
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit_pool(pool);
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/gibtsnicht",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
}

/// Die Autobahn-Ebene (LFH-80) ist eine BEKANNTE Quelle — der Aggregator darf sie nicht
/// als Tippfehler abweisen. Geprüft wird hermetisch über den Cache: ein vorgelegter
/// Eintrag beantwortet die Anfrage, ohne dass 334 Abrufe gegen die echte Autobahn-API
/// laufen. Ein Test, der die Quelle live zöge, hinge ~25 s am Netz und wäre in der CI
/// eine Wackelstelle statt einer Aussage.
#[tokio::test]
async fn fachebenen_autobahn_liefert_gecachte_antwort() {
    use lifeline_hub::karte::typen::FachebeneAntwort;
    let dir = lifeline_hub::db::test_karten_dir();
    let cache = lifeline_hub::cache_db::cache_pool(&dir).await.unwrap();
    let gecacht = FachebeneAntwort::ok(
        "autobahn",
        "Autobahn GmbH des Bundes",
        None,
        serde_json::json!({ "type": "FeatureCollection", "features": [
            { "type": "Feature",
              "geometry": { "type": "Point", "coordinates": [6.86, 50.98] },
              "properties": { "titel": "A1 | AK Köln-Nord", "kategorie": "webcam" } }
        ]}),
    );
    lifeline_hub::karte::cache::setze(&cache, "autobahn", &gecacht).await;

    let pool = pool().await;

    let cookie = sitzung(&pool).await;

    let app = app_mit(pool, dir);
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/autobahn",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v: serde_json::Value =
        serde_json::from_slice(&to_bytes(res.into_body(), usize::MAX).await.unwrap()).unwrap();
    assert_eq!(v["quelle"], "autobahn");
    assert_eq!(v["status"], "ok");
    // Die Pflicht-Attribution des Tickets geht unverändert an den Client.
    assert_eq!(v["attribution"], "Autobahn GmbH des Bundes");
    assert_eq!(
        v["features"]["features"][0]["properties"]["kategorie"],
        "webcam"
    );
}

// ===== Bedingte Anfragen am Fachebenen-Endpunkt (LFH-594) =====

/// GET mit `If-None-Match` — der Browser schickt ihn selbst, sobald er eine Antwort mit ETag
/// im HTTP-Cache hält.
async fn anfrage_bedingt(app: &axum::Router, cookie: &str, uri: &str, etag: &str) -> Response {
    app.clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(uri)
                .header(header::COOKIE, cookie)
                .header(header::IF_NONE_MATCH, etag)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
}

fn autobahn_stand(titel: &str) -> lifeline_hub::karte::typen::FachebeneAntwort {
    lifeline_hub::karte::typen::FachebeneAntwort::ok(
        "autobahn",
        "Autobahn GmbH des Bundes",
        None,
        serde_json::json!({ "type": "FeatureCollection", "features": [
            { "type": "Feature",
              "geometry": { "type": "Point", "coordinates": [6.86, 50.98] },
              "properties": { "titel": titel, "kategorie": "baustelle" } }
        ]}),
    )
}

fn etag_aus(res: &Response) -> String {
    res.headers()
        .get(header::ETAG)
        .expect("Fachebenen-Antwort trägt einen ETag")
        .to_str()
        .unwrap()
        .to_string()
}

/// Kern von LFH-594: der zweite Abruf ohne neuen Stand kostet keinen Body. Erst damit darf
/// `pollMs` unter die TTL, ohne die 1,3 MB der Autobahn-Ebene je Poll neu zu übertragen.
#[tokio::test]
async fn fachebenen_zweiter_abruf_ohne_neuen_stand_ist_304_ohne_body() {
    let dir = lifeline_hub::db::test_karten_dir();
    let cache = lifeline_hub::cache_db::cache_pool(&dir).await.unwrap();
    assert!(lifeline_hub::karte::cache::setze(&cache, "autobahn", &autobahn_stand("A1")).await);
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, dir);

    let erst = anfrage(
        &app,
        "GET",
        "/api/map/overlays/autobahn",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(erst.status(), StatusCode::OK);
    let etag = etag_aus(&erst);
    // Der Browser darf speichern, muss aber jedes Mal fragen — sonst sähe ein Poll den neuen
    // Stand erst nach einer geratenen Frische. `private`: kein geteilter Proxy-Cache dazwischen.
    assert_eq!(
        erst.headers().get(header::CACHE_CONTROL).unwrap(),
        "private, no-cache"
    );

    let zweit = anfrage_bedingt(&app, &cookie, "/api/map/overlays/autobahn", &etag).await;
    assert_eq!(zweit.status(), StatusCode::NOT_MODIFIED);
    assert_eq!(etag_aus(&zweit), etag, "304 wiederholt den gültigen ETag");
    let rumpf = to_bytes(zweit.into_body(), usize::MAX).await.unwrap();
    assert!(rumpf.is_empty(), "304 überträgt keinen Body");
}

/// Gegenprobe: ein neu geschriebener Stand ändert den ETag, und der nächste Abruf mit dem
/// alten ETag bekommt 200 mit den neuen Daten — kein 304 auf veraltetem Stand.
#[tokio::test]
async fn fachebenen_neuer_stand_aendert_etag_und_liefert_200() {
    let dir = lifeline_hub::db::test_karten_dir();
    let cache = lifeline_hub::cache_db::cache_pool(&dir).await.unwrap();
    assert!(lifeline_hub::karte::cache::setze(&cache, "autobahn", &autobahn_stand("A1")).await);
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, dir);

    let alt = etag_aus(
        &anfrage(
            &app,
            "GET",
            "/api/map/overlays/autobahn",
            Some(&cookie),
            None,
        )
        .await,
    );
    assert!(lifeline_hub::karte::cache::setze(&cache, "autobahn", &autobahn_stand("A3")).await);

    let res = anfrage_bedingt(&app, &cookie, "/api/map/overlays/autobahn", &alt).await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_ne!(etag_aus(&res), alt, "neuer Stand, neuer ETag");
    let v = json(res).await;
    assert_eq!(v["features"]["features"][0]["properties"]["titel"], "A3");
}

/// Ein komprimierender Vorschaltserver (nginx, Traefik) macht aus einem starken einen
/// schwachen ETag; der Browser schickt dann `W/"…"` zurück. `If-None-Match` vergleicht
/// schwach (RFC 9110 §13.1.2) — sonst wäre hinter einem solchen Proxy jeder Poll ein 200.
#[tokio::test]
async fn fachebenen_304_auch_bei_schwachem_etag_des_vorschaltservers() {
    let dir = lifeline_hub::db::test_karten_dir();
    let cache = lifeline_hub::cache_db::cache_pool(&dir).await.unwrap();
    assert!(lifeline_hub::karte::cache::setze(&cache, "autobahn", &autobahn_stand("A1")).await);
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, dir);

    let etag = etag_aus(
        &anfrage(
            &app,
            "GET",
            "/api/map/overlays/autobahn",
            Some(&cookie),
            None,
        )
        .await,
    );
    let res = anfrage_bedingt(
        &app,
        &cookie,
        "/api/map/overlays/autobahn",
        &format!("W/{etag}"),
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_MODIFIED);
}

/// Gegenprobe zur Zeile darüber: ohne `bbox` ist NUR kritis ein 400 — die Autobahn-Ebene
/// ist nicht bbox-abhängig. Ohne dieses Paar bliebe der Test oben auch dann grün, wenn die
/// Quelle versehentlich in den bbox-Zweig geriete.
#[tokio::test]
async fn fachebenen_kritis_ohne_bbox_ist_400() {
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit_pool(pool);
    let res = anfrage(&app, "GET", "/api/map/overlays/kritis", Some(&cookie), None).await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
}

/// KRITIS (LFH-83) antwortet aus dem Extrakt-Bestand in der Cache-DB. Router und Cache-Pool
/// teilen sich ein Karten-Verzeichnis, damit der Test den Bestand vorher setzen kann.
async fn kritis_app() -> (axum::Router, sqlx::SqlitePool, String) {
    let karten_dir = lifeline_hub::db::test_karten_dir();
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, karten_dir.clone());
    let cache = lifeline_hub::cache_db::cache_pool(&karten_dir)
        .await
        .unwrap();
    (app, cache, cookie)
}

/// Ganz Deutschland war bis LFH-83 ein 400 („bbox zu groß") — jetzt eine Antwort.
#[tokio::test]
async fn fachebenen_kritis_deutschland_ist_kein_400() {
    let (app, _, cookie) = kritis_app().await;
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/kritis?bbox=5.8,47.2,15.1,55.1",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
}

#[tokio::test]
async fn fachebenen_kritis_kaputte_bbox_ist_400() {
    let (app, _, cookie) = kritis_app().await;
    for bbox in ["1,2,3", "7,50,6,51", "a,b,c,d", "0,-95,1,1"] {
        let res = anfrage(
            &app,
            "GET",
            &format!("/api/map/overlays/kritis?bbox={bbox}"),
            Some(&cookie),
            None,
        )
        .await;
        assert_eq!(res.status(), StatusCode::BAD_REQUEST, "bbox {bbox}");
    }
}

/// Ohne importierten Bestand (Aufwärmphase, Import abgeschaltet) ist die Ebene offline —
/// und zwar ohne Netzzugriff: früher hätte derselbe Aufruf Overpass gefragt.
#[tokio::test]
async fn fachebenen_kritis_ohne_bestand_offline() {
    let (app, _, cookie) = kritis_app().await;
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/kritis?bbox=6.9,50.9,7.0,51.0",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["status"], "offline");
    assert_eq!(v["features"]["features"].as_array().unwrap().len(), 0);
    // LFH-591: ohne Stand kein Abrufzeitpunkt — der Schlüssel fehlt, statt `null` zu sein.
    assert!(!v.as_object().unwrap().contains_key("abgerufen"), "{v}");
}

#[tokio::test]
async fn fachebenen_kritis_aus_dem_bestand() {
    use lifeline_hub::karte::kritis::{bestand, extrakt::KritisObjekt};
    let (app, cache, cookie) = kritis_app().await;
    let objekt = KritisObjekt {
        osm_typ: "node",
        osm_id: 1,
        lon: 6.95,
        lat: 50.94,
        kategorie: "krankenhaus".into(),
        properties: serde_json::json!({ "titel": "Uniklinik", "kategorie": "krankenhaus" }),
    };
    let meta = bestand::ImportMeta {
        stand: "2026-09-20T20:21:44+00:00".into(),
        quelle_url: "https://download.geofabrik.de/europe/germany-latest.osm.pbf".into(),
        last_modified: None,
        etag: None,
        importiert_at: 0,
        anzahl: 1,
    };
    bestand::ersetze_bestand(&cache, &[objekt], &meta)
        .await
        .unwrap();

    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/kritis?bbox=6.9,50.9,7.0,51.0",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["quelle"], "kritis");
    assert_eq!(v["status"], "ok");
    assert_eq!(v["stand"], "2026-09-20T20:21:44+00:00");
    // LFH-591: der letzte Abgleich (`importiert_at` = 0), getrennt vom Extrakt-Stand.
    assert_eq!(v["abgerufen"], "1970-01-01T00:00:00Z");
    assert_eq!(v["attribution"], "© OpenStreetMap-Beitragende (ODbL)");
    assert_eq!(
        v["features"]["features"][0]["properties"]["titel"],
        "Uniklinik"
    );
}

/// LFH-591: ein Stand aus dem Cache nennt den Zeitpunkt SEINES Abrufs, nicht den der Anfrage —
/// Status `ok`, HTTP 200. Frisch im Sinne der TTL, damit kein Hintergrundabruf ans Netz geht; das
/// Alter steckt im gespeicherten Feld.
#[tokio::test]
async fn fachebenen_gecachter_stand_nennt_seinen_abrufzeitpunkt() {
    use lifeline_hub::karte::typen::FachebeneAntwort;
    let dir = lifeline_hub::db::test_karten_dir();
    let cache = lifeline_hub::cache_db::cache_pool(&dir).await.unwrap();
    let gecacht = FachebeneAntwort {
        abgerufen: Some("2026-09-28T08:15:00Z".into()),
        ..FachebeneAntwort::ok(
            "autobahn",
            "Autobahn GmbH des Bundes",
            None,
            serde_json::json!({ "type": "FeatureCollection", "features": [
                { "type": "Feature",
                  "geometry": { "type": "Point", "coordinates": [6.86, 50.98] },
                  "properties": { "titel": "A1", "kategorie": "webcam" } }
            ]}),
        )
    };
    lifeline_hub::karte::cache::setze(&cache, "autobahn", &gecacht).await;

    let pool = pool().await;

    let cookie = sitzung(&pool).await;

    let app = app_mit(pool, dir);
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/autobahn",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["status"], "ok");
    assert_eq!(v["abgerufen"], "2026-09-28T08:15:00Z");
}

/// Die Hochwasser-Ebene (LFH-77) muss im Quellen-`match` der Route stehen — sonst
/// antwortet sie „Unbekannte Quelle" (400), obwohl Adapter und Frontend-Eintrag da sind.
///
/// Der Fachebenen-Cache wird VORHER gefüllt: `liefere_mit_swr` liefert einen frischen
/// Eintrag ohne jeden Netzzugriff. So pinnt der Test zugleich den Cache-Schlüssel und
/// bleibt netzunabhängig — ein Test, der die echte LHP-Seite abruft, wäre beim ersten
/// Ausfall des Portals rot, ohne dass etwas am Code falsch wäre.
#[tokio::test]
async fn fachebenen_hochwasser_wird_bedient() {
    use lifeline_hub::karte::typen::FachebeneAntwort;
    let karten_dir = lifeline_hub::db::test_karten_dir();
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, karten_dir.clone());
    let cache_pool = lifeline_hub::cache_db::cache_pool(&karten_dir)
        .await
        .unwrap();
    let gesetzt = FachebeneAntwort::ok(
        "hochwasser",
        "Testattribution",
        None,
        serde_json::json!({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "geometry": { "type": "Point", "coordinates": [8.0, 50.0] },
                "properties": { "titel": "Testpegel", "klasse": "gross" }
            }]
        }),
    );
    lifeline_hub::karte::cache::setze(&cache_pool, "hochwasser", &gesetzt).await;

    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/hochwasser",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["quelle"], "hochwasser");
    assert_eq!(v["status"], "ok");
    assert_eq!(v["features"]["features"].as_array().unwrap().len(), 1);
}

/// Die Luftqualitäts-Ebene (LFH-79) muss im Quellen-`match` der Route stehen. Muster wie
/// bei Hochwasser: Cache vorbefüllt, damit der Test Route UND Cache-Schlüssel pinnt, ohne
/// die UBA-API zu erreichen.
#[tokio::test]
async fn fachebenen_luftqualitaet_wird_bedient() {
    use lifeline_hub::karte::typen::FachebeneAntwort;
    let karten_dir = lifeline_hub::db::test_karten_dir();
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, karten_dir.clone());
    let cache_pool = lifeline_hub::cache_db::cache_pool(&karten_dir)
        .await
        .unwrap();
    let gesetzt = FachebeneAntwort::ok(
        "luftqualitaet",
        "Umweltbundesamt",
        Some("2026-09-21T09:00:00+01:00".into()),
        serde_json::json!({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "geometry": { "type": "Point", "coordinates": [13.06, 52.39] },
                "properties": { "titel": "Potsdam-Zentrum", "klasse": "maessig" }
            }]
        }),
    );
    lifeline_hub::karte::cache::setze(&cache_pool, "luftqualitaet", &gesetzt).await;

    // Ohne `bbox` — die Ebene ist nicht bbox-abhängig, anders als kritis (Gegenprobe oben).
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/luftqualitaet",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["quelle"], "luftqualitaet");
    assert_eq!(v["status"], "ok");
    assert_eq!(v["attribution"], "Umweltbundesamt");
    assert_eq!(v["stand"], "2026-09-21T09:00:00+01:00");
    assert_eq!(v["features"]["features"].as_array().unwrap().len(), 1);
}

/// Die ODL-Ebene (LFH-78) steht im Quellen-`match` und liest den Cache-Schlüssel `odl`.
/// Muster und Begründung für das Vorbefüllen wie bei `fachebenen_hochwasser_wird_bedient`:
/// netzunabhängig, der BfS-GeoServer bleibt außen vor. Ohne `bbox` — die Ebene ist
/// bundesweit, eine bbox-Pflicht wie bei KRITIS wäre hier ein 400 aus Versehen.
#[tokio::test]
async fn fachebenen_odl_wird_bedient() {
    use lifeline_hub::karte::typen::FachebeneAntwort;
    let karten_dir = lifeline_hub::db::test_karten_dir();
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, karten_dir.clone());
    let cache_pool = lifeline_hub::cache_db::cache_pool(&karten_dir)
        .await
        .unwrap();
    let gesetzt = FachebeneAntwort::ok(
        "odl",
        "Testattribution",
        None,
        serde_json::json!({
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "geometry": { "type": "Point", "coordinates": [12.87, 50.79] },
                "properties": { "titel": "Chemnitz", "wert": 0.7, "stufe": "stark_erhoeht" }
            }]
        }),
    );
    lifeline_hub::karte::cache::setze(&cache_pool, "odl", &gesetzt).await;
    // Frischer, LEERER Grundpegel (LFH-598): ohne ihn stiesse die Route den Hintergrund-Abruf
    // der BfS-Zeitreihe an — ein Test ohne Netzbezug soll keinen ausgehenden Aufruf starten.
    let leer = lifeline_hub::karte::odl_grundpegel::GrundpegelKarte::new();
    lifeline_hub::karte::cache::setze_wert(&cache_pool, "odl:grundpegel", &leer).await;

    let res = anfrage(&app, "GET", "/api/map/overlays/odl", Some(&cookie), None).await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["quelle"], "odl");
    assert_eq!(v["status"], "ok");
    let f = &v["features"]["features"][0];
    assert_eq!(f["properties"]["stufe"], "stark_erhoeht");
    // Ohne Grundpegel: absolute Stufe, Grundlage benannt, die Standort-Felder FEHLEN.
    assert_eq!(f["properties"]["bewertung"], "absolut");
    assert!(!f["properties"].as_object().unwrap().contains_key("faktor"));
}

/// LFH-598: liegt unter `odl:grundpegel` ein Pegel für die Kennung, bewertet die Route bei
/// Auslieferung relativ — auch wenn der `odl`-Eintrag noch die absolute Stufe trägt. Dieselbe
/// Sonde (0,19 µSv/h) steht absolut auf `normal` und relativ zu 0,06 auf `stark_erhoeht`:
/// genau der Fall, den die absoluten Bänder übersehen.
#[tokio::test]
async fn fachebenen_odl_bewertet_gegen_den_grundpegel() {
    use lifeline_hub::karte::odl_grundpegel::{Grundpegel, GrundpegelKarte};
    use lifeline_hub::karte::typen::FachebeneAntwort;
    let karten_dir = lifeline_hub::db::test_karten_dir();
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, karten_dir.clone());
    let cache_pool = lifeline_hub::cache_db::cache_pool(&karten_dir)
        .await
        .unwrap();
    let sonde = |kennung: &str| {
        serde_json::json!({
            "type": "Feature",
            "geometry": { "type": "Point", "coordinates": [12.87, 50.79] },
            "properties": { "titel": kennung, "kennung": kennung, "wert": 0.19,
                            "einheit": "µSv/h", "stufe": "normal" }
        })
    };
    let gesetzt = FachebeneAntwort::ok(
        "odl",
        "Testattribution",
        None,
        serde_json::json!({ "type": "FeatureCollection",
                            "features": [sonde("DEZ0001"), sonde("DEZ9999")] }),
    );
    lifeline_hub::karte::cache::setze(&cache_pool, "odl", &gesetzt).await;
    let karte = GrundpegelKarte::from([(
        "DEZ0001".to_string(),
        Grundpegel {
            pegel: 0.06,
            n: 27,
            stand: "2026-09-21T12:00:00Z".into(),
        },
    )]);
    lifeline_hub::karte::cache::setze_wert(&cache_pool, "odl:grundpegel", &karte).await;

    let res = anfrage(&app, "GET", "/api/map/overlays/odl", Some(&cookie), None).await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    let mit = &v["features"]["features"][0]["properties"];
    assert_eq!(mit["stufe"], "stark_erhoeht");
    assert_eq!(mit["bewertung"], "standort");
    assert_eq!(mit["grundpegel"], 0.06);
    assert_eq!(mit["faktor"], 3.17);
    assert_eq!(mit["grundpegel_stand"], "2026-09-21T12:00:00Z");
    // Eine Sonde ohne Eintrag im Grundpegel bleibt bei ihrer absoluten Stufe.
    let ohne = &v["features"]["features"][1]["properties"];
    assert_eq!(ohne["stufe"], "normal");
    assert_eq!(ohne["bewertung"], "absolut");
}

/// Energie (LFH-81) ist wie KRITIS bbox-pflichtig: ohne bbox 400 mit `{error}`-Rumpf.
#[tokio::test]
async fn fachebenen_energie_ohne_bbox_ist_400() {
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit_pool(pool);
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/energie",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    // Der Grund muss die bbox sein — ein 400 „Unbekannte Quelle" sähe sonst genauso aus.
    let fehler = json(res).await["error"].as_str().unwrap().to_string();
    assert!(fehler.contains("bbox"), "{fehler}");
}

#[tokio::test]
async fn fachebenen_energie_kaputte_bbox_ist_400() {
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit_pool(pool);
    for bbox in ["1,2,3", "7.3,51.45,6.9,51.65", "a,b,c,d"] {
        let uri = format!("/api/map/overlays/energie?bbox={bbox}");
        let res = anfrage(&app, "GET", &uri, Some(&cookie), None).await;
        assert_eq!(res.status(), StatusCode::BAD_REQUEST, "bbox {bbox}");
        let fehler = json(res).await["error"].as_str().unwrap().to_string();
        assert!(fehler.contains("bbox"), "{bbox}: {fehler}");
    }
}

/// Beide Teile VORHER in den Cache (Schlüssel als handgeschriebene Literale): der Test pinnt
/// damit die Schlüssel, bleibt netzunabhängig und prüft Zusammenführung, bbox-Filter und
/// die Quellennennung aus beiden beitragenden Teilen über die echte Route.
#[tokio::test]
async fn fachebenen_energie_wird_aus_beiden_teilen_bedient() {
    use lifeline_hub::karte::typen::FachebeneAntwort;
    let karten_dir = lifeline_hub::db::test_karten_dir();
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, karten_dir.clone());
    let cache_pool = lifeline_hub::cache_db::cache_pool(&karten_dir)
        .await
        .unwrap();
    let punkt = |lon: f64, lat: f64, titel: &str, art: &str, herkunft: &str| {
        serde_json::json!({
            "type": "Feature",
            "geometry": { "type": "Point", "coordinates": [lon, lat] },
            "properties": {
                "titel": titel, "anlagenart": art, "leistung_mw": 15.0,
                "betreiber": null, "betriebsstatus": null, "herkunft": herkunft,
                "mastr_nummer": if herkunft == "mastr" {
                    serde_json::json!(format!("SEE{}", (lon * 1000.0) as i64))
                } else {
                    serde_json::Value::Null
                },
                "mastr_id": null, "mastr_einheiten": null
            }
        })
    };
    let osm = FachebeneAntwort::ok(
        "energie",
        "egal",
        None,
        serde_json::json!({ "type": "FeatureCollection", "features": [
            punkt(7.0079, 51.6002, "Kraftwerk Scholven", "kohle", "osm")
        ] }),
    );
    let mastr = FachebeneAntwort::ok(
        "energie",
        "egal",
        Some("2026-09-21T10:00:00Z".into()),
        serde_json::json!({ "type": "FeatureCollection", "features": [
            punkt(7.19, 51.55, "Batteriespeicher Herne", "speicher", "mastr"),
            punkt(12.0, 48.0, "Weit weg", "wasser", "mastr")
        ] }),
    );
    lifeline_hub::karte::cache::setze(&cache_pool, "energie:osm:6.90,51.45,7.30,51.65", &osm).await;
    lifeline_hub::karte::cache::setze(&cache_pool, "energie:mastr", &mastr).await;

    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/energie?bbox=6.9,51.45,7.3,51.65",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["quelle"], "energie");
    assert_eq!(v["status"], "ok");
    assert_eq!(
        v["attribution"],
        "© OpenStreetMap-Beitragende (ODbL) · Marktstammdatenregister, Bundesnetzagentur – dl-de/by-2-0"
    );
    assert_eq!(v["stand"], "2026-09-21T10:00:00Z");
    let titel: Vec<&str> = v["features"]["features"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["properties"]["titel"].as_str().unwrap())
        .collect();
    assert_eq!(titel.len(), 2, "{titel:?}");
    assert!(titel.contains(&"Kraftwerk Scholven"));
    assert!(titel.contains(&"Batteriespeicher Herne"));
    // Wire-Feld `mastr_nummern` (Review-Befund 3): bei MaStR-Anteil die Nummern, sonst null —
    // auch wenn der Cache-Stand das Feld noch gar nicht trägt.
    let props = |t: &str| {
        v["features"]["features"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["properties"]["titel"] == t)
            .unwrap()["properties"]
            .clone()
    };
    assert_eq!(props("Batteriespeicher Herne")["mastr_nummern"], "SEE7190");
    let scholven = props("Kraftwerk Scholven");
    assert!(scholven.as_object().unwrap().contains_key("mastr_nummern"));
    assert_eq!(scholven["mastr_nummern"], serde_json::Value::Null);
}

// ===== Admin-CRUD: Online-Quellen =====

#[tokio::test]
async fn online_crud_durchlauf() {
    let (app, cookie) = admin_app().await;

    // Anlegen → 201.
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&cookie),
        Some(r#"{"name":"OFM","url":"https://tiles.example/liberty","typ":"vektor","attribution":"© OSM","sortier":3}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CREATED);
    let angelegt = json(res).await;
    let id = angelegt["id"].as_i64().unwrap();
    assert_eq!(angelegt["name"], "OFM");
    assert_eq!(angelegt["sortier"], 3);
    assert_eq!(angelegt["aktiv"], true);

    // Liste → 200, enthält die Quelle.
    let res = anfrage(&app, "GET", "/api/map/online-sources", Some(&cookie), None).await;
    assert_eq!(res.status(), StatusCode::OK);
    let liste = json(res).await;
    assert_eq!(liste.as_array().unwrap().len(), 1);

    // Vollersatz-PATCH → 200.
    let res = anfrage(
        &app,
        "PATCH",
        &format!("/api/map/online-sources/{id}"),
        Some(&cookie),
        Some(r#"{"name":"Neu","url":"https://x/neu","typ":"raster","attribution":"© BKG","sortier":1,"aktiv":false}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let akt = json(res).await;
    assert_eq!(akt["name"], "Neu");
    assert_eq!(akt["typ"], "raster");
    assert_eq!(akt["aktiv"], false);

    // Löschen → 204, danach leer.
    let res = anfrage(
        &app,
        "DELETE",
        &format!("/api/map/online-sources/{id}"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
    let res = anfrage(&app, "GET", "/api/map/online-sources", Some(&cookie), None).await;
    assert!(json(res).await.as_array().unwrap().is_empty());
}

// ===== LFH-306: Online-Quellen-PATCH ist ein Teil-Patch =====

/// Legt eine Online-Quelle über die API an (erwartet 201) und liefert ihre id.
async fn online_quelle_anlegen(app: &axum::Router, cookie: &str, body: &str) -> i64 {
    let res = anfrage(
        app,
        "POST",
        "/api/map/online-sources",
        Some(cookie),
        Some(body),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CREATED);
    json(res).await["id"].as_i64().unwrap()
}

/// `proxy` hing am `#[serde(default = "default_proxy")]` (true): jeder PATCH ohne das Feld
/// schaltete eine bewusst DIREKT geladene Quelle zurück auf den Proxy und warf ihre
/// Kachel-Slots weg. Der schärfste Test dieser Route — gegen HEAD springt `proxy` auf true.
#[tokio::test]
async fn patch_ohne_proxy_behaelt_proxy_false() {
    let (app, cookie) = admin_app().await;
    let id = online_quelle_anlegen(
        &app,
        &cookie,
        r#"{"name":"Direkt","url":"https://tiles.example/liberty","typ":"vektor","attribution":"© OSM","proxy":false}"#,
    )
    .await;

    // Body mit allen früheren Pflichtfeldern, NUR `proxy` fehlt.
    let res = anfrage(
        &app,
        "PATCH",
        &format!("/api/map/online-sources/{id}"),
        Some(&cookie),
        Some(r#"{"name":"Direkt neu","url":"https://tiles.example/liberty","typ":"vektor","attribution":"© OSM"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let akt = json(res).await;
    assert_eq!(akt["name"], "Direkt neu");
    assert_eq!(
        akt["proxy"], false,
        "nicht gesendet → bleibt false (kein Rückfall auf den Anlege-Default): {akt:?}"
    );
}

/// Der sicherheitskritische Test dieser Route: `{"proxy":true}` OHNE `url` schaltet den
/// Server-seitigen Abruf einer bereits GESPEICHERTEN, internen URL scharf. Ohne
/// Effektivzustands-Prüfung ginge der Patch durch (die URL steht ja nicht im Body) — und der
/// Server holte fortan eine Loopback-Adresse. Muss 400 sein.
#[tokio::test]
async fn patch_proxy_true_prueft_gespeicherte_url_gegen_ssrf() {
    let (app, cookie) = admin_app().await;
    // Direkt geladene Quelle mit interner URL: beim Anlegen ungeprüft (proxy=false), weil
    // sie der Browser selbst lädt.
    let id = online_quelle_anlegen(
        &app,
        &cookie,
        r#"{"name":"Intern","url":"https://127.0.0.1/style.json","typ":"vektor","attribution":"© X","proxy":false}"#,
    )
    .await;

    let res = anfrage(
        &app,
        "PATCH",
        &format!("/api/map/online-sources/{id}"),
        Some(&cookie),
        Some(r#"{"proxy":true}"#),
    )
    .await;
    assert_eq!(
        res.status(),
        StatusCode::BAD_REQUEST,
        "proxy=true auf gespeicherte interne URL muss am SSRF-Gate scheitern"
    );

    // Und die Quelle ist unverändert direkt geblieben.
    let liste =
        json(anfrage(&app, "GET", "/api/map/online-sources", Some(&cookie), None).await).await;
    assert_eq!(liste[0]["proxy"], false, "abgelehnt ⇒ nichts geschrieben");
}

/// Attribution ist Lizenzauflage: ein PATCH OHNE das Feld ist zulässig, solange der
/// GESPEICHERTE Wert trägt. Grenzt gegen `patch_attribution_null_ist_400` ab.
#[tokio::test]
async fn patch_ohne_attribution_bleibt_gueltig() {
    let (app, cookie) = admin_app().await;
    let id = online_quelle_anlegen(
        &app,
        &cookie,
        r#"{"name":"A","url":"https://tiles.example/a","typ":"vektor","attribution":"© OSM","proxy":false}"#,
    )
    .await;

    let res = anfrage(
        &app,
        "PATCH",
        &format!("/api/map/online-sources/{id}"),
        Some(&cookie),
        Some(r#"{"name":"A2"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let akt = json(res).await;
    assert_eq!(akt["name"], "A2");
    assert_eq!(akt["attribution"], "© OSM", "unberührt: {akt:?}");
}

/// `null` (wie `""`) ist ein Leerwunsch — und der ist an der Pflicht-Attribution 400.
/// Ohne den Tri-State kollabierte `null` zu „nicht gesendet" und ginge still durch.
#[tokio::test]
async fn patch_attribution_null_ist_400() {
    let (app, cookie) = admin_app().await;
    let id = online_quelle_anlegen(
        &app,
        &cookie,
        r#"{"name":"A","url":"https://tiles.example/a","typ":"vektor","attribution":"© OSM","proxy":false}"#,
    )
    .await;

    for body in [r#"{"attribution":null}"#, r#"{"attribution":"   "}"#] {
        let res = anfrage(
            &app,
            "PATCH",
            &format!("/api/map/online-sources/{id}"),
            Some(&cookie),
            Some(body),
        )
        .await;
        assert_eq!(
            res.status(),
            StatusCode::BAD_REQUEST,
            "Attribution ist Pflicht: {body}"
        );
    }
}

/// `sortier` hing am `#[serde(default)]` (0): jeder PATCH ohne das Feld warf die
/// Reihenfolge auf 0 zurück. NOT-NULL-Spalte, fällt gegen HEAD hart durch.
/// LLH-1486: Eine Online-Quelle gilt als hell, bis sie als dunkel markiert ist. `dunkel` wird
/// angelegt, per Teil-Patch umgeschaltet, von einem Patch ohne das Feld nicht angefasst und in
/// `/api/map/config` nur gesendet, wenn es gilt.
#[tokio::test]
async fn online_quelle_dunkel_bis_in_die_config() {
    let (app, cookie) = admin_app().await;
    let id = online_quelle_anlegen(
        &app,
        &cookie,
        r#"{"name":"Hell","url":"https://tiles.example/hell","typ":"vektor","attribution":"© OSM","proxy":false}"#,
    )
    .await;
    let stil = erster_online_stil(&app, &cookie).await;
    assert!(stil.get("dunkel").is_none(), "hell → absent: {stil:?}");

    let uri = format!("/api/map/online-sources/{id}");
    let akt = patch_json(&app, &cookie, &uri, r#"{"dunkel":true}"#).await;
    assert_eq!(akt["dunkel"], true);
    let akt = patch_json(&app, &cookie, &uri, r#"{"name":"Dunkel"}"#).await;
    assert_eq!(akt["dunkel"], true, "nicht gesendet → bleibt");
    assert_eq!(erster_online_stil(&app, &cookie).await["dunkel"], true);

    let akt = patch_json(&app, &cookie, &uri, r#"{"dunkel":false}"#).await;
    assert_eq!(akt["dunkel"], false);
    assert!(erster_online_stil(&app, &cookie)
        .await
        .get("dunkel")
        .is_none());
}

async fn erster_online_stil(app: &axum::Router, cookie: &str) -> serde_json::Value {
    let res = anfrage(app, "GET", "/api/map/config", Some(cookie), None).await;
    assert_eq!(res.status(), StatusCode::OK);
    json(res).await["online_styles"][0].clone()
}

async fn patch_json(app: &axum::Router, cookie: &str, uri: &str, body: &str) -> serde_json::Value {
    let res = anfrage(app, "PATCH", uri, Some(cookie), Some(body)).await;
    assert_eq!(res.status(), StatusCode::OK);
    json(res).await
}

#[tokio::test]
async fn patch_ohne_sortier_behaelt_sortier() {
    let (app, cookie) = admin_app().await;
    let id = online_quelle_anlegen(
        &app,
        &cookie,
        r#"{"name":"S","url":"https://tiles.example/s","typ":"vektor","attribution":"© OSM","sortier":7,"proxy":false}"#,
    )
    .await;

    let res = anfrage(
        &app,
        "PATCH",
        &format!("/api/map/online-sources/{id}"),
        Some(&cookie),
        Some(r#"{"name":"S neu","url":"https://tiles.example/s","typ":"vektor","attribution":"© OSM","proxy":false}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let akt = json(res).await;
    assert_eq!(akt["sortier"], 7, "nicht gesendet → bleibt: {akt:?}");
}

/// Die Proxy-Slots einer Quelle sind nur stale, wenn sich das Abrufziel ändern KANN — also
/// wenn `url` oder `proxy` im Patch stehen. Ein reiner Umbenenn-Patch warf den Kachel-Cache
/// vorher bedingungslos weg (HEAD ruft `slots_loeschen` unbedingt).
#[tokio::test]
async fn patch_ohne_url_und_proxy_loescht_keine_slots() {
    use lifeline_hub::karte::registry::repo;
    let pool = pool().await;
    common::start_admin(&pool).await;
    insert_proxy_quelle(&pool, "Q", "https://x/style.json?key=K", "vektor", 1, 1, 0).await; // id 1
    sqlx::query("INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) VALUES (1, 'https://x/sprite?key=K', 'sprite')")
        .execute(&pool).await.unwrap(); // slot 1
    let app = app_mit_pool(pool.clone());
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    let res = anfrage(
        &app,
        "PATCH",
        "/api/map/online-sources/1",
        Some(&cookie),
        Some(r#"{"name":"Q neu","sortier":3}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    assert!(
        repo::slot_aufloesen(&pool, 1, 1, "sprite")
            .await
            .unwrap()
            .is_some(),
        "Patch ohne url/proxy lässt die Slots stehen"
    );
}

#[tokio::test]
async fn online_anlegen_ohne_attribution_ist_400() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&cookie),
        Some(r#"{"name":"X","url":"https://x","typ":"vektor"}"#),
    )
    .await;
    assert_eq!(
        res.status(),
        StatusCode::BAD_REQUEST,
        "Attribution ist Pflicht"
    );
}

#[tokio::test]
async fn online_anlegen_ungueltiger_typ_ist_400() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&cookie),
        Some(r#"{"name":"X","url":"https://x","typ":"wolke","attribution":"© X"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn online_anlegen_leerer_name_ist_400() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&cookie),
        Some(r#"{"name":"   ","url":"https://x","typ":"vektor","attribution":"© X"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn online_anlegen_whitespace_attribution_ist_400() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&cookie),
        Some(r#"{"name":"X","url":"https://x","typ":"vektor","attribution":"   "}"#),
    )
    .await;
    assert_eq!(
        res.status(),
        StatusCode::BAD_REQUEST,
        "whitespace-only Attribution verletzt die Pflicht"
    );
}

#[tokio::test]
async fn online_anlegen_leere_url_ist_400() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&cookie),
        Some(r#"{"name":"X","url":"   ","typ":"vektor","attribution":"© X"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn online_aktualisieren_unbekannt_ist_404() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "PATCH",
        "/api/map/online-sources/999",
        Some(&cookie),
        Some(r#"{"name":"X","url":"https://x","typ":"vektor","attribution":"© X"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn online_loeschen_unbekannt_ist_404() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "DELETE",
        "/api/map/online-sources/999",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn online_katalog_liefert_eintraege() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "GET",
        "/api/map/online-sources/catalog",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    let liste = v.as_array().unwrap();
    assert!(!liste.is_empty(), "Katalog liefert Vorschläge");
    assert!(liste[0]["url"].is_string());
}

// ===== Admin-CRUD: Offline-Karten =====

#[tokio::test]
async fn offline_registrieren_aktivieren_loeschen() {
    let (app, cookie) = admin_app().await;

    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps",
        Some(&cookie),
        Some(r#"{"name":"DE","pfad":"de.pmtiles","lizenz":"© OpenStreetMap contributors (ODbL)"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CREATED);
    let k = json(res).await;
    let id = k["id"].as_i64().unwrap();
    // LFH-265: Regressionsnetz gegen ein versehentlich mitgezogenes Enum im FromRow-Pfad —
    // BEWUSST NICHT UNTERSCHEIDEND für den Schema-Anker `#[schema(value_type =
    // OfflineKarteStatus)]`: der ändert keinen Byte an der Serialisierung (`status` bleibt
    // `String`, alle Schreibpfade sind SQL-String-Literale). Die Unterscheidungskraft des
    // Ankers liegt im `wire_is!`-Block in tests/enum_wire_kontrakt.rs (kompiliert ohne das
    // Enum nicht) und im Typtest-Assert in frontend/src/api/kartenSchema.typetest.ts.
    assert_eq!(k["status"], "bereit");
    assert_eq!(k["aktiv_basemap"], false);
    assert_eq!(k["kachel_schema"], "shortbread"); // Default

    let res = anfrage(
        &app,
        "POST",
        &format!("/api/map/offline-maps/{id}/activate"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(json(res).await["aktiv_basemap"], true);

    let res = anfrage(&app, "GET", "/api/map/offline-maps", Some(&cookie), None).await;
    assert_eq!(json(res).await.as_array().unwrap().len(), 1);

    let res = anfrage(
        &app,
        "DELETE",
        &format!("/api/map/offline-maps/{id}"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
}

/// LFH-994: Der alte Update-Weg `neu-laden` ist entfernt; aktualisiert wird nur noch über
/// `jetzt-aktualisieren` und den Wächter. Eine vorhandene Karte unterscheidet „Route fehlt“ (404)
/// von „Route da, Karte nicht gemanagt“ (422).
#[tokio::test]
async fn offline_neu_laden_gibt_es_nicht_mehr() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps",
        Some(&cookie),
        Some(r#"{"name":"DE","pfad":"de.pmtiles","lizenz":"© OpenStreetMap contributors (ODbL)"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CREATED);
    let id = json(res).await["id"].as_i64().unwrap();

    let res = anfrage(
        &app,
        "POST",
        &format!("/api/map/offline-maps/{id}/neu-laden"),
        Some(&cookie),
        Some(r#"{"url":"https://example.test/de.pmtiles"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn offline_registrieren_ohne_pfad_ist_400() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps",
        Some(&cookie),
        Some(r#"{"name":"DE","pfad":"  "}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn offline_registrieren_ohne_lizenz_ist_400() {
    // Attribution ist Pflicht (offline sichtbar) — Parität zu Download/Online-Quelle.
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps",
        Some(&cookie),
        Some(r#"{"name":"DE","pfad":"de.pmtiles"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn offline_aktivieren_unbekannt_ist_404() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps/999/activate",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn offline_loeschen_unbekannt_ist_404() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "DELETE",
        "/api/map/offline-maps/999",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
}

// ===== Offline-Download-Manager (LFH-181) =====

#[tokio::test]
async fn offline_katalog_zeigt_nur_lieferbare() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "GET",
        "/api/map/offline-maps/catalog",
        Some(&cookie),
        None,
    )
    .await;
    // Statische /katalog-Route gewinnt gegen /{id} (matchit-Priorität).
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    let liste = v.as_array().expect("Array");
    // LFH-201: der Download-Katalog zeigt NUR tatsächlich lieferbare Regionen (Pin + echte URL).
    // Das Manifest ist im Testprozess unerreichbar (`katalog_ohne_netz`), es bleibt nur die
    // einkompilierte Baseline, die ohne `sha256` komplett gefiltert wird → leer.
    assert!(
        liste.is_empty(),
        "ohne Manifest ist nichts ladbar: {liste:?}"
    );
    assert!(
        liste
            .iter()
            .all(|e| !e["url"].as_str().unwrap().contains("TODO")),
        "keine TODO-Platzhalter im Download-Katalog"
    );
    assert!(
        liste.iter().all(|e| e["sha256"].as_str().is_some()),
        "nur gepinnte Einträge"
    );
}

#[tokio::test]
async fn offline_katalog_ohne_session_ist_401() {
    let pool = pool().await;
    let app = app_mit_pool(pool);
    let res = anfrage(&app, "GET", "/api/map/offline-maps/catalog", None, None).await;
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn offline_download_ohne_lizenz_ist_400() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps/download",
        Some(&cookie),
        Some(r#"{"name":"DE","url":"https://example.test/de.pmtiles","lizenz":"  "}"#),
    )
    .await;
    assert_eq!(
        res.status(),
        StatusCode::BAD_REQUEST,
        "Attribution ist Pflicht"
    );
}

#[tokio::test]
async fn offline_registrieren_ungueltiges_format_ist_400() {
    // LFH-185: nur pbf/png/jpg/webp; ein anderer Wert wird als 400 abgelehnt (nicht DB-CHECK-500).
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps",
        Some(&cookie),
        Some(r#"{"name":"X","pfad":"x.mbtiles","lizenz":"© Test","format":"gif"}"#),
    )
    .await;
    assert_eq!(
        res.status(),
        StatusCode::BAD_REQUEST,
        "ungültiges Format → 400, kein DB-500"
    );
}

#[tokio::test]
async fn offline_download_interne_url_ist_400_ssrf() {
    let (app, cookie) = admin_app().await;
    // SSRF-Guard: interne IP / http müssen abgelehnt werden (kein Server-seitiger Fetch darauf).
    for url in [
        "http://example.test/de.pmtiles",      // kein https
        "https://169.254.169.254/latest/meta", // Cloud-Metadaten
        "https://127.0.0.1/de.pmtiles",        // Loopback
        "https://192.168.1.1/de.pmtiles",      // privates Netz
    ] {
        let body = format!(r#"{{"name":"X","url":"{url}","lizenz":"© OSM"}}"#);
        let res = anfrage(
            &app,
            "POST",
            "/api/map/offline-maps/download",
            Some(&cookie),
            Some(&body),
        )
        .await;
        assert_eq!(res.status(), StatusCode::BAD_REQUEST, "abgelehnt: {url}");
    }
}

#[tokio::test]
async fn offline_abbrechen_ohne_laufenden_download_ist_404() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps/999/cancel",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn offline_liste_bietet_kein_update_auf_ungebauten_platzhalter() {
    // LFH-206-Bugfix: eine real installierte Region, deren einziger Katalog-Treffer ein UNGEBAUTER
    // Platzhalter ist (leerer Katalog-Cache → nur compiled-in), darf NICHT „Update verfügbar"
    // melden — sonst lädt „Aktualisieren" eine nicht-ladbare URL (Baseline ohne `sha256`).
    // Genau das trat auf: Schweiz/NRW im compiled-in-Katalog boten sich nach Neustart als Platzhalter-
    // Update an. Die eigentliche Filterlogik (nur lieferbare Einträge) ist in `update_check_tests`
    // unit-getestet; dieser Handler-Test ist deterministisch, weil `katalog_ohne_netz` das echte
    // Vorgabe-Manifest aus dem Testprozess fernhält.
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps",
        Some(&cookie),
        Some(
            r#"{"name":"Deutschland (Shortbread)","pfad":"germany.mbtiles","lizenz":"© OSM",
                "quell_url":"https://example.test/germany.shortbread.alt.mbtiles"}"#,
        ),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CREATED);

    let liste =
        json(anfrage(&app, "GET", "/api/map/offline-maps", Some(&cookie), None).await).await;
    let eintrag = &liste.as_array().unwrap()[0];
    assert_eq!(
        eintrag["update_verfuegbar"], false,
        "kein Update auf einen ungebauten Platzhalter"
    );
    assert!(eintrag["katalog_url"].is_null());
}

#[tokio::test]
async fn offline_liste_kein_update_bei_aktueller_katalog_quelle() {
    let (app, cookie) = admin_app().await;
    let katalog_url = default_offline_katalog()[0].url.clone();
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps",
        Some(&cookie),
        Some(&format!(
            r#"{{"name":"Deutschland (Shortbread)","pfad":"germany.mbtiles","lizenz":"© OSM",
                "quell_url":"{katalog_url}"}}"#
        )),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CREATED);

    let liste =
        json(anfrage(&app, "GET", "/api/map/offline-maps", Some(&cookie), None).await).await;
    let eintrag = &liste.as_array().unwrap()[0];
    assert_eq!(eintrag["update_verfuegbar"], false);
    assert!(eintrag["katalog_url"].is_null());
}

// ===== AdminUser-Gate =====

#[tokio::test]
async fn online_quellen_ohne_session_ist_401() {
    let pool = pool().await;
    let app = app_mit_pool(pool);
    let res = anfrage(&app, "GET", "/api/map/online-sources", None, None).await;
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn online_quellen_als_fuehrungskraft_read_only() {
    let (app, admin_cookie) = admin_app().await;
    // Admin legt eine Führungskraft an.
    let res = anfrage(
        &app,
        "POST",
        "/api/users",
        Some(&admin_cookie),
        Some(r#"{"anzeigename":"Frieda","benutzername":"frieda","passwort":"friedapw1","org_rolle":"fuehrungskraft"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CREATED);
    common::zwang_aufheben("frieda").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;

    // Lesen erlaubt (read-only-Einblick, Muster GlobalEinstellungen/org_einstellungen).
    let res = anfrage(&app, "GET", "/api/map/online-sources", Some(&frieda), None).await;
    assert_eq!(
        res.status(),
        StatusCode::OK,
        "Führungskraft darf die Liste lesen"
    );

    // Schreiben bleibt verboten (nur system-admin).
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&frieda),
        Some(r#"{"name":"X","url":"https://x","typ":"vektor","attribution":"© X"}"#),
    )
    .await;
    assert_eq!(
        res.status(),
        StatusCode::FORBIDDEN,
        "Führungskraft darf nicht schreiben"
    );
}

// ===== Proxy-Quellen-Validierung (LFH-182) =====

#[tokio::test]
async fn online_anlegen_proxy_interne_url_ist_400_ssrf() {
    let (app, cookie) = admin_app().await;
    // proxy=1 → Server holt selbst → SSRF-Vorabprüfung: kein http, keine internen Ziele.
    for url in [
        "http://example.test/style.json",
        "https://10.0.0.5/style.json?key=K",
        "https://169.254.169.254/style.json",
        "https://127.0.0.1/style.json",
    ] {
        let body = format!(
            r#"{{"name":"P","url":"{url}","typ":"vektor","attribution":"© X","proxy":true}}"#
        );
        let res = anfrage(
            &app,
            "POST",
            "/api/map/online-sources",
            Some(&cookie),
            Some(&body),
        )
        .await;
        assert_eq!(
            res.status(),
            StatusCode::BAD_REQUEST,
            "proxy+intern abgelehnt: {url}"
        );
    }
}

#[tokio::test]
async fn online_anlegen_proxy_gueltig_ist_201_mit_proxy_true() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&cookie),
        Some(r#"{"name":"MapTiler","url":"https://api.maptiler.com/maps/streets/style.json?key=GEHEIM","typ":"vektor","attribution":"© MapTiler","proxy":true}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CREATED);
    assert_eq!(json(res).await["proxy"], true);
}

#[tokio::test]
async fn online_anlegen_default_proxy_true() {
    // LFH-190: Proxy ist Default-an. Wird `proxy` im Body weggelassen ⇒ true (serverseitig
    // geproxt + gecacht).
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&cookie),
        Some(r#"{"name":"OFM","url":"https://tiles.example/liberty","typ":"vektor","attribution":"© OSM"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CREATED);
    assert_eq!(
        json(res).await["proxy"],
        true,
        "Default ohne proxy-Feld ⇒ true (LFH-190)"
    );
}

#[tokio::test]
async fn online_anlegen_proxy_unbekannter_platzhalter_ist_400() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&cookie),
        Some(r#"{"name":"R","url":"https://h/{z}/{quadkey}.png","typ":"raster","attribution":"© X","proxy":true}"#),
    )
    .await;
    assert_eq!(
        res.status(),
        StatusCode::BAD_REQUEST,
        "unbekannter Platzhalter {{quadkey}} fail-fast"
    );
}

#[tokio::test]
async fn config_proxy_quelle_gibt_relative_url_und_verbirgt_key() {
    let pool = pool().await;
    // proxy=1 Vektor (Key in url), proxy=1 Raster, proxy=0 direkt — frischer Pool → ids 1,2,3.
    sqlx::query("INSERT INTO karte_online_quelle (name,url,typ,attribution,sortier,aktiv,proxy) VALUES (?,?,?,?,?,?,?)")
        .bind("MapTiler").bind("https://api.maptiler.com/maps/streets/style.json?key=GEHEIM")
        .bind("vektor").bind("© MapTiler").bind(0).bind(1).bind(1)
        .execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO karte_online_quelle (name,url,typ,attribution,sortier,aktiv,proxy) VALUES (?,?,?,?,?,?,?)")
        .bind("Stadia").bind("https://tiles.stadiamaps.com/{z}/{x}/{y}.png?api_key=GEHEIM2")
        .bind("raster").bind("© Stadia").bind(1).bind(1).bind(1)
        .execute(&pool).await.unwrap();
    sqlx::query("INSERT INTO karte_online_quelle (name,url,typ,attribution,sortier,aktiv,proxy) VALUES (?,?,?,?,?,?,?)")
        .bind("OFM").bind("https://tiles.example/liberty").bind("vektor").bind("© OSM").bind(2).bind(1).bind(0)
        .execute(&pool).await.unwrap();

    let cookie = sitzung(&pool).await;
    let app = app_mit_pool(pool);
    let res = anfrage(&app, "GET", "/api/map/config", Some(&cookie), None).await;
    assert_eq!(res.status(), StatusCode::OK);
    let bytes = to_bytes(res.into_body(), usize::MAX).await.unwrap();
    let roh = String::from_utf8(bytes.to_vec()).unwrap();
    // Weder Key noch Upstream-Host stehen IRGENDWO im öffentlichen config-Body.
    assert!(!roh.contains("GEHEIM"), "kein Key im config-Body: {roh}");
    assert!(
        !roh.contains("api.maptiler.com"),
        "kein Upstream-Host (vektor)"
    );
    assert!(
        !roh.contains("stadiamaps.com"),
        "kein Upstream-Host (raster)"
    );

    let v: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    let styles = v["online_styles"].as_array().unwrap();
    assert_eq!(styles.len(), 3);
    // Vektor-proxy → /api/map/proxy/{id}/style.json, Attribution erhalten.
    assert!(styles[0]["url"]
        .as_str()
        .unwrap()
        .starts_with("/api/map/proxy/"));
    assert!(styles[0]["url"].as_str().unwrap().ends_with("/style.json"));
    assert_eq!(styles[0]["attribution"], "© MapTiler");
    // Raster-proxy → /api/map/proxy/{id}/raster/{z}/{x}/{y}
    assert!(styles[1]["url"]
        .as_str()
        .unwrap()
        .ends_with("/raster/{z}/{x}/{y}"));
    // proxy=0 → unverändert
    assert_eq!(styles[2]["url"], "https://tiles.example/liberty");
}

#[tokio::test]
async fn online_liste_maskiert_proxy_url_fuer_fuehrungskraft() {
    let (app, admin) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&admin),
        Some(r#"{"name":"MapTiler","url":"https://api.maptiler.com/maps/streets/style.json?key=GEHEIM","typ":"vektor","attribution":"© MapTiler","proxy":true}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CREATED);

    // Admin sieht die volle url (er hat sie eingegeben und muss sie editieren können).
    let liste =
        json(anfrage(&app, "GET", "/api/map/online-sources", Some(&admin), None).await).await;
    assert!(
        liste[0]["url"].as_str().unwrap().contains("GEHEIM"),
        "Admin sieht den Key voll"
    );

    // Führungskraft (darf_admin_bereich, !ist_admin) sieht die url maskiert.
    let res = anfrage(
        &app,
        "POST",
        "/api/users",
        Some(&admin),
        Some(r#"{"anzeigename":"Frieda","benutzername":"frieda","passwort":"friedapw1","org_rolle":"fuehrungskraft"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CREATED);
    common::zwang_aufheben("frieda").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let liste =
        json(anfrage(&app, "GET", "/api/map/online-sources", Some(&frieda), None).await).await;
    assert_eq!(liste[0]["url"], "***", "Führungskraft sieht maskierte url");
    assert!(
        !liste[0]["url"].as_str().unwrap().contains("GEHEIM"),
        "kein Key für die Führungskraft"
    );
}

// ===== Proxy-Endpunkte: Ablehnung/Scoping (Happy-Path via Service-Loopback-Tests bewiesen) =====

async fn insert_proxy_quelle(
    pool: &sqlx::SqlitePool,
    name: &str,
    url: &str,
    typ: &str,
    aktiv: i64,
    proxy: i64,
    sortier: i64,
) {
    sqlx::query("INSERT INTO karte_online_quelle (name,url,typ,attribution,sortier,aktiv,proxy) VALUES (?,?,?,?,?,?,?)")
        .bind(name).bind(url).bind(typ).bind("© X").bind(sortier).bind(aktiv).bind(proxy)
        .execute(pool).await.unwrap();
}

/// Bootstrappt Org + Admin auf `pool` und liefert (Router, Session-Cookie): die Proxy-Routen
/// verlangen eine Sitzung (LFH-1072).
async fn proxy_app(pool: sqlx::SqlitePool) -> (axum::Router, String) {
    common::start_admin(&pool).await;
    let app = app_mit_pool(pool);
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    (app, cookie)
}

/// LLH-2200 (VERW-01, AUSG-04): Ohne Sitzung und ohne Lagebild-Link sind Fachebenen,
/// Copernicus-Bilderliste und Kartenkonfiguration 401, bevor Cache oder Quelle gefragt werden. Der
/// vorgelegte Cache-Eintrag zeigt das: erreichte die Anfrage den Handler, käme er als 200 zurück.
#[tokio::test]
async fn fachebenen_und_config_ohne_sitzung_sind_401() {
    let dir = lifeline_hub::db::test_karten_dir();
    let cache = lifeline_hub::cache_db::cache_pool(&dir).await.unwrap();
    assert!(lifeline_hub::karte::cache::setze(&cache, "autobahn", &autobahn_stand("A1")).await);
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, dir);
    for uri in [
        "/api/map/overlays/energie?bbox=6.9,51.45,7.3,51.65",
        "/api/map/overlays/copernicus?bbox=9.1,48.7,9.4,48.9",
        "/api/map/overlays/copernicus/images?bbox=12.5,48.8,12.8,49.0",
        "/api/map/overlays/autobahn",
        "/api/map/overlays/gibtsnicht",
        "/api/map/config",
    ] {
        let res = anfrage(&app, "GET", uri, None, None).await;
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED, "{uri}");
        let res = anfrage(&app, "GET", uri, Some("lifeline_sid=falsch"), None).await;
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED, "{uri}");
    }
    // Gegenprobe: mit Sitzung kommt der Cache-Eintrag.
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/autobahn",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
}

/// LFH-1072: ohne Sitzung endet jede Proxy-Route mit 401, bevor Quelle, Slot oder Koordinate
/// geprüft werden. Quellen und Slots zeigen auf interne Adressen: erreichte eine Anfrage den
/// Abruf, endete sie am SSRF-Gate mit 500. Unbekannte Quelle und Kachel außerhalb des Rasters
/// verraten ohne Sitzung nichts (kein 404, kein 204).
#[tokio::test]
async fn proxy_ohne_sitzung_ist_401_ohne_abruf() {
    let pool = pool().await;
    insert_proxy_quelle(
        &pool,
        "R",
        "https://127.0.0.1/{z}/{x}/{y}.png?key=K",
        "raster",
        1,
        1,
        0,
    )
    .await; // id 1
    insert_proxy_quelle(
        &pool,
        "V",
        "https://127.0.0.1/s.json?key=K",
        "vektor",
        1,
        1,
        1,
    )
    .await; // id 2
    for (url, art) in [
        ("https://127.0.0.1/{z}/{x}/{y}.pbf", "template"), // slot 1
        ("https://127.0.0.1/tiles.json", "tilejson"),      // slot 2
        ("https://127.0.0.1/sprite", "sprite"),            // slot 3
        ("https://127.0.0.1/{fontstack}/{range}.pbf", "glyphs"), // slot 4
        ("https://127.0.0.1/punkte.geojson", "static"),    // slot 5
    ] {
        sqlx::query(
            "INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) VALUES (2, ?, ?)",
        )
        .bind(url)
        .bind(art)
        .execute(&pool)
        .await
        .unwrap();
    }
    let (app, cookie) = proxy_app(pool).await;

    let pfade = [
        "/api/map/proxy/2/style.json",
        "/api/map/proxy/1/raster/3/7/7",
        "/api/map/proxy/2/tile/1/3/7/7",
        "/api/map/proxy/2/tilejson/2",
        "/api/map/proxy/2/sprite/3.json",
        "/api/map/proxy/2/glyphs/4/Arial/0-255",
        "/api/map/proxy/2/asset/5",
    ];
    for pfad in pfade.iter().chain(&[
        "/api/map/proxy/999/style.json",
        "/api/map/proxy/1/raster/64/0/0",
    ]) {
        let res = anfrage(&app, "GET", pfad, None, None).await;
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED, "{pfad}");
    }

    // Gegenprobe: mit Sitzung erreicht jede Route den Abruf und endet am SSRF-Gate.
    for pfad in pfade {
        let res = anfrage(&app, "GET", pfad, Some(&cookie), None).await;
        assert!(res.status().is_server_error(), "{pfad}: {}", res.status());
    }
}

#[tokio::test]
async fn proxy_style_unbekannte_id_ist_404() {
    let (app, cookie) = proxy_app(pool().await).await;
    // Route ist registriert → Handler-404 (JSON), nicht der SPA-HTML-Fallback.
    let res = anfrage(
        &app,
        "GET",
        "/api/map/proxy/999/style.json",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        res.headers().get(header::CONTENT_TYPE).unwrap(),
        "application/json"
    );
}

#[tokio::test]
async fn proxy_style_proxy0_oder_inaktiv_ist_404() {
    let pool = pool().await;
    insert_proxy_quelle(&pool, "Direkt", "https://x/s.json", "vektor", 1, 0, 0).await; // id 1: proxy=0
    insert_proxy_quelle(
        &pool,
        "Inaktiv",
        "https://x/s.json?key=K",
        "vektor",
        0,
        1,
        1,
    )
    .await; // id 2: inaktiv
    let (app, cookie) = proxy_app(pool).await;
    for id in [1, 2] {
        let res = anfrage(
            &app,
            "GET",
            &format!("/api/map/proxy/{id}/style.json"),
            Some(&cookie),
            None,
        )
        .await;
        assert_eq!(
            res.status(),
            StatusCode::NOT_FOUND,
            "id {id} nicht proxybar"
        );
    }
}

#[tokio::test]
async fn proxy_style_interne_gespeicherte_url_ist_fehler() {
    let pool = pool().await;
    // proxy=1 mit interner url direkt in DB (umgeht validiere_online) → SSRF-Gate im Handler.
    insert_proxy_quelle(
        &pool,
        "Boese",
        "https://169.254.169.254/style.json",
        "vektor",
        1,
        1,
        0,
    )
    .await;
    let (app, cookie) = proxy_app(pool).await;
    let res = anfrage(
        &app,
        "GET",
        "/api/map/proxy/1/style.json",
        Some(&cookie),
        None,
    )
    .await;
    assert!(
        res.status().is_server_error(),
        "SSRF-Gate vor Connect: {}",
        res.status()
    );
}

#[tokio::test]
async fn proxy_tile_art_mismatch_und_fremde_quelle_404() {
    let pool = pool().await;
    insert_proxy_quelle(&pool, "Q", "https://x/s.json?key=K", "vektor", 1, 1, 0).await; // id 1
    insert_proxy_quelle(&pool, "Q2", "https://y/s.json?key=K", "vektor", 1, 1, 1).await; // id 2
                                                                                         // Sprite-Slot (id 1) für quelle 1.
    sqlx::query("INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) VALUES (1, 'https://x/sprite?key=K', 'sprite')")
        .execute(&pool).await.unwrap();
    let (app, cookie) = proxy_app(pool).await;
    // Slot 1 ist 'sprite' → als Tile angefragt → 404 (art-Mismatch).
    let res = anfrage(
        &app,
        "GET",
        "/api/map/proxy/1/tile/1/1/1/1",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND, "art-Mismatch");
    // Slot 1 gehört quelle 1; unter quelle 2 angefragt → 404 (cross-quelle).
    let res = anfrage(
        &app,
        "GET",
        "/api/map/proxy/2/tile/1/1/1/1",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND, "fremde quelle");
}

#[tokio::test]
async fn proxy_raster_nicht_numerisches_z_ist_400() {
    let pool = pool().await;
    insert_proxy_quelle(
        &pool,
        "R",
        "https://x/{z}/{x}/{y}.png?key=K",
        "raster",
        1,
        1,
        0,
    )
    .await;
    let (app, cookie) = proxy_app(pool).await;
    let res = anfrage(
        &app,
        "GET",
        "/api/map/proxy/1/raster/abc/1/1",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(
        res.status(),
        StatusCode::BAD_REQUEST,
        "z nicht-numerisch → Path-Fehler"
    );
}

/// LFH-930: Kachelkoordinaten außerhalb von `z 0..=24`, `x, y 0..2^z` sind 204, bevor Quelle,
/// Template oder Upstream angefasst werden. Die Quellen zeigen auf eine interne Adresse: erreichte
/// eine Anfrage den Abruf, endete sie am SSRF-Gate mit 500 (bei z ≥ 64 schon vorher als Panik).
#[tokio::test]
async fn proxy_kachel_ausserhalb_des_rasters_ist_204_ohne_abruf() {
    let pool = pool().await;
    insert_proxy_quelle(
        &pool,
        "R",
        "https://127.0.0.1/{z}/{x}/{-y}.png?key=K",
        "raster",
        1,
        1,
        0,
    )
    .await; // id 1
    insert_proxy_quelle(&pool, "V", "https://x/s.json?key=K", "vektor", 1, 1, 1).await; // id 2
    sqlx::query("INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) VALUES (2, 'https://127.0.0.1/{z}/{x}/{-y}.pbf', 'template')")
        .execute(&pool).await.unwrap(); // slot 1
    let (app, cookie) = proxy_app(pool).await;

    for pfad in [
        "/api/map/proxy/1/raster/64/0/0",
        "/api/map/proxy/1/raster/-1/0/0",
        "/api/map/proxy/1/raster/25/0/0",
        "/api/map/proxy/1/raster/3/8/0",
        "/api/map/proxy/1/raster/3/0/8",
        "/api/map/proxy/1/raster/3/-1/0",
        "/api/map/proxy/2/tile/1/-1/0/0",
        "/api/map/proxy/2/tile/1/64/0/0",
        "/api/map/proxy/2/tile/1/2/4/0",
        "/api/map/proxy/2/tile/1/2/0/-1",
        // Auch vor der Quellenprüfung: eine unbekannte Quelle liefert hier kein 404.
        "/api/map/proxy/999/raster/64/0/0",
    ] {
        let res = anfrage(&app, "GET", pfad, Some(&cookie), None).await;
        assert_eq!(res.status(), StatusCode::NO_CONTENT, "{pfad}");
    }

    // Gegenprobe: eine gültige Kachel erreicht den Abruf und endet am SSRF-Gate.
    let res = anfrage(
        &app,
        "GET",
        "/api/map/proxy/1/raster/3/7/7",
        Some(&cookie),
        None,
    )
    .await;
    assert!(res.status().is_server_error(), "{}", res.status());
    let res = anfrage(
        &app,
        "GET",
        "/api/map/proxy/2/tile/1/3/7/7",
        Some(&cookie),
        None,
    )
    .await;
    assert!(res.status().is_server_error(), "{}", res.status());
}

#[tokio::test]
async fn proxy_glyphs_ungueltiger_range_ist_400() {
    let pool = pool().await;
    insert_proxy_quelle(&pool, "G", "https://x/s.json?key=K", "vektor", 1, 1, 0).await;
    let (app, cookie) = proxy_app(pool).await;
    // range ohne Bindestrich → validiere_range schlägt fehl (vor slot_aufloesen) → 400.
    let res = anfrage(
        &app,
        "GET",
        "/api/map/proxy/1/glyphs/1/Arial/0_255",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn online_patch_und_delete_purgen_proxy_slots() {
    use lifeline_hub::karte::registry::repo;
    let pool = pool().await;
    common::start_admin(&pool).await;
    insert_proxy_quelle(&pool, "Q", "https://x/style.json?key=K", "vektor", 1, 1, 0).await; // id 1
    sqlx::query("INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) VALUES (1, 'https://x/sprite?key=K', 'sprite')")
        .execute(&pool).await.unwrap(); // slot 1
    let app = app_mit_pool(pool.clone());
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    // Slot existiert vor dem PATCH.
    assert!(repo::slot_aufloesen(&pool, 1, 1, "sprite")
        .await
        .unwrap()
        .is_some());
    // PATCH mit GEÄNDERTER url → Handler purged die (jetzt stale) Slots.
    let res = anfrage(
        &app, "PATCH", "/api/map/online-sources/1", Some(&cookie),
        Some(r#"{"name":"Q","url":"https://x/anders.json?key=K2","typ":"vektor","attribution":"© X","proxy":true}"#),
    ).await;
    assert_eq!(res.status(), StatusCode::OK);
    assert!(
        repo::slot_aufloesen(&pool, 1, 1, "sprite")
            .await
            .unwrap()
            .is_none(),
        "PATCH (URL-Wechsel) purged stale Slots"
    );

    // Neuen Slot anlegen, dann DELETE → ebenfalls weg (Handler-Purge + CASCADE).
    sqlx::query("INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) VALUES (1, 'https://x/s2?key=K2', 'sprite')")
        .execute(&pool).await.unwrap();
    let slot2: i64 =
        sqlx::query_scalar("SELECT id FROM karte_proxy_asset WHERE quelle_id = 1 LIMIT 1")
            .fetch_one(&pool)
            .await
            .unwrap();
    let res = anfrage(
        &app,
        "DELETE",
        "/api/map/online-sources/1",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
    assert!(
        repo::slot_aufloesen(&pool, 1, slot2, "sprite")
            .await
            .unwrap()
            .is_none(),
        "DELETE entfernt die Slots"
    );
}

#[tokio::test]
async fn proxy_tile_slot_auf_interne_adresse_ist_fehler_ssrf() {
    let pool = pool().await;
    insert_proxy_quelle(&pool, "S", "https://x/s.json?key=K", "vektor", 1, 1, 0).await;
    // Ein (z.B. von kompromittiertem Upstream eingeschleuster) Slot zeigt auf eine interne Adresse.
    sqlx::query("INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) VALUES (1, 'https://169.254.169.254/{z}/{x}/{y}', 'template')")
        .execute(&pool).await.unwrap();
    let (app, cookie) = proxy_app(pool).await;
    let res = anfrage(
        &app,
        "GET",
        "/api/map/proxy/1/tile/1/1/1/1",
        Some(&cookie),
        None,
    )
    .await;
    assert!(
        res.status().is_server_error(),
        "SSRF-Gate blockt internen Slot: {}",
        res.status()
    );
}

/// LLH-2079: `rewrite_style` mintet die `data`-URL einer GeoJSON-Quelle als `static`-Slot unter
/// `/api/map/proxy/{id}/asset/{slot}`. Die Route löst nur Slots der Art `static` derselben Quelle
/// auf: ein anderer Slot oder eine fremde Quelle ist 404.
#[tokio::test]
async fn proxy_asset_art_mismatch_und_fremde_quelle_404() {
    let pool = pool().await;
    insert_proxy_quelle(&pool, "Q", "https://x/s.json?key=K", "vektor", 1, 1, 0).await; // id 1
    insert_proxy_quelle(&pool, "Q2", "https://y/s.json?key=K", "vektor", 1, 1, 1).await; // id 2
    for (url, art) in [
        ("https://x/sprite?key=K", "sprite"),         // slot 1
        ("https://x/punkte.geojson?key=K", "static"), // slot 2
    ] {
        sqlx::query(
            "INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) VALUES (1, ?, ?)",
        )
        .bind(url)
        .bind(art)
        .execute(&pool)
        .await
        .unwrap();
    }
    let (app, cookie) = proxy_app(pool).await;
    for (pfad, warum) in [
        ("/api/map/proxy/1/asset/1", "art-Mismatch"),
        ("/api/map/proxy/2/asset/2", "fremde quelle"),
        ("/api/map/proxy/1/asset/99", "unbekannter slot"),
        ("/api/map/proxy/999/asset/2", "unbekannte quelle"),
    ] {
        let res = anfrage(&app, "GET", pfad, Some(&cookie), None).await;
        assert_eq!(res.status(), StatusCode::NOT_FOUND, "{warum}");
    }
}

/// LLH-2079: ein `static`-Slot auf eine interne Adresse wird aufgelöst (kein 404) und endet am
/// SSRF-Gate, bevor ein Abruf startet.
#[tokio::test]
async fn proxy_asset_slot_auf_interne_adresse_ist_fehler_ssrf() {
    let pool = pool().await;
    insert_proxy_quelle(&pool, "S", "https://x/s.json?key=K", "vektor", 1, 1, 0).await;
    sqlx::query("INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) VALUES (1, 'https://169.254.169.254/punkte.geojson', 'static')")
        .execute(&pool).await.unwrap();
    let (app, cookie) = proxy_app(pool).await;
    let res = anfrage(&app, "GET", "/api/map/proxy/1/asset/1", Some(&cookie), None).await;
    assert!(
        res.status().is_server_error(),
        "SSRF-Gate blockt internen Slot: {}",
        res.status()
    );
}

// ===== POST /api/map/offline-maps/build (Region-Bau-Trigger → karten-service, LFH-203/B2) =====

/// Wie `admin_app`, aber mit konfiguriertem karten-service (`url`+`token`) — für den
/// Bau-Trigger-Test braucht es EINE konkrete (Mock-)Adresse statt der toten `127.0.0.1:1` aus
/// `app_mit_pool_und_karten_service`.
async fn admin_app_mit_karten_service(url: &str, token: &str) -> (axum::Router, String) {
    let (app, _pool) = common::setup_mit_state(|s| {
        s.karten_service_url = Some(url.to_string());
        s.karten_service_token = Some(token.to_string());
        s.karten_dir = lifeline_hub::db::test_karten_dir();
    })
    .await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    (app, cookie)
}

/// Mini-Mock des zentralen karten-service (Muster: `download.rs::spawn_fixture`, `127.0.0.1:0`).
/// Beantwortet `POST /builds`, NACHDEM geprüft wurde, dass Bearer-Token und Body (`{"slug":..}`)
/// wie erwartet ankommen — falsche Werte lassen die Assertion in der Mock-Task panicken, der
/// Request bricht ab und der Test schlägt (indirekt, über den dadurch nicht-202-Status) fehl.
async fn spawn_karten_service_mock(
    erwartetes_token: &'static str,
    erwarteter_slug: &'static str,
) -> String {
    use axum::routing::post;
    use axum::Router;

    let mock = Router::new().route(
        "/builds",
        post(
            move |headers: axum::http::HeaderMap,
                  axum::Json(body): axum::Json<serde_json::Value>| async move {
                let auth = headers
                    .get(axum::http::header::AUTHORIZATION)
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or_default();
                assert_eq!(
                    auth,
                    format!("Bearer {erwartetes_token}"),
                    "Bearer-Token weitergereicht"
                );
                assert_eq!(body["slug"], erwarteter_slug, "slug im Body weitergereicht");
                axum::Json(serde_json::json!({ "job_id": 7 }))
            },
        ),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, mock).await.unwrap();
    });
    format!("http://127.0.0.1:{}", addr.port())
}

#[tokio::test]
async fn offline_bauen_forwardet_an_karten_service_und_liefert_202() {
    let mock_url = spawn_karten_service_mock("t", "bayern").await;
    let (app, cookie) = admin_app_mit_karten_service(&mock_url, "t").await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps/build",
        Some(&cookie),
        Some(r#"{"slug":"bayern"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::ACCEPTED);
    let v = json(res).await;
    assert_eq!(v["job_id"], 7);
}

#[tokio::test]
async fn offline_bauen_ohne_service_config_ist_501() {
    // Standard-Helfer: karten_service_url/-token beide None → Feature aus.
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps/build",
        Some(&cookie),
        Some(r#"{"slug":"bayern"}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_IMPLEMENTED);
}

#[tokio::test]
async fn offline_bauen_lehnt_leeren_slug_ab() {
    // Service ist konfiguriert (URL zeigt absichtlich ins Leere) — die Validierung muss VOR dem
    // Netzwerk-Call greifen, sonst würde dieser Test einen echten (scheiternden) Call auslösen.
    let (app, cookie) = admin_app_mit_karten_service("http://127.0.0.1:1", "t").await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/offline-maps/build",
        Some(&cookie),
        Some(r#"{"slug":""}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
}

// ===== GET /api/map/offline-maps/buildable-regions + /bau-status (Read-Proxies, LFH-203/B3) =====

#[tokio::test]
async fn baubare_regionen_ohne_service_config_liefert_leere_liste() {
    // Standard-Helfer: karten_service_url/-token beide None → Feature aus, aber lesend (kein 501
    // wie bei `bauen` — die Admin-UI-Liste soll einfach leer bleiben, kein Fehlerzustand).
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "GET",
        "/api/map/offline-maps/buildable-regions",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert!(
        v.as_array().unwrap().is_empty(),
        "leere Liste ohne Service-Konfiguration: {v:?}"
    );
}

#[tokio::test]
async fn bau_status_ohne_service_config_liefert_leere_liste() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "GET",
        "/api/map/offline-maps/build-status",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert!(
        v.as_array().unwrap().is_empty(),
        "leere Liste ohne Service-Konfiguration: {v:?}"
    );
}

/// Mini-Mock des zentralen karten-service für die beiden Read-Proxies (Muster:
/// `spawn_karten_service_mock` oben, hier aber `GET /regions` + `GET /builds`). Prüft das
/// weitergereichte Bearer-Token und liefert realistische Service-Antworten — `/builds` insbesondere
/// mit VERSCHACHTELTEM `status`-Objekt (mirrort die reale karten-service-Serialisierung). LFH-323:
/// lifeline-hub deserialisiert die Antwort jetzt typisiert (`Vec<RegionDto>`/`Vec<BuildJob>`) und
/// re-serialisiert sie — der Test belegt, dass die Wire-Form dabei byte-identisch bleibt.
async fn spawn_regionen_und_builds_mock(erwartetes_token: &'static str) -> String {
    use axum::routing::get;
    use axum::Router;

    fn pruefe_bearer(headers: &axum::http::HeaderMap, erwartetes_token: &str) {
        let auth = headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default();
        assert_eq!(
            auth,
            format!("Bearer {erwartetes_token}"),
            "Bearer-Token weitergereicht"
        );
    }

    let mock = Router::new()
        .route(
            "/regions",
            get(move |headers: axum::http::HeaderMap| async move {
                pruefe_bearer(&headers, erwartetes_token);
                axum::Json(serde_json::json!([
                    {"slug": "bayern", "name": "Bayern", "region": "DE-BY", "gruppe": "Bundesländer"}
                ]))
            }),
        )
        .route(
            "/builds",
            get(move |headers: axum::http::HeaderMap| async move {
                pruefe_bearer(&headers, erwartetes_token);
                axum::Json(serde_json::json!([
                    {
                        "id": 1,
                        "slug": "bayern",
                        "status": { "status": "building" },
                        "gestartet": "2026-01-01T00:00:00Z",
                        "beendet": null
                    }
                ]))
            }),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, mock).await.unwrap();
    });
    format!("http://127.0.0.1:{}", addr.port())
}

#[tokio::test]
async fn baubare_regionen_und_bau_status_forwarden_service_antwort_roh() {
    let mock_url = spawn_regionen_und_builds_mock("t").await;
    let (app, cookie) = admin_app_mit_karten_service(&mock_url, "t").await;

    let regionen_res = anfrage(
        &app,
        "GET",
        "/api/map/offline-maps/buildable-regions",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(regionen_res.status(), StatusCode::OK);
    let regionen = json(regionen_res).await;
    assert_eq!(
        regionen[0]["slug"], "bayern",
        "Region unverändert durchgereicht: {regionen:?}"
    );

    let status_res = anfrage(
        &app,
        "GET",
        "/api/map/offline-maps/build-status",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(status_res.status(), StatusCode::OK);
    let status = json(status_res).await;
    // Verschachteltes status.status statt geflacht — belegt, dass der typisierte Round-Trip
    // (LFH-323) die adjacently-tagged JobStatus-Form byte-identisch erhält.
    assert_eq!(
        status[0]["status"]["status"], "building",
        "verschachtelter Build-Status unverändert durchgereicht: {status:?}"
    );
}

// ===== Offline-Regionen: Reader je Pfad, Teildateien, Löschen bei laufendem Download (LFH-934) =====

/// Legt eine heruntergeladene Karte an (Zeile `bereit`, Pfad `karte-{id}.mbtiles`) und schreibt
/// ihre MBTiles mit einer Kachel `daten` nach `karten_dir`. Liefert die id.
async fn heruntergeladene_karte(
    pool: &sqlx::SqlitePool,
    karten_dir: &std::path::Path,
    daten: &[u8],
) -> i64 {
    use lifeline_hub::karte::registry::repo;
    let k = repo::neue_download_karte(
        pool,
        &repo::OfflineDownloadEingabe {
            name: "Region".into(),
            quell_url: "https://example.test/region.mbtiles".into(),
            lizenz: "© Test".into(),
            kachel_schema: "shortbread".into(),
            format: "pbf".into(),
            sortier: 0,
        },
    )
    .await
    .unwrap();
    let dateiname = format!("karte-{}.mbtiles", k.id);
    schreibe_fixture_mbtiles(&karten_dir.join(&dateiname), daten).await;
    repo::markiere_bereit(pool, k.id, &dateiname, 1, "abc")
        .await
        .unwrap();
    k.id
}

async fn kachel(app: &axum::Router, uri: &str) -> (StatusCode, Vec<u8>) {
    let res = anfrage(app, "GET", uri, None, None).await;
    let status = res.status();
    let bytes = to_bytes(res.into_body(), usize::MAX).await.unwrap();
    (status, bytes.to_vec())
}

// Zwei bereite Regionen, verschränkt abgefragt wie MapLibre mit zwei Vector-Sources: jede liefert
// ihre eigene Kachel. (Dass jede Datei dabei nur einmal geöffnet wird, belegt der Unit-Test
// `abwechselnder_abruf_oeffnet_jede_datei_einmal` in `crates/lifeline-fachmodule/src/karte/mbtiles.rs`.)
#[tokio::test]
async fn zwei_regionen_verschraenkt_liefern_je_ihre_kachel() {
    let pool = pool().await;
    let dir = tempfile::tempdir().unwrap();
    let a = heruntergeladene_karte(&pool, dir.path(), &[0xAA]).await;
    let b = heruntergeladene_karte(&pool, dir.path(), &[0xBB]).await;
    let app = app_mit(pool, dir.path().to_path_buf());
    for _ in 0..3 {
        let (s, d) = kachel(&app, &format!("/api/map/offline/{a}/tiles/1/0/0")).await;
        assert_eq!((s, d), (StatusCode::OK, vec![0xAA]));
        let (s, d) = kachel(&app, &format!("/api/map/offline/{b}/tiles/1/0/0")).await;
        assert_eq!((s, d), (StatusCode::OK, vec![0xBB]));
    }
}

// Containment gegen Symlinks bleibt: eine registrierte Datei, die auf eine MBTiles außerhalb des
// karten_dir zeigt, wird nicht ausgeliefert — auch nicht beim zweiten Abruf.
#[cfg(unix)]
#[tokio::test]
async fn symlink_aus_dem_karten_dir_heraus_liefert_nichts() {
    let pool = pool().await;
    let dir = tempfile::tempdir().unwrap();
    let fremd = tempfile::tempdir().unwrap();
    let ziel = fremd.path().join("fremd.mbtiles");
    schreibe_fixture_mbtiles(&ziel, &[0xEE]).await;
    std::os::unix::fs::symlink(&ziel, dir.path().join("link.mbtiles")).unwrap();
    registriere_und_aktiviere(&pool, "link.mbtiles", "pbf").await;
    let app = app_mit(pool, dir.path().to_path_buf());
    for _ in 0..2 {
        let (s, d) = kachel(&app, "/api/map/offline/tiles/1/0/0").await;
        assert_eq!(s, StatusCode::NO_CONTENT);
        assert!(d.is_empty());
    }
}

// Ein In-Place-Reload lässt die Zeile `bereit`; bricht der Server mitten im Download ab, bleibt
// die `.part` liegen. Die Crash-Recovery räumt sie, die Karte bleibt bereit und auslieferbar.
#[tokio::test]
async fn neustart_raeumt_teildatei_einer_bereiten_karte() {
    use lifeline_hub::karte::registry::repo;
    let pool = pool().await;
    let dir = tempfile::tempdir().unwrap();
    let id = heruntergeladene_karte(&pool, dir.path(), &[0xAA]).await;
    let part = dir.path().join(format!("karte-{id}.mbtiles.part"));
    std::fs::write(&part, b"halber Reload").unwrap();
    let fremd = dir.path().join("notizen.txt");
    std::fs::write(&fremd, b"bleibt").unwrap();

    lifeline_hub::karte::download::raeume_nach_neustart(&pool, dir.path()).await;

    assert!(!part.exists(), "Teildatei des Reloads ist weg");
    assert!(fremd.exists(), "fremde Datei bleibt");
    let k = repo::finde_offline_karte(&pool, id).await.unwrap().unwrap();
    assert_eq!(k.status, "bereit");
    let app = app_mit(pool, dir.path().to_path_buf());
    let (s, d) = kachel(&app, &format!("/api/map/offline/{id}/tiles/1/0/0")).await;
    assert_eq!((s, d), (StatusCode::OK, vec![0xAA]));
}

// Löschen bei laufendem Download: 422 und keine Datei angefasst. Nach dem Abbruch (der Task
// räumt seinen Fortschritt-Eintrag) löscht DELETE wie bisher.
#[tokio::test]
async fn loeschen_bei_laufendem_download_ist_422() {
    use lifeline_hub::karte::download::{neue_fortschritt_map, Fortschritt};
    use std::sync::atomic::Ordering;
    use std::sync::Arc;
    let karten_dir = lifeline_hub::db::test_karten_dir();
    let fortschritt = neue_fortschritt_map();
    let (app, pool) = {
        let (karten_dir, fortschritt) = (karten_dir.clone(), fortschritt.clone());
        common::setup_mit_state(move |s| {
            s.karten_dir = karten_dir;
            s.download_fortschritt = fortschritt;
        })
        .await
    };
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let id = heruntergeladene_karte(&pool, &karten_dir, &[0xAA]).await;
    let datei = karten_dir.join(format!("karte-{id}.mbtiles"));
    let part = karten_dir.join(format!("karte-{id}.mbtiles.part"));
    std::fs::write(&part, b"laeuft").unwrap();
    let f = Arc::new(Fortschritt::default());
    fortschritt.write().unwrap().insert(id, f.clone());

    let uri = format!("/api/map/offline-maps/{id}");
    let res = anfrage(&app, "DELETE", &uri, Some(&cookie), None).await;
    assert_eq!(res.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert!(json(res).await["error"]
        .as_str()
        .unwrap()
        .contains("abbrechen"));
    assert!(datei.exists() && part.exists(), "keine Datei entlinkt");
    let k = lifeline_hub::karte::registry::repo::finde_offline_karte(&pool, id)
        .await
        .unwrap();
    assert!(k.is_some(), "Zeile bleibt");

    let res = anfrage(
        &app,
        "POST",
        &format!("/api/map/offline-maps/{id}/cancel"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
    assert!(f.abbruch.load(Ordering::Relaxed));
    // Der Download-Task endet und gibt seinen Slot frei.
    fortschritt.write().unwrap().remove(&id);

    let res = anfrage(&app, "DELETE", &uri, Some(&cookie), None).await;
    assert_eq!(res.status(), StatusCode::NO_CONTENT);
    assert!(!datei.exists() && !part.exists(), "Dateien gelöscht");
    assert!(
        fortschritt.read().unwrap().is_empty(),
        "Löschen gibt seinen Slot wieder frei"
    );
}

// Containment je Anfrage, auch nach einem Cache-Treffer: wird die ausgelieferte Datei durch einen
// Symlink nach außen ersetzt, antwortet die Auslieferung 204 statt die fremde Datei zu lesen.
#[cfg(unix)]
#[tokio::test]
async fn symlink_nach_cache_treffer_liefert_nichts() {
    let pool = pool().await;
    let dir = tempfile::tempdir().unwrap();
    let fremd = tempfile::tempdir().unwrap();
    let ziel = fremd.path().join("fremd.mbtiles");
    schreibe_fixture_mbtiles(&ziel, &[0xEE]).await;
    let id = heruntergeladene_karte(&pool, dir.path(), &[0xAA]).await;
    let app = app_mit(pool, dir.path().to_path_buf());
    let uri = format!("/api/map/offline/{id}/tiles/1/0/0");
    assert_eq!(kachel(&app, &uri).await, (StatusCode::OK, vec![0xAA]));

    let datei = dir.path().join(format!("karte-{id}.mbtiles"));
    std::fs::remove_file(&datei).unwrap();
    std::os::unix::fs::symlink(&ziel, &datei).unwrap();

    let (s, d) = kachel(&app, &uri).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert!(d.is_empty());
}

// Löschen gibt den Pool genau dieser Karte frei: ein Neu-Download unter derselben id (gleicher
// Pfad, neue Inode) liefert den neuen Inhalt, die andere Region bleibt unberührt.
#[tokio::test]
async fn loeschen_verwirft_den_reader_der_karte() {
    let karten_dir = lifeline_hub::db::test_karten_dir();
    let (app, pool) = {
        let karten_dir = karten_dir.clone();
        common::setup_mit_state(move |s| s.karten_dir = karten_dir).await
    };
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    // b zuerst: a trägt die höchste rowid und wird nach dem Löschen neu vergeben.
    let b = heruntergeladene_karte(&pool, &karten_dir, &[0xBB]).await;
    let a = heruntergeladene_karte(&pool, &karten_dir, &[0xAA]).await;
    let (s, d) = kachel(&app, &format!("/api/map/offline/{a}/tiles/1/0/0")).await;
    assert_eq!((s, d), (StatusCode::OK, vec![0xAA]));
    let (s, _) = kachel(&app, &format!("/api/map/offline/{b}/tiles/1/0/0")).await;
    assert_eq!(s, StatusCode::OK);

    let res = anfrage(
        &app,
        "DELETE",
        &format!("/api/map/offline-maps/{a}"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NO_CONTENT);

    // Neu-Download vergibt die freie rowid erneut → derselbe Pfad mit neuem Inhalt.
    let neu = heruntergeladene_karte(&pool, &karten_dir, &[0xCC]).await;
    assert_eq!(
        neu, a,
        "ohne AUTOINCREMENT vergibt SQLite max(rowid) + 1 neu"
    );
    let (s, d) = kachel(&app, &format!("/api/map/offline/{a}/tiles/1/0/0")).await;
    assert_eq!((s, d), (StatusCode::OK, vec![0xCC]));
    let (s, d) = kachel(&app, &format!("/api/map/offline/{b}/tiles/1/0/0")).await;
    assert_eq!((s, d), (StatusCode::OK, vec![0xBB]));
}

/// Copernicus (LLH-1200) ist bbox-pflichtig wie Energie, mit derselben Spannengrenze von 3°.
#[tokio::test]
async fn fachebenen_copernicus_ohne_oder_mit_zu_grosser_bbox_ist_400() {
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit_pool(pool);
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/copernicus",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    let fehler = json(res).await["error"].as_str().unwrap().to_string();
    assert!(fehler.contains("bbox"), "{fehler}");
    for bbox in ["1,2,3", "9.4,48.7,9.1,48.9", "6.0,47.0,10.0,49.0"] {
        let uri = format!("/api/map/overlays/copernicus?bbox={bbox}");
        let res = anfrage(&app, "GET", &uri, Some(&cookie), None).await;
        assert_eq!(res.status(), StatusCode::BAD_REQUEST, "bbox {bbox}");
        let fehler = json(res).await["error"].as_str().unwrap().to_string();
        assert!(fehler.contains("bbox"), "{bbox}: {fehler}");
    }
}

/// Antwort vorher in den Cache (Schlüssel als Literal, netzunabhängig): mit und ohne Archiv
/// sind es zwei Stände.
#[tokio::test]
async fn fachebenen_copernicus_trennt_archiv_im_cache() {
    use lifeline_hub::karte::typen::FachebeneAntwort;
    let karten_dir = lifeline_hub::db::test_karten_dir();
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, karten_dir.clone());
    let cache_pool = lifeline_hub::cache_db::cache_pool(&karten_dir)
        .await
        .unwrap();
    let gebiet = |emsr: &str| {
        serde_json::json!({ "type": "FeatureCollection", "features": [{
            "type": "Feature",
            "geometry": { "type": "Polygon", "coordinates": [[[9.1, 48.7], [9.4, 48.7], [9.4, 48.9], [9.1, 48.7]]] },
            "properties": { "art": "gebiet", "klasse": "gebiet", "emsr": emsr }
        }] })
    };
    let leer = FachebeneAntwort::ok(
        "copernicus",
        "x",
        None,
        serde_json::json!({ "type": "FeatureCollection", "features": [] }),
    );
    let archiv = FachebeneAntwort::ok(
        "copernicus",
        "x",
        Some("2024-06-03 17:16:00".into()),
        gebiet("EMSR728"),
    );
    lifeline_hub::karte::cache::setze(&cache_pool, "copernicus:9.10,48.70,9.40,48.90", &leer).await;
    lifeline_hub::karte::cache::setze(
        &cache_pool,
        "copernicus-archiv:9.10,48.70,9.40,48.90",
        &archiv,
    )
    .await;

    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/copernicus?bbox=9.1,48.7,9.4,48.9",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(json(res).await["status"], "leer");

    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/copernicus?bbox=9.1,48.7,9.4,48.9&archiv=1",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["status"], "ok");
    assert_eq!(
        v["features"]["features"][0]["properties"]["emsr"],
        "EMSR728"
    );
}

/// Bilderliste der Copernicus-Satellitenbilder (LLH-2021): bbox-pflichtig wie die Vektorebene.
#[tokio::test]
async fn copernicus_bilder_ohne_oder_mit_zu_grosser_bbox_ist_400() {
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit_pool(pool);
    for uri in [
        "/api/map/overlays/copernicus/images".to_string(),
        "/api/map/overlays/copernicus/images?bbox=6.0,47.0,10.0,49.0".to_string(),
    ] {
        let res = anfrage(&app, "GET", &uri, Some(&cookie), None).await;
        assert_eq!(res.status(), StatusCode::BAD_REQUEST, "{uri}");
        let fehler = json(res).await["error"].as_str().unwrap().to_string();
        assert!(fehler.contains("bbox"), "{uri}: {fehler}");
    }
}

/// Mit und ohne Archiv sind es zwei Stände der Bilderliste (Schlüssel als Literal).
#[tokio::test]
async fn copernicus_bilder_trennt_archiv_im_cache() {
    use lifeline_hub::karte::typen::FachebeneAntwort;
    let karten_dir = lifeline_hub::db::test_karten_dir();
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = app_mit(pool, karten_dir.clone());
    let cache_pool = lifeline_hub::cache_db::cache_pool(&karten_dir)
        .await
        .unwrap();
    let leer = FachebeneAntwort::ok(
        "copernicus_bilder",
        "x",
        None,
        serde_json::json!({ "type": "FeatureCollection", "features": [] }),
    );
    let archiv = FachebeneAntwort::ok(
        "copernicus_bilder",
        "x",
        Some("2024-06-10 10:13:00".into()),
        serde_json::json!({ "type": "FeatureCollection", "features": [{
            "type": "Feature",
            "geometry": { "type": "Polygon", "coordinates": [[[12.6, 48.9], [12.7, 48.9], [12.7, 49.0], [12.6, 48.9]]] },
            "properties": { "bild": "0123456789abcdef", "emsr": "EMSR728" }
        }] }),
    );
    let k = "12.50,48.80,12.80,49.00";
    lifeline_hub::karte::cache::setze(&cache_pool, &format!("copernicus-bilder:{k}"), &leer).await;
    lifeline_hub::karte::cache::setze(
        &cache_pool,
        &format!("copernicus-bilder-archiv:{k}"),
        &archiv,
    )
    .await;
    let basis = "/api/map/overlays/copernicus/images?bbox=12.5,48.8,12.8,49.0";
    let res = anfrage(&app, "GET", basis, Some(&cookie), None).await;
    assert_eq!(res.status(), StatusCode::OK);
    let a = json(res).await;
    assert_eq!(
        (a["quelle"].as_str(), a["status"].as_str()),
        (Some("copernicus_bilder"), Some("leer"))
    );
    let res = anfrage(
        &app,
        "GET",
        &format!("{basis}&archiv=1"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(json(res).await["status"], "ok");
}

/// Kachelroute: nur Kennungen, nie Pfade; falsche Kachel 400, unbekanntes Bild 404, eine Kachel
/// im Cache kommt mit festem Cache-Kopf.
#[tokio::test]
async fn copernicus_bildkachel_pruefungen_und_cache() {
    let karten_dir = lifeline_hub::db::test_karten_dir();
    let pool = pool().await;
    common::start_admin(&pool).await;
    let app = app_mit(pool, karten_dir.clone());
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let pfad = |rest: &str| format!("/api/map/overlays/copernicus/images/{rest}");
    // Wie die Proxy-Kacheln (LFH-1072): ohne Sitzung 401, bevor irgendetwas geprüft wird.
    for rest in [
        "0123456789abcdef/10/1/2",
        "0123456789abcdef/25/0/0",
        "zu-kurz/10/1/2",
    ] {
        let res = anfrage(&app, "GET", &pfad(rest), None, None).await;
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED, "{rest}");
    }
    for (rest, soll) in [
        ("0123456789abcdef/25/0/0", StatusCode::BAD_REQUEST),
        ("0123456789abcdef/10/1024/0", StatusCode::BAD_REQUEST),
        ("0123456789abcdef/10/1/2", StatusCode::NOT_FOUND),
        ("zu-kurz/10/1/2", StatusCode::NOT_FOUND),
        ("..%2F..%2Fetc/10/1/2", StatusCode::NOT_FOUND),
    ] {
        let res = anfrage(&app, "GET", &pfad(rest), Some(&cookie), None).await;
        assert_eq!(res.status(), soll, "{rest}");
    }
    let cache = lifeline_hub::karte::tile_cache::cache_oeffnen(&karten_dir)
        .await
        .unwrap();
    lifeline_hub::karte::tile_cache::schreibe_eintrag(
        &cache,
        "cog:0123456789abcdef/10/1/2",
        b"\x89PNG",
        "image/png",
    )
    .await;
    let res = anfrage(
        &app,
        "GET",
        &pfad("0123456789abcdef/10/1/2"),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers()["content-type"], "image/png");
    assert_eq!(
        res.headers()["cache-control"],
        "private, max-age=86400, immutable"
    );
}

// ===== NINA abschaltbar (LLH-2104) =====

/// Attrappe von warnung.bund.de: zählt jede Anfrage und liefert eine leere Warnliste. Gibt die
/// Basis-URL (wie `NINA_BASIS_URL`, ohne `/` am Ende) und den Zähler zurück.
async fn nina_attrappe() -> (String, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    let zaehler = Arc::new(AtomicUsize::new(0));
    let z = zaehler.clone();
    let stub = axum::Router::new().fallback(move || {
        let z = z.clone();
        async move {
            z.fetch_add(1, Ordering::SeqCst);
            axum::Json(serde_json::json!([]))
        }
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let basis = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, stub).await.unwrap() });
    (basis, zaehler)
}

/// Router mit eigenem Karten-Verzeichnis und einem `FachebenenState` nach Wahl.
async fn nina_app(fachebenen: lifeline_hub::karte::FachebenenState) -> (axum::Router, String) {
    katalog_ohne_netz();
    let pool = pool().await;
    let cookie = sitzung(&pool).await;
    let app = build_router(AppState {
        karten_dir: lifeline_hub::db::test_karten_dir(),
        fachebenen,
        ..common::test_state(&pool, &LiveHub::new())
    });
    (app, cookie)
}

/// Gegenprobe zu den Abschalt-Tests: eingeschaltet fragt die Ebene die Quelle wirklich ab,
/// sonst bewiese ein Zähler von 0 dort nichts.
#[tokio::test]
async fn nina_eingeschaltet_fragt_die_quelle_ab() {
    let (basis, zaehler) = nina_attrappe().await;
    let (app, cookie) =
        nina_app(lifeline_hub::karte::FachebenenState::neu().mit_nina_basis_url(&basis)).await;
    let res = anfrage(&app, "GET", "/api/map/overlays/nina", Some(&cookie), None).await;
    assert_eq!(res.status(), StatusCode::OK);
    assert!(zaehler.load(std::sync::atomic::Ordering::SeqCst) >= 1);
}

/// Akzeptanzkriterium LLH-2104: abgeschaltet geht kein Request an die Quelle, und die Route
/// antwortet 404 statt einer Offline-Ebene.
#[tokio::test]
async fn abgeschaltete_nina_ist_404_ohne_abruf() {
    let (basis, zaehler) = nina_attrappe().await;
    let (app, cookie) = nina_app(
        lifeline_hub::karte::FachebenenState::neu()
            .mit_nina_basis_url(&basis)
            .mit_abgeschaltet(&["nina"]),
    )
    .await;
    let res = anfrage(&app, "GET", "/api/map/overlays/nina", Some(&cookie), None).await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    assert_eq!(zaehler.load(std::sync::atomic::Ordering::SeqCst), 0);
}

/// Eine bedingte Anfrage mit altem ETag bekommt kein 304, sondern ebenfalls 404.
#[tokio::test]
async fn abgeschaltete_nina_ist_auch_bedingt_404() {
    let (basis, zaehler) = nina_attrappe().await;
    let (app, cookie) = nina_app(
        lifeline_hub::karte::FachebenenState::neu()
            .mit_nina_basis_url(&basis)
            .mit_abgeschaltet(&["nina"]),
    )
    .await;
    let res = anfrage_bedingt(&app, &cookie, "/api/map/overlays/nina", "\"x\"").await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    assert_eq!(zaehler.load(std::sync::atomic::Ordering::SeqCst), 0);
}

/// Die Abschaltung betrifft nur die genannte Ebene; eine unbekannte Quelle bleibt 400.
#[tokio::test]
async fn abschaltung_laesst_unbekannte_quelle_bei_400() {
    let (app, cookie) =
        nina_app(lifeline_hub::karte::FachebenenState::neu().mit_abgeschaltet(&["nina"])).await;
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/gibtsnicht",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn config_meldet_abgeschaltete_fachebenen() {
    let (app, cookie) =
        nina_app(lifeline_hub::karte::FachebenenState::neu().mit_abgeschaltet(&["nina"])).await;
    let v = json(anfrage(&app, "GET", "/api/map/config", Some(&cookie), None).await).await;
    assert_eq!(v["fachebenen_abgeschaltet"], serde_json::json!(["nina"]));

    let (app, cookie) = nina_app(lifeline_hub::karte::FachebenenState::neu()).await;
    let v = json(anfrage(&app, "GET", "/api/map/config", Some(&cookie), None).await).await;
    assert_eq!(v["fachebenen_abgeschaltet"], serde_json::json!([]));
}

/// Ohne Internet (LLH-2680): alle Fachebenen aus dem Netz sind abgeschaltet, ohne Abruf, und die
/// Config meldet sie; KRITIS (eigener Bestand) bleibt, eine schon abgeschaltete NINA zählt einmal.
#[tokio::test]
async fn ohne_internet_schaltet_die_fachebenen_aus_dem_netz_ab() {
    let (basis, zaehler) = nina_attrappe().await;
    let (app, cookie) = nina_app(
        lifeline_hub::karte::FachebenenState::neu()
            .mit_nina_basis_url(&basis)
            .mit_abgeschaltet(&["nina"])
            .ohne_internet(),
    )
    .await;
    let v = json(anfrage(&app, "GET", "/api/map/config", Some(&cookie), None).await).await;
    let mut gemeldet: Vec<String> =
        serde_json::from_value(v["fachebenen_abgeschaltet"].clone()).unwrap();
    gemeldet.sort();
    let mut erwartet: Vec<String> = lifeline_hub::karte::FACHEBENEN_AUS_DEM_NETZ
        .iter()
        .map(|q| q.to_string())
        .collect();
    erwartet.sort();
    assert_eq!(gemeldet, erwartet);
    assert!(!gemeldet.contains(&"kritis".to_string()));
    for quelle in lifeline_hub::karte::FACHEBENEN_AUS_DEM_NETZ {
        let pfad = format!("/api/map/overlays/{quelle}?bbox=8.7,53.0,8.9,53.1");
        let res = anfrage(&app, "GET", &pfad, Some(&cookie), None).await;
        assert_eq!(res.status(), StatusCode::NOT_FOUND, "{quelle}");
    }
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/copernicus/images?bbox=8.7,53.0,8.9,53.1",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    assert_eq!(zaehler.load(std::sync::atomic::Ordering::SeqCst), 0);
}

/// Die Parken-Ebene (LLH-1637) ist eine bekannte Quelle und liefert ihren Cache-Stand,
/// hermetisch wie `fachebenen_autobahn_liefert_gecachte_antwort`.
#[tokio::test]
async fn fachebenen_autobahn_parken_liefert_gecachte_antwort() {
    use lifeline_hub::karte::typen::FachebeneAntwort;
    let dir = lifeline_hub::db::test_karten_dir();
    let cache = lifeline_hub::cache_db::cache_pool(&dir).await.unwrap();
    let gecacht = FachebeneAntwort::ok(
        "autobahn_parken",
        "Autobahn GmbH des Bundes",
        None,
        serde_json::json!({ "type": "FeatureCollection", "features": [
            { "type": "Feature",
              "geometry": { "type": "Point", "coordinates": [8.83, 53.02] },
              "properties": { "titel": "Krummhörens Kuhlen", "kategorie": "rastanlage",
                              "lkw_stellplaetze": 4 } }
        ]}),
    );
    assert!(lifeline_hub::karte::cache::setze(&cache, "autobahn_parken", &gecacht).await);

    let pool = pool().await;

    let cookie = sitzung(&pool).await;

    let app = app_mit(pool, dir);
    let res = anfrage(
        &app,
        "GET",
        "/api/map/overlays/autobahn_parken",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v: serde_json::Value =
        serde_json::from_slice(&to_bytes(res.into_body(), usize::MAX).await.unwrap()).unwrap();
    assert_eq!(v["quelle"], "autobahn_parken");
    assert_eq!(v["status"], "ok");
    assert_eq!(v["attribution"], "Autobahn GmbH des Bundes");
    assert_eq!(
        v["features"]["features"][0]["properties"]["kategorie"],
        "rastanlage"
    );
}

// ── Direkte Quellen nur mit https (LLH-2234, ADR-0127) ──────────────────────────────────────
//
// Der Browser lädt direkte Quellen selbst, und die scharfe App-CSP erlaubt fremde Hosts nur über
// `https:`. Eine `http://`-Direktquelle lüde also nie; der Server lehnt sie beim Speichern ab
// (422). Der Proxy holt `http://` weiter, die CSP sieht ihn nicht.

async fn admin_app_mit_pool() -> (axum::Router, String, sqlx::SqlitePool) {
    katalog_ohne_netz();
    let (app, pool) =
        common::setup_mit_state(|s| s.karten_dir = lifeline_hub::db::test_karten_dir()).await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    (app, cookie, pool)
}

const HTTPS_MELDUNG: &str =
    "Direkte Kartenquellen brauchen https://. Für http-Quellen den Server-Proxy einschalten.";

#[tokio::test]
async fn anlegen_direkt_http_ergibt_422() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&cookie),
        Some(r#"{"name":"H","url":"http://tiles.example/{z}/{x}/{y}.png","typ":"raster","attribution":"© X","proxy":false}"#),
    )
    .await;
    assert_eq!(res.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(json(res).await["error"], HTTPS_MELDUNG);
}

#[tokio::test]
async fn anlegen_direkt_https_grossgeschrieben_geht() {
    let (app, cookie) = admin_app().await;
    online_quelle_anlegen(
        &app,
        &cookie,
        r#"{"name":"G","url":" HTTPS://a.example/{z}/{x}/{y}.png ","typ":"raster","attribution":"© X","proxy":false}"#,
    )
    .await;
}

#[tokio::test]
async fn anlegen_proxy_http_geht() {
    let (app, cookie) = admin_app().await;
    let res = anfrage(
        &app,
        "POST",
        "/api/map/online-sources",
        Some(&cookie),
        Some(r#"{"name":"P","url":"http://tiles.example/{z}/{x}/{y}.png","typ":"raster","attribution":"© X","proxy":true}"#),
    )
    .await;
    assert_ne!(res.status(), StatusCode::UNPROCESSABLE_ENTITY);
}

/// Altbestand: eine `http://`-Direktquelle aus der Zeit vor der Regel, direkt in der DB.
async fn http_bestand(pool: &sqlx::SqlitePool) -> i64 {
    sqlx::query_scalar(
        "INSERT INTO karte_online_quelle (name,url,typ,attribution,sortier,aktiv,proxy) \
         VALUES ('Alt','http://alt.example/{z}/{x}/{y}.png','raster','© X',0,1,0) RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn patch(app: &axum::Router, cookie: &str, id: i64, body: &str) -> Response {
    anfrage(
        app,
        "PATCH",
        &format!("/api/map/online-sources/{id}"),
        Some(cookie),
        Some(body),
    )
    .await
}

#[tokio::test]
async fn patch_name_an_http_bestand_geht() {
    let (app, cookie, pool) = admin_app_mit_pool().await;
    let id = http_bestand(&pool).await;
    assert_eq!(
        patch(&app, &cookie, id, r#"{"name":"Alt2"}"#)
            .await
            .status(),
        StatusCode::OK
    );
}

#[tokio::test]
async fn patch_aktiv_an_http_bestand_geht() {
    let (app, cookie, pool) = admin_app_mit_pool().await;
    let id = http_bestand(&pool).await;
    assert_eq!(
        patch(&app, &cookie, id, r#"{"aktiv":false}"#)
            .await
            .status(),
        StatusCode::OK
    );
}

#[tokio::test]
async fn patch_proxy_false_mit_http_bestand_ergibt_422() {
    let (app, cookie, pool) = admin_app_mit_pool().await;
    // Eine http-Quelle über den Proxy: auf direkt umschalten hieße, der Browser lädt `http://`.
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO karte_online_quelle (name,url,typ,attribution,sortier,aktiv,proxy) \
         VALUES ('P','http://alt.example/{z}/{x}/{y}.png','raster','© X',0,1,1) RETURNING id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let res = patch(&app, &cookie, id, r#"{"proxy":false}"#).await;
    assert_eq!(res.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(json(res).await["error"], HTTPS_MELDUNG);
}

#[tokio::test]
async fn patch_url_http_ohne_proxy_ergibt_422() {
    let (app, cookie) = admin_app().await;
    let id = online_quelle_anlegen(
        &app,
        &cookie,
        r#"{"name":"D","url":"https://tiles.example/a","typ":"vektor","attribution":"© OSM","proxy":false}"#,
    )
    .await;
    let res = patch(&app, &cookie, id, r#"{"url":"http://tiles.example/a"}"#).await;
    assert_eq!(res.status(), StatusCode::UNPROCESSABLE_ENTITY);
}

/// Das Formular der Verwaltung schickt immer den ganzen Körper, auch `url` und `proxy`. Eine
/// Altquelle mit `http://` lässt sich darüber trotzdem umbenennen und abschalten, solange das
/// Paar (url, proxy) gleich bleibt.
#[tokio::test]
async fn patch_vollstaendiger_body_an_http_bestand_geht() {
    let (app, cookie, pool) = admin_app_mit_pool().await;
    let id = http_bestand(&pool).await;
    let body = r#"{"name":"Alt2","url":"http://alt.example/{z}/{x}/{y}.png","typ":"raster","attribution":"© X","sortier":0,"aktiv":false,"proxy":false,"dunkel":false}"#;
    assert_eq!(
        patch(&app, &cookie, id, body).await.status(),
        StatusCode::OK
    );
}

/// LLH-2738: Ohne Internet gibt es keine Online-Grundkarten. Die Config meldet `ohne_internet`
/// und keine Online-Quelle, auch keine eingetragene, und der Kachel-Proxy antwortet 404, ohne
/// abzurufen. Gegenprobe: mit Internet steht dieselbe Quelle in der Config.
#[tokio::test]
async fn ohne_internet_keine_online_grundkarten_und_kein_proxy() {
    let pool = pool().await;
    insert_proxy_quelle(
        &pool,
        "Liberty",
        "https://tiles.invalid/styles/liberty",
        "vektor",
        1,
        1,
        0,
    )
    .await;
    let id: i64 = sqlx::query_scalar("SELECT id FROM karte_online_quelle WHERE name = 'Liberty'")
        .fetch_one(&pool)
        .await
        .unwrap();
    let cookie = sitzung(&pool).await;
    katalog_ohne_netz();
    let app = |fachebenen| {
        build_router(AppState {
            karten_dir: lifeline_hub::db::test_karten_dir(),
            fachebenen,
            ..common::test_state(&pool, &LiveHub::new())
        })
    };

    let mit = app(lifeline_hub::karte::FachebenenState::neu());
    let v = json(anfrage(&mit, "GET", "/api/map/config", Some(&cookie), None).await).await;
    assert!(v["ohne_internet"].is_null(), "fehlt, wenn false");
    assert_eq!(v["online_styles"].as_array().unwrap().len(), 1);

    let ohne = app(lifeline_hub::karte::FachebenenState::neu().ohne_internet());
    let v = json(anfrage(&ohne, "GET", "/api/map/config", Some(&cookie), None).await).await;
    assert_eq!(v["ohne_internet"], serde_json::json!(true));
    assert!(v["online_styles"].as_array().unwrap().is_empty());
    for pfad in [
        format!("/api/map/proxy/{id}/style.json"),
        format!("/api/map/proxy/{id}/raster/1/0/0"),
    ] {
        let res = anfrage(&ohne, "GET", &pfad, Some(&cookie), None).await;
        assert_eq!(res.status(), StatusCode::NOT_FOUND, "{pfad}");
    }
}

/// LLH-2738: Ohne Internet und ohne eigene Katalogadresse ist der Vorgabe-Katalog abgeschaltet:
/// Katalog 409 ohne Abruf, Status `katalog_abgeschaltet` mit Automatik aus, obwohl „an“
/// gespeichert ist.
#[tokio::test]
async fn ohne_vorgabe_katalog_sagt_der_katalog_es() {
    katalog_ohne_netz();
    let (app, pool) = common::setup_mit_state(|s| {
        s.karten_dir = lifeline_hub::db::test_karten_dir();
        s.auto_aktualisierung = s.auto_aktualisierung.clone().ohne_vorgabe_katalog();
    })
    .await;
    lifeline_hub::karte::registry::repo::speichere_auto_aktualisierung(&pool, true, 6, None)
        .await
        .unwrap();
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    let res = anfrage(
        &app,
        "GET",
        "/api/map/offline-maps/catalog",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::CONFLICT);

    let res = anfrage(
        &app,
        "GET",
        "/api/map/offline-maps/auto-update",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let v = json(res).await;
    assert_eq!(v["katalog_abgeschaltet"], serde_json::json!(true));
    assert_eq!(v["automatisch"], serde_json::json!(false));
    assert!(v["naechste_pruefung_at"].is_null());
}
