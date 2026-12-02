//! LLH-2188: Grenzen an Uploads über die echten Routen — Dateiname, Kartenhintergrund,
//! Mindestdurchsatz, Plätze je Konto, Mindestplatz und Speicherhinweis je Einsatz.
//!
//! Entwurf: `docs/superpowers/specs/2026-11-30-nuaecp0s-uploads-begrenzen-design.md`.

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use tower::ServiceExt;

use crate::common;
use common::{einsatz_anlegen, login_cookie, setup_mit_pool, MINI_JPEG};

const GRENZE: &str = "LLHUPLOADGRENZE";

/// Ein vollständiger Multipart-Body mit einer Datei im Feld `datei`.
fn multipart(dateiname: &str, daten: &[u8]) -> Vec<u8> {
    let mut body = format!(
        "--{GRENZE}\r\nContent-Disposition: form-data; name=\"datei\"; \
         filename=\"{dateiname}\"\r\nContent-Type: application/octet-stream\r\n\r\n"
    )
    .into_bytes();
    body.extend_from_slice(daten);
    body.extend_from_slice(format!("\r\n--{GRENZE}--\r\n").as_bytes());
    body
}

fn post(uri: &str, cookie: &str, body: Body) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri(uri)
        .header(header::COOKIE, cookie)
        .header(
            header::CONTENT_TYPE,
            format!("multipart/form-data; boundary={GRENZE}"),
        )
        .body(body)
        .unwrap()
}

async fn status_und_text(antwort: axum::response::Response) -> (StatusCode, String) {
    let status = antwort.status();
    let bytes = to_bytes(antwort.into_body(), usize::MAX).await.unwrap();
    (status, String::from_utf8_lossy(&bytes).into_owned())
}

async fn hochladen(
    app: &axum::Router,
    uri: &str,
    cookie: &str,
    dateiname: &str,
    daten: &[u8],
) -> (StatusCode, String) {
    let antwort = app
        .clone()
        .oneshot(post(uri, cookie, Body::from(multipart(dateiname, daten))))
        .await
        .unwrap();
    status_und_text(antwort).await
}

async fn anhang_anzahl(pool: &sqlx::SqlitePool) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM anhang")
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn schaden_anlegen(app: &axum::Router, cookie: &str, einsatz: i64) -> i64 {
    let (s, v) = common::anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/damages"),
        cookie,
        Some(r#"{"typ":"sachschaden","ausmass":"gering","ort":"Hauptstr. 1"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Schaden anlegen: {v}");
    v["id"].as_i64().unwrap()
}

const NAME_ZU_LANG: &str = "Dateiname darf höchstens 255 Zeichen lang sein";

/// Akzeptanz DATEI-04: ein Dateiname über 255 Zeichen ist 400, am generischen Upload und an
/// einer Erfassungs-Ablage; gespeichert wird nichts.
#[tokio::test]
async fn zu_langer_dateiname_ist_400() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let schaden = schaden_anlegen(&app, &admin, einsatz).await;
    let name = format!("{}.jpg", "a".repeat(252));

    for uri in [
        format!("/api/incidents/{einsatz}/attachments"),
        format!("/api/incidents/{einsatz}/damages/{schaden}/attachments"),
    ] {
        let (status, text) = hochladen(&app, &uri, &admin, &name, MINI_JPEG).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{uri}: {text}");
        assert!(text.contains(NAME_ZU_LANG), "{uri}: {text}");
    }
    assert_eq!(anhang_anzahl(&pool).await, 0);
}

#[tokio::test]
async fn dateiname_an_der_grenze_wird_angenommen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let name = format!("{}.jpg", "ä".repeat(251));
    let (status, text) = hochladen(
        &app,
        &format!("/api/incidents/{einsatz}/attachments"),
        &admin,
        &name,
        MINI_JPEG,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{text}");
}

// ---------- Kartenhintergrund (DATEI-04) ----------

/// Upload eines Kartenbilds mit `ecken` und optional getipptem `name`.
async fn kartenbild_hochladen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    dateiname: &str,
    ecken: &str,
    name: Option<&str>,
) -> (StatusCode, serde_json::Value) {
    let mut felder = vec![("ecken", ecken)];
    if let Some(n) = name {
        felder.push(("name", n));
    }
    let png = common::png_bytes(2, 2);
    common::multipart_post(
        app,
        &format!("/api/incidents/{einsatz}/map/background-images"),
        cookie,
        Some((dateiname, &png)),
        &felder,
    )
    .await
}

const ECKEN_ROH: &str = " [ [9, 50],[9.1,50] , [9.1,49.9],[9,49.9]] ";
const ECKEN_NORMAL: &str = "[[9.0,50.0],[9.1,50.0],[9.1,49.9],[9.0,49.9]]";

#[tokio::test]
async fn kartenbild_name_ueber_200_zeichen_ist_400() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let name = "n".repeat(201);
    let (status, v) =
        kartenbild_hochladen(&app, &admin, einsatz, "plan.png", ECKEN_NORMAL, Some(&name)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{v}");
    assert!(
        v.to_string()
            .contains("Name darf höchstens 200 Zeichen lang sein"),
        "{v}"
    );
}

/// Einen Namen aus dem Dateinamen hat niemand getippt: er wird gekürzt, nicht abgelehnt.
#[tokio::test]
async fn kartenbild_name_aus_dateiname_wird_gekuerzt() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let dateiname = format!("{}.png", "d".repeat(250));
    let (status, v) =
        kartenbild_hochladen(&app, &admin, einsatz, &dateiname, ECKEN_NORMAL, None).await;
    assert_eq!(status, StatusCode::CREATED, "{v}");
    assert_eq!(v["name"].as_str().unwrap().chars().count(), 200);
}

#[tokio::test]
async fn ecken_werden_normalisiert_gespeichert() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (status, v) =
        kartenbild_hochladen(&app, &admin, einsatz, "plan.png", ECKEN_ROH, None).await;
    assert_eq!(status, StatusCode::CREATED, "{v}");
    assert_eq!(v["ecken_json"].as_str(), Some(ECKEN_NORMAL));

    // Derselbe Schreibweg über PATCH: Ecken normalisiert, Name begrenzt.
    let bild = v["id"].as_i64().unwrap();
    let uri = format!("/api/incidents/{einsatz}/map/background-images/{bild}");
    let body = serde_json::json!({ "ecken_json": ECKEN_ROH }).to_string();
    let (status, v) = common::anfrage(&app, "PATCH", &uri, &admin, Some(&body)).await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(v["ecken_json"].as_str(), Some(ECKEN_NORMAL));

    let body = serde_json::json!({ "name": "n".repeat(201) }).to_string();
    let (status, v) = common::anfrage(&app, "PATCH", &uri, &admin, Some(&body)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{v}");
}

// ---------- Mindestdurchsatz (DATEI-07) ----------

/// Router mit kurzem Fenster: 1 KiB je 300 ms. Die Vorgabe (64 KiB je Minute) dauerte im Test
/// eine Minute.
async fn mit_kurzem_fenster() -> (axum::Router, String, i64) {
    let (app, _pool) = common::setup_mit_optionen(lifeline_hub::app::RouterOptionen {
        upload_durchsatz: Some((std::time::Duration::from_millis(300), 1024)),
        ..Default::default()
    })
    .await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    (app, admin, einsatz)
}

#[tokio::test]
async fn upload_unter_mindestdurchsatz_ist_408() {
    let (app, admin, einsatz) = mit_kurzem_fenster().await;
    let (tx, rx) = tokio::sync::mpsc::channel::<axum::body::Bytes>(1);
    let kopf = axum::body::Bytes::from(format!(
        "--{GRENZE}\r\nContent-Disposition: form-data; name=\"datei\"; \
         filename=\"notiz.txt\"\r\nContent-Type: text/plain\r\n\r\n0123456789"
    ));
    let strom = futures::StreamExt::chain(
        futures::stream::once(async move { Ok::<_, std::io::Error>(kopf) }),
        futures::stream::unfold(
            rx,
            |mut rx| async move { rx.recv().await.map(|b| (Ok(b), rx)) },
        ),
    );
    let antwort = tokio::time::timeout(
        std::time::Duration::from_secs(10),
        app.clone().oneshot(post(
            &format!("/api/incidents/{einsatz}/attachments"),
            &admin,
            Body::from_stream(strom),
        )),
    )
    .await
    .expect("der zu langsame Upload muss enden")
    .unwrap();
    drop(tx);
    let (status, text) = status_und_text(antwort).await;
    assert_eq!(status, StatusCode::REQUEST_TIMEOUT, "{text}");
    assert!(
        text.contains("Upload abgebrochen: die Verbindung lieferte zu wenig Daten"),
        "{text}"
    );
}

#[tokio::test]
async fn gedrosselter_upload_ueber_dem_mindestdurchsatz_geht_durch() {
    let (app, admin, einsatz) = mit_kurzem_fenster().await;
    let daten = multipart("notiz.txt", &vec![b'a'; 16 * 1024]);
    let teile: Vec<axum::body::Bytes> = daten
        .chunks(daten.len().div_ceil(8))
        .map(axum::body::Bytes::copy_from_slice)
        .collect();
    let strom = futures::stream::unfold(teile.into_iter(), |mut rest| async move {
        let teil = rest.next()?;
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        Some((Ok::<_, std::io::Error>(teil), rest))
    });
    let antwort = app
        .clone()
        .oneshot(post(
            &format!("/api/incidents/{einsatz}/attachments"),
            &admin,
            Body::from_stream(strom),
        ))
        .await
        .unwrap();
    let (status, text) = status_und_text(antwort).await;
    assert_eq!(status, StatusCode::CREATED, "{text}");
}

/// Review LLH-2188 (I1): ein Upload mit mehreren Dateien liest erst alle Felder, dann prüft und
/// speichert er. Sonst ruht das Lesen, während die erste Datei geprüft wird, und ein Abbruch
/// danach ließe die erste Datei im append-only-ETB zurück.
#[tokio::test]
async fn mehrere_dateien_werden_erst_nach_dem_ganzen_upload_gespeichert() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let feldkopf = |name: &str| {
        format!(
            "--{GRENZE}\r\nContent-Disposition: form-data; name=\"datei\"; \
             filename=\"{name}\"\r\nContent-Type: application/octet-stream\r\n\r\n"
        )
    };
    // Erstes Stück: Feld 1 vollständig, dazu der Kopf von Feld 2.
    let mut erstes = feldkopf("erste.jpg").into_bytes();
    erstes.extend_from_slice(MINI_JPEG);
    erstes.extend_from_slice(b"\r\n");
    erstes.extend_from_slice(feldkopf("zweite.jpg").as_bytes());
    let mut rest = MINI_JPEG.to_vec();
    rest.extend_from_slice(format!("\r\n--{GRENZE}--\r\n").as_bytes());

    let (tx, rx) = tokio::sync::mpsc::channel::<axum::body::Bytes>(1);
    let strom = futures::StreamExt::chain(
        futures::stream::once(
            async move { Ok::<_, std::io::Error>(axum::body::Bytes::from(erstes)) },
        ),
        futures::stream::unfold(
            rx,
            |mut rx| async move { rx.recv().await.map(|b| (Ok(b), rx)) },
        ),
    );
    let laufend = tokio::spawn(app.clone().oneshot(post(
        &format!("/api/incidents/{einsatz}/attachments"),
        &admin,
        Body::from_stream(strom),
    )));

    // Solange Feld 2 nicht da ist, liegt nichts in der Datenbank.
    for _ in 0..25 {
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        assert_eq!(
            anhang_anzahl(&pool).await,
            0,
            "Feld 1 darf nicht vor dem Ende des Uploads gespeichert sein"
        );
    }

    tx.send(axum::body::Bytes::from(rest)).await.unwrap();
    drop(tx);
    let antwort = tokio::time::timeout(std::time::Duration::from_secs(10), laufend)
        .await
        .expect("der Upload endet")
        .unwrap()
        .unwrap();
    let (status, text) = status_und_text(antwort).await;
    assert_eq!(status, StatusCode::CREATED, "{text}");
    assert_eq!(anhang_anzahl(&pool).await, 2);
}

// ---------- Plätze je Konto (DATEI-07) ----------

/// Ein Body, der den Kopf des Datei-Felds liefert und dann offen bleibt, solange der Sender
/// lebt; sobald der Handler den Kopf liest, meldet er das über `liest` (Muster
/// `tests/transfer_grenzen.rs`).
fn haengend(
    liest: tokio::sync::mpsc::UnboundedSender<()>,
) -> (tokio::sync::mpsc::Sender<axum::body::Bytes>, Body) {
    let (tx, rx) = tokio::sync::mpsc::channel::<axum::body::Bytes>(1);
    let kopf = axum::body::Bytes::from(format!(
        "--{GRENZE}\r\nContent-Disposition: form-data; name=\"datei\"; \
         filename=\"foto.jpg\"\r\nContent-Type: application/octet-stream\r\n\r\n"
    ));
    let strom = futures::StreamExt::chain(
        futures::stream::once(async move {
            let _ = liest.send(());
            Ok::<_, std::io::Error>(kopf)
        }),
        futures::stream::unfold(
            rx,
            |mut rx| async move { rx.recv().await.map(|b| (Ok(b), rx)) },
        ),
    );
    (tx, Body::from_stream(strom))
}

const KONTO_VOLL: &str = "Du lädst bereits zwei Dateien hoch – bitte warten, bis eine fertig ist.";

/// Akzeptanz DATEI-07: fünf parallele langsame Uploads einer Person sperren die Uploads
/// anderer nicht. Zwei halten ihren Platz, drei bekommen sofort 429; ein anderes Konto lädt
/// währenddessen hoch.
#[tokio::test]
async fn fuenf_langsame_uploads_eines_kontos_sperren_andere_nicht() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let zweite = common::benutzer_anlegen(&app, &admin, "zweite", "keine").await;
    common::rolle_setzen(&app, &admin, einsatz, zweite, "mitarbeit").await;
    let langsam = login_cookie(&app, "zweite", "zweitepw1").await;
    let uri = format!("/api/incidents/{einsatz}/attachments");

    let (liest_tx, mut liest) = tokio::sync::mpsc::unbounded_channel();
    let mut halten = Vec::new();
    let mut laufend = Vec::new();
    for _ in 0..5 {
        let (tx, body) = haengend(liest_tx.clone());
        halten.push(tx);
        laufend.push(tokio::spawn(
            app.clone().oneshot(post(&uri, &langsam, body)),
        ));
    }
    // Zwei Uploads erreichen ihren Handler und halten ihren Platz.
    for _ in 0..2 {
        tokio::time::timeout(std::time::Duration::from_secs(10), liest.recv())
            .await
            .expect("zwei Uploads erreichen ihren Handler")
            .unwrap();
    }
    // Die drei übrigen enden sofort mit 429.
    let mut abgewiesen = 0;
    let frist = tokio::time::Instant::now() + std::time::Duration::from_secs(10);
    while abgewiesen < 3 {
        assert!(
            tokio::time::Instant::now() < frist,
            "drei Uploads bekommen 429"
        );
        let mut i = 0;
        while i < laufend.len() {
            if laufend[i].is_finished() {
                let antwort = laufend.remove(i).await.unwrap().unwrap();
                assert_eq!(
                    antwort
                        .headers()
                        .get(header::RETRY_AFTER)
                        .map(|v| v.to_str().unwrap().to_string()),
                    Some("5".into())
                );
                let (status, text) = status_und_text(antwort).await;
                assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{text}");
                assert!(text.contains(KONTO_VOLL), "{text}");
                abgewiesen += 1;
            } else {
                i += 1;
            }
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    assert_eq!(laufend.len(), 2, "zwei Uploads hängen weiter im Lesen");

    // Ein anderes Konto lädt währenddessen hoch.
    let (status, text) = hochladen(&app, &uri, &admin, "foto.jpg", MINI_JPEG).await;
    assert_eq!(status, StatusCode::CREATED, "{text}");

    for aufgabe in laufend {
        aufgabe.abort();
    }
    drop(halten);
}

/// Ein abgebrochener Upload gibt den Platz seines Kontos zurück; sonst wäre das Konto nach
/// zwei Abbrüchen dauerhaft gesperrt.
#[tokio::test]
async fn abgebrochene_uploads_geben_den_kontoplatz_zurueck() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uri = format!("/api/incidents/{einsatz}/attachments");

    let (liest_tx, mut liest) = tokio::sync::mpsc::unbounded_channel();
    let mut halten = Vec::new();
    let mut laufend = Vec::new();
    for _ in 0..2 {
        let (tx, body) = haengend(liest_tx.clone());
        halten.push(tx);
        laufend.push(tokio::spawn(app.clone().oneshot(post(&uri, &admin, body))));
    }
    for _ in 0..2 {
        tokio::time::timeout(std::time::Duration::from_secs(10), liest.recv())
            .await
            .expect("beide Uploads erreichen ihren Handler")
            .unwrap();
    }
    let (status, text) = hochladen(&app, &uri, &admin, "foto.jpg", MINI_JPEG).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{text}");

    for aufgabe in laufend {
        aufgabe.abort();
    }
    drop(halten);
    let frist = tokio::time::Instant::now() + std::time::Duration::from_secs(10);
    loop {
        let (status, text) = hochladen(&app, &uri, &admin, "foto.jpg", MINI_JPEG).await;
        if status == StatusCode::CREATED {
            break;
        }
        assert!(
            tokio::time::Instant::now() < frist,
            "nach dem Abbruch ist der Kontoplatz wieder frei: {status} {text}"
        );
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
}

#[tokio::test]
async fn upload_ohne_sitzung_ist_401() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (status, text) = hochladen(
        &app,
        &format!("/api/incidents/{einsatz}/attachments"),
        "",
        "foto.jpg",
        MINI_JPEG,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{text}");
}

// ---------- Mindestplatz (DATEI-07) ----------

const MIB: u64 = 1024 * 1024;

/// Akzeptanz DATEI-07: unter dem Mindestplatz wird kein Upload gespeichert, und die Antwort sagt
/// warum. Die Platzquelle ist fest (100 MiB frei), der Mindestplatz 1024 MiB.
#[tokio::test]
async fn unter_mindestplatz_wird_nichts_gespeichert() {
    let (app, pool) = common::setup_mit_state(|s| {
        s.speicher = lifeline_hub::speicher::Speichergrenzen {
            platz: lifeline_hub::speicher::Platzquelle::Fest(100 * MIB),
            mindestplatz: 1024 * MIB,
            ..Default::default()
        };
    })
    .await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let antwort = app
        .clone()
        .oneshot(post(
            &format!("/api/incidents/{einsatz}/attachments"),
            &admin,
            Body::from(multipart("foto.jpg", MINI_JPEG)),
        ))
        .await
        .unwrap();
    assert!(
        antwort.headers().get(header::RETRY_AFTER).is_none(),
        "Warten hilft nicht"
    );
    let (status, text) = status_und_text(antwort).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{text}");
    assert!(
        text.contains("Auf dem Server ist zu wenig Speicherplatz frei (100 MiB frei, mindestens"),
        "{text}"
    );
    assert!(text.contains("Bitte die Verwaltung informieren."), "{text}");
    assert_eq!(anhang_anzahl(&pool).await, 0);
}

#[tokio::test]
async fn mit_genug_platz_wird_gespeichert() {
    let (app, pool) = common::setup_mit_state(|s| {
        s.speicher = lifeline_hub::speicher::Speichergrenzen {
            platz: lifeline_hub::speicher::Platzquelle::Fest(2048 * MIB),
            mindestplatz: 1024 * MIB,
            ..Default::default()
        };
    })
    .await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (status, text) = hochladen(
        &app,
        &format!("/api/incidents/{einsatz}/attachments"),
        &admin,
        "foto.jpg",
        MINI_JPEG,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{text}");
    assert_eq!(anhang_anzahl(&pool).await, 1);
}

// ---------- Speicherhinweis je Einsatz (DATEI-07) ----------

async fn uhs_mit_plan(app: &axum::Router, cookie: &str, einsatz: i64) {
    let (s, uhs) = common::anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        cookie,
        Some(r#"{"typ":"behandlungsplatz","bezeichnung":"UHS Bühne"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{uhs}");
    let uhs = uhs["id"].as_i64().unwrap();
    let (s, v) = common::plan_hochladen(
        app,
        einsatz,
        uhs,
        cookie,
        "plan.png",
        &common::png_bytes(80, 60),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// Eine Fremdebene mit Daten und Stand, direkt in der Datenbank (der Abruf braucht ein Ziel).
async fn fremdebene_anlegen(pool: &sqlx::SqlitePool, einsatz: i64, geojson: &[u8]) {
    let ebene: i64 = sqlx::query_scalar(
        "INSERT INTO karte_fremdebene \
            (einsatz_id, name, quelle, farbe, angelegt_von, erstellt_at, geaendert_at) \
         VALUES (?, 'Ebene', 'datei', '#ff0000', \
            (SELECT id FROM benutzer WHERE benutzername = 'admin'), \
            '2026-11-30T12:00:00Z', '2026-11-30T12:00:00Z') RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO karte_fremdebene_daten (ebene_id, geojson, sha256, objekte, verworfen) \
         VALUES (?, ?, 'abc', 1, 0)",
    )
    .bind(ebene)
    .bind(geojson)
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO karte_fremdebene_stand (einsatz_id, sha256, geojson, objekte, verworfen) \
         VALUES (?, 'abc', ?, 1, 0)",
    )
    .bind(einsatz)
    .bind(geojson)
    .execute(pool)
    .await
    .unwrap();
}

/// Gezählt werden alle Tabellen mit Datei-Bytes des Einsatzes, nichts eines anderen Einsatzes.
#[tokio::test]
async fn einsatz_belegt_zaehlt_alle_datei_tabellen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;

    let (s, t) = hochladen(
        &app,
        &format!("/api/incidents/{einsatz}/attachments"),
        &admin,
        "foto.jpg",
        MINI_JPEG,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{t}");
    let (s, v) = kartenbild_hochladen(&app, &admin, einsatz, "plan.png", ECKEN_NORMAL, None).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    uhs_mit_plan(&app, &admin, einsatz).await;
    let geojson = br#"{"type":"FeatureCollection","features":[]}"#;
    fremdebene_anlegen(&pool, einsatz, geojson).await;
    // Eine Datei eines anderen Einsatzes zählt nicht mit.
    let (s, t) = hochladen(
        &app,
        &format!("/api/incidents/{anderer}/attachments"),
        &admin,
        "foto.jpg",
        MINI_JPEG,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{t}");

    let plan: i64 = sqlx::query_scalar("SELECT length(daten) FROM uhs_plan WHERE einsatz_id = ?")
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();
    let erwartet =
        MINI_JPEG.len() as i64 + v["groesse"].as_i64().unwrap() + plan + 2 * geojson.len() as i64;
    assert_eq!(
        lifeline_hub::speicher::einsatz_belegt(&pool, einsatz)
            .await
            .unwrap(),
        erwartet
    );
}

/// Review LLH-2188 (M3): beim UHS-Plan zählen die gespeicherten Bytes (`length(daten)`), nicht
/// die vermerkte Größe. `groesse` steht in `uhs_plan` hinter dem BLOB; sie zu lesen liefe bei
/// jedem Upload die Überlaufkette jedes Plans ab.
#[tokio::test]
async fn einsatz_belegt_zaehlt_beim_uhs_plan_die_gespeicherten_bytes() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    uhs_mit_plan(&app, &admin, einsatz).await;
    sqlx::query("UPDATE uhs_plan SET groesse = 0 WHERE einsatz_id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let gespeichert: i64 =
        sqlx::query_scalar("SELECT length(daten) FROM uhs_plan WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(gespeichert > 0);
    assert_eq!(
        lifeline_hub::speicher::einsatz_belegt(&pool, einsatz)
            .await
            .unwrap(),
        gespeichert
    );
}

async fn speicherhinweise(pool: &sqlx::SqlitePool, benutzername: &str) -> i64 {
    sqlx::query_scalar(
        "SELECT COUNT(*) FROM benachrichtigung WHERE art = 'speicher_kontingent' \
         AND benutzer_id = (SELECT id FROM benutzer WHERE benutzername = ?)",
    )
    .bind(benutzername)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Über der Hinweisgrenze bekommt die Einsatzleitung genau einen Hinweis, auch wenn sie selbst
/// hochlädt; eine Mitarbeit bekommt keinen, ein zweiter Upload keinen weiteren.
#[tokio::test]
async fn speicherhinweis_einmal_an_die_einsatzleitung() {
    let (app, pool) = common::setup_mit_state(|s| {
        s.speicher.einsatz_hinweis_ab = 1;
    })
    .await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let zweite = common::benutzer_anlegen(&app, &admin, "zweite", "keine").await;
    common::rolle_setzen(&app, &admin, einsatz, zweite, "mitarbeit").await;
    let uri = format!("/api/incidents/{einsatz}/attachments");
    for _ in 0..2 {
        let (s, t) = hochladen(&app, &uri, &admin, "foto.jpg", MINI_JPEG).await;
        assert_eq!(s, StatusCode::CREATED, "{t}");
    }
    assert_eq!(speicherhinweise(&pool, "admin").await, 1);
    assert_eq!(speicherhinweise(&pool, "zweite").await, 0);
}

/// LLH-2238: Die Sperre hängt am Merker des Einsatzes, nicht an der Benachrichtigungszeile.
/// Ist die Zeile weg (aufgeräumt oder nie lokal entstanden), bleibt es innerhalb von 24 h bei
/// dem einen Hinweis; liegt der letzte länger zurück, kommt der nächste.
#[tokio::test]
async fn speicherhinweis_hoechstens_einmal_in_24_stunden() {
    let (app, pool) = common::setup_mit_state(|s| {
        s.speicher.einsatz_hinweis_ab = 1;
    })
    .await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uri = format!("/api/incidents/{einsatz}/attachments");
    let (s, t) = hochladen(&app, &uri, &admin, "foto.jpg", MINI_JPEG).await;
    assert_eq!(s, StatusCode::CREATED, "{t}");
    assert_eq!(speicherhinweise(&pool, "admin").await, 1);

    sqlx::query("DELETE FROM benachrichtigung WHERE art = 'speicher_kontingent'")
        .execute(&pool)
        .await
        .unwrap();
    let (s, t) = hochladen(&app, &uri, &admin, "foto.jpg", MINI_JPEG).await;
    assert_eq!(s, StatusCode::CREATED, "{t}");
    assert_eq!(
        speicherhinweise(&pool, "admin").await,
        0,
        "innerhalb von 24 h kein zweiter Hinweis"
    );

    sqlx::query(
        "UPDATE einsatz_speicher_hinweis SET gemeldet_at = datetime('now', '-25 hours') \
         WHERE einsatz_id = ?",
    )
    .bind(einsatz)
    .execute(&pool)
    .await
    .unwrap();
    let (s, t) = hochladen(&app, &uri, &admin, "foto.jpg", MINI_JPEG).await;
    assert_eq!(s, StatusCode::CREATED, "{t}");
    assert_eq!(
        speicherhinweise(&pool, "admin").await,
        1,
        "nach 24 h wieder ein Hinweis"
    );
}

#[tokio::test]
async fn unter_der_hinweisgrenze_kein_hinweis() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, t) = hochladen(
        &app,
        &format!("/api/incidents/{einsatz}/attachments"),
        &admin,
        "foto.jpg",
        MINI_JPEG,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{t}");
    assert_eq!(speicherhinweise(&pool, "admin").await, 0);
}

/// Ein abgelehnter Upload prüft die Grenze nicht: es kam nichts dazu.
#[tokio::test]
async fn ein_abgelehnter_upload_prueft_nicht() {
    let (app, pool) = common::setup_mit_state(|s| {
        s.speicher.einsatz_hinweis_ab = 1;
    })
    .await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    // Bestand über der Grenze, ohne Upload eingebracht.
    fremdebene_anlegen(&pool, einsatz, b"{}").await;
    let name = format!("{}.jpg", "a".repeat(252));
    let (s, t) = hochladen(
        &app,
        &format!("/api/incidents/{einsatz}/attachments"),
        &admin,
        &name,
        MINI_JPEG,
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{t}");
    assert_eq!(speicherhinweise(&pool, "admin").await, 0);
}
