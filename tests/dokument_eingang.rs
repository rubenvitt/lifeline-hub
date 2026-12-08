//! Integrationstests des Dokumenten-Eingangs für Personen im Einsatz (LLH-2292, ADR-0170):
//! Ablegen, Liste, Übernehmen, Verwerfen und die QR-Anzeige. Der Zugang ohne Konto steht in
//! `tests/dokument_eingang_extern.rs` (eigenes Testprogramm, Fehlversuche je Quelle).

use axum::http::StatusCode;
use lifeline_hub::app::RouterOptionen;
use serde_json::{json, Value};

use crate::common;
use common::*;

const PDF: (&str, &[u8]) = ("lageplan.pdf", b"%PDF-1.4 inhalt");

fn pfad(einsatz: i64) -> String {
    format!("/api/incidents/{einsatz}/document-inbox")
}

async fn legen(
    app: &axum::Router,
    einsatz: i64,
    cookie: &str,
    felder: &[(&str, &str)],
) -> StatusCode {
    let (status, _, json) = multipart_senden(
        app,
        &pfad(einsatz),
        &[("cookie", cookie)],
        None,
        Some(PDF),
        felder,
    )
    .await;
    assert!(
        status == StatusCode::CREATED || status.is_client_error(),
        "{status}: {json:?}"
    );
    status
}

async fn liste(app: &axum::Router, einsatz: i64, cookie: &str) -> Value {
    let (status, json) = anfrage(app, "GET", &pfad(einsatz), cookie, None).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    json
}

async fn eintraege(app: &axum::Router, einsatz: i64, cookie: &str) -> Vec<Value> {
    liste(app, einsatz, cookie).await["items"]
        .as_array()
        .cloned()
        .unwrap()
}

async fn accept(
    app: &axum::Router,
    einsatz: i64,
    eid: i64,
    cookie: &str,
    body: Value,
) -> (StatusCode, Value) {
    anfrage_json(
        app,
        "POST",
        &format!("{}/{eid}/accept", pfad(einsatz)),
        cookie,
        Some(&body),
    )
    .await
}

fn foto() -> Value {
    json!({ "title": "Lageplan", "category": "foto" })
}

async fn start_mit(opt: RouterOptionen) -> (axum::Router, sqlx::SqlitePool, String, i64) {
    let (app, pool) = setup_mit_optionen(opt).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    (app, pool, admin, einsatz)
}

async fn start() -> (axum::Router, sqlx::SqlitePool, String, i64) {
    start_mit(RouterOptionen::default()).await
}

/// Mit dem Schalter `--dokument-eingang-allow-http`: `oneshot` hat keine TLS-Verbindung.
async fn start_mit_qr() -> (axum::Router, sqlx::SqlitePool, String, i64) {
    start_mit(RouterOptionen {
        dokument_eingang_allow_http: true,
        ..Default::default()
    })
    .await
}

/// Legt ein Konto an, nimmt es mit `rolle` in den Einsatz auf und liefert `(id, cookie)`.
async fn person(
    app: &axum::Router,
    admin: &str,
    einsatz: i64,
    name: &str,
    rolle: &str,
) -> (i64, String) {
    let id = benutzer_anlegen(app, admin, name, "keine").await;
    rolle_setzen(app, admin, einsatz, id, rolle).await;
    (id, login_cookie(app, name, &format!("{name}pw1")).await)
}

async fn zahl(pool: &sqlx::SqlitePool, sql: &str) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql.to_string()))
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn spiegel_machen(pool: &sqlx::SqlitePool, einsatz: i64) {
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("INSERT INTO spiegel_uebernahme (id) VALUES (1)")
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung) VALUES (?1, 'x/' || ?1)")
        .bind(einsatz)
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("DELETE FROM spiegel_uebernahme")
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
}

/// Laufende ETB-Nummer des jüngsten Eintrags mit genau diesem Inhalt.
async fn lfd_nr(pool: &sqlx::SqlitePool, einsatz: i64, inhalt: &str) -> i64 {
    sqlx::query_scalar(
        "SELECT lfd_nr FROM etb_eintrag WHERE einsatz_id = ? AND inhalt = ? ORDER BY id DESC",
    )
    .bind(einsatz)
    .bind(inhalt)
    .fetch_one(pool)
    .await
    .unwrap()
}

// ---------- Ablegen, Übernehmen, Verwerfen ----------

#[tokio::test]
async fn mitarbeit_legt_ab_und_das_etb_nennt_keinen_dateinamen() {
    let (app, pool, admin, einsatz) = start().await;
    let (mid, mitarbeit) = person(&app, &admin, einsatz, "mitarbeit1", "mitarbeit").await;
    let status = legen(
        &app,
        einsatz,
        &mitarbeit,
        &[("note", "Skizze vom Nordeingang")],
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let inhalte = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        inhalte
            .iter()
            .any(|i| i == "Dokument in den Eingang gelegt"),
        "{inhalte:?}"
    );
    assert!(
        inhalte.iter().all(|i| !i.contains("lageplan")),
        "{inhalte:?}"
    );
    assert!(inhalte.iter().all(|i| !i.contains("Skizze")), "{inhalte:?}");

    let (_, dokumente) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/documents"),
        &admin,
        None,
    )
    .await;
    assert_eq!(dokumente.as_array().unwrap().len(), 0, "{dokumente:?}");

    let items = eintraege(&app, einsatz, &admin).await;
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["origin"], "staff");
    assert_eq!(items[0]["status"], "open");
    assert_eq!(items[0]["filed_by_id"], mid);
    assert_eq!(items[0]["note"], "Skizze vom Nordeingang");
    assert_eq!(items[0]["file_name"], "lageplan.pdf");
    assert_eq!(items[0]["sender_name"], Value::Null);
    assert_eq!(
        zahl(&pool, "SELECT COUNT(*) FROM einsatz_dokument").await,
        0
    );
}

#[tokio::test]
async fn fuehrung_uebernimmt_und_der_anhang_zieht_um() {
    let (app, pool, admin, einsatz) = start().await;
    let (_, mitarbeit) = person(&app, &admin, einsatz, "mitarbeit1", "mitarbeit").await;
    legen(&app, einsatz, &mitarbeit, &[]).await;
    let eid = eintraege(&app, einsatz, &admin).await[0]["id"]
        .as_i64()
        .unwrap();
    let anhang: i64 = sqlx::query_scalar("SELECT anhang_id FROM dokument_eingang WHERE id = ?")
        .bind(eid)
        .fetch_one(&pool)
        .await
        .unwrap();
    let anhaenge = zahl(&pool, "SELECT COUNT(*) FROM anhang").await;
    let gelegt = lfd_nr(&pool, einsatz, "Dokument in den Eingang gelegt").await;

    let (status, dokument) = accept(&app, einsatz, eid, &admin, foto()).await;
    assert_eq!(status, StatusCode::CREATED, "{dokument:?}");
    assert_eq!(dokument["titel"], "Lageplan");
    assert_eq!(dokument["kategorie"], "foto");

    let (eingang_anhang, dok): (Option<i64>, i64) =
        sqlx::query_as("SELECT anhang_id, dokument_id FROM dokument_eingang WHERE id = ?")
            .bind(eid)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(eingang_anhang, None);
    assert_eq!(dok, dokument["id"].as_i64().unwrap());
    let dok_anhang: i64 = sqlx::query_scalar("SELECT anhang_id FROM einsatz_dokument WHERE id = ?")
        .bind(dok)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(dok_anhang, anhang);
    assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM anhang").await, anhaenge);

    let inhalte = system_etb_inhalte(&app, &admin, einsatz).await;
    let erwartet = format!("Dokument abgelegt (Foto) aus dem Eingang (ETB {gelegt})");
    assert!(inhalte.contains(&erwartet), "{inhalte:?}");

    let (_, dokumente) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/documents"),
        &admin,
        None,
    )
    .await;
    assert_eq!(dokumente.as_array().unwrap().len(), 1);

    let items = eintraege(&app, einsatz, &admin).await;
    assert_eq!(items[0]["status"], "accepted");
    assert_eq!(items[0]["document_id"], dok);
    assert_eq!(items[0]["file_name"], "lageplan.pdf");
    assert!(items[0]["resolved_by_name"].is_string(), "{items:?}");
}

#[tokio::test]
async fn zweite_uebernahme_ist_409_und_legt_kein_zweites_dokument_an() {
    let (app, pool, admin, einsatz) = start().await;
    legen(&app, einsatz, &admin, &[]).await;
    let eid = eintraege(&app, einsatz, &admin).await[0]["id"]
        .as_i64()
        .unwrap();
    let ((a, _), (b, _)) = tokio::join!(
        accept(&app, einsatz, eid, &admin, foto()),
        accept(&app, einsatz, eid, &admin, foto()),
    );
    let mut stati = [a, b];
    stati.sort();
    assert_eq!(stati, [StatusCode::CREATED, StatusCode::CONFLICT]);
    assert_eq!(
        zahl(&pool, "SELECT COUNT(*) FROM einsatz_dokument").await,
        1
    );

    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("{}/{eid}/discard", pfad(einsatz)),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn verwerfen_behaelt_die_datei() {
    let (app, pool, admin, einsatz) = start().await;
    legen(&app, einsatz, &admin, &[]).await;
    let eid = eintraege(&app, einsatz, &admin).await[0]["id"]
        .as_i64()
        .unwrap();
    let gelegt = lfd_nr(&pool, einsatz, "Dokument in den Eingang gelegt").await;
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("{}/{eid}/discard", pfad(einsatz)),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (stand, anhang): (String, Option<i64>) =
        sqlx::query_as("SELECT status, anhang_id FROM dokument_eingang WHERE id = ?")
            .bind(eid)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(stand, "verworfen");
    assert!(anhang.is_some());
    assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM anhang").await, 1);
    let inhalte = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        inhalte.contains(&format!("Eingang verworfen (ETB {gelegt})")),
        "{inhalte:?}"
    );
    assert_eq!(
        eintraege(&app, einsatz, &admin).await[0]["status"],
        "discarded"
    );
    // Die verworfene Datei lässt sich nicht übernehmen.
    let (status, _) = accept(&app, einsatz, eid, &admin, foto()).await;
    assert_eq!(status, StatusCode::CONFLICT);
}

// ---------- Rechte ----------

#[tokio::test]
async fn beobachter_bekommt_403() {
    let (app, _pool, admin, einsatz) = start().await;
    let (_, beob) = person(&app, &admin, einsatz, "beobachter", "beobachter").await;
    let (status, _) = anfrage(&app, "GET", &pfad(einsatz), &beob, None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(
        legen(&app, einsatz, &beob, &[]).await,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn mitarbeit_sieht_nur_eigene_eingaenge_und_dateien() {
    let (app, _pool, admin, einsatz) = start().await;
    let (_, erste) = person(&app, &admin, einsatz, "mitarbeit1", "mitarbeit").await;
    let (_, zweite) = person(&app, &admin, einsatz, "mitarbeit2", "mitarbeit").await;
    legen(&app, einsatz, &erste, &[]).await;
    let fremd = eintraege(&app, einsatz, &admin).await[0]["id"]
        .as_i64()
        .unwrap();
    legen(&app, einsatz, &zweite, &[]).await;

    let eigene = eintraege(&app, einsatz, &zweite).await;
    assert_eq!(eigene.len(), 1, "{eigene:?}");
    assert_ne!(eigene[0]["id"], fremd);
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("{}/{fremd}/file", pfad(einsatz)),
        &zweite,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("{}/{fremd}/file", pfad(einsatz)),
        &erste,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // Die Führung sieht beide.
    assert_eq!(eintraege(&app, einsatz, &admin).await.len(), 2);
}

#[tokio::test]
async fn mitarbeit_darf_nicht_uebernehmen_und_nicht_direkt_ablegen() {
    let (app, _pool, admin, einsatz) = start().await;
    let (_, mitarbeit) = person(&app, &admin, einsatz, "mitarbeit1", "mitarbeit").await;
    legen(&app, einsatz, &mitarbeit, &[]).await;
    let eid = eintraege(&app, einsatz, &admin).await[0]["id"]
        .as_i64()
        .unwrap();
    let (status, _) = accept(&app, einsatz, eid, &mitarbeit, foto()).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("{}/{eid}/discard", pfad(einsatz)),
        &mitarbeit,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = multipart_post(
        &app,
        &format!("/api/incidents/{einsatz}/documents"),
        &mitarbeit,
        Some(PDF),
        &[("titel", "Plan"), ("kategorie", "foto")],
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn accept_validiert_wie_ablegen() {
    let (app, _pool, admin, einsatz) = start().await;
    legen(&app, einsatz, &admin, &[]).await;
    let eid = eintraege(&app, einsatz, &admin).await[0]["id"]
        .as_i64()
        .unwrap();
    for (body, erwartet) in [
        (
            json!({ "title": " ", "category": "foto" }),
            StatusCode::BAD_REQUEST,
        ),
        (
            json!({ "title": "Plan", "category": "gibtsnicht" }),
            StatusCode::BAD_REQUEST,
        ),
        (
            json!({ "title": "Plan", "category": "foto", "reference_type": "abschnitt" }),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
    ] {
        let (status, json) = accept(&app, einsatz, eid, &admin, body.clone()).await;
        assert_eq!(status, erwartet, "{body}: {json:?}");
    }
    assert_eq!(eintraege(&app, einsatz, &admin).await[0]["status"], "open");
}

#[tokio::test]
async fn am_spiegel_nimmt_der_eingang_nichts_an() {
    let (app, pool, admin, einsatz) = start().await;
    spiegel_machen(&pool, einsatz).await;
    let status = legen(&app, einsatz, &admin, &[]).await;
    assert!(status.is_client_error(), "{status}");
    assert_eq!(
        zahl(&pool, "SELECT COUNT(*) FROM dokument_eingang").await,
        0
    );
}

#[tokio::test]
async fn liste_meldet_qr_ready_nur_mit_https_oder_schalter() {
    let (app, _pool, admin, einsatz) = start().await;
    assert_eq!(liste(&app, einsatz, &admin).await["qr_ready"], false);
    let (app, _pool, admin, einsatz) = start_mit_qr().await;
    assert_eq!(liste(&app, einsatz, &admin).await["qr_ready"], true);
    let (app, _pool, admin, einsatz) = start_mit(RouterOptionen {
        tls: true,
        ..Default::default()
    })
    .await;
    assert_eq!(liste(&app, einsatz, &admin).await["qr_ready"], true);
}

// ---------- QR-Anzeige ----------

async fn oeffnen(app: &axum::Router, einsatz: i64, cookie: &str) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("{}/displays", pfad(einsatz)),
        cookie,
        None,
    )
    .await
}

async fn anzeige_post(
    app: &axum::Router,
    einsatz: i64,
    aid: i64,
    was: &str,
    cookie: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("{}/displays/{aid}/{was}", pfad(einsatz)),
        cookie,
        None,
    )
    .await
}

/// Ob der Code gerade annimmt, gelesen über die Bedingung der externen Route.
async fn code_gilt(pool: &sqlx::SqlitePool, code: &str) -> bool {
    let hash = lifeline_hub::dokument::eingang::hash(code);
    sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM dokument_eingang_code c \
         JOIN dokument_eingang_anzeige a ON a.id = c.anzeige_id \
         JOIN einsatz e ON e.id = a.einsatz_id \
         WHERE c.hash = ? AND c.gueltig_bis > datetime('now') AND c.uploads < 20 \
           AND a.gesperrt = 0 AND e.status = 'aktiv' \
           AND NOT EXISTS (SELECT 1 FROM einsatz_spiegel s WHERE s.einsatz_id = e.id)",
    )
    .bind(hash)
    .fetch_one(pool)
    .await
    .unwrap()
        == 1
}

#[tokio::test]
async fn anzeige_oeffnen_braucht_https_oder_schalter() {
    let (app, _pool, admin, einsatz) = start().await;
    let (status, json) = oeffnen(&app, einsatz, &admin).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(
        json.to_string()
            .contains("Dieser Server ist nicht über HTTPS erreichbar"),
        "{json}"
    );

    let (app, pool, admin, einsatz) = start_mit_qr().await;
    let (status, code) = oeffnen(&app, einsatz, &admin).await;
    assert_eq!(status, StatusCode::CREATED, "{code:?}");
    let wert = code["code"].as_str().unwrap();
    assert!(wert.starts_with("llh_de_"), "{code:?}");
    assert_eq!(code["renew_in_seconds"], 600);
    assert!(code_gilt(&pool, wert).await);
    // Nur der Hash steht in der DB.
    assert_eq!(
        zahl(
            &pool,
            &format!("SELECT COUNT(*) FROM dokument_eingang_code WHERE hash = '{wert}'")
        )
        .await,
        0
    );
    let inhalte = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        inhalte
            .iter()
            .any(|i| i == "QR-Eingang für Externe geöffnet"),
        "{inhalte:?}"
    );
}

#[tokio::test]
async fn nur_die_oeffnende_person_erneuert() {
    let (app, pool, admin, einsatz) = start_mit_qr().await;
    let (_, fuehrung) = person(&app, &admin, einsatz, "fuehrung2", "fuehrungspersonal").await;
    let (_, code) = oeffnen(&app, einsatz, &admin).await;
    let aid = code["display_id"].as_i64().unwrap();
    let (status, _) = anzeige_post(&app, einsatz, aid, "codes", &fuehrung).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, neu) = anzeige_post(&app, einsatz, aid, "codes", &admin).await;
    assert_eq!(status, StatusCode::CREATED, "{neu:?}");
    assert_ne!(neu["code"], code["code"]);
    // Der alte gilt weiter bis zu seinem Ablauf.
    assert!(code_gilt(&pool, code["code"].as_str().unwrap()).await);
    assert!(code_gilt(&pool, neu["code"].as_str().unwrap()).await);
    // Eine fremde Anzeige ist 404.
    let (status, _) = anzeige_post(&app, einsatz, aid + 100, "codes", &admin).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn mitarbeit_oeffnet_keine_anzeige() {
    let (app, _pool, admin, einsatz) = start_mit_qr().await;
    let (_, mitarbeit) = person(&app, &admin, einsatz, "mitarbeit1", "mitarbeit").await;
    let (status, _) = oeffnen(&app, einsatz, &mitarbeit).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn schliessen_laesst_den_code_auslaufen_sperren_nicht() {
    let (app, pool, admin, einsatz) = start_mit_qr().await;
    let (_, code) = oeffnen(&app, einsatz, &admin).await;
    let aid = code["display_id"].as_i64().unwrap();
    let wert = code["code"].as_str().unwrap().to_string();

    let (status, _) = anzeige_post(&app, einsatz, aid, "close", &admin).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(code_gilt(&pool, &wert).await);
    let (status, _) = anzeige_post(&app, einsatz, aid, "codes", &admin).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let inhalte = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        inhalte
            .iter()
            .any(|i| i.starts_with("QR-Eingang für Externe geschlossen, letzter Code gilt bis ")),
        "{inhalte:?}"
    );
    // Ein zweites Schließen schreibt nichts.
    let vorher = system_etb_anzahl(&app, &admin, einsatz).await;
    let (status, _) = anzeige_post(&app, einsatz, aid, "close", &admin).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(system_etb_anzahl(&app, &admin, einsatz).await, vorher);

    let (status, _) = anzeige_post(&app, einsatz, aid, "lock", &admin).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(!code_gilt(&pool, &wert).await);
    let inhalte = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        inhalte
            .iter()
            .any(|i| i == "QR-Eingang für Externe gesperrt"),
        "{inhalte:?}"
    );
}

#[tokio::test]
async fn abschluss_sperrt_offene_anzeigen() {
    let (app, pool, admin, einsatz) = start_mit_qr().await;
    let (_, code) = oeffnen(&app, einsatz, &admin).await;
    let wert = code["code"].as_str().unwrap().to_string();
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/close"),
        &admin,
        None,
    )
    .await;
    assert!(status.is_success(), "abschliessen: {status}");
    assert_eq!(
        zahl(
            &pool,
            "SELECT COUNT(*) FROM dokument_eingang_anzeige WHERE gesperrt = 1 AND beendet_at IS NOT NULL"
        )
        .await,
        1
    );
    // Auch nach dem Wiederöffnen nimmt der Code nichts an.
    let (status, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/reopen"),
        &admin,
        Some(r#"{"grund":"Falscher Einsatz abgeschlossen"}"#),
    )
    .await;
    assert!(status.is_success(), "wiederöffnen: {status} {json:?}");
    assert!(!code_gilt(&pool, &wert).await);
}

#[tokio::test]
async fn am_spiegel_keine_anzeige() {
    let (app, pool, admin, einsatz) = start_mit_qr().await;
    spiegel_machen(&pool, einsatz).await;
    let (status, _) = oeffnen(&app, einsatz, &admin).await;
    assert!(status.is_client_error(), "{status}");
    assert_eq!(
        zahl(&pool, "SELECT COUNT(*) FROM dokument_eingang_anzeige").await,
        0
    );
}
