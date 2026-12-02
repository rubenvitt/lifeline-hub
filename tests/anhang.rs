use axum::body::{to_bytes, Body};
use axum::http::{header, HeaderMap, Request, StatusCode};
use serde_json::Value;
use tower::ServiceExt;

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einsatz_anlegen, erfassungs_datei, login_cookie, person_anhang,
    rolle_setzen, schaden_anhang, setup, setup_mit_pool, Erfassung, MINI_JPEG, MINI_PNG,
};

async fn default_kanal(app: &axum::Router, einsatz: i64, cookie: &str) -> i64 {
    let (status, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels"),
        cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    json.as_array().unwrap()[0]["id"].as_i64().unwrap()
}

/// Lädt eine Datei per multipart/form-data hoch und gibt (Status, JSON) zurück.
async fn upload(
    app: &axum::Router,
    einsatz: i64,
    cookie: &str,
    dateiname: &str,
    content_type: &str,
    daten: &[u8],
) -> (StatusCode, Value) {
    let boundary = "LFHTESTBOUNDARY";
    let mut body = Vec::new();
    body.extend_from_slice(format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"datei\"; filename=\"{dateiname}\"\r\nContent-Type: {content_type}\r\n\r\n"
    ).as_bytes());
    body.extend_from_slice(daten);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{einsatz}/attachments"))
                .header(header::COOKIE, cookie)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

/// Lädt einen Anhang herunter: (Status, Header, Bytes).
async fn download(
    app: &axum::Router,
    einsatz: i64,
    anhang_id: i64,
    cookie: &str,
) -> (StatusCode, HeaderMap, Vec<u8>) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(format!("/api/incidents/{einsatz}/attachments/{anhang_id}"))
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let headers = resp.headers().clone();
    let bytes = to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap()
        .to_vec();
    (status, headers, bytes)
}

/// AK: Eine Nachricht kann optional einen Anhang tragen, der hoch- und wieder
/// herunterladbar ist. Voller Round-Trip.
#[tokio::test]
async fn anhang_roundtrip_hoch_und_runterladen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;

    let inhalt = b"%PDF-1.4 Lagekarte";
    let (s, up) = upload(&app, einsatz, &admin, "lage.pdf", "application/pdf", inhalt).await;
    assert_eq!(s, StatusCode::CREATED);
    let anhang_id = up.as_array().unwrap()[0]["id"].as_i64().unwrap();
    assert_eq!(up[0]["mime"], "application/pdf");
    assert_eq!(up[0]["groesse"].as_i64().unwrap(), inhalt.len() as i64);

    // Nachricht mit Anhang senden.
    let (s, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(&format!(
            r#"{{"inhalt":"siehe Anhang","anhang_ids":[{anhang_id}]}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(m["anhaenge"].as_array().unwrap().len(), 1);
    assert_eq!(m["anhaenge"][0]["dateiname"], "lage.pdf");

    // Liste zeigt den Anhang ebenfalls.
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        liste.as_array().unwrap()[0]["anhaenge"][0]["id"]
            .as_i64()
            .unwrap(),
        anhang_id
    );

    // Download liefert exakt die Bytes + korrekte Header.
    let (s, headers, bytes) = download(&app, einsatz, anhang_id, &admin).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(bytes, inhalt);
    assert_eq!(
        headers.get(header::CONTENT_TYPE).unwrap(),
        "application/pdf"
    );
    assert!(headers
        .get(header::CONTENT_DISPOSITION)
        .unwrap()
        .to_str()
        .unwrap()
        .contains("lage.pdf"));
}

/// Anhang-only-Nachricht (kein Text) ist zulässig.
#[tokio::test]
async fn anhang_only_nachricht_ohne_text() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;

    let (_, up) = upload(&app, einsatz, &admin, "foto.png", "image/png", b"PNGDATA").await;
    let aid = up[0]["id"].as_i64().unwrap();

    let (s, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(&format!(r#"{{"inhalt":"","anhang_ids":[{aid}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(m["anhaenge"].as_array().unwrap().len(), 1);
}

/// Weder Text noch Anhang → 400.
#[tokio::test]
async fn leere_nachricht_ohne_anhang_abgelehnt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;

    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(r#"{"inhalt":"   ","anhang_ids":[]}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

/// Fremder Anhang (anderer Einsatz) darf nicht verknüpft werden → 400, keine Nachricht.
#[tokio::test]
async fn fremder_anhang_kann_nicht_verknuepft_werden() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz_a = einsatz_anlegen(&app, &admin).await;
    let einsatz_b = einsatz_anlegen(&app, &admin).await;
    let kid_a = default_kanal(&app, einsatz_a, &admin).await;

    let (_, up) = upload(
        &app,
        einsatz_b,
        &admin,
        "geheim.pdf",
        "application/pdf",
        b"B-Daten",
    )
    .await;
    let aid_b = up[0]["id"].as_i64().unwrap();

    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz_a}/chat/channels/{kid_a}/messages"),
        &admin,
        Some(&format!(r#"{{"inhalt":"x","anhang_ids":[{aid_b}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    // Keine Nachricht im Kanal A (Rollback).
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz_a}/chat/channels/{kid_a}/messages"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste.as_array().unwrap().len(), 0);
}

/// Download eines fremden Anhangs über den falschen Einsatz-Pfad → 404 (Ownership-Guard).
#[tokio::test]
async fn download_fremder_einsatz_ist_notfound() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz_a = einsatz_anlegen(&app, &admin).await;
    let einsatz_b = einsatz_anlegen(&app, &admin).await;

    let (_, up) = upload(&app, einsatz_b, &admin, "b.pdf", "application/pdf", b"B").await;
    let aid_b = up[0]["id"].as_i64().unwrap();

    let (s, _, _) = download(&app, einsatz_a, aid_b, &admin).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

/// Unerlaubter Dateityp → 400.
#[tokio::test]
async fn unerlaubter_dateityp_abgelehnt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    let (s, _) = upload(
        &app,
        einsatz,
        &admin,
        "schad.exe",
        "application/octet-stream",
        b"MZ...",
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

/// Leere Datei → 400.
#[tokio::test]
async fn leere_datei_abgelehnt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    let (s, _) = upload(&app, einsatz, &admin, "leer.pdf", "application/pdf", b"").await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

/// Beobachter darf nicht hochladen (Schreibrecht nötig) → 403.
#[tokio::test]
async fn beobachter_darf_nicht_hochladen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let beo = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    rolle_setzen(&app, &admin, einsatz, beo, "beobachter").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;

    let (s, _) = upload(&app, einsatz, &erika, "f.pdf", "application/pdf", b"x").await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

/// Mehrere Anhänge (n:m) an einer Nachricht: beide werden verknüpft, gelistet
/// und sind einzeln herunterladbar.
#[tokio::test]
async fn mehrere_anhaenge_an_einer_nachricht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;

    let (_, a1) = upload(&app, einsatz, &admin, "eins.pdf", "application/pdf", b"AAA").await;
    let (_, a2) = upload(&app, einsatz, &admin, "zwei.png", "image/png", MINI_PNG).await;
    let id1 = a1[0]["id"].as_i64().unwrap();
    let id2 = a2[0]["id"].as_i64().unwrap();

    let (s, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(&format!(
            r#"{{"inhalt":"zwei Dateien","anhang_ids":[{id1},{id2}]}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let anhaenge = m["anhaenge"].as_array().unwrap();
    assert_eq!(anhaenge.len(), 2);

    // Beide einzeln herunterladbar mit den richtigen Bytes.
    let (s1, _, b1) = download(&app, einsatz, id1, &admin).await;
    let (s2, _, b2) = download(&app, einsatz, id2, &admin).await;
    assert_eq!((s1, s2), (StatusCode::OK, StatusCode::OK));
    assert_eq!(b1, b"AAA");
    assert_eq!(b2, MINI_PNG);
}

/// Eine im Request doppelt genannte anhang_id wird dedupliziert (genau eine
/// Verknüpfung, kein 500 durch PK-Verletzung).
#[tokio::test]
async fn doppelte_anhang_id_wird_dedupliziert() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;

    let (_, up) = upload(
        &app,
        einsatz,
        &admin,
        "doppelt.pdf",
        "application/pdf",
        b"X",
    )
    .await;
    let aid = up[0]["id"].as_i64().unwrap();

    let (s, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(&format!(
            r#"{{"inhalt":"doppelt","anhang_ids":[{aid},{aid}]}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(
        m["anhaenge"].as_array().unwrap().len(),
        1,
        "dedupliziert auf einen Anhang"
    );
}

/// Eine Datei über der Maximalgröße wird am Endpoint abgelehnt (400), bevor sie
/// das Body-Limit (26 MiB) erreicht.
#[tokio::test]
async fn zu_grosse_datei_abgelehnt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    // MAX_GROESSE = 25 MiB; einen Byte darüber → pruefe_groesse lehnt mit 400 ab.
    let zu_gross = vec![0u8; 25 * 1024 * 1024 + 1];
    let (s, _) = upload(
        &app,
        einsatz,
        &admin,
        "gross.pdf",
        "application/pdf",
        &zu_gross,
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

/// Sendet eine Nachricht (optional mit Anhängen) im Kanal und liefert deren id.
async fn nachricht_senden(
    app: &axum::Router,
    einsatz: i64,
    kid: i64,
    cookie: &str,
    anhang_ids: &[i64],
) -> i64 {
    let ids = anhang_ids
        .iter()
        .map(|i| i.to_string())
        .collect::<Vec<_>>()
        .join(",");
    let (s, m) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        cookie,
        Some(&format!(r#"{{"inhalt":"m","anhang_ids":[{ids}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "nachricht_senden: {m:?}");
    m["id"].as_i64().unwrap()
}

/// Soft-löscht eine Nachricht.
async fn nachricht_loeschen(app: &axum::Router, einsatz: i64, mid: i64, cookie: &str) {
    let (s, _) = anfrage(
        app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}"),
        cookie,
        None,
    )
    .await;
    assert!(s.is_success(), "nachricht_loeschen: {s}");
}

/// LFH-116: Nach Soft-Löschen der einzigen verknüpfenden Nachricht ist der
/// Anhang-Download gesperrt (404) — auch per Direkt-Deeplink am Frontend vorbei.
#[tokio::test]
async fn download_geloeschter_nachricht_gesperrt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;

    let (_, up) = upload(
        &app,
        einsatz,
        &admin,
        "geheim.pdf",
        "application/pdf",
        b"streng geheim",
    )
    .await;
    let aid = up.as_array().unwrap()[0]["id"].as_i64().unwrap();
    let mid = nachricht_senden(&app, einsatz, kid, &admin, &[aid]).await;

    let (s_vor, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(s_vor, StatusCode::OK, "vor dem Löschen ladbar");

    nachricht_loeschen(&app, einsatz, mid, &admin).await;

    let (s_nach, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(
        s_nach,
        StatusCode::NOT_FOUND,
        "Download gesperrt nach Soft-Löschen (LFH-116)"
    );
}

/// LFH-116: Ein verwaister Anhang (nie an eine Nachricht gehängt) bleibt ladbar —
/// Regressionswächter gegen Falsch-Sperre.
#[tokio::test]
async fn download_verwaister_anhang_bleibt_ladbar() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    let (_, up) = upload(
        &app,
        einsatz,
        &admin,
        "entwurf.pdf",
        "application/pdf",
        b"noch nicht gesendet",
    )
    .await;
    let aid = up.as_array().unwrap()[0]["id"].as_i64().unwrap();

    let (s, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(s, StatusCode::OK, "verwaister Anhang bleibt ladbar");
}

/// LFH-116 (n:m): Hängt ein Anhang an zwei Nachrichten, bleibt er ladbar, solange
/// eine lebt; erst nach Löschen der LETZTEN verknüpfenden Nachricht → 404.
#[tokio::test]
async fn download_erst_nach_letzter_loeschung_gesperrt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;

    let (_, up) = upload(
        &app,
        einsatz,
        &admin,
        "geteilt.pdf",
        "application/pdf",
        b"an zwei nachrichten",
    )
    .await;
    let aid = up.as_array().unwrap()[0]["id"].as_i64().unwrap();
    let m1 = nachricht_senden(&app, einsatz, kid, &admin, &[aid]).await;
    let m2 = nachricht_senden(&app, einsatz, kid, &admin, &[aid]).await;

    nachricht_loeschen(&app, einsatz, m1, &admin).await;
    let (s_mitte, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(
        s_mitte,
        StatusCode::OK,
        "noch eine lebende Nachricht → ladbar"
    );

    nachricht_loeschen(&app, einsatz, m2, &admin).await;
    let (s_ende, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(
        s_ende,
        StatusCode::NOT_FOUND,
        "letzte verknüpfende Nachricht gelöscht → gesperrt"
    );
}

/// Löscht einen Anhang: (Status).
async fn delete_anhang(app: &axum::Router, einsatz: i64, aid: i64, cookie: &str) -> StatusCode {
    anfrage(
        app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/attachments/{aid}"),
        cookie,
        None,
    )
    .await
    .0
}

/// G06 (LFH-250): Einzel-Löschung eines Anhangs (Freigabepfad). Nach DELETE (204) ist
/// der Anhang weg → Download 404.
#[tokio::test]
async fn delete_entfernt_anhang() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    let (_, up) = upload(&app, einsatz, &admin, "weg.pdf", "application/pdf", b"weg").await;
    let aid = up[0]["id"].as_i64().unwrap();

    assert_eq!(
        delete_anhang(&app, einsatz, aid, &admin).await,
        StatusCode::NO_CONTENT
    );

    let (s, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "nach DELETE nicht mehr ladbar");
}

/// G06: DELETE über den falschen Einsatz-Pfad trifft nichts (Ownership) → 404; der
/// Anhang bleibt unter seinem echten Einsatz erhalten.
#[tokio::test]
async fn delete_fremder_einsatz_ist_notfound() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz_a = einsatz_anlegen(&app, &admin).await;
    let einsatz_b = einsatz_anlegen(&app, &admin).await;

    let (_, up) = upload(&app, einsatz_b, &admin, "b.pdf", "application/pdf", b"B").await;
    let aid_b = up[0]["id"].as_i64().unwrap();

    assert_eq!(
        delete_anhang(&app, einsatz_a, aid_b, &admin).await,
        StatusCode::NOT_FOUND,
        "fremder Einsatz-Pfad trifft den Anhang nicht"
    );
    // Unter dem echten Einsatz weiterhin ladbar.
    let (s, _, _) = download(&app, einsatz_b, aid_b, &admin).await;
    assert_eq!(s, StatusCode::OK, "Anhang bleibt unter B erhalten");
}

/// G06: Beobachter (ohne Schreibrecht) darf nicht löschen → 403.
#[tokio::test]
async fn beobachter_darf_nicht_loeschen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;

    let (_, up) = upload(&app, einsatz, &admin, "x.pdf", "application/pdf", b"x").await;
    let aid = up[0]["id"].as_i64().unwrap();

    let beo = benutzer_anlegen(&app, &admin, "beata", "keine").await;
    rolle_setzen(&app, &admin, einsatz, beo, "beobachter").await;
    let bea = login_cookie(&app, "beata", "beatapw1").await;

    assert_eq!(
        delete_anhang(&app, einsatz, aid, &bea).await,
        StatusCode::FORBIDDEN,
        "Beobachter ohne Schreibrecht → 403"
    );
}

/// G06: Der Orphan-Sweep (LFH-250) verschont Anhänge, die an eine Nachricht gebunden
/// sind, und löscht nur die verwaisten (hochgeladen-nicht-gesendet) jenseits der Karenz.
/// Deckt die `NOT EXISTS`-Spare-Path über den echten Chat-Linker ab.
#[tokio::test]
async fn sweep_verschont_gebundene_anhaenge() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;

    // X wird an eine Nachricht gehängt (gebunden), Y bleibt verwaist.
    let (_, x) = upload(
        &app,
        einsatz,
        &admin,
        "gebunden.pdf",
        "application/pdf",
        b"X",
    )
    .await;
    let xid = x[0]["id"].as_i64().unwrap();
    nachricht_senden(&app, einsatz, kid, &admin, &[xid]).await;

    let (_, y) = upload(
        &app,
        einsatz,
        &admin,
        "verwaist.pdf",
        "application/pdf",
        b"Y",
    )
    .await;
    let yid = y[0]["id"].as_i64().unwrap();

    // jetzt weit in der Zukunft → beide älter als die Karenz; nur der verwaiste fällt.
    let jetzt = chrono::DateTime::parse_from_rfc3339("2099-01-01T00:00:00Z")
        .unwrap()
        .with_timezone(&chrono::Utc);
    let geloescht = lifeline_hub::anhang::repo::sweep_verwaiste(&pool, jetzt)
        .await
        .unwrap();
    assert_eq!(geloescht, 1, "nur der verwaiste Anhang wird gelöscht");

    let (sx, _, _) = download(&app, einsatz, xid, &admin).await;
    assert_eq!(sx, StatusCode::OK, "gebundener Anhang verschont");
    let (sy, _, _) = download(&app, einsatz, yid, &admin).await;
    assert_eq!(sy, StatusCode::NOT_FOUND, "verwaister Anhang gelöscht");
}

/// Download mit optionalem `If-None-Match`: (Status, Header, Bytes).
async fn download_inm(
    app: &axum::Router,
    einsatz: i64,
    aid: i64,
    cookie: &str,
    if_none_match: Option<&str>,
) -> (StatusCode, HeaderMap, Vec<u8>) {
    let mut req = Request::builder()
        .method("GET")
        .uri(format!("/api/incidents/{einsatz}/attachments/{aid}"))
        .header(header::COOKIE, cookie);
    if let Some(etag) = if_none_match {
        req = req.header(header::IF_NONE_MATCH, etag);
    }
    let resp = app
        .clone()
        .oneshot(req.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = resp.status();
    let headers = resp.headers().clone();
    let bytes = to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap()
        .to_vec();
    (status, headers, bytes)
}

/// G04 (LFH-258): Der Download trägt einen starken ETag (sha256) und `Cache-Control`
/// (private, immutable) — inhaltsadressiert, Bytes je id unveränderlich.
#[tokio::test]
async fn download_setzt_etag_und_cache_control() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, up) = upload(&app, einsatz, &admin, "c.pdf", "application/pdf", b"cache").await;
    let aid = up[0]["id"].as_i64().unwrap();

    let (s, headers, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(s, StatusCode::OK);
    let etag = headers
        .get(header::ETAG)
        .expect("ETag gesetzt")
        .to_str()
        .unwrap();
    assert!(
        etag.starts_with('"') && etag.ends_with('"'),
        "starker ETag (quoted): {etag}"
    );
    // Bereinigte Fassung (LFH-747): sha256-Hex und Version der Bereinigung.
    let (hex, version) = etag
        .trim_matches('"')
        .split_once(".b")
        .expect("ETag der bereinigten Fassung");
    assert_eq!(hex.len(), 64, "sha256-Hex im ETag: {etag}");
    assert_eq!(version, "1", "BEREINIGUNG_VERSION im ETag: {etag}");
    let cc = headers
        .get(header::CACHE_CONTROL)
        .expect("Cache-Control gesetzt")
        .to_str()
        .unwrap();
    assert!(cc.contains("private"), "private (auth-gated): {cc}");
    // LFH-747: die bereinigte Fassung wird revalidiert statt ein Jahr festgehalten, damit
    // eine korrigierte Bereinigung (neuer ETag) ankommt.
    assert!(
        cc.contains("no-cache") && !cc.contains("immutable"),
        "no-cache: {cc}"
    );
}

/// G04: `If-None-Match` mit passendem ETag → 304 ohne Body (BLOB wird nicht gelesen);
/// mit unpassendem ETag → 200 mit vollem Body.
#[tokio::test]
async fn download_if_none_match_liefert_304() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, up) = upload(&app, einsatz, &admin, "c.pdf", "application/pdf", b"cache").await;
    let aid = up[0]["id"].as_i64().unwrap();

    let (_, headers, _) = download(&app, einsatz, aid, &admin).await;
    let etag = headers
        .get(header::ETAG)
        .unwrap()
        .to_str()
        .unwrap()
        .to_string();

    // Passender ETag → 304, leerer Body.
    let (s304, _, body304) = download_inm(&app, einsatz, aid, &admin, Some(&etag)).await;
    assert_eq!(s304, StatusCode::NOT_MODIFIED, "passender ETag → 304");
    assert!(body304.is_empty(), "304 ohne Body");

    // Unpassender ETag → 200 mit vollem Body.
    let (s200, _, body200) = download_inm(&app, einsatz, aid, &admin, Some("\"deadbeef\"")).await;
    assert_eq!(s200, StatusCode::OK, "unpassender ETag → 200");
    assert_eq!(body200, b"cache", "voller Body bei 200");
}

/// G04 (Defense-in-Depth): Der 304-Kurzschluss darf die Zugriffs-Guards NICHT umgehen.
/// Ein passender ETag über den FREMDEN Einsatz-Pfad muss am Ownership-Guard scheitern
/// (404), nicht 304 liefern — pinnt die Reihenfolge „Guard vor 304" gegen ein künftiges
/// Umsortieren (der Meta-/ETag-Read + 304 sitzen bewusst HINTER Ownership-/Tombstone-Guard).
#[tokio::test]
async fn download_304_umgeht_ownership_guard_nicht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz_a = einsatz_anlegen(&app, &admin).await;
    let einsatz_b = einsatz_anlegen(&app, &admin).await;

    let (_, up) = upload(&app, einsatz_b, &admin, "b.pdf", "application/pdf", b"B").await;
    let aid_b = up[0]["id"].as_i64().unwrap();

    // Gültigen ETag über den KORREKTEN Pfad holen.
    let (_, headers, _) = download(&app, einsatz_b, aid_b, &admin).await;
    let etag = headers
        .get(header::ETAG)
        .unwrap()
        .to_str()
        .unwrap()
        .to_string();

    // Passender ETag, aber über den fremden Einsatz-Pfad → 404 (Guard), NICHT 304.
    let (s, _, _) = download_inm(&app, einsatz_a, aid_b, &admin, Some(&etag)).await;
    assert_eq!(
        s,
        StatusCode::NOT_FOUND,
        "Ownership-Guard vor 304 — kein 304-Bypass des Zugriffsschutzes"
    );
}

// --- LFH-632: `einsatz_dokument` als zweiter Linker auf `anhang` ---

/// Legt per direktem SQL einen Anhang samt `einsatz_dokument`-Zeile (inkl. ETB-Pflicht-FK)
/// an und liefert die `anhang.id`.
async fn dokument_anhang(pool: &sqlx::SqlitePool, einsatz: i64) -> i64 {
    let von: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(pool)
        .await
        .unwrap();
    let aid: i64 = sqlx::query_scalar(
        "INSERT INTO anhang (einsatz_id, dateiname, mime, groesse, sha256, daten, hochgeladen_von) \
         VALUES (?, 'plan.pdf', 'application/pdf', 3, 'deadbeef', ?, ?) RETURNING id",
    )
    .bind(einsatz)
    .bind(b"ABC".as_slice())
    .bind(von)
    .fetch_one(pool)
    .await
    .unwrap();
    let etb_id: i64 = sqlx::query_scalar(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
         VALUES (?, (SELECT COALESCE(MAX(lfd_nr), 0) + 1 FROM etb_eintrag WHERE einsatz_id = ?), \
                 'system', 'Dokument abgelegt', ?, datetime('now')) RETURNING id",
    )
    .bind(einsatz)
    .bind(einsatz)
    .bind(von)
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO einsatz_dokument \
           (einsatz_id, anhang_id, kategorie, titel, etb_eintrag_id, abgelegt_von_id) \
         VALUES (?, ?, 'lagekarte_plan', 'Plan', ?, ?)",
    )
    .bind(einsatz)
    .bind(aid)
    .bind(etb_id)
    .bind(von)
    .execute(pool)
    .await
    .unwrap();
    aid
}

/// LFH-632: Ein Dokument-Anhang ist über die generische, modul-lose Route nicht ladbar —
/// sonst wäre sie ein Bypass für das Modul-Gate und für soft-gelöschte Dokumente.
#[tokio::test]
async fn dokument_anhang_generischer_download_ist_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = dokument_anhang(&pool, einsatz).await;

    let (s, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

/// LFH-632: Der generische Hard-Delete verweigert einen Dokument-Anhang (422) — das
/// Entfernen läuft über die Dokumentenablage (Soft-Delete mit ETB-Nachweis).
#[tokio::test]
async fn dokument_anhang_generisches_loeschen_ist_422() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = dokument_anhang(&pool, einsatz).await;

    assert_eq!(
        delete_anhang(&app, einsatz, aid, &admin).await,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM anhang WHERE id = ?")
        .bind(aid)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 1, "der Anhang bleibt erhalten");
}

/// LFH-632: Ein Dokument-Anhang lässt sich nicht an eine Chat-Nachricht hängen.
#[tokio::test]
async fn dokument_anhang_nicht_an_chat_verknuepfbar() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let aid = dokument_anhang(&pool, einsatz).await;

    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(&format!(r#"{{"inhalt":"x","anhang_ids":[{aid}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let n: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM chat_nachricht_anhang WHERE anhang_id = ?")
            .bind(aid)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(n, 0, "keine Verknüpfung entstanden");
}

// --- LFH-117: `etb_eintrag_anhang` als dritter Linker auf `anhang` ---

/// Legt per direktem SQL einen Anhang an, hängt ihn an einen frischen ETB-Eintrag und liefert
/// die `anhang.id`.
async fn etb_anhang(pool: &sqlx::SqlitePool, einsatz: i64) -> i64 {
    let von: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(pool)
        .await
        .unwrap();
    let aid: i64 = sqlx::query_scalar(
        "INSERT INTO anhang (einsatz_id, dateiname, mime, groesse, sha256, daten, hochgeladen_von) \
         VALUES (?, 'foto.jpg', 'image/jpeg', 3, 'deadbeef', ?, ?) RETURNING id",
    )
    .bind(einsatz)
    .bind(b"ABC".as_slice())
    .bind(von)
    .fetch_one(pool)
    .await
    .unwrap();
    let etb_id: i64 = sqlx::query_scalar(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
         VALUES (?, (SELECT COALESCE(MAX(lfd_nr), 0) + 1 FROM etb_eintrag WHERE einsatz_id = ?), \
                 'meldung', 'Foto', ?, datetime('now')) RETURNING id",
    )
    .bind(einsatz)
    .bind(einsatz)
    .bind(von)
    .fetch_one(pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO etb_eintrag_anhang (eintrag_id, anhang_id) VALUES (?, ?)")
        .bind(etb_id)
        .bind(aid)
        .execute(pool)
        .await
        .unwrap();
    aid
}

/// LFH-117: Ein ETB-Anhang ist über die generische, modul-lose Route nicht ladbar — sonst
/// umginge sie das Modul-Gate „etb".
#[tokio::test]
async fn etb_anhang_generischer_download_ist_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = etb_anhang(&pool, einsatz).await;

    let (s, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

/// LFH-117: Der generische Hard-Delete verweigert einen ETB-Anhang (422) — er ist bis zur
/// Schwärzung unveränderlich wie der Eintrag.
#[tokio::test]
async fn etb_anhang_generisches_loeschen_ist_422() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = etb_anhang(&pool, einsatz).await;

    assert_eq!(
        delete_anhang(&app, einsatz, aid, &admin).await,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let (datei, link): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM anhang WHERE id = ?1), \
                (SELECT COUNT(*) FROM etb_eintrag_anhang WHERE anhang_id = ?1)",
    )
    .bind(aid)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((datei, link), (1, 1), "Datei und Verknüpfung bleiben");
}

/// LFH-117: Ein ETB-Anhang lässt sich nicht an eine Chat-Nachricht hängen — der Chat behält
/// seinen Wortlaut „Unbekannter oder fremder Anhang" (400), wie beim Dokument-Anhang.
#[tokio::test]
async fn etb_anhang_nicht_an_chat_verknuepfbar() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let aid = etb_anhang(&pool, einsatz).await;

    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(&format!(r#"{{"inhalt":"x","anhang_ids":[{aid}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (nachrichten, links): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM chat_nachricht WHERE einsatz_id = ?1 AND inhalt = 'x'), \
                (SELECT COUNT(*) FROM chat_nachricht_anhang WHERE anhang_id = ?2)",
    )
    .bind(einsatz)
    .bind(aid)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        (nachrichten, links),
        (0, 0),
        "keine Nachricht, keine Verknüpfung"
    );
}

// --- LFH-21: `einsatz_schaden_anhang` als vierter Linker auf `anhang` ---
//
// Alle drei laufen als `admin`, die Person, die die Datei abgelegt hat: für sie wäre eine
// Schaden-Datei ohne Registereintrag „ungebunden“ und damit generisch ladbar und hart
// löschbar. Als andere Person wären die Tests auch ohne Eintrag grün.

/// Ablegende Person über den generischen Download: 404.
#[tokio::test]
async fn schaden_anhang_generischer_download_ist_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = schaden_anhang(&pool, einsatz).await;

    let (s, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

/// Generisches Löschen: 422 mit dem Wortlaut des Registereintrags; Datei und Verknüpfung
/// bleiben.
#[tokio::test]
async fn schaden_anhang_generisches_loeschen_ist_422() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = schaden_anhang(&pool, einsatz).await;

    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/attachments/{aid}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        v["error"],
        "Anhang gehört zu einem Schaden und wird dort entfernt"
    );
    let (datei, link): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM anhang WHERE id = ?1), \
                (SELECT COUNT(*) FROM einsatz_schaden_anhang \
                  WHERE anhang_id = ?1 AND geloescht_at IS NULL)",
    )
    .bind(aid)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        (datei, link),
        (1, 1),
        "Datei und lebende Verknüpfung bleiben"
    );
}

/// Chat-Nachricht verknüpft Schaden-Datei: 400, keine Nachricht, keine Verknüpfung.
#[tokio::test]
async fn schaden_anhang_nicht_an_chat_verknuepfbar() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let aid = schaden_anhang(&pool, einsatz).await;

    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(&format!(r#"{{"inhalt":"x","anhang_ids":[{aid}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    assert_eq!(v["error"], "Unbekannter oder fremder Anhang");
    let (nachrichten, links): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM chat_nachricht WHERE einsatz_id = ?1 AND inhalt = 'x'), \
                (SELECT COUNT(*) FROM chat_nachricht_anhang WHERE anhang_id = ?2)",
    )
    .bind(einsatz)
    .bind(aid)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        (nachrichten, links),
        (0, 0),
        "keine Nachricht, keine Verknüpfung"
    );
}

/// Eine ENTFERNTE Schaden-Datei bleibt Beweisstück — über die Schadensroute 404, generisch
/// weiter gesperrt (Download 404, DELETE 422), und zwar für die Person, die sie abgelegt und
/// entfernt hat. Die Datei selbst bleibt gespeichert.
#[tokio::test]
async fn entfernte_schaden_datei_bleibt_generisch_gesperrt() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = schaden_anhang(&pool, einsatz).await;
    let (sid, lid): (i64, i64) =
        sqlx::query_as("SELECT schaden_id, id FROM einsatz_schaden_anhang WHERE anhang_id = ?")
            .bind(aid)
            .fetch_one(&pool)
            .await
            .unwrap();
    let schaden_pfad = format!("/api/incidents/{einsatz}/damages/{sid}/attachments/{lid}");

    let (s, _) = anfrage(&app, "DELETE", &schaden_pfad, &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "über die Schadensroute entfernt");

    let (s, _) = anfrage(&app, "GET", &format!("{schaden_pfad}/datei"), &admin, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "Schadensroute: entfernt ist weg");
    let (s, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(
        s,
        StatusCode::NOT_FOUND,
        "generischer Download bleibt gesperrt"
    );
    assert_eq!(
        delete_anhang(&app, einsatz, aid, &admin).await,
        StatusCode::UNPROCESSABLE_ENTITY,
        "generischer DELETE bleibt gesperrt"
    );
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM anhang WHERE id = ?")
        .bind(aid)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 1, "die Datei bleibt bis zur Schwärzung gespeichert");
}

/// Gegenprobe Chat: ein ungebundener Anhang ist über die generische Route nur für die
/// hochladende Person erreichbar — vor dem Senden. Ist er an eine Nachricht gebunden, gelten
/// die Chat-Regeln, auch für andere.
#[tokio::test]
async fn chat_anhang_vor_dem_senden_nur_fuer_die_hochladende_danach_fuer_alle() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let fid = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, fid, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;

    let (_, up) = upload(
        &app,
        einsatz,
        &admin,
        "lage.pdf",
        "application/pdf",
        b"%PDF",
    )
    .await;
    let aid = up[0]["id"].as_i64().unwrap();

    let (s, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(s, StatusCode::OK, "Hochladende vor dem Senden");
    let (s, _, _) = download(&app, einsatz, aid, &frieda).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "andere vor dem Senden");
    assert_eq!(
        delete_anhang(&app, einsatz, aid, &frieda).await,
        StatusCode::NOT_FOUND,
        "andere dürfen einen fremden Entwurfsanhang nicht verwerfen"
    );

    nachricht_senden(&app, einsatz, kid, &admin, &[aid]).await;
    let (s, _, bytes) = download(&app, einsatz, aid, &frieda).await;
    assert_eq!(s, StatusCode::OK, "nach dem Senden gelten die Chat-Regeln");
    assert_eq!(bytes, b"%PDF");
}

// --- LFH-700: Anhänge beim Heraufstufen ins ETB kopieren ---

/// Lädt eine Datei hoch und liefert ihre id.
async fn hochgeladen(app: &axum::Router, einsatz: i64, cookie: &str, name: &str) -> i64 {
    let (s, up) = upload(app, einsatz, cookie, name, "image/jpeg", MINI_JPEG).await;
    assert_eq!(s, StatusCode::CREATED, "upload: {up:?}");
    up.as_array().unwrap()[0]["id"].as_i64().unwrap()
}

/// Stuft eine Nachricht mit der Auswahl `anhang_ids` herauf: (Status, Antwort).
async fn heraufstufen(
    app: &axum::Router,
    einsatz: i64,
    mid: i64,
    cookie: &str,
    anhang_ids: &[i64],
) -> (StatusCode, Value) {
    let ids = anhang_ids
        .iter()
        .map(|i| i.to_string())
        .collect::<Vec<_>>()
        .join(",");
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-etb"),
        cookie,
        Some(&format!(
            r#"{{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Deich","anhang_ids":[{ids}]}}"#
        )),
    )
    .await
}

/// Lädt einen ETB-Anhang über die ETB-Route: (Status, Bytes).
async fn etb_download(
    app: &axum::Router,
    einsatz: i64,
    eintrag: i64,
    aid: i64,
    cookie: &str,
) -> (StatusCode, Vec<u8>) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(format!(
                    "/api/incidents/{einsatz}/etb/{eintrag}/attachments/{aid}"
                ))
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap()
        .to_vec();
    (status, bytes)
}

/// ETB-Eintrag aus der Liste laden.
async fn etb_eintrag(app: &axum::Router, einsatz: i64, id: i64, cookie: &str) -> Value {
    let (s, liste) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "etb laden: {liste:?}");
    liste
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == id)
        .cloned()
        .expect("Eintrag in der Liste")
}

/// Spec `etb-anhaenge`, „Das Heraufstufen übernimmt gewählte Chat-Anhänge als Kopie“.
#[tokio::test]
async fn heraufstufen_kopiert_das_foto_ins_etb_und_der_chat_behaelt_es() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let foto = hochgeladen(&app, einsatz, &admin, "deich.jpg").await;
    let mid = nachricht_senden(&app, einsatz, kid, &admin, &[foto]).await;

    let (s, hoch) = heraufstufen(&app, einsatz, mid, &admin, &[foto]).await;
    assert_eq!(s, StatusCode::OK, "{hoch:?}");
    let etb_id = hoch["etb_eintrag_id"].as_i64().unwrap();

    let eintrag = etb_eintrag(&app, einsatz, etb_id, &admin).await;
    let anhaenge = eintrag["anhaenge"].as_array().unwrap();
    assert_eq!(anhaenge.len(), 1);
    assert_eq!(anhaenge[0]["dateiname"], "deich.jpg");
    let kopie = anhaenge[0]["id"].as_i64().unwrap();
    assert_ne!(kopie, foto, "eigene Datei, nicht die Chat-Datei");

    let (s, bytes) = etb_download(&app, einsatz, etb_id, kopie, &admin).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(bytes, MINI_JPEG);
    let (s, _, bytes) = download(&app, einsatz, foto, &admin).await;
    assert_eq!(s, StatusCode::OK, "der Chat lädt sein Foto weiter");
    assert_eq!(bytes, MINI_JPEG);

    // Die Kopie folgt den ETB-Regeln: generisch weder ladbar noch löschbar.
    let (s, _, _) = download(&app, einsatz, kopie, &admin).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(
        delete_anhang(&app, einsatz, kopie, &admin).await,
        StatusCode::UNPROCESSABLE_ENTITY
    );
}

#[tokio::test]
async fn heraufstufen_ohne_auswahl_uebernimmt_nichts() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let foto = hochgeladen(&app, einsatz, &admin, "deich.jpg").await;
    let mid = nachricht_senden(&app, einsatz, kid, &admin, &[foto]).await;

    // Ein Body ohne das Feld verhält sich wie bisher.
    let (s, hoch) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-etb"),
        &admin,
        Some(r#"{"typ":"meldung"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{hoch:?}");
    let etb_id = hoch["etb_eintrag_id"].as_i64().unwrap();
    let eintrag = etb_eintrag(&app, einsatz, etb_id, &admin).await;
    assert_eq!(eintrag["anhaenge"], serde_json::json!([]));
}

#[tokio::test]
async fn heraufstufen_mit_datei_einer_anderen_nachricht_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let eigen = hochgeladen(&app, einsatz, &admin, "eigen.jpg").await;
    let fremd = hochgeladen(&app, einsatz, &admin, "fremd.jpg").await;
    let mid = nachricht_senden(&app, einsatz, kid, &admin, &[eigen]).await;
    nachricht_senden(&app, einsatz, kid, &admin, &[fremd]).await;

    let (s, _) = heraufstufen(&app, einsatz, mid, &admin, &[eigen, fremd]).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    // Nichts ist passiert: die Nachricht ist weiter heraufstufbar.
    let (s, _) = heraufstufen(&app, einsatz, mid, &admin, &[eigen]).await;
    assert_eq!(s, StatusCode::OK);
}

#[tokio::test]
async fn heraufstufen_mit_elf_dateien_ist_400_doppelte_zaehlen_einmal() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    // Eine Nachricht trägt höchstens zehn (LLH-2195); die elfte ID ist eine weitere Datei. Die
    // Grenze des Heraufstufens greift vor der Frage, ob jede ID an der Nachricht hängt.
    let mut ids = Vec::new();
    for i in 0..11 {
        ids.push(hochgeladen(&app, einsatz, &admin, &format!("f{i}.jpg")).await);
    }
    let mid = nachricht_senden(&app, einsatz, kid, &admin, &ids[..10]).await;

    let (s, v) = heraufstufen(&app, einsatz, mid, &admin, &ids).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "elf verschiedene Dateien");
    assert_eq!(v["error"], "Höchstens 10 Anhänge je Eintrag");

    let doppelt = [ids[0], ids[0]];
    let (s, hoch) = heraufstufen(&app, einsatz, mid, &admin, &doppelt).await;
    assert_eq!(s, StatusCode::OK, "{hoch:?}");
    let etb_id = hoch["etb_eintrag_id"].as_i64().unwrap();
    let eintrag = etb_eintrag(&app, einsatz, etb_id, &admin).await;
    assert_eq!(eintrag["anhaenge"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn heraufgestufte_kopie_ueberlebt_das_loeschen_der_nachricht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let foto = hochgeladen(&app, einsatz, &admin, "deich.jpg").await;
    let mid = nachricht_senden(&app, einsatz, kid, &admin, &[foto]).await;
    let (_, hoch) = heraufstufen(&app, einsatz, mid, &admin, &[foto]).await;
    let etb_id = hoch["etb_eintrag_id"].as_i64().unwrap();
    let kopie = etb_eintrag(&app, einsatz, etb_id, &admin).await["anhaenge"][0]["id"]
        .as_i64()
        .unwrap();

    nachricht_loeschen(&app, einsatz, mid, &admin).await;

    let (s, _, _) = download(&app, einsatz, foto, &admin).await;
    assert_eq!(
        s,
        StatusCode::NOT_FOUND,
        "Chat-Quelle ist Tombstone (LFH-116)"
    );
    let (s, bytes) = etb_download(&app, einsatz, etb_id, kopie, &admin).await;
    assert_eq!(s, StatusCode::OK, "die Kopie bleibt am Eintrag");
    assert_eq!(bytes, MINI_JPEG);
}

/// Grenze von beiden Seiten: zehn verschiedene Dateien gehen durch (Review LFH-700 B6).
#[tokio::test]
async fn heraufstufen_mit_zehn_dateien_geht_durch() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let mut ids = Vec::new();
    for i in 0..10 {
        ids.push(hochgeladen(&app, einsatz, &admin, &format!("f{i}.jpg")).await);
    }
    let mid = nachricht_senden(&app, einsatz, kid, &admin, &ids).await;

    let (s, hoch) = heraufstufen(&app, einsatz, mid, &admin, &ids).await;
    assert_eq!(s, StatusCode::OK, "{hoch:?}");
    let etb_id = hoch["etb_eintrag_id"].as_i64().unwrap();
    let eintrag = etb_eintrag(&app, einsatz, etb_id, &admin).await;
    assert_eq!(eintrag["anhaenge"].as_array().unwrap().len(), 10);
}

/// Eine Nachricht nur mit Foto hat keinen Text. Ohne eigenen Text im Body entsteht kein
/// ETB-Eintrag mit leerem Inhalt (Review LFH-700 B8).
#[tokio::test]
async fn heraufstufen_einer_reinen_foto_nachricht_ohne_text_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let foto = hochgeladen(&app, einsatz, &admin, "deich.jpg").await;
    let (s, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(&format!(r#"{{"inhalt":"","anhang_ids":[{foto}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{m:?}");
    let mid = m["id"].as_i64().unwrap();

    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-etb"),
        &admin,
        Some(&format!(r#"{{"typ":"meldung","anhang_ids":[{foto}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

// --- LFH-758: Tier- und UHS-Linker (Erfassungs-Anhänge) ---
//
// Wie bei Schäden laufen alle Aussagen als `admin`, die ablegende Person — für sie wäre eine
// Datei ohne Registereintrag „ungebunden“ und damit generisch ladbar und hart löschbar.

/// Generischer Download 404, generisches Löschen 422 mit dem Wortlaut des Registereintrags
/// (Datei und Verknüpfung bleiben), Chat-Verknüpfung 400 ohne Nachricht und Verknüpfung.
#[tokio::test]
async fn tier_und_uhs_anhang_sind_generisch_und_im_chat_gesperrt() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    for art in Erfassung::ALLE {
        let (aid, _, _) =
            erfassungs_datei(&pool, einsatz, art, "dach.jpg", "image/jpeg", b"ABC").await;

        let (s, _, _) = download(&app, einsatz, aid, &admin).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{art:?}: generischer Download");

        let (s, v) = anfrage(
            &app,
            "DELETE",
            &format!("/api/incidents/{einsatz}/attachments/{aid}"),
            &admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{art:?}");
        assert_eq!(v["error"], art.loesch_meldung(), "{art:?}");
        let (datei, link): (i64, i64) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT (SELECT COUNT(*) FROM anhang WHERE id = ?1), \
                    (SELECT COUNT(*) FROM {} WHERE anhang_id = ?1 AND geloescht_at IS NULL)",
            art.linker()
        )))
        .bind(aid)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(
            (datei, link),
            (1, 1),
            "{art:?}: Datei und Verknüpfung bleiben"
        );

        let (s, v) = anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
            &admin,
            Some(&format!(r#"{{"inhalt":"x","anhang_ids":[{aid}]}}"#)),
        )
        .await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{art:?}: Chat");
        assert_eq!(v["error"], "Unbekannter oder fremder Anhang");
        let (nachrichten, links): (i64, i64) = sqlx::query_as(
            "SELECT (SELECT COUNT(*) FROM chat_nachricht WHERE einsatz_id = ?1 AND inhalt = 'x'), \
                    (SELECT COUNT(*) FROM chat_nachricht_anhang WHERE anhang_id = ?2)",
        )
        .bind(einsatz)
        .bind(aid)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!((nachrichten, links), (0, 0), "{art:?}");
    }
}

/// Eine ENTFERNTE Tier- oder UHS-Datei bleibt generisch gesperrt (Download 404, DELETE 422)
/// für die Person, die sie abgelegt und entfernt hat; die Datei bleibt gespeichert.
#[tokio::test]
async fn entfernte_tier_und_uhs_datei_bleibt_generisch_gesperrt() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    for art in Erfassung::ALLE {
        let (aid, besitzer, lid) =
            erfassungs_datei(&pool, einsatz, art, "dach.jpg", "image/jpeg", MINI_JPEG).await;
        let modul_pfad = format!(
            "/api/incidents/{einsatz}/{}/{besitzer}/attachments/{lid}",
            art.segment()
        );
        let (s, _) = anfrage(&app, "DELETE", &modul_pfad, &admin, None).await;
        assert_eq!(
            s,
            StatusCode::NO_CONTENT,
            "{art:?}: über die Modulroute entfernt"
        );

        let (s, _) = anfrage(&app, "GET", &format!("{modul_pfad}/datei"), &admin, None).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{art:?}: Modulroute");
        let (s, _, _) = download(&app, einsatz, aid, &admin).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{art:?}: generischer Download");
        assert_eq!(
            delete_anhang(&app, einsatz, aid, &admin).await,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{art:?}: generisches Löschen"
        );
        let datei: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM anhang WHERE id = ?")
            .bind(aid)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(datei, 1, "{art:?}: Beweis bis zur Schwärzung");
    }
}

// ---------- LFH-757: Abschottung der Personen-Anhänge (als ablegende Person, D12) ----------

/// Ablegende Person über den generischen Download: 404.
#[tokio::test]
async fn person_anhang_generischer_download_ist_404() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = person_anhang(&pool, einsatz).await;

    let (s, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

/// Generisches Löschen: 422 mit dem Wortlaut des Registereintrags; Datei und Verknüpfung
/// bleiben.
#[tokio::test]
async fn person_anhang_generisches_loeschen_ist_422() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = person_anhang(&pool, einsatz).await;

    let (s, v) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/attachments/{aid}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        v["error"],
        "Anhang gehört zu einer Person und wird dort entfernt"
    );
    let (datei, link): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM anhang WHERE id = ?1), \
                (SELECT COUNT(*) FROM einsatz_person_anhang \
                  WHERE anhang_id = ?1 AND geloescht_at IS NULL)",
    )
    .bind(aid)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        (datei, link),
        (1, 1),
        "Datei und lebende Verknüpfung bleiben"
    );
}

/// Chat-Nachricht verknüpft Personen-Datei: 400, keine Nachricht, keine Verknüpfung.
#[tokio::test]
async fn person_anhang_nicht_an_chat_verknuepfbar() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let aid = person_anhang(&pool, einsatz).await;

    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(&format!(r#"{{"inhalt":"x","anhang_ids":[{aid}]}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    assert_eq!(v["error"], "Unbekannter oder fremder Anhang");
    let (nachrichten, links): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM chat_nachricht WHERE einsatz_id = ?1 AND inhalt = 'x'), \
                (SELECT COUNT(*) FROM chat_nachricht_anhang WHERE anhang_id = ?2)",
    )
    .bind(einsatz)
    .bind(aid)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        (nachrichten, links),
        (0, 0),
        "keine Nachricht, keine Verknüpfung"
    );
}

/// Eine ENTFERNTE Personen-Datei bleibt Beweisstück — über die Personenroute 404, generisch
/// weiter gesperrt (Download 404, DELETE 422), und zwar für die Person, die sie abgelegt und
/// entfernt hat. Die Datei selbst bleibt gespeichert.
#[tokio::test]
async fn entfernte_personen_datei_bleibt_generisch_gesperrt() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = person_anhang(&pool, einsatz).await;
    let (pid, lid): (i64, i64) =
        sqlx::query_as("SELECT person_id, id FROM einsatz_person_anhang WHERE anhang_id = ?")
            .bind(aid)
            .fetch_one(&pool)
            .await
            .unwrap();
    let person_pfad = format!("/api/incidents/{einsatz}/persons/{pid}/attachments/{lid}");

    let (s, _) = anfrage(&app, "DELETE", &person_pfad, &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "über die Personenroute entfernt");

    let (s, _) = anfrage(&app, "GET", &format!("{person_pfad}/file"), &admin, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "Personenroute: entfernt ist weg");
    let (s, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(
        s,
        StatusCode::NOT_FOUND,
        "generischer Download bleibt gesperrt"
    );
    assert_eq!(
        delete_anhang(&app, einsatz, aid, &admin).await,
        StatusCode::UNPROCESSABLE_ENTITY,
        "generischer DELETE bleibt gesperrt"
    );
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM anhang WHERE id = ?")
        .bind(aid)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(n, 1, "die Datei bleibt bis zur Schwärzung gespeichert");
}

// --- LFH-903: Chat verknüpft nur eigene freie Dateien oder solche an lebenden Nachrichten ---

/// Sendet eine Nachricht mit `anhang_ids` und liefert (Status, Antwort), ohne Erfolg zu fordern.
async fn senden_roh(
    app: &axum::Router,
    einsatz: i64,
    kid: i64,
    cookie: &str,
    anhang_ids: &[i64],
) -> (StatusCode, Value) {
    let ids = anhang_ids
        .iter()
        .map(|i| i.to_string())
        .collect::<Vec<_>>()
        .join(",");
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        cookie,
        Some(&format!(r#"{{"inhalt":"m","anhang_ids":[{ids}]}}"#)),
    )
    .await
}

async fn chat_verknuepfungen(pool: &sqlx::SqlitePool, aid: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM chat_nachricht_anhang WHERE anhang_id = ?")
        .bind(aid)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn nachrichten(pool: &sqlx::SqlitePool, einsatz: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM chat_nachricht WHERE einsatz_id = ?")
        .bind(einsatz)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Ein fremder, noch nicht gesendeter Upload lässt sich nicht an die eigene Nachricht hängen:
/// dieselbe Antwort wie für eine unbekannte ID. Sonst lüde die Person die Datei über ihre
/// Nachricht und stufte sie ins ETB herauf, und die Hochladende bekäme beim Erfassen 422.
#[tokio::test]
async fn fremder_freier_upload_laesst_sich_nicht_an_chat_haengen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let fid = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, fid, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let aid = hochgeladen(&app, einsatz, &admin, "lage.jpg").await;

    let (s, v) = senden_roh(&app, einsatz, kid, &frieda, &[aid]).await;
    let (s_unbekannt, v_unbekannt) = senden_roh(&app, einsatz, kid, &frieda, &[987654]).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    assert_eq!(s_unbekannt, StatusCode::BAD_REQUEST);
    assert_eq!(
        v["error"], v_unbekannt["error"],
        "kein Unterschied zu „unbekannt“"
    );
    assert_eq!(chat_verknuepfungen(&pool, aid).await, 0);
    assert_eq!(nachrichten(&pool, einsatz).await, 0, "Rollback");
    let (s, _, _) = download(&app, einsatz, aid, &frieda).await;
    assert_eq!(
        s,
        StatusCode::NOT_FOUND,
        "die Datei bleibt der Hochladenden"
    );

    // Die Hochladende sendet ihre Datei weiter; danach gilt n : m für alle.
    nachricht_senden(&app, einsatz, kid, &admin, &[aid]).await;
    let (s, v) = senden_roh(&app, einsatz, kid, &frieda, &[aid]).await;
    assert_eq!(s, StatusCode::CREATED, "an einer lebenden Nachricht: {v}");
    assert_eq!(chat_verknuepfungen(&pool, aid).await, 2);
}

/// Ein fremder freier Upload mit einem Typ, den der Chat nicht nimmt (die ETB-Allowlist lässt
/// HEIC zu), verrät sich auch nicht über die Typ-Meldung.
#[tokio::test]
async fn fremder_freier_upload_verraet_sich_nicht_ueber_den_dateityp() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let fid = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, fid, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let von: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&pool)
        .await
        .unwrap();
    let heic: i64 = sqlx::query_scalar(
        "INSERT INTO anhang (einsatz_id, dateiname, mime, groesse, sha256, daten, hochgeladen_von) \
         VALUES (?, 'foto.heic', 'image/heic', 3, 'deadbeef', X'414243', ?) RETURNING id",
    )
    .bind(einsatz)
    .bind(von)
    .fetch_one(&pool)
    .await
    .unwrap();

    let (s, v) = senden_roh(&app, einsatz, kid, &frieda, &[heic]).await;
    let (_, v_unbekannt) = senden_roh(&app, einsatz, kid, &frieda, &[987654]).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    assert_eq!(v["error"], v_unbekannt["error"]);
}

/// LFH-116: Eine Datei, die nur noch an gelöschten Nachrichten hängt, ist gesperrt. Auch an
/// eine neue Nachricht gehängt wird sie nicht wieder ladbar, für niemanden.
#[tokio::test]
async fn datei_nur_an_geloeschten_nachrichten_laesst_sich_nicht_neu_verknuepfen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let fid = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, fid, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let aid = hochgeladen(&app, einsatz, &admin, "lage.jpg").await;
    let mid = nachricht_senden(&app, einsatz, kid, &admin, &[aid]).await;
    nachricht_loeschen(&app, einsatz, mid, &admin).await;

    let (_, v_unbekannt) = senden_roh(&app, einsatz, kid, &admin, &[987654]).await;
    for (wer, cookie) in [("Hochladende", &admin), ("andere", &frieda)] {
        let (s, v) = senden_roh(&app, einsatz, kid, cookie, &[aid]).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{wer}: {v}");
        assert_eq!(v["error"], v_unbekannt["error"], "{wer}");
    }
    assert_eq!(
        chat_verknuepfungen(&pool, aid).await,
        1,
        "nur die gelöschte"
    );
    assert_eq!(nachrichten(&pool, einsatz).await, 1, "Rollback");
    let (s, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "bleibt gesperrt");
}

// --- LLH-2195 (DATEI-02/EINS-01): Chat-Dateien nur mit Chat-Recht ---

/// Beschränkt das Modul Chat des Einsatzes auf System-Admins (Override, LFH-132).
async fn chat_nur_fuer_admins(app: &axum::Router, admin: &str, einsatz: i64) {
    let (s, v) = anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/chat"),
        admin,
        Some(r#"{"sichtbar":true,"benoetigte_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// Wer den Chat nicht sehen darf, lädt dessen Dateien auch nicht über die generische Route,
/// in keiner Fassung, und löscht sie nicht.
#[tokio::test]
async fn chat_datei_ohne_chat_recht_ist_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let fid = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, fid, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;

    let (_, up) = upload(&app, einsatz, &admin, "lage.jpg", "image/jpeg", MINI_JPEG).await;
    let aid = up[0]["id"].as_i64().unwrap();
    nachricht_senden(&app, einsatz, kid, &admin, &[aid]).await;
    let (s, _, _) = download(&app, einsatz, aid, &frieda).await;
    assert_eq!(s, StatusCode::OK, "mit Chat-Recht ladbar");

    chat_nur_fuer_admins(&app, &admin, einsatz).await;

    let (s, _, _) = download(&app, einsatz, aid, &frieda).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Original ohne Chat-Recht");
    for fassung in ["vorschau", "grossansicht"] {
        let (s, _) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/attachments/{aid}?fassung={fassung}"),
            &frieda,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{fassung} ohne Chat-Recht");
    }
    assert_eq!(
        delete_anhang(&app, einsatz, aid, &frieda).await,
        StatusCode::FORBIDDEN,
        "Löschen ohne Chat-Recht"
    );
    let (s, _, _) = download(&app, einsatz, aid, &admin).await;
    assert_eq!(
        s,
        StatusCode::OK,
        "die Datei ist noch da, der Admin lädt sie"
    );
}

/// Die Chat-Sperre geht dem Tombstone vor (403 vor 404), und eine fremde oder unbekannte ID
/// bleibt 404: aus der Antwort folgt nur, dass die ID eine Chat-Datei dieses Einsatzes ist.
#[tokio::test]
async fn chat_sperre_geht_dem_tombstone_vor() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let fid = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, fid, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;

    let (_, up) = upload(&app, einsatz, &admin, "a.pdf", "application/pdf", b"%PDF").await;
    let aid = up[0]["id"].as_i64().unwrap();
    let mid = nachricht_senden(&app, einsatz, kid, &admin, &[aid]).await;
    nachricht_loeschen(&app, einsatz, mid, &admin).await;
    chat_nur_fuer_admins(&app, &admin, einsatz).await;

    let (s, _, _) = download(&app, einsatz, aid, &frieda).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Tombstone-Datei ohne Chat-Recht");
    let (s, _, _) = download(&app, einsatz, aid + 1000, &frieda).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "unbekannte ID");
}

/// Gegenprobe: ein noch nicht gesendeter Upload gehört der hochladenden Person, auch ohne
/// Chat-Recht (die Sperre gilt nur für Dateien an einer Nachricht).
#[tokio::test]
async fn ungebundener_upload_bleibt_ohne_chat_recht_fuer_die_hochladende() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let fid = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, einsatz, fid, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    chat_nur_fuer_admins(&app, &admin, einsatz).await;

    let (s, up) = upload(&app, einsatz, &frieda, "a.pdf", "application/pdf", b"%PDF").await;
    assert_eq!(s, StatusCode::CREATED, "{up}");
    let aid = up[0]["id"].as_i64().unwrap();
    let (s, _, bytes) = download(&app, einsatz, aid, &frieda).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(bytes, b"%PDF");
    assert_eq!(
        delete_anhang(&app, einsatz, aid, &frieda).await,
        StatusCode::NO_CONTENT
    );
}

// ---------- Herkunftsprüfung der Original-Fassung (LLH-2190, ADR-0141) ----------

const ALS_BILD: [(&str, &str); 2] = [
    ("sec-fetch-site", "same-origin"),
    ("sec-fetch-dest", "image"),
];
const ALS_DOWNLOAD: [(&str, &str); 2] = [
    ("sec-fetch-site", "same-origin"),
    ("sec-fetch-dest", "document"),
];

async fn get_mit_koepfen(
    app: &axum::Router,
    cookie: &str,
    uri: &str,
    koepfe: &[(&str, &str)],
) -> StatusCode {
    let mut req = Request::builder().uri(uri).header(header::COOKIE, cookie);
    for (name, wert) in koepfe {
        req = req.header(*name, *wert);
    }
    app.clone()
        .oneshot(req.body(Body::empty()).unwrap())
        .await
        .unwrap()
        .status()
}

async fn etb_anzahl(pool: &sqlx::SqlitePool, einsatz: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
        .bind(einsatz)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Der Abruf des Originals schreibt einen ETB-Vermerk: eingebettet läuft er nicht. Die
/// bereinigte Fassung bewirkt nichts und bleibt als `<img>` ladbar.
#[tokio::test]
async fn anhang_original_als_bild_ergibt_403_bereinigt_als_bild_laeuft() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = hochgeladen(&app, einsatz, &admin, "lage.jpg").await;
    let basis = format!("/api/incidents/{einsatz}/attachments/{aid}");
    let etb_vorher = etb_anzahl(&pool, einsatz).await;

    let s = get_mit_koepfen(
        &app,
        &admin,
        &format!("{basis}?fassung=original"),
        &ALS_BILD,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    assert_eq!(etb_anzahl(&pool, einsatz).await, etb_vorher, "kein Vermerk");

    let s = get_mit_koepfen(
        &app,
        &admin,
        &format!("{basis}?fassung=bereinigt"),
        &ALS_BILD,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
}

#[tokio::test]
async fn anhang_original_per_download_laeuft() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let aid = hochgeladen(&app, einsatz, &admin, "lage.jpg").await;
    let etb_vorher = etb_anzahl(&pool, einsatz).await;

    let uri = format!("/api/incidents/{einsatz}/attachments/{aid}?fassung=original");
    assert_eq!(
        get_mit_koepfen(&app, &admin, &uri, &ALS_DOWNLOAD).await,
        StatusCode::OK
    );
    assert_eq!(etb_anzahl(&pool, einsatz).await, etb_vorher + 1, "Vermerk");
}

/// Dasselbe an den Ablagen der Erfassungen (Tier, UHS, Schaden): das Original eingebettet ist
/// 403 ohne Vermerk, per Download läuft es.
#[tokio::test]
async fn erfassungs_original_als_bild_ergibt_403_per_download_laeuft() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let mut pfade = Vec::new();
    for art in Erfassung::ALLE {
        let (_, besitzer, lid) =
            erfassungs_datei(&pool, einsatz, art, "dach.jpg", "image/jpeg", MINI_JPEG).await;
        pfade.push(format!(
            "/api/incidents/{einsatz}/{}/{besitzer}/attachments/{lid}/file",
            art.segment()
        ));
    }
    let aid = schaden_anhang(&pool, einsatz).await;
    let (lid, schaden): (i64, i64) =
        sqlx::query_as("SELECT id, schaden_id FROM einsatz_schaden_anhang WHERE anhang_id = ?")
            .bind(aid)
            .fetch_one(&pool)
            .await
            .unwrap();
    pfade.push(format!(
        "/api/incidents/{einsatz}/damages/{schaden}/attachments/{lid}/file"
    ));

    for pfad in pfade {
        let original = format!("{pfad}?fassung=original");
        let etb_vorher = etb_anzahl(&pool, einsatz).await;
        assert_eq!(
            get_mit_koepfen(&app, &admin, &original, &ALS_BILD).await,
            StatusCode::FORBIDDEN,
            "{pfad}"
        );
        assert_eq!(etb_anzahl(&pool, einsatz).await, etb_vorher, "{pfad}");
        assert_eq!(
            get_mit_koepfen(&app, &admin, &original, &ALS_DOWNLOAD).await,
            StatusCode::OK,
            "{pfad}"
        );
    }
}
