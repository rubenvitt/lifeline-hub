use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use tower::ServiceExt;

use crate::common;
use common::{login_cookie, setup};

#[tokio::test]
async fn admin_kann_backup_herunterladen() {
    let app = setup().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/backup")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(resp.status(), StatusCode::OK);
    let disposition = resp
        .headers()
        .get(header::CONTENT_DISPOSITION)
        .unwrap()
        .to_str()
        .unwrap()
        .to_string();
    assert!(disposition.contains("attachment"));
    assert!(disposition.contains(".sqlite"));

    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    assert!(
        bytes.starts_with(b"SQLite format 3\0"),
        "Download muss eine echte SQLite-Datenbank sein"
    );
    // Der Streaming-Pfad (Body::from_stream, 64-KiB-Chunks) wird nur ab dem zweiten
    // try_unfold-Durchlauf geübt. Der VACUUM-Snapshot der ~90 Migrationen liegt weit
    // darüber — diese Assertion macht die Multi-Chunk-Abdeckung explizit, statt sie von
    // der Snapshot-Größe abhängen zu lassen (fiele die je unter 64 KiB, würde dieser
    // Test die verschwundene Chunk-Grenzen-Abdeckung melden statt sie still zu verlieren).
    assert!(
        bytes.len() > 64 * 1024,
        "Backup muss den Multi-Chunk-Streaming-Pfad betreten (>64 KiB), war {} Bytes",
        bytes.len()
    );

    let dir = tempfile::tempdir().unwrap();
    let pfad = dir.path().join("heruntergeladen.sqlite");
    std::fs::write(&pfad, &bytes).unwrap();
    let options = sqlx::sqlite::SqliteConnectOptions::new()
        .filename(&pfad)
        .read_only(true);
    let pool = sqlx::SqlitePool::connect_with(options).await.unwrap();
    let admin_da: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(admin_da, 1, "Sicherung muss den Admin enthalten");
}

#[tokio::test]
async fn backup_download_enthaelt_keine_sessions() {
    let app = setup().await;
    // Der Login legt eine echte Session in der DB an — sie darf im Export nicht landen.
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/backup")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();

    // Die heruntergeladenen BYTES öffnen (nicht die Server-DB) — fängt auch eine
    // WAL-gestrandete Bereinigung, die in der Hauptdatei nicht sichtbar wäre.
    let dir = tempfile::tempdir().unwrap();
    let pfad = dir.path().join("heruntergeladen.sqlite");
    std::fs::write(&pfad, &bytes).unwrap();
    let options = sqlx::sqlite::SqliteConnectOptions::new()
        .filename(&pfad)
        .read_only(true);
    let pool = sqlx::SqlitePool::connect_with(options).await.unwrap();

    let sessions: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM session")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        sessions, 0,
        "Der Backup-Export darf keine Session-Tokens enthalten"
    );
    // Fachdaten müssen erhalten bleiben (echter, nicht leerer Export).
    let admin_da: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(
        admin_da, 1,
        "Sicherung muss den Admin (Fachdaten) enthalten"
    );
}

/// Der Download wird gestreamt (kein Voll-in-RAM-Read). Streaming-Bodies sind per
/// Default chunked und verlieren Content-Length — der Browser zeigt dann keinen
/// Fortschritt für eine potenziell sehr große Sicherung. Der Header muss bleiben.
#[tokio::test]
async fn backup_download_meldet_content_length() {
    let app = setup().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/backup")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(resp.status(), StatusCode::OK);
    let gemeldet: usize = resp
        .headers()
        .get(header::CONTENT_LENGTH)
        .expect("Backup-Download muss Content-Length melden (Fortschrittsanzeige)")
        .to_str()
        .unwrap()
        .parse()
        .unwrap();

    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    assert_eq!(
        gemeldet,
        bytes.len(),
        "Content-Length muss der tatsächlich gelieferten Downloadgröße entsprechen"
    );
}

#[tokio::test]
async fn backup_ohne_session_ist_401() {
    let app = setup().await;
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/backup")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn backup_als_nicht_admin_ist_403() {
    let app = setup().await;

    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/users")
                .header(header::COOKIE, &admin_cookie)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"anzeigename":"Bea Obachter","benutzername":"bea","passwort":"passwort1"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);

    common::zwang_aufheben("bea").await;
    let bea_cookie = login_cookie(&app, "bea", "passwort1").await;
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/backup")
                .header(header::COOKIE, &bea_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
}

/// Ruft `GET /api/backup` ab, ohne den Body zu lesen: der Stream (und mit ihm die Sperre und die
/// Kopie) lebt, bis die Antwort fallen gelassen oder gelesen wird.
async fn backup_abrufen(app: &axum::Router, cookie: &str) -> axum::response::Response {
    app.clone()
        .oneshot(
            Request::builder()
                .uri("/api/backup")
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
}

/// LFH-926: Jeder Download legt eine Vollkopie der Datenbank an. Ein zweiter Abruf, solange der
/// erste noch streamt (Doppelklick, zweiter Admin), bekommt 503 statt einer zweiten Kopie;
/// nach dem ersten geht es wieder.
#[tokio::test]
async fn paralleler_backup_download_ist_503() {
    let app = setup().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    let erster = backup_abrufen(&app, &cookie).await;
    assert_eq!(erster.status(), StatusCode::OK);

    let zweiter = backup_abrufen(&app, &cookie).await;
    assert_eq!(
        zweiter.status(),
        StatusCode::SERVICE_UNAVAILABLE,
        "solange die erste Sicherung streamt, entsteht keine zweite Kopie"
    );
    let fehler = to_bytes(zweiter.into_body(), usize::MAX).await.unwrap();
    assert!(
        String::from_utf8_lossy(&fehler).contains("läuft bereits"),
        "die Meldung muss sagen, warum: {}",
        String::from_utf8_lossy(&fehler)
    );

    let bytes = to_bytes(erster.into_body(), usize::MAX).await.unwrap();
    assert!(bytes.starts_with(b"SQLite format 3\0"));

    let dritter = backup_abrufen(&app, &cookie).await;
    assert_eq!(
        dritter.status(),
        StatusCode::OK,
        "nach dem ersten Download ist die Sperre wieder frei"
    );
}

/// LFH-926: Die Kopie des Downloads liegt neben der Datenbank, nicht im System-Temp (auf Debian
/// ein tmpfs, also RAM), und verschwindet mit dem Ende des Streams.
#[tokio::test]
async fn backup_download_legt_die_kopie_neben_die_datenbank() {
    let (db_dir, pool) = lifeline_hub::db::test_pool_datei().await;
    lifeline_hub::auth::bootstrap::bootstrap_admin(&pool, "Test-Orga", "admin", Some("startpw12"))
        .await
        .unwrap();
    let app = lifeline_hub::app::build_router(common::test_state(
        &pool,
        &lifeline_hub::live::LiveHub::new(),
    ));
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    let reste = || -> Vec<std::path::PathBuf> {
        std::fs::read_dir(db_dir.path())
            .unwrap()
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("lifeline-download-"))
            })
            .collect()
    };

    let resp = backup_abrufen(&app, &cookie).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let waehrend = reste();
    assert_eq!(
        waehrend.len(),
        1,
        "während des Streams liegt genau ein Download-Verzeichnis neben der DB"
    );
    assert!(
        waehrend[0].join("lifeline-backup.sqlite").exists(),
        "die Kopie liegt in diesem Verzeichnis"
    );

    to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    assert!(
        reste().is_empty(),
        "nach dem letzten Chunk ist die Kopie wieder weg"
    );
}

/// LFH-1002: Mit Empfänger liefert der Download `.sqlite.age`: `age`-Kopf, kein SQLite-Klartext,
/// neben der Datenbank liegt während des Streams nur die verschlüsselte Kopie. Mit dem privaten
/// Schlüssel spielt der Restore sie wieder ein.
#[tokio::test]
async fn backup_download_mit_empfaenger_ist_verschluesselt() {
    use age::secrecy::ExposeSecret;

    let (db_dir, pool) = lifeline_hub::db::test_pool_datei().await;
    lifeline_hub::auth::bootstrap::bootstrap_admin(&pool, "Test-Orga", "admin", Some("startpw12"))
        .await
        .unwrap();
    let identitaet = age::x25519::Identity::generate();
    let state = lifeline_hub::app::AppState {
        backup_empfaenger: lifeline_hub::backup::Empfaenger::neu(vec![identitaet.to_public()]),
        ..common::test_state(&pool, &lifeline_hub::live::LiveHub::new())
    };
    let app = lifeline_hub::app::build_router(state);
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    let resp = backup_abrufen(&app, &cookie).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let disposition = resp
        .headers()
        .get(header::CONTENT_DISPOSITION)
        .unwrap()
        .to_str()
        .unwrap()
        .to_string();
    assert!(
        disposition.ends_with(".sqlite.age\""),
        "Dateiname endet auf .age: {disposition}"
    );
    let neben_der_db: Vec<String> = std::fs::read_dir(db_dir.path())
        .unwrap()
        .filter_map(Result::ok)
        .flat_map(|e| {
            let pfad = e.path();
            if pfad.is_dir() {
                std::fs::read_dir(&pfad)
                    .unwrap()
                    .filter_map(Result::ok)
                    .map(|f| f.path().display().to_string())
                    .collect()
            } else {
                vec![]
            }
        })
        .collect();
    assert_eq!(
        neben_der_db.len(),
        1,
        "während des Streams liegt nur die verschlüsselte Kopie da: {neben_der_db:?}"
    );
    assert!(neben_der_db[0].ends_with("lifeline-backup.sqlite.age"));

    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    assert!(bytes.starts_with(b"age-encryption.org/v1\n"));
    assert!(
        !bytes
            .windows(b"SQLite format 3".len())
            .any(|w| w == b"SQLite format 3"),
        "der Download darf keinen SQLite-Klartext tragen"
    );

    let dir = tempfile::tempdir().unwrap();
    let sicherung = dir.path().join("heruntergeladen.sqlite.age");
    std::fs::write(&sicherung, &bytes).unwrap();
    let schluessel = lifeline_hub::backup::verschluesselung::Schluessel::laden(
        identitaet.to_string().expose_secret().as_bytes().to_vec(),
        None,
        || unreachable!(),
    )
    .unwrap();
    let ziel = dir.path().join("lifeline.db");
    lifeline_hub::backup::restore::restore_aus_datei_mit(
        &sicherung,
        &ziel,
        false,
        Some(&schluessel),
    )
    .await
    .unwrap();
    let wieder = lifeline_hub::db::connect(ziel.to_str().unwrap())
        .await
        .unwrap();
    let admin_da: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(&wieder)
            .await
            .unwrap();
    assert_eq!(admin_da, 1);
}

/// LLH-2187: Router auf einer Datenbank in einem eigenen Verzeichnis, damit sich prüfen lässt, ob
/// neben ihr eine Kopie entstanden ist. Mit `empfaenger` verschlüsselt der Download.
async fn app_mit_datei(
    empfaenger: Option<age::x25519::Recipient>,
) -> (tempfile::TempDir, sqlx::SqlitePool, axum::Router) {
    let (db_dir, pool, app, _sperre) = app_mit_datei_und_sperre(empfaenger).await;
    (db_dir, pool, app)
}

/// Wie `app_mit_datei`, gibt zusätzlich die Download-Sperre des Routers heraus. Wer sie hält,
/// sieht an 403 statt 503, dass eine Ablehnung vor `belegen()` und damit vor der Kopie fällt.
async fn app_mit_datei_und_sperre(
    empfaenger: Option<age::x25519::Recipient>,
) -> (
    tempfile::TempDir,
    sqlx::SqlitePool,
    axum::Router,
    lifeline_hub::backup::DownloadSperre,
) {
    let (db_dir, pool) = lifeline_hub::db::test_pool_datei().await;
    lifeline_hub::auth::bootstrap::bootstrap_admin(&pool, "Test-Orga", "admin", Some("startpw12"))
        .await
        .unwrap();
    let state = lifeline_hub::app::AppState {
        backup_empfaenger: lifeline_hub::backup::Empfaenger::neu(empfaenger.into_iter().collect()),
        ..common::test_state(&pool, &lifeline_hub::live::LiveHub::new())
    };
    let sperre = state.backup_download.clone();
    (db_dir, pool, lifeline_hub::app::build_router(state), sperre)
}

/// Ruft `GET /api/backup` ab, auf Wunsch mit `Sec-Fetch-Site`.
async fn backup_abrufen_mit(
    app: &axum::Router,
    cookie: &str,
    sec_fetch_site: Option<&str>,
) -> axum::response::Response {
    let mut req = Request::builder()
        .uri("/api/backup")
        .header(header::COOKIE, cookie);
    if let Some(wert) = sec_fetch_site {
        req = req.header("sec-fetch-site", wert);
    }
    app.clone()
        .oneshot(req.body(Body::empty()).unwrap())
        .await
        .unwrap()
}

async fn zweite_org_anlegen(pool: &sqlx::SqlitePool) {
    sqlx::query(
        "INSERT INTO organisation (name, tz_organisation) VALUES ('Fremd', 'hilfsorganisation')",
    )
    .execute(pool)
    .await
    .unwrap();
}

/// Verzeichnisse neben der Datenbank: jede Download-Kopie liegt in einem eigenen.
fn kopien_neben_der_db(db_dir: &tempfile::TempDir) -> usize {
    std::fs::read_dir(db_dir.path())
        .unwrap()
        .filter_map(Result::ok)
        .filter(|e| e.path().is_dir())
        .count()
}

async fn spur_zeilen(pool: &sqlx::SqlitePool) -> i64 {
    sqlx::query_scalar(
        "SELECT COUNT(*) FROM admin_audit WHERE aktion = 'sicherung_heruntergeladen'",
    )
    .fetch_one(pool)
    .await
    .unwrap()
}

/// LLH-2187: Trägt die Instanz mehrere Orgs, gibt es über HTTP keinen Klartext. Abgelehnt wird,
/// bevor eine Kopie entsteht.
#[tokio::test]
async fn backup_mit_zweiter_org_ohne_empfaenger_ist_403() {
    let (db_dir, pool, app, sperre) = app_mit_datei_und_sperre(None).await;
    zweite_org_anlegen(&pool).await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    // Die Sperre halten: läge die Prüfung hinter `belegen()`, käme 503 statt 403.
    let _belegt = sperre.belegen().unwrap();

    let resp = backup_abrufen_mit(&app, &cookie, None).await;

    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    let body = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    assert!(
        String::from_utf8_lossy(&body).contains("mehrere Organisationen"),
        "die Meldung nennt den Grund: {}",
        String::from_utf8_lossy(&body)
    );
    assert_eq!(kopien_neben_der_db(&db_dir), 0, "keine Kopie angelegt");
    assert_eq!(spur_zeilen(&pool).await, 0);
}

/// LLH-2187: Mit Empfänger bleibt der Download an einer Mehr-Org-Instanz möglich, verschlüsselt.
#[tokio::test]
async fn backup_mit_zweiter_org_und_empfaenger_ist_verschluesselt() {
    let identitaet = age::x25519::Identity::generate();
    let (_db_dir, pool, app) = app_mit_datei(Some(identitaet.to_public())).await;
    zweite_org_anlegen(&pool).await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    let resp = backup_abrufen_mit(&app, &cookie, None).await;

    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    assert!(bytes.starts_with(b"age-encryption.org/v1\n"));
}

/// LLH-2187 (DATEI-05): Ein Link von einer fremden Seite oder vom Nachbar-Port trägt das
/// Lax-Cookie, darf aber keine Vollkopie auslösen.
#[tokio::test]
async fn backup_von_fremder_seite_erzeugt_keine_kopie() {
    let (db_dir, pool, app, sperre) = app_mit_datei_und_sperre(None).await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    // Die Sperre halten: läge die Prüfung hinter `belegen()`, käme 503 statt 403.
    let _belegt = sperre.belegen().unwrap();

    for herkunft in ["cross-site", "same-site"] {
        let resp = backup_abrufen_mit(&app, &cookie, Some(herkunft)).await;
        assert_eq!(resp.status(), StatusCode::FORBIDDEN, "{herkunft}");
    }
    assert_eq!(kopien_neben_der_db(&db_dir), 0, "keine Kopie angelegt");
    assert_eq!(spur_zeilen(&pool).await, 0, "kein Spur-Eintrag");
}

/// LLH-2187: Aus der eigenen Oberfläche und per eingetippter Adresse geht der Download wie bisher.
#[tokio::test]
async fn backup_aus_der_eigenen_oberflaeche_geht() {
    let (_db_dir, _pool, app) = app_mit_datei(None).await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    for herkunft in ["same-origin", "none"] {
        let resp = backup_abrufen_mit(&app, &cookie, Some(herkunft)).await;
        assert_eq!(resp.status(), StatusCode::OK, "{herkunft}");
        to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    }
}

/// LLH-2187: Jeder Download steht in der Admin-Spur der Org des Admins, mit dem Dateinamen.
#[tokio::test]
async fn backup_download_steht_in_der_admin_spur() {
    let (_db_dir, pool, app) = app_mit_datei(None).await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    let resp = backup_abrufen_mit(&app, &cookie, None).await;
    assert_eq!(resp.status(), StatusCode::OK);
    to_bytes(resp.into_body(), usize::MAX).await.unwrap();

    let (org_id, akteur, ziel): (Option<i64>, Option<String>, String) = sqlx::query_as(
        "SELECT org_id, akteur_name, ziel FROM admin_audit \
         WHERE aktion = 'sicherung_heruntergeladen'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let admin_org: i64 =
        sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(org_id, Some(admin_org));
    assert_eq!(akteur.as_deref(), Some("admin"));
    assert!(
        ziel.starts_with("lifeline-backup-") && ziel.ends_with(".sqlite"),
        "Ziel ist der Dateiname: {ziel}"
    );
}

/// LLH-2187: Lässt sich der Spur-Eintrag nicht schreiben, geht kein Byte hinaus; die Sperre ist
/// danach wieder frei.
#[tokio::test]
async fn backup_ohne_spur_eintrag_liefert_nichts() {
    let (_db_dir, pool, app) = app_mit_datei(None).await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    sqlx::query(
        "CREATE TRIGGER spur_klemmt BEFORE INSERT ON admin_audit \
         BEGIN SELECT RAISE(ABORT, 'klemmt'); END",
    )
    .execute(&pool)
    .await
    .unwrap();

    let resp = backup_abrufen_mit(&app, &cookie, None).await;
    assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let body = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    assert!(!body.starts_with(b"SQLite format 3"));

    sqlx::query("DROP TRIGGER spur_klemmt")
        .execute(&pool)
        .await
        .unwrap();
    let resp = backup_abrufen_mit(&app, &cookie, None).await;
    assert_eq!(resp.status(), StatusCode::OK, "die Sperre ist wieder frei");
}

/// LLH-2187: Die Sicherung landet in keinem Zwischenspeicher.
#[tokio::test]
async fn backup_download_wird_nicht_zwischengespeichert() {
    let (_db_dir, _pool, app) = app_mit_datei(None).await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;

    let resp = backup_abrufen_mit(&app, &cookie, None).await;

    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers().get(header::CACHE_CONTROL).unwrap(),
        "no-store"
    );
}
