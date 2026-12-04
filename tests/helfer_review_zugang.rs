//! Review-Zugang der Helfer-App (LLH-2405, ADR-0157, Spec
//! `docs/superpowers/specs/2026-12-04-wfgllaqq-review-zugang-helfer-app-design.md`): der
//! Startschalter hält einen Einsatz mit einer Einladung ohne Ablauf und bestätigt Anmeldungen
//! darüber ohne Einsatzleitung. Die Gegenproben belegen, dass weder der Schalter allein noch die
//! Marke allein eine gewöhnliche Anmeldung bestätigt.

use axum::http::StatusCode;
use lifeline_hub::geraet::code;
use lifeline_hub::helfer::einladung;
use lifeline_hub::helfer::review_zugang::{self, Gesichert, Schalter};
use serde_json::{json, Value};
use sqlx::SqlitePool;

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
    assert_eq!(selbstanmeldung, 0, "erscheint nicht in der Liste der Helfergeräte");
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
    assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM helfer_einladung").await, 1);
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
    assert_eq!(einladung_zeile(&pool, neu).await.0, format!("review-widerrufen-{neu}"));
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
    assert_eq!(einladung_zeile(&pool, alt).await.0, format!("review-widerrufen-{alt}"));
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
        einladung::widerrufe_offene(&mut conn, einsatz).await.unwrap();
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
        zahl(&pool, "SELECT COUNT(*) FROM helfer_einladung WHERE review_zugang <> 0").await,
        0
    );
    assert_eq!(zahl(&pool, "SELECT COUNT(*) FROM einsatz").await, 1);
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

#[allow(dead_code)]
fn _unbenutzt(_: Value) {}
