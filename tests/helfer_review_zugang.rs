//! Review-Zugang der Helfer-App (LLH-2405, ADR-0158, Spec
//! `docs/superpowers/specs/2026-12-04-wfgllaqq-review-zugang-helfer-app-design.md`): der
//! Startschalter hält einen Einsatz mit einer Einladung ohne Ablauf und bestätigt Anmeldungen
//! darüber ohne Einsatzleitung. Die Gegenproben belegen, dass weder der Schalter allein noch die
//! Marke allein eine gewöhnliche Anmeldung bestätigt.

use axum::http::StatusCode;
use lifeline_hub::app::AppState;
use lifeline_hub::geraet::code;
use lifeline_hub::helfer::einladung;
use lifeline_hub::helfer::review_zugang::{self, Gesichert, Schalter};
use lifeline_hub::live::LiveHub;
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::time::Duration;

use crate::common;
use common::{anfrage_json, einsatz_anlegen, login_cookie, setup_mit_pool};

const CODE: &str = "REV1EW23";

fn an() -> Schalter {
    Schalter::aus_code(Some(CODE)).unwrap()
}

fn aus() -> Schalter {
    Schalter::default()
}

/// Richtet ein und liefert `(einsatz_id, einladung_id)`.
async fn eingerichtet(pool: &SqlitePool, schalter: &Schalter) -> (i64, i64) {
    match review_zugang::sichern(pool, schalter).await.unwrap() {
        Gesichert::Eingerichtet {
            einsatz_id,
            einladung_id,
        } => (einsatz_id, einladung_id),
        anders => panic!("nicht eingerichtet: {anders:?}"),
    }
}

async fn zahl(pool: &SqlitePool, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
}

/// `(code_hash, widerrufen, review_zugang, laeuft_ab_at, einsatz_id)` einer Einladung.
async fn einladung_zeile(pool: &SqlitePool, id: i64) -> (String, bool, i64, String, i64) {
    sqlx::query_as(
        "SELECT code_hash, widerrufen_at IS NOT NULL, review_zugang, laeuft_ab_at, einsatz_id \
         FROM helfer_einladung WHERE id = ?",
    )
    .bind(id)
    .fetch_one(pool)
    .await
    .unwrap()
}

// ---------- Einrichten und Halten ----------

#[tokio::test]
async fn sichern_legt_einsatz_einheit_und_einladung_an() {
    let (app, pool) = setup_mit_pool().await;
    let (einsatz, einladung_id) = eingerichtet(&pool, &an()).await;

    let (bezeichnung, status, selbstanmeldung): (String, String, i64) = sqlx::query_as(
        "SELECT bezeichnung, status, helfer_selbstanmeldung FROM einsatz WHERE id = ?",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(bezeichnung, review_zugang::EINSATZ_BEZEICHNUNG);
    assert_eq!(bezeichnung, "App-Review (Testzugang)");
    assert_eq!(status, "aktiv");
    assert_eq!(
        selbstanmeldung, 0,
        "erscheint nicht in der Liste der Helfergeräte"
    );
    let einheiten: Vec<String> =
        sqlx::query_scalar("SELECT name FROM einsatz_einheit WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(einheiten, vec!["Review-Team".to_string()]);

    let (hash, widerrufen, marke, ab, e) = einladung_zeile(&pool, einladung_id).await;
    assert_eq!(hash, code::hash(CODE));
    assert!(!widerrufen);
    assert_eq!(marke, 1);
    assert_eq!(ab, "9999-12-31 23:59:59");
    assert_eq!(e, einsatz);

    // Der Code gilt, in der Schreibweise der App.
    let (eid, e_einsatz, _org) = einladung::einladung_pruefen(&pool, "rev1-ew23")
        .await
        .expect("Review-Einladung gültig");
    assert_eq!((eid, e_einsatz), (einladung_id, einsatz));

    // Das ETB sagt, was der Einsatz ist.
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let etb = common::system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter().any(|t| t.contains("Review-Zugang")),
        "ETB nennt den Review-Zugang: {etb:?}"
    );
}

#[tokio::test]
async fn sichern_ist_idempotent() {
    let (_app, pool) = setup_mit_pool().await;
    let erste = eingerichtet(&pool, &an()).await;
    let zweite = eingerichtet(&pool, &an()).await;
    assert_eq!(erste, zweite);
    assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM einsatz").await, 1);
    assert_eq!(
        zahl(&pool, "SELECT COUNT(*) FROM helfer_einladung").await,
        1
    );
    assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM einsatz_einheit").await, 1);
}

#[tokio::test]
async fn codewechsel_widerruft_die_alte_und_gibt_ihren_code_frei() {
    let (_app, pool) = setup_mit_pool().await;
    let (einsatz, alt) = eingerichtet(&pool, &an()).await;
    let anderer = Schalter::aus_code(Some("ANDERER1")).unwrap();
    let (einsatz_b, neu) = eingerichtet(&pool, &anderer).await;
    assert_eq!(einsatz_b, einsatz, "derselbe Review-Einsatz");
    assert_ne!(neu, alt);
    let (hash, widerrufen, marke, _, _) = einladung_zeile(&pool, alt).await;
    assert!(widerrufen);
    assert_eq!(marke, 1, "die alte Zeile behält die Marke an ihrem Einsatz");
    assert_eq!(hash, format!("review-widerrufen-{alt}"));
    assert!(einladung::einladung_pruefen(&pool, CODE).await.is_err());

    // Zurück zum ersten Code: kein Zusammenstoß am eindeutigen `code_hash`.
    let (einsatz_c, dritte) = eingerichtet(&pool, &an()).await;
    assert_eq!(einsatz_c, einsatz);
    assert!(einladung::einladung_pruefen(&pool, CODE).await.is_ok());
    assert_eq!(
        einladung_zeile(&pool, neu).await.0,
        format!("review-widerrufen-{neu}")
    );
    assert_eq!(einladung_zeile(&pool, dritte).await.0, code::hash(CODE));
}

#[tokio::test]
async fn ohne_schalter_widerruft_der_lauf_und_spaeter_derselbe_code_am_selben_einsatz() {
    let (_app, pool) = setup_mit_pool().await;
    let (einsatz, alt) = eingerichtet(&pool, &an()).await;
    assert_eq!(
        review_zugang::sichern(&pool, &aus()).await.unwrap(),
        Gesichert::Aus { widerrufen: 1 }
    );
    assert!(einladung_zeile(&pool, alt).await.1);
    assert!(einladung::einladung_pruefen(&pool, CODE).await.is_err());
    // Ein zweiter Lauf ohne Schalter findet nichts mehr.
    assert_eq!(
        review_zugang::sichern(&pool, &aus()).await.unwrap(),
        Gesichert::Aus { widerrufen: 0 }
    );
    // Schalter wieder an: kein zweiter Einsatz.
    let (wieder, _) = eingerichtet(&pool, &an()).await;
    assert_eq!(wieder, einsatz);
    assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM einsatz").await, 1);
}

#[tokio::test]
async fn abgeschlossener_review_einsatz_bekommt_einen_nachfolger() {
    let (_app, pool) = setup_mit_pool().await;
    let (einsatz, alt) = eingerichtet(&pool, &an()).await;
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let (nachfolger, neu) = eingerichtet(&pool, &an()).await;
    assert_ne!(nachfolger, einsatz);
    assert_eq!(
        einladung_zeile(&pool, alt).await.0,
        format!("review-widerrufen-{alt}")
    );
    assert_eq!(einladung_zeile(&pool, neu).await.4, nachfolger);
    assert!(einladung::einladung_pruefen(&pool, CODE).await.is_ok());
}

/// Review Focus 1: das Wiederöffnen widerruft über `widerrufe_offene`, ohne den Code freizugeben.
#[tokio::test]
async fn wiedergeoeffneter_review_einsatz_scheitert_nicht_am_code() {
    let (_app, pool) = setup_mit_pool().await;
    let (einsatz, alt) = eingerichtet(&pool, &an()).await;
    {
        let mut conn = pool.acquire().await.unwrap();
        einladung::widerrufe_offene(&mut conn, einsatz)
            .await
            .unwrap();
    }
    assert_eq!(einladung_zeile(&pool, alt).await.0, code::hash(CODE));
    let (wieder, neu) = eingerichtet(&pool, &an()).await;
    assert_eq!(wieder, einsatz);
    assert_ne!(neu, alt);
    assert!(einladung::einladung_pruefen(&pool, CODE).await.is_ok());
}

#[tokio::test]
async fn code_einer_gewoehnlichen_einladung_wird_abgelehnt() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helpers/invitations"),
        &admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    sqlx::query("UPDATE helfer_einladung SET code_hash = ? WHERE id = ?")
        .bind(code::hash(CODE))
        .bind(v["id"].as_i64().unwrap())
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        review_zugang::sichern(&pool, &an()).await.unwrap(),
        Gesichert::CodeVergeben
    );
    assert_eq!(
        zahl(
            &pool,
            "SELECT COUNT(*) FROM helfer_einladung WHERE review_zugang <> 0"
        )
        .await,
        0
    );
    assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM einsatz").await, 1);
}

/// Wer den Code wechselt (etwa nach einem Leck), zieht den alten ein, auch wenn sich der neue
/// nicht einrichten lässt.
#[tokio::test]
async fn codewechsel_zieht_den_alten_code_ein_auch_wenn_der_neue_nicht_eingerichtet_wird() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, alt) = eingerichtet(&pool, &an()).await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helpers/invitations"),
        &admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    sqlx::query("UPDATE helfer_einladung SET code_hash = ? WHERE id = ?")
        .bind(code::hash("ANDERER1"))
        .bind(v["id"].as_i64().unwrap())
        .execute(&pool)
        .await
        .unwrap();
    let anderer = Schalter::aus_code(Some("ANDERER1")).unwrap();
    assert_eq!(
        review_zugang::sichern(&pool, &anderer).await.unwrap(),
        Gesichert::CodeVergeben
    );
    assert!(
        einladung_zeile(&pool, alt).await.1,
        "alte Einladung widerrufen"
    );
    assert!(einladung::einladung_pruefen(&pool, CODE).await.is_err());

    // Dasselbe ohne System-Admin.
    let (_, wieder) = eingerichtet(&pool, &an()).await;
    sqlx::query("UPDATE benutzer SET aktiv = 0")
        .execute(&pool)
        .await
        .unwrap();
    let dritter = Schalter::aus_code(Some("DR1TTER3")).unwrap();
    assert_eq!(
        review_zugang::sichern(&pool, &dritter).await.unwrap(),
        Gesichert::KeinAdmin
    );
    assert!(einladung_zeile(&pool, wieder).await.1);
    assert!(einladung::einladung_pruefen(&pool, CODE).await.is_err());
}

/// Review Focus 5: eine frische Instanz ohne System-Admin.
#[tokio::test]
async fn ohne_system_admin_richtet_der_lauf_nichts_ein() {
    let (_app, pool) = setup_mit_pool().await;
    sqlx::query("UPDATE benutzer SET aktiv = 0")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        review_zugang::sichern(&pool, &an()).await.unwrap(),
        Gesichert::KeinAdmin
    );
    assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM einsatz").await, 0);
    sqlx::query("UPDATE benutzer SET aktiv = 1")
        .execute(&pool)
        .await
        .unwrap();
    eingerichtet(&pool, &an()).await;
}

#[tokio::test]
async fn zaehler_folgt_den_offenen_kopplungen() {
    let (_app, pool) = setup_mit_pool().await;
    let (_einsatz, einladung_id) = eingerichtet(&pool, &an()).await;
    sqlx::query("UPDATE helfer_einladung SET einloesungen = 200 WHERE id = ?")
        .bind(einladung_id)
        .execute(&pool)
        .await
        .unwrap();
    assert!(
        einladung::einladung_pruefen(&pool, CODE).await.is_err(),
        "ausgeschöpft"
    );
    eingerichtet(&pool, &an()).await;
    assert_eq!(
        zahl(&pool, "SELECT einloesungen FROM helfer_einladung WHERE review_zugang <> 0 AND widerrufen_at IS NULL").await,
        0
    );
    assert!(einladung::einladung_pruefen(&pool, CODE).await.is_ok());
}

// ---------- Vorbestätigung und Beispielauftrag ----------

struct Antwort {
    status: StatusCode,
    cookie: Option<String>,
    body: Value,
}

/// Anfrage ohne Personensitzung, optional mit dem Cookie einer Helfer-Kopplung.
async fn oeffentlich(
    app: &axum::Router,
    methode: &str,
    uri: &str,
    cookie: Option<&str>,
    body: Option<Value>,
) -> Antwort {
    use axum::body::{to_bytes, Body};
    use axum::http::{header, Request};
    use tower::ServiceExt;
    let mut req = Request::builder().method(methode).uri(uri);
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    let body = match body {
        Some(b) => {
            req = req.header(header::CONTENT_TYPE, "application/json");
            Body::from(b.to_string())
        }
        None => Body::empty(),
    };
    let resp = app.clone().oneshot(req.body(body).unwrap()).await.unwrap();
    let status = resp.status();
    let cookie = resp
        .headers()
        .get(header::SET_COOKIE)
        .map(|v| v.to_str().unwrap().split(';').next().unwrap().to_string());
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    Antwort {
        status,
        cookie,
        body: serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    }
}

/// Ein Server mit Review-Zugang: App, Pool, der `AppState` der App und der eingerichtete Einsatz
/// mit seiner Einheit „Review-Team“.
struct Review {
    app: axum::Router,
    pool: SqlitePool,
    state: AppState,
    admin: String,
    einsatz: i64,
    einheit: i64,
}

/// Baut den Server mit dem Schalter `schalter` (Fristen wie übergeben) und richtet ein, wenn er
/// an ist.
async fn review_mit(schalter: Schalter) -> Review {
    let pool = lifeline_hub::db::test_pool().await;
    common::start_admin(&pool).await;
    common::pool_merken(&pool);
    let mut state = common::test_state(&pool, &LiveHub::new());
    state.review_zugang = schalter;
    let app = lifeline_hub::app::build_router(state.clone());
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, einheit) = if state.review_zugang.is_an() {
        let (einsatz, _) = eingerichtet(&pool, &state.review_zugang).await;
        let einheit: i64 =
            sqlx::query_scalar("SELECT id FROM einsatz_einheit WHERE einsatz_id = ?")
                .bind(einsatz)
                .fetch_one(&pool)
                .await
                .unwrap();
        (einsatz, einheit)
    } else {
        (0, 0)
    };
    Review {
        app,
        pool,
        state,
        admin,
        einsatz,
        einheit,
    }
}

/// Review-Zugang ohne Wartezeiten: Bestätigung und Auftrag kommen sofort nach dem Einlösen.
async fn review() -> Review {
    review_mit(an().mit_fristen(Duration::ZERO, Duration::ZERO)).await
}

/// Review-Zugang, dessen Hintergrundaufgabe im Test nie fällig wird: der Test ruft die Schritte
/// selbst.
async fn review_von_hand() -> Review {
    review_mit(an().mit_fristen(Duration::from_secs(3600), Duration::ZERO)).await
}

/// Löst `code` mit dem Ziel `einheit` ein. Liefert `(kopplung_id, cookie, antwort)`.
async fn einloesen(
    r: &Review,
    code: &str,
    einheit: i64,
    name: &str,
    track: bool,
) -> (i64, String, Value) {
    let a = oeffentlich(
        &r.app,
        "POST",
        "/api/devices/helpers/redeem",
        None,
        Some(json!({
            "code": code,
            "display_name": name,
            "target": {"kind": "unit", "id": einheit},
            "track": track,
            "track_person": false,
        })),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let gid: i64 = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE ansicht = 'helfer' ORDER BY id DESC LIMIT 1",
    )
    .fetch_one(&r.pool)
    .await
    .unwrap();
    (gid, a.cookie.unwrap(), a.body)
}

async fn zustand(pool: &SqlitePool, gid: i64) -> String {
    sqlx::query_scalar("SELECT helfer_zustand FROM geraet_kopplung WHERE id = ?")
        .bind(gid)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Wartet bis zu 5 Sekunden, bis die Kopplung `aktiv` ist.
async fn bis_aktiv(pool: &SqlitePool, gid: i64) {
    for _ in 0..250 {
        if zustand(pool, gid).await == "aktiv" {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("Kopplung {gid} wurde nicht bestätigt");
}

/// Die Texte der Beispielaufträge an die Person der Kopplung.
async fn auftraege_an(pool: &SqlitePool, gid: i64) -> i64 {
    sqlx::query_scalar(
        "SELECT COUNT(*) FROM auftrag a JOIN auftrag_empfaenger ae ON ae.auftrag_id = a.id \
         JOIN geraet_kopplung gk ON gk.id = ? \
         WHERE a.einsatz_id = gk.einsatz_id AND ae.empfaenger_typ = 'person' \
           AND ae.person_id = gk.person_id AND a.auftrag_text = ?",
    )
    .bind(gid)
    .bind(review_zugang::AUFTRAG_TEXT)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Wartet bis zu 5 Sekunden auf den Beispielauftrag der Kopplung.
async fn bis_auftrag(pool: &SqlitePool, gid: i64) {
    for _ in 0..250 {
        if auftraege_an(pool, gid).await == 1 {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("Kopplung {gid} bekam keinen Beispielauftrag");
}

async fn meine_auftraege(r: &Review, cookie: &str) -> Vec<String> {
    let a = oeffentlich(&r.app, "GET", "/api/devices/me/tasks", Some(cookie), None).await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    a.body["tasks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["text"].as_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn einloesen_antwortet_unbestaetigt_und_wird_dann_aktiv_mit_kraft_etb_und_auftrag() {
    let r = review().await;
    let (gid, cookie, antwort) = einloesen(&r, "rev1-ew23", r.einheit, "Prüfer A", false).await;
    assert_eq!(antwort["state"], "unbestaetigt", "{antwort}");

    bis_aktiv(&r.pool, gid).await;
    let (person, bestaetigt_von, ortungsgeraet): (Option<i64>, Option<i64>, bool) = sqlx::query_as(
        "SELECT person_id, bestaetigt_von, ortungsgeraet <> 0 FROM geraet_kopplung WHERE id = ?",
    )
    .bind(gid)
    .fetch_one(&r.pool)
    .await
    .unwrap();
    let person = person.expect("als Kraft aufgenommen");
    assert!(bestaetigt_von.is_some());
    assert!(!ortungsgeraet, "ohne „Mich orten lassen“ kein Ortungsgerät");
    let in_einheit: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_personal WHERE id = ? AND einsatz_id = ? AND einheit_id = ?",
    )
    .bind(person)
    .bind(r.einsatz)
    .bind(r.einheit)
    .fetch_one(&r.pool)
    .await
    .unwrap();
    assert_eq!(in_einheit, 1, "die Kraft steht an der Einheit Review-Team");

    let etb = common::system_etb_inhalte(&r.app, &r.admin, r.einsatz).await;
    assert!(
        etb.iter().any(
            |t| t == "Helfer „Prüfer A“ automatisch bestätigt und aufgenommen (Review-Zugang)."
        ),
        "{etb:?}"
    );

    bis_auftrag(&r.pool, gid).await;
    assert_eq!(
        meine_auftraege(&r, &cookie).await,
        vec![review_zugang::AUFTRAG_TEXT.to_string()]
    );
    assert_eq!(
        review_zugang::AUFTRAG_TEXT,
        "Beispielauftrag für die App-Prüfung: Bitte am Sammelpunkt melden. (Sample task for app \
         review: please report to the assembly point.)"
    );
}

#[tokio::test]
async fn zweiter_helfer_sieht_den_auftrag_des_ersten_nicht() {
    let r = review().await;
    let (a, cookie_a, _) = einloesen(&r, CODE, r.einheit, "Prüfer A", false).await;
    bis_auftrag(&r.pool, a).await;
    let (b, cookie_b, _) = einloesen(&r, CODE, r.einheit, "Prüfer B", false).await;
    bis_auftrag(&r.pool, b).await;
    assert_eq!(meine_auftraege(&r, &cookie_a).await.len(), 1);
    assert_eq!(meine_auftraege(&r, &cookie_b).await.len(), 1);
    assert_eq!(zahl(&r.pool, "SELECT COUNT(*) FROM auftrag").await, 2);
}

#[tokio::test]
async fn mit_ortungswunsch_wird_der_helfer_ortungsgeraet_und_ersetzt_den_vorigen() {
    let r = review().await;
    let (s, v) = anfrage_json(
        &r.app,
        "PUT",
        "/api/org-settings",
        &r.admin,
        Some(&json!({"ortung_im_einsatz": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (a, _, _) = einloesen(&r, CODE, r.einheit, "Prüfer A", true).await;
    bis_aktiv(&r.pool, a).await;
    let ortet = |gid: i64| {
        let pool = r.pool.clone();
        async move {
            sqlx::query_scalar::<_, bool>(
                "SELECT ortungsgeraet <> 0 FROM geraet_kopplung WHERE id = ?",
            )
            .bind(gid)
            .fetch_one(&pool)
            .await
            .unwrap()
        }
    };
    assert!(ortet(a).await);
    let (b, _, _) = einloesen(&r, CODE, r.einheit, "Prüfer B", true).await;
    bis_aktiv(&r.pool, b).await;
    assert!(
        ortet(b).await,
        "der jüngste Prüfer übernimmt die Ortungsrolle"
    );
    assert!(!ortet(a).await);
}

/// Legt an einem gewöhnlichen Einsatz mit Einheit eine gewöhnliche Einladung an. Liefert
/// `(einsatz, einheit, code, einladung_id)`.
async fn gewoehnliche_einladung(r: &Review) -> (i64, i64, String, i64) {
    let einsatz = einsatz_anlegen(&r.app, &r.admin).await;
    let einheit = common::einheit_bilden(&r.app, &r.admin, einsatz, "San-Trupp 2").await;
    let (s, v) = anfrage_json(
        &r.app,
        "POST",
        &format!("/api/incidents/{einsatz}/helpers/invitations"),
        &r.admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    (
        einsatz,
        einheit,
        v["code"].as_str().unwrap().to_string(),
        v["id"].as_i64().unwrap(),
    )
}

/// Gegenprobe 1: der Schalter bestätigt nur die Review-Einladung.
#[tokio::test]
async fn gewoehnliche_einladung_bleibt_unbestaetigt_trotz_schalter() {
    let r = review().await;
    let (_einsatz, einheit, code, _) = gewoehnliche_einladung(&r).await;
    let (gid, _, antwort) = einloesen(&r, &code, einheit, "Max M.", false).await;
    assert_eq!(antwort["state"], "unbestaetigt");
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(zustand(&r.pool, gid).await, "unbestaetigt");
    assert!(!review_zugang::bestaetige(&r.state, gid).await.unwrap());
    assert_eq!(review_zugang::nachzuegler(&r.state).await.unwrap(), 0);
    assert_eq!(zustand(&r.pool, gid).await, "unbestaetigt");
}

/// Gegenprobe 2: die Marke allein reicht nie, weder ohne Schalter noch mit einem anderen Code.
#[tokio::test]
async fn marke_allein_bestaetigt_nicht() {
    for schalter in [
        aus(),
        Schalter::aus_code(Some("ANDERER1"))
            .unwrap()
            .mit_fristen(Duration::ZERO, Duration::ZERO),
    ] {
        let r = review_mit(schalter).await;
        let (_einsatz, einheit, code, einladung_id) = gewoehnliche_einladung(&r).await;
        sqlx::query("UPDATE helfer_einladung SET review_zugang = 1 WHERE id = ?")
            .bind(einladung_id)
            .execute(&r.pool)
            .await
            .unwrap();
        let (gid, _, _) = einloesen(&r, &code, einheit, "Max M.", false).await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(zustand(&r.pool, gid).await, "unbestaetigt");
        assert!(!review_zugang::bestaetige(&r.state, gid).await.unwrap());
        assert_eq!(review_zugang::nachzuegler(&r.state).await.unwrap(), 0);
        assert_eq!(
            review_zugang::beispielauftrag(&r.state, gid).await.unwrap(),
            None
        );
        assert_eq!(zustand(&r.pool, gid).await, "unbestaetigt");
    }
}

/// Review Focus 2: bestätigt oder lehnt die Leitung zuerst, schreibt der Automat nichts.
#[tokio::test]
async fn leitung_war_schneller() {
    let r = review_von_hand().await;
    let (bestaetigt, _, _) = einloesen(&r, CODE, r.einheit, "Prüfer A", false).await;
    let (s, v) = anfrage_json(
        &r.app,
        "POST",
        &format!("/api/incidents/{}/helpers/{bestaetigt}/confirm", r.einsatz),
        &r.admin,
        Some(&json!({
            "is_tracker": false,
            "expected_target": {"kind": "unit", "id": r.einheit},
        })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let etb_vorher = common::system_etb_anzahl(&r.app, &r.admin, r.einsatz).await;
    assert!(!review_zugang::bestaetige(&r.state, bestaetigt)
        .await
        .unwrap());
    assert_eq!(
        common::system_etb_anzahl(&r.app, &r.admin, r.einsatz).await,
        etb_vorher,
        "kein zweiter ETB-Eintrag"
    );

    let (abgelehnt, _, _) = einloesen(&r, CODE, r.einheit, "Prüfer B", false).await;
    let (s, v) = anfrage_json(
        &r.app,
        "POST",
        &format!("/api/incidents/{}/helpers/{abgelehnt}/reject", r.einsatz),
        &r.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(!review_zugang::bestaetige(&r.state, abgelehnt)
        .await
        .unwrap());
    assert_eq!(zustand(&r.pool, abgelehnt).await, "abgelehnt");
    assert_eq!(
        review_zugang::beispielauftrag(&r.state, abgelehnt)
            .await
            .unwrap(),
        None
    );
    assert_eq!(zahl(&r.pool, "SELECT COUNT(*) FROM auftrag").await, 0);
}

/// Review Focus 4: kein Beispielauftrag nach dem Abmelden oder dem Ende des Einsatzes.
#[tokio::test]
async fn kein_auftrag_nach_abmelden_oder_einsatzende() {
    let r = review_von_hand().await;
    let (weg, _, _) = einloesen(&r, CODE, r.einheit, "Prüfer A", false).await;
    assert!(review_zugang::bestaetige(&r.state, weg).await.unwrap());
    sqlx::query("UPDATE geraet_kopplung SET widerrufen_at = datetime('now') WHERE id = ?")
        .bind(weg)
        .execute(&r.pool)
        .await
        .unwrap();
    assert_eq!(
        review_zugang::beispielauftrag(&r.state, weg).await.unwrap(),
        None
    );

    let (da, _, _) = einloesen(&r, CODE, r.einheit, "Prüfer B", false).await;
    assert!(review_zugang::bestaetige(&r.state, da).await.unwrap());
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(r.einsatz)
        .execute(&r.pool)
        .await
        .unwrap();
    assert_eq!(
        review_zugang::beispielauftrag(&r.state, da).await.unwrap(),
        None
    );
    assert_eq!(zahl(&r.pool, "SELECT COUNT(*) FROM auftrag").await, 0);
}

#[tokio::test]
async fn beispielauftrag_kommt_je_kopplung_hoechstens_einmal() {
    let r = review_von_hand().await;
    let (gid, _, _) = einloesen(&r, CODE, r.einheit, "Prüfer A", false).await;
    assert!(review_zugang::bestaetige(&r.state, gid).await.unwrap());
    assert!(
        !review_zugang::bestaetige(&r.state, gid).await.unwrap(),
        "nur einmal bestätigt"
    );
    assert!(review_zugang::beispielauftrag(&r.state, gid)
        .await
        .unwrap()
        .is_some());
    assert_eq!(
        review_zugang::beispielauftrag(&r.state, gid).await.unwrap(),
        None
    );
    assert_eq!(auftraege_an(&r.pool, gid).await, 1);
}

#[tokio::test]
async fn nachzuegler_bestaetigt_wartende_nach_einem_neustart() {
    let r = review_von_hand().await;
    let (gid, _, _) = einloesen(&r, CODE, r.einheit, "Prüfer A", false).await;
    // Frisch angemeldet: die Frist der Vorbestätigung (hier eine Stunde) ist nicht um.
    assert_eq!(review_zugang::nachzuegler(&r.state).await.unwrap(), 0);
    assert_eq!(zustand(&r.pool, gid).await, "unbestaetigt");
    // Nach einem Neustart läuft der Server mit den echten Fristen; die Anmeldung ist älter.
    sqlx::query(
        "UPDATE geraet_kopplung SET erstellt_at = datetime('now', '-10 seconds') WHERE id = ?",
    )
    .bind(gid)
    .execute(&r.pool)
    .await
    .unwrap();
    let mut neu = r.state.clone();
    neu.review_zugang = an().mit_fristen(Duration::from_secs(2), Duration::ZERO);
    assert_eq!(review_zugang::nachzuegler(&neu).await.unwrap(), 1);
    assert_eq!(zustand(&r.pool, gid).await, "aktiv");
    bis_auftrag(&r.pool, gid).await;
}

#[tokio::test]
async fn kopplung_ohne_einladung_wird_nie_bestaetigt() {
    let r = review_von_hand().await;
    let (gid, _, _) = einloesen(&r, CODE, r.einheit, "Prüfer A", false).await;
    // Wie ein Helfergerät oder eine vermittelte Kopplung: am Review-Einsatz, ohne Einladung.
    sqlx::query("UPDATE geraet_kopplung SET einladung_id = NULL WHERE id = ?")
        .bind(gid)
        .execute(&r.pool)
        .await
        .unwrap();
    let mut conn = r.pool.acquire().await.unwrap();
    assert_eq!(
        review_zugang::is_review_kopplung(&mut conn, &r.state.review_zugang, gid)
            .await
            .unwrap(),
        None
    );
    drop(conn);
    assert!(!review_zugang::bestaetige(&r.state, gid).await.unwrap());
    assert_eq!(zustand(&r.pool, gid).await, "unbestaetigt");
}

// ---------- Schutz der Einladungsrouten, Anzeige ----------

/// Wortlaut des 409 aus dem Design-Doc.
const VERWALTET: &str = "Die Einladung dieses Einsatzes verwaltet der Server (Review-Zugang).";

#[tokio::test]
async fn neue_einladung_und_widerruf_am_review_einsatz_sind_409() {
    let r = review_von_hand().await;
    let einladung_id: i64 = sqlx::query_scalar(
        "SELECT id FROM helfer_einladung WHERE einsatz_id = ? AND widerrufen_at IS NULL",
    )
    .bind(r.einsatz)
    .fetch_one(&r.pool)
    .await
    .unwrap();
    let vorher = einladung_zeile(&r.pool, einladung_id).await;

    let (s, v) = anfrage_json(
        &r.app,
        "POST",
        &format!("/api/incidents/{}/helpers/invitations", r.einsatz),
        &r.admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["error"], VERWALTET);

    let (s, v) = anfrage_json(
        &r.app,
        "POST",
        &format!(
            "/api/incidents/{}/helpers/invitations/{einladung_id}/revoke",
            r.einsatz
        ),
        &r.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["error"], VERWALTET);

    assert_eq!(
        einladung_zeile(&r.pool, einladung_id).await,
        vorher,
        "die Review-Einladung ist unverändert"
    );
    assert_eq!(
        zahl(&r.pool, "SELECT COUNT(*) FROM helfer_einladung").await,
        1,
        "keine zweite Einladung"
    );
}

#[tokio::test]
async fn uebersicht_nennt_review_access() {
    let r = review_von_hand().await;
    let (s, v) = anfrage_json(
        &r.app,
        "GET",
        &format!("/api/incidents/{}/helpers", r.einsatz),
        &r.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["invitation"]["review_access"], true, "{v}");
    assert!(
        v["invitation"].get("code").is_none(),
        "der Code steht nie in der Übersicht"
    );

    let (einsatz, _, _, _) = gewoehnliche_einladung(&r).await;
    let (s, v) = anfrage_json(
        &r.app,
        "GET",
        &format!("/api/incidents/{einsatz}/helpers"),
        &r.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["invitation"]["review_access"], false, "{v}");
}

/// Die Antwort auf das Anlegen einer gewöhnlichen Einladung trägt das Feld auch, immer `false`.
#[tokio::test]
async fn neue_gewoehnliche_einladung_traegt_review_access_false() {
    let r = review_von_hand().await;
    let einsatz = einsatz_anlegen(&r.app, &r.admin).await;
    let (s, v) = anfrage_json(
        &r.app,
        "POST",
        &format!("/api/incidents/{einsatz}/helpers/invitations"),
        &r.admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["review_access"], false, "{v}");
}

/// Ohne Schalter ist der frühere Review-Einsatz ein gewöhnlicher Einsatz: die Leitung lädt wieder
/// selbst ein, und die neue Einladung trägt keine Marke.
#[tokio::test]
async fn ohne_schalter_sind_die_routen_am_alten_review_einsatz_frei() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, _) = eingerichtet(&pool, &an()).await;
    assert_eq!(
        review_zugang::sichern(&pool, &aus()).await.unwrap(),
        Gesichert::Aus { widerrufen: 1 }
    );
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helpers/invitations"),
        &admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["review_access"], false);
    let marke: i64 = sqlx::query_scalar("SELECT review_zugang FROM helfer_einladung WHERE id = ?")
        .bind(v["id"].as_i64().unwrap())
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(marke, 0, "eine Route setzt die Marke nie");
}

// ---------- Der Review-Einsatz verlässt die Instanz nicht ----------

/// Ein Server mit eingerichtetem Review-Einsatz, einem gewöhnlichen Einsatz als Gegenprobe und
/// einer aktiven Kopplung zu einem Hub, die Hinweise annimmt. Liefert
/// `(app, pool, admin, review, gewoehnlich, org)`.
async fn gekoppelt() -> (axum::Router, SqlitePool, String, i64, i64, i64) {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (review, _) = eingerichtet(&pool, &an()).await;
    let gewoehnlich = einsatz_anlegen(&app, &admin).await;
    let org: i64 = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
        .bind(review)
        .fetch_one(&pool)
        .await
        .unwrap();
    lifeline_hub::instanz::identitaet::load_or_create(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
         gegenueber_name, richtung, zustand, gegenueber_adresse, gegenueber_hinweise) \
         VALUES (1, 'gegen', 'x', 'Hub', 'meldet_sich', 'aktiv', 'https://hub.example.org', 1)",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO instanz_kopplung_org (id, kopplung_id, org_id, fremde_org_kennung, \
         fremde_org_name) VALUES (1, 1, ?, 'hub/1', 'Org')",
    )
    .bind(org)
    .execute(&pool)
    .await
    .unwrap();
    (app, pool, admin, review, gewoehnlich, org)
}

async fn gefuehrte(pool: &SqlitePool, org: i64) -> Vec<i64> {
    let mut conn = pool.acquire().await.unwrap();
    lifeline_hub::instanz::spiegel::liefern::list_gefuehrt(
        &mut conn,
        org,
        &std::collections::HashMap::new(),
    )
    .await
    .unwrap()
    .into_iter()
    .map(|g| g.id)
    .collect()
}

#[tokio::test]
async fn review_einsatz_steht_nicht_in_list_gefuehrt_auch_nicht_nach_widerruf() {
    let (_app, pool, _admin, review, gewoehnlich, org) = gekoppelt().await;
    assert_eq!(gefuehrte(&pool, org).await, vec![gewoehnlich]);
    // Ohne Schalter ist die Einladung widerrufen; der Einsatz bleibt trotzdem lokal.
    review_zugang::sichern(&pool, &aus()).await.unwrap();
    let ids = gefuehrte(&pool, org).await;
    assert!(!ids.contains(&review), "{ids:?}");
    assert!(ids.contains(&gewoehnlich));
}

/// Der Review-Einsatz ist dauerhaft aktiv; er hält den Abgleich einer Kopplung nicht im kurzen
/// Takt.
#[tokio::test]
async fn review_einsatz_haelt_den_spiegel_takt_nicht_kurz() {
    use lifeline_hub::instanz::spiegel::takt;
    let (_app, pool, _admin, _review, gewoehnlich, _org) = gekoppelt().await;
    assert!(
        takt::ist_aktiv(&pool, 1).await.unwrap(),
        "gewöhnlicher Einsatz"
    );
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(gewoehnlich)
        .execute(&pool)
        .await
        .unwrap();
    assert!(!takt::ist_aktiv(&pool, 1).await.unwrap());
    // Auch nicht, wenn die Einladung widerrufen ist.
    review_zugang::sichern(&pool, &aus()).await.unwrap();
    assert!(!takt::ist_aktiv(&pool, 1).await.unwrap());
}

#[tokio::test]
async fn review_einsatz_bekommt_keine_fuehrungsakte() {
    let (_app, pool, _admin, review, gewoehnlich, _org) = gekoppelt().await;
    sqlx::query("UPDATE instanz_identitaet SET fuehrung_an = 1")
        .execute(&pool)
        .await
        .unwrap();
    let mut conn = pool.acquire().await.unwrap();
    lifeline_hub::instanz::fuehrung::repo::ensure_akten(&mut conn)
        .await
        .unwrap();
    drop(conn);
    let akten: Vec<i64> =
        sqlx::query_scalar("SELECT einsatz_id FROM einsatz_fuehrung ORDER BY einsatz_id")
            .fetch_all(&pool)
            .await
            .unwrap();
    assert_eq!(akten, vec![gewoehnlich], "Akte nur am gewöhnlichen Einsatz");
    let kennung: Option<String> = sqlx::query_scalar("SELECT kennung FROM einsatz WHERE id = ?")
        .bind(review)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        kennung, None,
        "der Review-Einsatz bekommt keine Kennung zum Spiegeln"
    );
}

#[tokio::test]
async fn review_einsatz_hat_keine_hinweisziele() {
    let (_app, pool, _admin, review, gewoehnlich, _org) = gekoppelt().await;
    let mut conn = pool.acquire().await.unwrap();
    let am_review = lifeline_hub::instanz::spiegel::hinweis::ziele(&mut conn, review)
        .await
        .unwrap();
    assert!(am_review.is_empty(), "kein Hinweis verlässt die Instanz");
    let am_gewoehnlichen = lifeline_hub::instanz::spiegel::hinweis::ziele(&mut conn, gewoehnlich)
        .await
        .unwrap();
    assert_eq!(am_gewoehnlichen.len(), 1, "Gegenprobe");
}

/// Beide Einsätze abgeschlossen und über die Nachbereitung hinaus.
async fn beide_faellig(pool: &SqlitePool, einsaetze: [i64; 2]) {
    for id in einsaetze {
        sqlx::query(
            "UPDATE einsatz SET status = 'abgeschlossen', \
             nachbereitung_bis = '2026-11-01 00:00:00' WHERE id = ?",
        )
        .bind(id)
        .execute(pool)
        .await
        .unwrap();
    }
}

#[tokio::test]
async fn review_einsatz_wird_nicht_zur_verwahrung_faellig() {
    let (_app, pool, _admin, review, gewoehnlich, _org) = gekoppelt().await;
    beide_faellig(&pool, [review, gewoehnlich]).await;
    let mut conn = pool.acquire().await.unwrap();
    let orgs = lifeline_hub::instanz::repo::list_orgs_aktiv(&mut conn, 1)
        .await
        .unwrap();
    assert_eq!(orgs.len(), 1, "Vorbedingung");
    lifeline_hub::instanz::spiegel::lebensende::faellige_verwahrungen(
        &mut conn,
        "ich",
        &orgs,
        "2026-12-04 12:00:00",
    )
    .await
    .unwrap();
    drop(conn);
    // Fällig heißt: der Einsatz bekommt seine Kennung zum Liefern.
    let kennungen: Vec<(i64, Option<String>)> =
        sqlx::query_as("SELECT id, kennung FROM einsatz WHERE id IN (?, ?) ORDER BY id")
            .bind(review)
            .bind(gewoehnlich)
            .fetch_all(&pool)
            .await
            .unwrap();
    for (id, kennung) in kennungen {
        assert_eq!(kennung.is_some(), id == gewoehnlich, "Einsatz {id}");
    }
}

#[tokio::test]
async fn review_einsatz_wird_nicht_archiviert() {
    let (_app, pool, _admin, review, gewoehnlich, org) = gekoppelt().await;
    // Das Archiv greift nur ohne meldende Standardkopplung.
    sqlx::query("DELETE FROM instanz_kopplung_org")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO org_archiv_empfaenger (org_id, empfaenger, bezeichnung, fingerabdruck, \
         geprueft_at) VALUES (?, 'age1x', 'Archiv', 'fp', '2026-11-01 00:00:00')",
    )
    .bind(org)
    .execute(&pool)
    .await
    .unwrap();
    beide_faellig(&pool, [review, gewoehnlich]).await;
    let faellig = lifeline_hub::einsatz::archiv::faellige(&pool, "2026-12-04 12:00:00")
        .await
        .unwrap();
    assert_eq!(faellig, vec![gewoehnlich]);
}

/// Das Band „iOS-Push des Hubs gesperrt“ liest dieselbe Grundmenge wie die Hinweisziele.
#[tokio::test]
async fn review_einsatz_nennt_keine_gesperrten_hubs() {
    let (app, pool, admin, review, gewoehnlich, org) = gekoppelt().await;
    sqlx::query(
        "UPDATE instanz_kopplung SET gegenueber_ios_push = 1, \
         gegenueber_ios_push_gesperrt_seit = '2026-11-23 06:00:00'",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO stammdaten_herkunft (kopplung_org_id, org_id, art, fremder_schluessel, \
         lokaler_schluessel) VALUES (1, ?, 'konto', 'h1', '1')",
    )
    .bind(org)
    .execute(&pool)
    .await
    .unwrap();
    let hubs = |id: i64| {
        let app = app.clone();
        let admin = admin.clone();
        async move {
            let (s, v) =
                anfrage_json(&app, "GET", &format!("/api/incidents/{id}"), &admin, None).await;
            assert_eq!(s, StatusCode::OK, "{v}");
            v["ios_push_hub_gesperrt"].as_array().map_or(0, Vec::len)
        }
    };
    assert_eq!(hubs(gewoehnlich).await, 1, "Gegenprobe");
    assert_eq!(hubs(review).await, 0);
}
