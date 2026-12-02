//! Cross-Org-Smokes: die Mandanten-Grenze (`org_id`) gegen eine echte zweite
//! Organisation (F05/LFH-232).
//!
//! Mit nur EINER Organisation ist jeder Org-Check trivial erfüllt. Diese Suite baut über
//! `common::fremde_org_anlegen` eine zweite Org und prüft die zwei Chokepoints, an denen
//! eine org-fremde Einsatz-Mitgliedschaft überhaupt entstehen kann (die einzigen zwei
//! produktiven INSERTs in `einsatz_mitgliedschaft`):
//!
//! 1. **Einsatz-Anlage** — der Ersteller wird Einsatzleitung; gehört der Einsatz zur
//!    falschen Org, ist die Mitgliedschaft sofort cross-org.
//! 2. **`mitglied_setzen`** — eine Einsatzleitung trägt Mitglieder ein.
//!
//! Sind beide zu, ist die gesamte Einsatz-Fläche geschlossen: `darf_lesen` gibt für
//! Nicht-Mitglieder nur über `darf_fremdeinsatz_lesen` frei (org-geprüft, LFH-115), und
//! für Mitglieder gibt es dann keine org-fremden Mitgliedschaften mehr.
//!
//! **Invariante:** auch der System-Admin liest ohne Mitgliedschaft nur Einsätze der eigenen Org
//! (LLH-2353, ADR-0136); `Benutzer::darf_fremdeinsatz_lesen` kennt keine serverweite Reichweite.

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use serde_json::Value;
use tower::ServiceExt;

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einsatz_anlegen, fremde_org_anlegen, login_cookie, setup_mit_pool,
};

/// Org-Id eines Einsatzes direkt aus der DB (die API zeigt sie nicht immer).
async fn org_id_von_einsatz(pool: &sqlx::SqlitePool, einsatz_id: i64) -> i64 {
    sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
        .bind(einsatz_id)
        .fetch_one(pool)
        .await
        .expect("Einsatz muss existieren")
}

/// Ein Einsatz gehört zur Organisation SEINES ERSTELLERS — nicht zur ersten Organisation
/// der Tabelle. Sonst landete jeder Einsatz einer zweiten Org in Org 1, und der Ersteller
/// würde als org-fremde Einsatzleitung eingetragen.
#[tokio::test]
async fn einsatz_gehoert_zur_org_des_erstellers() {
    let (app, pool) = setup_mit_pool().await;
    let (fremde_org, _fid) = fremde_org_anlegen(
        &pool,
        "Zweite Orga",
        "fremdlei",
        "fremdpw12",
        "fuehrungskraft",
    )
    .await;
    let fremd = login_cookie(&app, "fremdlei", "fremdpw12").await;

    let eid = einsatz_anlegen(&app, &fremd).await;

    assert_eq!(
        org_id_von_einsatz(&pool, eid).await,
        fremde_org,
        "der Einsatz muss zur Org seines Erstellers gehören, sonst ist der Ersteller \
         sofort ein org-fremdes Mitglied"
    );
}

/// Eine Einsatzleitung darf KEINEN org-fremden Benutzer ins Team holen. Sonst umgeht die
/// Mitgliedschaft die Org-Isolation von `darf_fremdeinsatz_lesen` (LFH-115) vollständig:
/// `darf_lesen` prüft bei vorhandener Rolle die Org nicht mehr.
#[tokio::test]
async fn mitglied_setzen_lehnt_org_fremden_benutzer_ab() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let eid = einsatz_anlegen(&app, &admin).await;

    let (_org2, fremd_id) =
        fremde_org_anlegen(&pool, "Zweite Orga", "fremdling", "fremdpw12", "keine").await;

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PUT")
                .uri(format!("/api/incidents/{eid}/members/{fremd_id}"))
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, admin.clone())
                .body(Body::from(r#"{"einsatz_rolle":"fuehrungspersonal"}"#))
                .unwrap(),
        )
        .await
        .unwrap();

    assert!(
        resp.status() == StatusCode::NOT_FOUND || resp.status() == StatusCode::FORBIDDEN,
        "org-fremder Benutzer darf nicht ins Einsatz-Team, war: {}",
        resp.status()
    );

    let ist_mitglied: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_mitgliedschaft WHERE einsatz_id = ? AND benutzer_id = ?",
    )
    .bind(eid)
    .bind(fremd_id)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        ist_mitglied, 0,
        "es darf keine cross-org-Mitgliedschaft geben"
    );
}

/// Der Kern-Effekt: ohne Mitgliedschaft und ohne passende Org sieht eine fremde
/// Org-Führungskraft den Einsatz nicht — weder im Detail noch in der Liste.
#[tokio::test]
async fn fremde_org_fuehrungskraft_sieht_einsatz_nicht() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let eid = einsatz_anlegen(&app, &admin).await;

    fremde_org_anlegen(
        &pool,
        "Zweite Orga",
        "fremdchef",
        "fremdpw12",
        "fuehrungskraft",
    )
    .await;
    let fremd = login_cookie(&app, "fremdchef", "fremdpw12").await;

    let detail = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/incidents/{eid}"))
                .header(header::COOKIE, fremd.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(
        detail.status() == StatusCode::FORBIDDEN || detail.status() == StatusCode::NOT_FOUND,
        "fremde Org-Führungskraft darf den Einsatz nicht lesen, war: {}",
        detail.status()
    );

    let liste = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/incidents")
                .header(header::COOKIE, fremd)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(liste.status(), StatusCode::OK);
    let bytes = to_bytes(liste.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(
        json.as_array().map(|a| a.len()),
        Some(0),
        "die Einsatzliste einer fremden Org muss leer sein, war: {json}"
    );
}

/// Admin einer zweiten Org (System-Rolle `admin`, ohne Mitgliedschaft im Einsatz von Org 1).
async fn fremden_admin_anlegen(pool: &sqlx::SqlitePool) {
    let (_org2, fremd_id) =
        fremde_org_anlegen(pool, "Zweite Orga", "fremdadmin", "fremdpw12", "keine").await;
    sqlx::query("UPDATE benutzer SET system_rolle = 'admin' WHERE id = ?")
        .bind(fremd_id)
        .execute(pool)
        .await
        .unwrap();
}

/// LLH-2353 (ADR-0136): Auch der System-Admin einer fremden Org liest einen Einsatz ohne
/// Mitgliedschaft nicht, weder in der Liste noch im Kopf noch in einem Modul. Die Antwort ist
/// dieselbe wie für die fremde Führungskraft (Org-Floor, 403).
#[tokio::test]
async fn fremder_system_admin_sieht_einsatz_nicht() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let eid = einsatz_anlegen(&app, &admin).await;
    fremden_admin_anlegen(&pool).await;
    let fremd = login_cookie(&app, "fremdadmin", "fremdpw12").await;

    for uri in [
        format!("/api/incidents/{eid}"),
        format!("/api/incidents/{eid}/reports"),
    ] {
        let (status, json) = anfrage(&app, "GET", &uri, &fremd, None).await;
        assert_eq!(
            status,
            StatusCode::FORBIDDEN,
            "{uri}: fremder Admin darf den Einsatz nicht lesen, war {json}"
        );
    }

    let (status, liste) = anfrage(&app, "GET", "/api/incidents", &fremd, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        liste.as_array().map(|a| a.len()),
        Some(0),
        "die Einsatzliste des fremden Admins muss leer sein, war: {liste}"
    );
}

/// Gegenprobe zu [`fremder_system_admin_sieht_einsatz_nicht`]: der Admin der eigenen Org liest
/// weiter jeden Einsatz seiner Org ohne Mitgliedschaft, auch an einer Instanz mit zwei Orgs.
#[tokio::test]
async fn system_admin_liest_einsatz_der_eigenen_org_ohne_mitgliedschaft() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "frieda", "fuehrungskraft").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let eid = einsatz_anlegen(&app, &frieda).await;
    fremden_admin_anlegen(&pool).await;

    let (status, json) = anfrage(&app, "GET", &format!("/api/incidents/{eid}"), &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{json}");
    let (status, liste) = anfrage(&app, "GET", "/api/incidents", &admin, None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        liste
            .as_array()
            .is_some_and(|a| a.iter().any(|e| e["id"].as_i64() == Some(eid))),
        "der Admin muss den Einsatz seiner Org in der Liste sehen, war: {liste}"
    );
}
