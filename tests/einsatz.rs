use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};
use sqlx::SqlitePool;
use tower::ServiceExt;

use crate::common;
use common::{anfrage, benutzer_anlegen, login_cookie, setup, setup_mit_pool};

/// Legt als gegebener Cookie-Inhaber einen Einsatz an und liefert (Status, JSON).
async fn einsatz_anlegen(
    app: &axum::Router,
    cookie: &str,
    bezeichnung: &str,
) -> (StatusCode, Value) {
    let body = format!(r#"{{"bezeichnung":"{bezeichnung}"}}"#);
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/incidents")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, cookie.to_string())
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, json)
}

#[tokio::test]
async fn normaler_benutzer_darf_keinen_einsatz_anlegen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "erika", "keine").await;

    let erika = login_cookie(&app, "erika", "erikapw1").await;
    let (status, _) = einsatz_anlegen(&app, &erika, "Verbotene Lage").await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn admin_legt_einsatz_an_und_wird_einsatzleitung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let (status, json) = einsatz_anlegen(&app, &admin, "Sturmtief").await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(json["bezeichnung"], "Sturmtief");
    assert_eq!(json["status"], "aktiv");
    assert_eq!(json["meine_rolle"], "einsatzleitung");
}

#[tokio::test]
async fn fuehrungskraft_darf_einsatz_anlegen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "frieda", "fuehrungskraft").await;

    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let (status, json) = einsatz_anlegen(&app, &frieda, "Frieda-Lage").await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(json["meine_rolle"], "einsatzleitung");
}

#[tokio::test]
async fn liste_zeigt_einsatz_mit_meiner_rolle() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    einsatz_anlegen(&app, &admin, "Lage A").await;

    // Admin (Einsatzleitung) sieht den Einsatz mit seiner Rolle.
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/incidents")
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap();
    let liste = json.as_array().unwrap();
    assert_eq!(liste.len(), 1);
    assert_eq!(liste[0]["bezeichnung"], "Lage A");
    assert_eq!(liste[0]["meine_rolle"], "einsatzleitung");
}

#[tokio::test]
async fn liste_blendet_einsatz_fuer_nicht_mitglied_aus() {
    // DSGVO-Filter: ein normaler Nicht-Mitglied-Benutzer sieht fremde Einsätze
    // nicht mehr in der Liste.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    einsatz_anlegen(&app, &admin, "Lage A").await;

    benutzer_anlegen(&app, &admin, "erika", "keine").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;

    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/incidents")
                .header(header::COOKIE, erika)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap();
    assert!(json.as_array().unwrap().is_empty());
}

#[tokio::test]
async fn liste_blendet_fremde_org_fuer_fuehrungskraft_aus() {
    // LFH-115: Eine Org-Führungskraft sieht in GET /api/incidents NUR Einsätze der
    // eigenen Org (auch ohne Mitgliedschaft) — fremde-Org-Einsätze werden über
    // liste_fuer → darf_lesen(r.org_id) → darf_fremdeinsatz_lesen ausgeblendet.
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    // Eigener Einsatz (Org 1), den die Führungskraft sehen soll (sie ist NICHT Mitglied).
    einsatz_anlegen(&app, &admin, "Eigene Lage").await;

    // Fremde Org 2 mit eigenem Einsatz (bootstrap_admin nicht ein 2. Mal → rohes SQL).
    let org2: i64 =
        sqlx::query_scalar("INSERT INTO organisation (name) VALUES ('Fremd-Orga') RETURNING id")
            .fetch_one(&pool)
            .await
            .unwrap();
    sqlx::query(
        "INSERT INTO einsatz (org_id, bezeichnung, status) VALUES (?, 'Fremd-Lage', 'aktiv')",
    )
    .bind(org2)
    .execute(&pool)
    .await
    .unwrap();

    // Org-Führungskraft in Org 1 (via admin angelegt).
    benutzer_anlegen(&app, &admin, "frieda", "fuehrungskraft").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;

    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/incidents")
                .header(header::COOKIE, frieda)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap();
    let liste = json.as_array().unwrap();
    assert_eq!(
        liste.len(),
        1,
        "Führungskraft sieht nur die eigene Org, nicht die fremde"
    );
    assert_eq!(liste[0]["bezeichnung"], "Eigene Lage");
}

#[tokio::test]
async fn detail_fuer_nicht_mitglied_ist_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();

    benutzer_anlegen(&app, &admin, "erika", "keine").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;

    let resp = app
        .oneshot(
            Request::builder()
                .uri(format!("/api/incidents/{einsatz_id}"))
                .header(header::COOKIE, erika)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    // LLH-1819: der Grund nennt den Weg heraus, ohne mehr über den Einsatz zu verraten.
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(json["grund"], "kein_mitglied");
}

#[tokio::test]
async fn detail_ohne_session_ist_401() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();

    let resp = app
        .oneshot(
            Request::builder()
                .uri(format!("/api/incidents/{einsatz_id}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn unbekannter_einsatz_detail_ist_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/incidents/999")
                .header(header::COOKIE, admin)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn nur_einsatzleitung_kann_abschliessen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{einsatz_id}/close"))
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(json["status"], "abgeschlossen");
    assert!(!json["abgeschlossen_at"].is_null());

    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{einsatz_id}/close"))
                .header(header::COOKIE, admin)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CONFLICT);
}

#[tokio::test]
async fn nicht_leitung_kann_nicht_abschliessen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();

    benutzer_anlegen(&app, &admin, "erika", "keine").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;

    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{einsatz_id}/close"))
                .header(header::COOKIE, erika)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
}

/// Setzt als Cookie-Inhaber die Rolle eines Ziel-Benutzers in einem Einsatz; liefert den Status.
async fn mitglied_setzen(
    app: &axum::Router,
    cookie: &str,
    einsatz_id: i64,
    ziel_id: i64,
    rolle: &str,
) -> StatusCode {
    let body = format!(r#"{{"einsatz_rolle":"{rolle}"}}"#);
    app.clone()
        .oneshot(
            Request::builder()
                .method("PUT")
                .uri(format!("/api/incidents/{einsatz_id}/members/{ziel_id}"))
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, cookie.to_string())
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap()
        .status()
}

#[tokio::test]
async fn einsatzleitung_fuegt_mitglied_hinzu() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;

    let status = mitglied_setzen(&app, &admin, einsatz_id, erika_id, "fuehrungspersonal").await;
    assert_eq!(status, StatusCode::OK);

    let erika = login_cookie(&app, "erika", "erikapw1").await;
    let resp = app
        .oneshot(
            Request::builder()
                .uri(format!("/api/incidents/{einsatz_id}"))
                .header(header::COOKIE, erika)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(json["meine_rolle"], "fuehrungspersonal");
}

#[tokio::test]
async fn nicht_leitung_kann_keine_mitglieder_setzen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;

    let erika = login_cookie(&app, "erika", "erikapw1").await;
    let status = mitglied_setzen(&app, &erika, einsatz_id, erika_id, "beobachter").await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn mitglied_mit_ungueltiger_rolle_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;

    let status = mitglied_setzen(&app, &admin, einsatz_id, erika_id, "haeuptling").await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn mitglied_setzen_fuer_unbekannten_benutzer_ist_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();

    let status = mitglied_setzen(&app, &admin, einsatz_id, 999, "beobachter").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn letzte_einsatzleitung_kann_nicht_herabgestuft_werden() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();

    // admin ist id=1 und einzige Einsatzleitung. Selbst-Herabstufung → 409.
    let status = mitglied_setzen(&app, &admin, einsatz_id, 1, "beobachter").await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn letzte_einsatzleitung_kann_nicht_entfernt_werden() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();

    let resp = app
        .oneshot(
            Request::builder()
                .method("DELETE")
                .uri(format!("/api/incidents/{einsatz_id}/members/1"))
                .header(header::COOKIE, admin)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CONFLICT);
}

#[tokio::test]
async fn einsatzleitung_entfernt_mitglied() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    assert_eq!(
        mitglied_setzen(&app, &admin, einsatz_id, erika_id, "beobachter").await,
        StatusCode::OK
    );

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("DELETE")
                .uri(format!("/api/incidents/{einsatz_id}/members/{erika_id}"))
                .header(header::COOKIE, admin)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let erika = login_cookie(&app, "erika", "erikapw1").await;
    let resp = app
        .oneshot(
            Request::builder()
                .uri(format!("/api/incidents/{einsatz_id}"))
                .header(header::COOKIE, erika)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn mitgliederliste_nur_fuer_mitglieder() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();
    benutzer_anlegen(&app, &admin, "erika", "keine").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;

    let resp = app
        .oneshot(
            Request::builder()
                .uri(format!("/api/incidents/{einsatz_id}/members"))
                .header(header::COOKIE, erika)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn abgeschlossener_einsatz_blockt_mitgliederaenderung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{einsatz_id}/close"))
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let status = mitglied_setzen(&app, &admin, einsatz_id, erika_id, "beobachter").await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn deaktivierten_benutzer_zuweisen_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;

    // Erika deaktivieren.
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/users/{erika_id}/deactivate"))
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    // Deaktivierten Benutzer einem Einsatz zuweisen → 409.
    let status = mitglied_setzen(&app, &admin, einsatz_id, erika_id, "beobachter").await;
    assert_eq!(status, StatusCode::CONFLICT);
}

/// Ruft das Einsatz-Detail als Cookie-Inhaber ab; liefert den Status.
async fn detail_status(app: &axum::Router, cookie: &str, einsatz_id: i64) -> StatusCode {
    app.clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/incidents/{einsatz_id}"))
                .header(header::COOKIE, cookie.to_string())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
        .status()
}

/// GET des Einsatz-Details als Cookie-Inhaber; liefert (Status, JSON).
async fn einsatz_detail(app: &axum::Router, cookie: &str, einsatz_id: i64) -> (StatusCode, Value) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/incidents/{einsatz_id}"))
                .header(header::COOKIE, cookie.to_string())
                .body(Body::empty())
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

/// Liefert die Anzahl der Einsätze in der Liste des Cookie-Inhabers.
async fn listen_groesse(app: &axum::Router, cookie: &str) -> usize {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/incidents")
                .header(header::COOKIE, cookie.to_string())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap();
    json.as_array().unwrap().len()
}

#[tokio::test]
async fn admin_nicht_mitglied_darf_fremden_einsatz_detail_lesen() {
    // Höhere Berechtigung (System-Admin) darf jeden Einsatz lesen, auch ohne
    // Mitgliedschaft. `meine_rolle` ist dann null.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    // Eine Führungskraft legt einen eigenen Einsatz an (admin ist dort kein Mitglied).
    benutzer_anlegen(&app, &admin, "frieda", "fuehrungskraft").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let (_, json) = einsatz_anlegen(&app, &frieda, "Friedas Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/incidents/{einsatz_id}"))
                .header(header::COOKIE, admin)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(json["bezeichnung"], "Friedas Lage");
    assert!(json["meine_rolle"].is_null());
}

#[tokio::test]
async fn abgeschlossener_einsatz_nach_frist_nur_fuer_einsatzleitung() {
    // Abgeschlossener Einsatz, künstlich auf >24h gealtert:
    // - Beobachter-Mitglied: 403 und nicht mehr in der Liste,
    // - Einsatzleitung: 200.
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let einsatz_id = json["id"].as_i64().unwrap();

    // Beobachter zuweisen.
    let beob_id = benutzer_anlegen(&app, &admin, "beobi", "keine").await;
    assert_eq!(
        mitglied_setzen(&app, &admin, einsatz_id, beob_id, "beobachter").await,
        StatusCode::OK
    );

    // Einsatz abschließen.
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{einsatz_id}/close"))
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    // Künstlich auf >24h altern (außerhalb der Schonfrist).
    sqlx::query("UPDATE einsatz SET abgeschlossen_at = datetime('now','-25 hours') WHERE id = ?")
        .bind(einsatz_id)
        .execute(&pool)
        .await
        .unwrap();

    let beob = login_cookie(&app, "beobi", "beobipw1").await;

    // Beobachter: Detail 403 und nicht mehr in der Liste.
    assert_eq!(
        detail_status(&app, &beob, einsatz_id).await,
        StatusCode::FORBIDDEN
    );
    assert_eq!(listen_groesse(&app, &beob).await, 0);

    // Einsatzleitung (admin) darf den abgeschlossenen Einsatz weiterhin lesen.
    assert_eq!(
        detail_status(&app, &admin, einsatz_id).await,
        StatusCode::OK
    );
    assert_eq!(listen_groesse(&app, &admin).await, 1);
}

/// Vollständiger, gültiger Kopfdaten-Body; Tests überschreiben einzelne Keys.
fn basis_kopf(bezeichnung: &str) -> Value {
    json!({
        "bezeichnung": bezeichnung,
        "stichwort": null,
        "einsatzart": "realeinsatz",
        "leitstellen_nr": null,
        "einsatzort": null,
        "einsatzort_lat": null,
        "einsatzort_lon": null,
        "meldende_stelle": null,
        "sachverhalt": null,
        "anzahl_betroffene_initial": null,
        "begonnen_at": "2026-05-25 08:00:00"
    })
}

/// PATCH der Kopfdaten als Cookie-Inhaber; liefert (Status, JSON).
async fn patch_kopf(
    app: &axum::Router,
    cookie: &str,
    einsatz_id: i64,
    body: Value,
) -> (StatusCode, Value) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PATCH")
                .uri(format!("/api/incidents/{einsatz_id}"))
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, cookie.to_string())
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, json)
}

/// Der Termin der nächsten Lagebesprechung (LLH-1111: gesetzt über das Modul Lagebesprechung)
/// steht im Kopf und im unabhängigen Listenzweig, als derselbe Instant in UTC, und erreicht
/// keinen anderen Einsatz. Ein Kopf-PATCH ohne das Feld lässt ihn stehen.
#[tokio::test]
async fn lagebesprechungstermin_steht_im_kopf_und_in_der_liste() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, neu) = einsatz_anlegen(&app, &admin, "Besprechung").await;
    let id = neu["id"].as_i64().unwrap();
    assert!(!neu
        .as_object()
        .unwrap()
        .contains_key("naechste_lagebesprechung_at"));
    let (_, anderer) = einsatz_anlegen(&app, &admin, "Andere Lage").await;

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PUT")
                .uri(format!("/api/incidents/{id}/briefing/schedule"))
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, admin.clone())
                .body(Body::from(
                    json!({"naechste_at": "2026-09-09T15:17:43+02:00"}).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let (_, erhalten) = patch_kopf(&app, &admin, id, json!({"stichwort": "Besprechung"})).await;
    assert_eq!(
        erhalten["naechste_lagebesprechung_at"],
        "2026-09-09 13:17:43"
    );

    // Der unabhängige Listenzweig muss denselben Wert liefern und andere Einsätze erhalten.
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/incidents")
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let liste: Value =
        serde_json::from_slice(&to_bytes(resp.into_body(), usize::MAX).await.unwrap()).unwrap();
    let zeilen = liste.as_array().unwrap();
    assert_eq!(
        zeilen.iter().find(|e| e["id"] == id).unwrap()["naechste_lagebesprechung_at"],
        "2026-09-09 13:17:43"
    );
    assert!(!zeilen
        .iter()
        .find(|e| e["id"] == anderer["id"])
        .unwrap()
        .as_object()
        .unwrap()
        .contains_key("naechste_lagebesprechung_at"));
}

#[tokio::test]
async fn einsatzleitung_patcht_kopfdaten() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Alt").await;
    let id = json["id"].as_i64().unwrap();

    let mut body = basis_kopf("Neu");
    body["einsatzart"] = json!("uebung");
    body["einsatzort"] = json!("Hauptstraße 1");
    body["anzahl_betroffene_initial"] = json!(5);

    let (status, antwort) = patch_kopf(&app, &admin, id, body).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(antwort["bezeichnung"], "Neu");
    assert_eq!(antwort["einsatzart"], "uebung");
    assert_eq!(antwort["einsatzort"], "Hauptstraße 1");
    assert_eq!(antwort["anzahl_betroffene_initial"], 5);
}

#[tokio::test]
async fn admin_ohne_mitgliedschaft_darf_patchen_aber_kein_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "frieda", "fuehrungskraft").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let (_, json) = einsatz_anlegen(&app, &frieda, "Friedas Lage").await;
    let id = json["id"].as_i64().unwrap();

    let (status, _) = patch_kopf(&app, &admin, id, basis_kopf("Vom Admin")).await;
    assert_eq!(status, StatusCode::OK);

    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{id}/etb"))
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, admin)
                .body(Body::from(
                    r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Test"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn beobachter_darf_kopf_nicht_patchen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = json["id"].as_i64().unwrap();
    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    assert_eq!(
        mitglied_setzen(&app, &admin, id, erika_id, "beobachter").await,
        StatusCode::OK
    );

    let erika = login_cookie(&app, "erika", "erikapw1").await;
    let (status, _) = patch_kopf(&app, &erika, id, basis_kopf("X")).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn nicht_mitglied_ohne_admin_darf_kopf_nicht_patchen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = json["id"].as_i64().unwrap();
    benutzer_anlegen(&app, &admin, "erika", "keine").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;

    let (status, _) = patch_kopf(&app, &erika, id, basis_kopf("X")).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn patch_auf_abgeschlossenen_einsatz_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = json["id"].as_i64().unwrap();

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{id}/close"))
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let (status, _) = patch_kopf(&app, &admin, id, basis_kopf("X")).await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn patch_leere_bezeichnung_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = json["id"].as_i64().unwrap();

    let (status, _) = patch_kopf(&app, &admin, id, basis_kopf("   ")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn patch_ungueltige_einsatzart_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = json["id"].as_i64().unwrap();

    let mut body = basis_kopf("Lage");
    body["einsatzart"] = json!("quatsch");
    let (status, _) = patch_kopf(&app, &admin, id, body).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn patch_negative_anzahl_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = json["id"].as_i64().unwrap();

    let mut body = basis_kopf("Lage");
    body["anzahl_betroffene_initial"] = json!(-1);
    let (status, _) = patch_kopf(&app, &admin, id, body).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn patch_leere_optionals_werden_null() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = json["id"].as_i64().unwrap();

    let mut body = basis_kopf("Lage");
    body["einsatzort"] = json!("   ");
    let (status, antwort) = patch_kopf(&app, &admin, id, body).await;
    assert_eq!(status, StatusCode::OK);
    assert!(antwort["einsatzort"].is_null());
}

/// LFH-617: die Einsatznummer vergibt das System, sie ist nicht per PATCH änderbar. Das
/// Feld im Body ist 400 — nicht stilles Ignorieren, sonst hielte ein alter Client seine
/// Änderung für gespeichert. Die übrigen Felder desselben Requests werden NICHT übernommen.
#[tokio::test]
async fn patch_mit_einsatznummer_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, a) = einsatz_anlegen(&app, &admin, "A").await;
    let id = a["id"].as_i64().unwrap();
    let nummer = a["einsatznummer_intern"].as_str().unwrap().to_string();

    let (status, fehler) = patch_kopf(
        &app,
        &admin,
        id,
        json!({"einsatznummer_intern": "EN-4711", "bezeichnung": "Umbenannt"}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(
        fehler["error"].as_str().unwrap().contains("Einsatznummer"),
        "Meldung nennt das Feld: {fehler}"
    );

    let (_, jetzt) = einsatz_detail(&app, &admin, id).await;
    assert_eq!(jetzt["einsatznummer_intern"], nummer.as_str());
    assert_eq!(jetzt["bezeichnung"], "A", "Nachbarfeld nicht übernommen");
}

/// Grenzt gegen den vorigen ab: auch `null` (Leeren) ist 400 — die innere Option des
/// Tri-State darf nicht als „fehlt“ durchrutschen.
#[tokio::test]
async fn patch_einsatznummer_null_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, a) = einsatz_anlegen(&app, &admin, "A").await;
    let id = a["id"].as_i64().unwrap();
    let nummer = a["einsatznummer_intern"].as_str().unwrap().to_string();

    let (status, _) = patch_kopf(&app, &admin, id, json!({"einsatznummer_intern": null})).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (_, jetzt) = einsatz_detail(&app, &admin, id).await;
    assert_eq!(jetzt["einsatznummer_intern"], nummer.as_str());
}

/// Die Leitstellen-Nr. bleibt das freie Feld: setzen und leeren gehen weiter, und die
/// Systemnummer bleibt dabei stehen.
#[tokio::test]
async fn patch_leitstellen_nr_bleibt_frei() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, a) = einsatz_anlegen(&app, &admin, "A").await;
    let id = a["id"].as_i64().unwrap();
    let nummer = a["einsatznummer_intern"].as_str().unwrap().to_string();

    let (status, b) = patch_kopf(&app, &admin, id, json!({"leitstellen_nr": "LS-7"})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(b["leitstellen_nr"], "LS-7");
    let (status, c) = patch_kopf(&app, &admin, id, json!({"leitstellen_nr": null})).await;
    assert_eq!(status, StatusCode::OK);
    assert!(c["leitstellen_nr"].is_null());
    assert_eq!(c["einsatznummer_intern"], nummer.as_str());
}

/// LFH-1194 (Spec `eingabegrenzen`, „Meldende Stelle ist begrenzt“): höchstens 200 Zeichen beim
/// Ändern; ein längerer Altwert bleibt stehen, solange niemand ihn ändert.
#[tokio::test]
async fn patch_meldende_stelle_ist_begrenzt_altwert_bleibt() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, a) = einsatz_anlegen(&app, &admin, "A").await;
    let id = a["id"].as_i64().unwrap();

    let (status, b) = patch_kopf(
        &app,
        &admin,
        id,
        json!({"meldende_stelle": "x".repeat(201)}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{b}");
    let meldung = b.to_string();
    assert!(
        meldung.contains("Meldende Stelle") && meldung.contains("200"),
        "{meldung}"
    );
    let (_, jetzt) = einsatz_detail(&app, &admin, id).await;
    assert!(jetzt["meldende_stelle"].is_null());

    let genau = "ä".repeat(200);
    let (status, c) = patch_kopf(&app, &admin, id, json!({"meldende_stelle": genau})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(c["meldende_stelle"], genau.as_str());

    let alt = "y".repeat(300);
    sqlx::query("UPDATE einsatz SET meldende_stelle = ? WHERE id = ?")
        .bind(&alt)
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let (status, d) = patch_kopf(&app, &admin, id, json!({"leitstellen_nr": "LS-1"})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(d["leitstellen_nr"], "LS-1");
    assert_eq!(d["meldende_stelle"], alt.as_str());
}

#[tokio::test]
async fn angelegt_at_bleibt_bei_patch_unveraendert() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, json) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = json["id"].as_i64().unwrap();
    let angelegt_vorher = json["angelegt_at"].as_str().unwrap().to_string();

    let mut body = basis_kopf("Lage");
    body["begonnen_at"] = json!("2026-05-20 10:00:00");
    let (status, antwort) = patch_kopf(&app, &admin, id, body).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(antwort["begonnen_at"], "2026-05-20 10:00:00");
    assert_eq!(antwort["angelegt_at"], angelegt_vorher);
}

#[tokio::test]
async fn anlegen_vergibt_einsatznummer_im_format() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let jahr = lifeline_hub::einsatz::nummer::jahr_in_zone(chrono::Utc::now(), None);
    let (_, a) = einsatz_anlegen(&app, &admin, "A").await;
    let (_, b) = einsatz_anlegen(&app, &admin, "B").await;
    assert_eq!(a["einsatznummer_intern"], format!("E-{jahr}-0001"));
    assert_eq!(b["einsatznummer_intern"], format!("E-{jahr}-0002"));
}

/// PUT /api/incidents/{id}/retention-period mit Cookie + JSON-Body.
async fn frist_setzen(
    app: &axum::Router,
    cookie: &str,
    einsatz_id: i64,
    body: Value,
) -> (StatusCode, Value) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PUT")
                .uri(format!("/api/incidents/{einsatz_id}/retention-period"))
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, cookie.to_string())
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, json)
}

async fn abschliessen(app: &axum::Router, cookie: &str, einsatz_id: i64) -> StatusCode {
    app.clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{einsatz_id}/close"))
                .header(header::COOKIE, cookie.to_string())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
        .status()
}

#[tokio::test]
async fn aufbewahrungsfrist_verkuerzung_ohne_bestaetigung_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, e) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = e["id"].as_i64().unwrap();

    // Setzen auf einen bislang unbegrenzten Einsatz = Verkürzung → ohne Bestätigung 409.
    let (status, _) = frist_setzen(
        &app,
        &admin,
        id,
        json!({ "retention_bis": "2030-01-01 00:00:00" }),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
}

/// LLH-1540, Spec `zeitdarstellung`, „Servertexte“: der ETB-Eintrag des Frist-PUT nennt alte
/// und neue Frist in Zone und Darstellung des Einsatzes (Tokio), nicht der Organisation (New
/// York) und nicht als UTC-String.
#[tokio::test]
async fn aufbewahrungsfrist_im_etb_folgt_dem_zeitstil_des_einsatzes() {
    for (darstellung, gesetzt, geaendert) in [
        (
            "taktisch",
            "Aufbewahrungsfrist gesetzt auf 010900jan30",
            "Aufbewahrungsfrist geändert von 010900jan30 auf 012100jul31",
        ),
        (
            "datum_uhrzeit",
            "Aufbewahrungsfrist gesetzt auf 01.01.30 09:00",
            "Aufbewahrungsfrist geändert von 01.01.30 09:00 auf 01.07.31 21:00",
        ),
    ] {
        let (app, pool) = setup_mit_pool().await;
        let admin = login_cookie(&app, "admin", "startpw12").await;
        let (_, e) = einsatz_anlegen(&app, &admin, "Lage").await;
        let id = e["id"].as_i64().unwrap();
        sqlx::query(
            "INSERT INTO org_einstellungen (org_id, zeitzone, zeitdarstellung) \
             SELECT org_id, 'America/New_York', 'datum_uhrzeit' FROM einsatz WHERE id = ? \
             ON CONFLICT (org_id) DO UPDATE SET zeitzone = excluded.zeitzone, \
                zeitdarstellung = excluded.zeitdarstellung",
        )
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO einsatz_einstellungen (einsatz_id, zeitzone, zeitdarstellung) \
             VALUES (?, 'Asia/Tokyo', ?) \
             ON CONFLICT (einsatz_id) DO UPDATE SET zeitzone = excluded.zeitzone, \
                zeitdarstellung = excluded.zeitdarstellung",
        )
        .bind(id)
        .bind(darstellung)
        .execute(&pool)
        .await
        .unwrap();
        let letzter = || async {
            sqlx::query_scalar::<_, String>(
                "SELECT inhalt FROM etb_eintrag WHERE einsatz_id = ? ORDER BY lfd_nr DESC LIMIT 1",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
        };

        let (status, _) = frist_setzen(
            &app,
            &admin,
            id,
            json!({ "retention_bis": "2030-01-01 00:00:00", "bestaetigt": true }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(letzter().await, gesetzt);

        let (status, _) = frist_setzen(
            &app,
            &admin,
            id,
            json!({ "retention_bis": "2031-07-01 12:00:00" }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(letzter().await, geaendert);
    }
}

#[tokio::test]
async fn aufbewahrungsfrist_mit_bestaetigung_setzt_wert() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, e) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = e["id"].as_i64().unwrap();

    let (status, json) = frist_setzen(
        &app,
        &admin,
        id,
        json!({ "retention_bis": "2030-01-01 00:00:00", "bestaetigt": true }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["retention_bis"].as_str(), Some("2030-01-01 00:00:00"));
}

#[tokio::test]
async fn aufbewahrungsfrist_greift_erst_nach_abschluss_und_sperrt_dann_alle() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, e) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = e["id"].as_i64().unwrap();

    // Frist in der Vergangenheit setzen (bestätigt). Solange aktiv → weiter lesbar.
    let (status, _) = frist_setzen(
        &app,
        &admin,
        id,
        json!({ "retention_bis": "2020-01-01 00:00:00", "bestaetigt": true }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(detail_status(&app, &admin, id).await, StatusCode::OK);

    // Nach Abschluss greift die abgelaufene Frist → gesperrt, auch für den Admin.
    assert_eq!(abschliessen(&app, &admin, id).await, StatusCode::OK);
    assert_eq!(detail_status(&app, &admin, id).await, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn aufbewahrungsfrist_nicht_admin_einsatzleitung_darf_setzen() {
    // Erfolgs-Pfad ohne ist_admin()-Short-Circuit: reine Einsatzleitung (Führungskraft).
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "frieda", "fuehrungskraft").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    let (_, e) = einsatz_anlegen(&app, &frieda, "Frieda-Lage").await;
    let id = e["id"].as_i64().unwrap();

    let (status, json) = frist_setzen(
        &app,
        &frieda,
        id,
        json!({ "retention_bis": "2030-01-01 00:00:00", "bestaetigt": true }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["retention_bis"].as_str(), Some("2030-01-01 00:00:00"));
}

#[tokio::test]
async fn aufbewahrungsfrist_fremder_ohne_rolle_ist_403() {
    // Ablehn-Pfad: Nicht-Mitglied ohne höhere Berechtigung → ohne `incident:retention` 403.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, e) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = e["id"].as_i64().unwrap();

    benutzer_anlegen(&app, &admin, "erika", "keine").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;
    let (status, _) = frist_setzen(
        &app,
        &erika,
        id,
        json!({ "retention_bis": "2030-01-01 00:00:00", "bestaetigt": true }),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn abgelaufene_frist_sperrt_auch_personen_export() {
    // Belegt die transitive Sperre über den fordere_lesezugriff()-Chokepoint:
    // nicht nur das Einsatz-Detail, auch der Personen-CSV-Export wird 403.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, e) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = e["id"].as_i64().unwrap();

    let (status, _) = frist_setzen(
        &app,
        &admin,
        id,
        json!({ "retention_bis": "2020-01-01 00:00:00", "bestaetigt": true }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(abschliessen(&app, &admin, id).await, StatusCode::OK);

    let export_status = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(format!("/api/incidents/{id}/persons/export"))
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
        .status();
    assert_eq!(export_status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn aufbewahrungsfrist_verlaengern_und_aufheben_ohne_bestaetigung() {
    // Nicht-Verkürzung darf OHNE bestaetigt durchgehen (fängt ein zu striktes Gate
    // wie `if !bestaetigt` statt `if ist_fristverkuerzung && !bestaetigt`).
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, e) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = e["id"].as_i64().unwrap();

    // Ausgangsfrist setzen (Verkürzung von unbegrenzt → bestätigt).
    let (status, _) = frist_setzen(
        &app,
        &admin,
        id,
        json!({ "retention_bis": "2030-01-01 00:00:00", "bestaetigt": true }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Verlängern auf späteren Zeitpunkt OHNE bestaetigt → 200.
    let (status, json) = frist_setzen(
        &app,
        &admin,
        id,
        json!({ "retention_bis": "2031-01-01 00:00:00" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["retention_bis"].as_str(), Some("2031-01-01 00:00:00"));

    // Aufheben (null) OHNE bestaetigt → 200, Frist weg.
    let (status, json) = frist_setzen(&app, &admin, id, json!({ "retention_bis": null })).await;
    assert_eq!(status, StatusCode::OK);
    assert!(json["retention_bis"].is_null());
}

// --- Einsatz-Einstellungen (LFH-131) ---

/// GET der Einstellungen eines Einsatzes.
async fn einstellungen_get(app: &axum::Router, cookie: &str, id: i64) -> (StatusCode, Value) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(format!("/api/incidents/{id}/settings"))
                .header(header::COOKIE, cookie.to_string())
                .body(Body::empty())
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

/// PUT der Einstellungen.
async fn einstellungen_put(
    app: &axum::Router,
    cookie: &str,
    id: i64,
    body: Value,
) -> (StatusCode, Value) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PUT")
                .uri(format!("/api/incidents/{id}/settings"))
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, cookie.to_string())
                .body(Body::from(body.to_string()))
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

#[tokio::test]
async fn einstellungen_get_default_dann_put_speichert() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    // GET → Defaults (alle null).
    let (status, v) = einstellungen_get(&app, &admin, id).await;
    assert_eq!(status, StatusCode::OK);
    assert!(v["standard_modul"].is_null());
    assert!(v["fachebenen_sichtbar"].is_null());

    // PUT.
    let (status, v) = einstellungen_put(
        &app,
        &admin,
        id,
        json!({
            "standard_modul": "lagekarte",
            "basemap_modus": "offline",
            "karten_zoom_start": 12,
            "fachebenen_sichtbar": {"nina": true, "dwd": false, "pegelonline": false, "kritis": false}
        }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(v["standard_modul"], "lagekarte");
    assert_eq!(v["basemap_modus"], "offline");
    // fachebenen_sichtbar kommt als Objekt zurück (symmetrisch zur Eingabe).
    assert_eq!(v["fachebenen_sichtbar"]["nina"], true);

    // GET liefert die gespeicherten Werte.
    let (_, v) = einstellungen_get(&app, &admin, id).await;
    assert_eq!(v["standard_modul"], "lagekarte");
}

#[tokio::test]
async fn einstellungen_put_ungueltiger_modus_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    // Validation-Fehler → 400 (Hauskonvention, wie bei ungültiger einsatzart).
    let (status, _) =
        einstellungen_put(&app, &admin, id, json!({ "basemap_modus": "satellit" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn einstellungen_put_zoom_ausserhalb_bereich_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    // Zoom > 28 → 400.
    let (status, _) = einstellungen_put(&app, &admin, id, json!({ "karten_zoom_start": 99 })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    // Zoom < 0 → 400.
    let (status, _) = einstellungen_put(&app, &admin, id, json!({ "karten_zoom_start": -1 })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

/// org_defaults in GET /einstellungen enthält kein geaendert_von (Audit-Leak-Schutz).
#[tokio::test]
async fn einstellungen_get_org_defaults_ohne_audit() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    let (status, v) = einstellungen_get(&app, &admin, id).await;
    assert_eq!(status, StatusCode::OK);

    // org_defaults muss vorhanden sein (auch wenn alle Felder null).
    assert!(
        v["org_defaults"].is_object(),
        "org_defaults fehlt in Antwort"
    );
    // Audit-Felder dürfen NICHT im org_defaults-Objekt auftauchen (Sicherheitsanforderung).
    assert!(
        v["org_defaults"].get("geaendert_von").is_none(),
        "geaendert_von darf nicht in org_defaults serialisiert werden"
    );
    assert!(
        v["org_defaults"].get("geaendert_at").is_none(),
        "geaendert_at darf nicht in org_defaults serialisiert werden"
    );
}

#[tokio::test]
async fn geloescht_at_tombstone_sperrt_detail_export_stream_403() {
    // LFH-135: ein gesetzter geloescht_at-Tombstone sperrt den Lesezugriff über
    // fordere_lesezugriff in ALLEN Routen — auch für den System-Admin (höhere
    // Berechtigung). Geprüft an Detail, Personen-Export und Personen-Stream.
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    // Vor dem Tombstone: Detail ist lesbar.
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(format!("/api/incidents/{id}"))
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    // Tombstone direkt in der DB setzen (Soft-Delete des Purge-Schedulers).
    sqlx::query("UPDATE einsatz SET geloescht_at = '2026-01-01 00:00:00' WHERE id = ?")
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();

    for uri in [
        format!("/api/incidents/{id}"),
        format!("/api/incidents/{id}/persons/export"),
        format!("/api/incidents/{id}/live"),
    ] {
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(&uri)
                    .header(header::COOKIE, admin.clone())
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(
            resp.status(),
            StatusCode::FORBIDDEN,
            "Tombstone muss {uri} sperren (auch für Admin)"
        );
        if uri == format!("/api/incidents/{id}") {
            // LLH-1819: wer den Einsatz grundsätzlich sehen dürfte, erfährt den Grund.
            let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
            let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(json["grund"], "nicht_mehr_lesbar");
        }
    }
}

#[tokio::test]
async fn einstellungen_put_retention_dauer_persistiert_validiert_und_hebt_auf() {
    // LFH-135: Aufbewahrungs-Dauer-Politik über PUT setzen, validieren, aufheben.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    // Gültige Dauer persistiert.
    let (status, v) =
        einstellungen_put(&app, &admin, id, json!({ "retention_dauer_tage": 365 })).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(v["retention_dauer_tage"], 365);
    let (_, v) = einstellungen_get(&app, &admin, id).await;
    assert_eq!(v["retention_dauer_tage"], 365);

    // Ungültige Dauer (0 = Instant-Purge) → 400.
    let (status, _) =
        einstellungen_put(&app, &admin, id, json!({ "retention_dauer_tage": 0 })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    // Zu groß → 400.
    let (status, _) =
        einstellungen_put(&app, &admin, id, json!({ "retention_dauer_tage": 3651 })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // null hebt die Politik auf (Vollersatz-PUT).
    let (status, v) =
        einstellungen_put(&app, &admin, id, json!({ "retention_dauer_tage": null })).await;
    assert_eq!(status, StatusCode::OK);
    assert!(v["retention_dauer_tage"].is_null());
}

#[tokio::test]
async fn einstellungen_put_auf_abgeschlossenem_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    // abschließen
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{id}/close"))
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let (status, _) =
        einstellungen_put(&app, &admin, id, json!({ "basemap_modus": "online" })).await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn einstellungen_put_anzeige_konventionen_speichert_und_liest_zurueck() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    let (status, v) = einstellungen_put(
        &app,
        &admin,
        id,
        json!({
            "zeitzone": "Europe/Berlin",
            "zeitdarstellung": "datum_uhrzeit",
            "einheiten": "imperial",
            "koordinatenformat": "mgrs"
        }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(v["zeitzone"], "Europe/Berlin");
    assert_eq!(v["zeitdarstellung"], "datum_uhrzeit");
    assert_eq!(v["einheiten"], "imperial");
    assert_eq!(v["koordinatenformat"], "mgrs");

    // GET liest die Konventionen zurück.
    let (_, v) = einstellungen_get(&app, &admin, id).await;
    assert_eq!(v["zeitzone"], "Europe/Berlin");
    assert_eq!(v["koordinatenformat"], "mgrs");
}

#[tokio::test]
async fn einstellungen_put_ungueltige_konventionen_sind_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    let (status, _) =
        einstellungen_put(&app, &admin, id, json!({ "zeitdarstellung": "12h" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = einstellungen_put(&app, &admin, id, json!({ "einheiten": "nautisch" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) =
        einstellungen_put(&app, &admin, id, json!({ "koordinatenformat": "gauss" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    // Leere/blanke Zeitzone wird via bereinige zu „unset" (None) → 200, nicht 400.
    let (status, _) = einstellungen_put(&app, &admin, id, json!({ "zeitzone": "   " })).await;
    assert_eq!(status, StatusCode::OK);
}

/// PZC-Liste am Einsatz (LLH-2549): eigene Kennung, unbekannte 400, die der Organisation steht in
/// `org_defaults`.
#[tokio::test]
async fn einstellungen_pzc_liste_am_einsatz_mit_org_vorgabe() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    let (status, _) = anfrage(
        &app,
        "PUT",
        "/api/org-settings",
        &admin,
        Some(r#"{"pzc_liste":"ost-1.1"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (_, v) = einstellungen_get(&app, &admin, id).await;
    assert_eq!(v["pzc_liste"], Value::Null, "der Einsatz erbt");
    assert_eq!(v["org_defaults"]["pzc_liste"], "ost-1.1");

    let (status, v) =
        einstellungen_put(&app, &admin, id, json!({ "pzc_liste": "by-2023-12" })).await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(v["pzc_liste"], "by-2023-12");
    let (_, v) = einstellungen_get(&app, &admin, id).await;
    assert_eq!(v["pzc_liste"], "by-2023-12");

    let (status, _) = einstellungen_put(&app, &admin, id, json!({ "pzc_liste": "xy" })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn einstellungen_konventionen_fuer_nicht_mitglied_sind_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    benutzer_anlegen(&app, &admin, "erika", "keine").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;

    // Org-Isolation: Nicht-Mitglied darf weder lesen noch schreiben.
    let (status, _) = einstellungen_get(&app, &erika, id).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) =
        einstellungen_put(&app, &erika, id, json!({ "koordinatenformat": "utm" })).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

// --- Verhalten & Automatik: Nummernkreise + Default-Fristen (LFH-133) ---

/// Fügt direkt einen ETB-Eintrag in die DB ein (umgeht die API), um den
/// ETB-Nummernkreis-Freeze isoliert zu testen.
async fn etb_eintrag_direkt(pool: &SqlitePool, einsatz_id: i64) {
    sqlx::query(
        "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
         SELECT ?, 1, 'meldung', 'x', (SELECT id FROM benutzer LIMIT 1), '2026-06-19 09:00:00'",
    )
    .bind(einsatz_id)
    .execute(pool)
    .await
    .unwrap();
}

/// Fügt direkt einen Auftrag ein (ohne ETB-Anordnung), um den Auftrags-Freeze
/// unabhängig vom ETB-Kreis zu testen.
async fn auftrag_direkt(pool: &SqlitePool, einsatz_id: i64) {
    sqlx::query(
        "INSERT INTO auftrag (einsatz_id, lfd_nr, auftrag_text, erteilt_at, erstellt_von_id) \
         SELECT ?, 1, 'x', '2026-06-19 09:00:00', (SELECT id FROM benutzer LIMIT 1)",
    )
    .bind(einsatz_id)
    .execute(pool)
    .await
    .unwrap();
}

#[tokio::test]
async fn einstellungen_verhalten_speichert_und_liest_zurueck() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    let (status, v) = einstellungen_put(
        &app,
        &admin,
        id,
        json!({
            "etb_nummer_praefix": "EB-", "etb_nummer_start": 100,
            "meldung_nummer_praefix": "M-", "meldung_nummer_start": 5,
            "auftrag_nummer_praefix": "A-", "auftrag_nummer_start": 10,
            "meldung_bestaetigung_frist_min": 30, "auftrag_quittierung_frist_min": 45,
            "auto_etb_eintraege": false
        }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(v["etb_nummer_praefix"], "EB-");
    assert_eq!(v["etb_nummer_start"], 100);
    assert_eq!(v["auftrag_nummer_start"], 10);
    assert_eq!(v["meldung_bestaetigung_frist_min"], 30);
    assert_eq!(v["auto_etb_eintraege"], 0);
    // Ohne vergebene Nummern: nichts eingefroren.
    assert_eq!(v["etb_nummer_eingefroren"], false);

    let (_, v) = einstellungen_get(&app, &admin, id).await;
    assert_eq!(v["meldung_nummer_praefix"], "M-");
    assert_eq!(v["auftrag_quittierung_frist_min"], 45);
}

#[tokio::test]
async fn einstellungen_verhalten_ungueltig_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    let (s, _) = einstellungen_put(
        &app,
        &admin,
        id,
        json!({ "etb_nummer_praefix": "123456789" }),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "Präfix > 8 Zeichen");
    let (s, _) = einstellungen_put(&app, &admin, id, json!({ "etb_nummer_praefix": "EB#" })).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "Präfix mit ungültigem Zeichen");
    let (s, _) = einstellungen_put(&app, &admin, id, json!({ "etb_nummer_start": 0 })).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "Startwert 0");
    let (s, _) = einstellungen_put(
        &app,
        &admin,
        id,
        json!({ "meldung_bestaetigung_frist_min": 0 }),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "Frist 0");
    let (s, _) = einstellungen_put(
        &app,
        &admin,
        id,
        json!({ "auftrag_quittierung_frist_min": 99999 }),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "Frist > 1 Woche");
}

#[tokio::test]
async fn einstellungen_freeze_409_je_nummernkreis_und_xor() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();

    // Erste ETB-Nummer vergeben → ETB-Kreis eingefroren, Auftrags-Kreis frei.
    etb_eintrag_direkt(&pool, id).await;

    let (_, v) = einstellungen_get(&app, &admin, id).await;
    assert_eq!(v["etb_nummer_eingefroren"], true);
    assert_eq!(v["auftrag_nummer_eingefroren"], false);

    // Änderung am eingefrorenen ETB-Kreis → 409.
    let (s, _) = einstellungen_put(&app, &admin, id, json!({ "etb_nummer_start": 5 })).await;
    assert_eq!(
        s,
        StatusCode::CONFLICT,
        "geänderter Startwert bei vergebener Nummer → 409"
    );
    let (s, _) = einstellungen_put(&app, &admin, id, json!({ "etb_nummer_praefix": "EB-" })).await;
    assert_eq!(
        s,
        StatusCode::CONFLICT,
        "geändertes Präfix bei vergebener Nummer → 409"
    );

    // Freier Auftrags-Kreis bleibt änderbar (Kreise sind getrennt).
    let (s, _) = einstellungen_put(&app, &admin, id, json!({ "auftrag_nummer_start": 7 })).await;
    assert_eq!(
        s,
        StatusCode::OK,
        "anderer (freier) Nummernkreis bleibt setzbar"
    );

    // XOR: unveränderter ETB-Wert (weiterhin null) sperrt sich NICHT selbst aus.
    let (s, _) = einstellungen_put(
        &app,
        &admin,
        id,
        json!({ "etb_nummer_praefix": null, "etb_nummer_start": null, "zeitdarstellung": "datum_uhrzeit" }),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::OK,
        "unveränderter Vollersatz-PUT darf trotz Freeze durch"
    );
}

#[tokio::test]
async fn einstellungen_freeze_ist_org_isoliert() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, ea) = einsatz_anlegen(&app, &admin, "Lage A").await;
    let (_, eb) = einsatz_anlegen(&app, &admin, "Lage B").await;
    let id_a = ea["id"].as_i64().unwrap();
    let id_b = eb["id"].as_i64().unwrap();

    // Einträge NUR im fremden Einsatz B.
    etb_eintrag_direkt(&pool, id_b).await;
    auftrag_direkt(&pool, id_b).await;

    // Einsatz A bleibt frei — Freeze ist strikt per einsatz_id.
    let (_, v) = einstellungen_get(&app, &admin, id_a).await;
    assert_eq!(v["etb_nummer_eingefroren"], false);
    assert_eq!(v["auftrag_nummer_eingefroren"], false);
    let (s, _) = einstellungen_put(&app, &admin, id_a, json!({ "etb_nummer_start": 5 })).await;
    assert_eq!(
        s,
        StatusCode::OK,
        "fremder Einsatz mit Einträgen darf A nicht einfrieren"
    );
}

#[tokio::test]
async fn einstellungen_get_enthalt_org_defaults() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, einsatz) = einsatz_anlegen(&app, &admin, "Lage").await;
    let id = einsatz["id"].as_i64().unwrap();
    let org_id = einsatz["org_id"].as_i64().unwrap();

    // Org-Default setzen: zeitzone = Europe/Berlin für die korrekte org_id.
    sqlx::query(
        "INSERT INTO org_einstellungen (org_id, zeitzone) VALUES (?, ?) \
         ON CONFLICT(org_id) DO UPDATE SET zeitzone = excluded.zeitzone",
    )
    .bind(org_id)
    .bind("Europe/Berlin")
    .execute(&pool)
    .await
    .unwrap();

    // Einsatz-zeitzone bleibt NULL (kein Override gesetzt).
    let (status, v) = einstellungen_get(&app, &admin, id).await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        v["zeitzone"].is_null(),
        "Einsatz-Override zeitzone muss null sein, war: {:?}",
        v["zeitzone"]
    );
    assert_eq!(
        v["org_defaults"]["zeitzone"], "Europe/Berlin",
        "Org-Default zeitzone muss unter org_defaults erscheinen"
    );
}

// ---------- LFH-306: Teil-PATCH der Kopfdaten mit Tri-State ----------

/// Setzt alle zwölf Kopffelder auf distinkte Werte; liefert die id.
async fn einsatz_mit_vollen_kopfdaten(app: &axum::Router, admin: &str) -> i64 {
    let (_, json) = einsatz_anlegen(app, admin, "Alt").await;
    let id = json["id"].as_i64().unwrap();
    let mut body = basis_kopf("Lage Nord");
    body["stichwort"] = json!("H1");
    body["einsatzart"] = json!("uebung");
    body["leitstellen_nr"] = json!("LS-42");
    body["einsatzort"] = json!("Hauptstraße 1");
    body["einsatzort_lat"] = json!(52.5);
    body["einsatzort_lon"] = json!(13.4);
    body["meldende_stelle"] = json!("Leitstelle Mitte");
    body["sachverhalt"] = json!("Meldebild");
    body["anzahl_betroffene_initial"] = json!(5);
    body["begonnen_at"] = json!("2026-05-20 10:00:00");
    let (status, _) = patch_kopf(app, admin, id, body).await;
    assert_eq!(status, StatusCode::OK);
    id
}

/// **Der unterscheidende Test der Route.** Der Marker-Verschiebe-Aufruf der Lagekarte
/// sendet nur noch lat/lon — die übrigen zehn Felder müssen unangetastet bleiben.
/// Unter dem alten Vollersatz war dieser Request gar nicht möglich (fehlende Pflichtfelder
/// → Deserialisierungsfehler), und der Read-Modify-Write-Ersatz schrieb den veralteten
/// Kopfstand des Clients zurück — inklusive der PII-Felder `sachverhalt`/`meldende_stelle`.
#[tokio::test]
async fn patch_nur_koordinate_laesst_die_uebrigen_felder_stehen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_mit_vollen_kopfdaten(&app, &admin).await;

    let (status, a) = patch_kopf(
        &app,
        &admin,
        id,
        json!({"einsatzort_lat": 48.1, "einsatzort_lon": 11.6}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(a["einsatzort_lat"], 48.1);
    assert_eq!(a["einsatzort_lon"], 11.6);
    assert_eq!(a["bezeichnung"], "Lage Nord");
    assert_eq!(a["stichwort"], "H1");
    assert_eq!(a["einsatzart"], "uebung");
    assert_eq!(a["leitstellen_nr"], "LS-42");
    assert_eq!(a["einsatzort"], "Hauptstraße 1");
    assert_eq!(a["meldende_stelle"], "Leitstelle Mitte");
    assert_eq!(a["sachverhalt"], "Meldebild");
    assert_eq!(a["anzahl_betroffene_initial"], 5);
    assert_eq!(a["begonnen_at"], "2026-05-20 10:00:00");
    let nr = a["einsatznummer_intern"].as_str().unwrap();
    assert!(
        nr.starts_with("E-") && nr.ends_with("-0001"),
        "Systemnummer bleibt: {nr}"
    );
}

/// Grenzt gegen den vorigen ab: `null` leert genau die gesendeten Felder — und trennt die
/// drei Ortsfelder voneinander (`einsatzort` weg, Koordinate bleibt).
#[tokio::test]
async fn patch_einsatzort_null_loescht_ort_aber_nicht_koordinate() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_mit_vollen_kopfdaten(&app, &admin).await;

    let (status, a) = patch_kopf(&app, &admin, id, json!({"einsatzort": null})).await;
    assert_eq!(status, StatusCode::OK);
    assert!(a["einsatzort"].is_null());
    assert_eq!(a["einsatzort_lat"], 52.5, "Koordinate unberührt");
    assert_eq!(a["einsatzort_lon"], 13.4);
    assert_eq!(a["sachverhalt"], "Meldebild", "PII-Nachbarfeld unberührt");
}

/// Statuscode-Konvention (LFH-305): vorhandenes-aber-leeres Pflichtfeld → 400, absentes
/// geht durch. Der Kontrast ist die Aussage.
#[tokio::test]
async fn patch_leere_bezeichnung_ist_400_ohne_bezeichnung_bleibt_sie_stehen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_mit_vollen_kopfdaten(&app, &admin).await;

    assert_eq!(
        patch_kopf(&app, &admin, id, json!({"bezeichnung": "   "}))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    // Unbekannte Einsatzart bleibt 400 — aber nur, wenn das Feld gesendet wurde.
    assert_eq!(
        patch_kopf(&app, &admin, id, json!({"einsatzart": "quatsch"}))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    let (status, a) = patch_kopf(&app, &admin, id, json!({"stichwort": "H2"})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(a["bezeichnung"], "Lage Nord");
    assert_eq!(a["einsatzart"], "uebung");
    assert_eq!(a["stichwort"], "H2");
}

/// `begonnen_at` war das einzige NOT-NULL-Pflichtfeld ohne Default: ohne das Feld gab es
/// vorher einen Deserialisierungsfehler. Jetzt ist absent legal — und die Alarmzeit darf
/// dabei NICHT auf 'now' springen.
#[tokio::test]
async fn patch_ohne_begonnen_at_behaelt_die_alarmzeit() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_mit_vollen_kopfdaten(&app, &admin).await;

    let (status, a) = patch_kopf(&app, &admin, id, json!({"stichwort": "H2"})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(a["begonnen_at"], "2026-05-20 10:00:00");
}

/// Der Vollbody-Weg bleibt unverändert gültig: `EinsatzdatenPage` speichert bewusst alle
/// Kopffelder atomar, und ein explizites `null` muss dort weiterhin leeren.
#[tokio::test]
async fn vollbody_patch_verhaelt_sich_weiter_wie_vollersatz() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_mit_vollen_kopfdaten(&app, &admin).await;

    let (status, a) = patch_kopf(&app, &admin, id, basis_kopf("Zurückgesetzt")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(a["bezeichnung"], "Zurückgesetzt");
    assert_eq!(a["einsatzart"], "realeinsatz");
    assert!(a["stichwort"].is_null());
    assert!(a["leitstellen_nr"].is_null());
    assert!(a["einsatzort"].is_null());
    assert!(a["einsatzort_lat"].is_null());
    assert!(a["meldende_stelle"].is_null());
    assert!(a["sachverhalt"].is_null());
    assert!(a["anzahl_betroffene_initial"].is_null());
    assert_eq!(a["begonnen_at"], "2026-05-25 08:00:00");
}

/// Legt einen Einsatz mit frei gewähltem Rumpf an (LFH-332 · B4).
async fn einsatz_anlegen_roh(app: &axum::Router, cookie: &str, body: Value) -> (StatusCode, Value) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/incidents")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, cookie.to_string())
                .body(Body::from(body.to_string()))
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

#[tokio::test]
async fn anlegen_nimmt_einsatzart_und_alarmzeit() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let (status, a) = einsatz_anlegen_roh(
        &app,
        &admin,
        json!({
            "bezeichnung": "Übung Nordwind",
            "stichwort": "MANV",
            "einsatzart": "uebung",
            "begonnen_at": "2026-05-25T08:00:00Z",
        }),
    )
    .await;

    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(a["einsatzart"], "uebung");
    assert_eq!(a["stichwort"], "MANV");
    assert_eq!(a["begonnen_at"], "2026-05-25 08:00:00");
}

#[tokio::test]
async fn anlegen_ohne_die_neuen_felder_behaelt_die_db_defaults() {
    // Der Beleg dafür, dass die beiden COALESCE im INSERT greifen: beide Spalten
    // sind NOT NULL mit Default — ein gebundenes NULL hätte die Bedingung verletzt,
    // und der alte Aufrufweg (nur Bezeichnung) muss unverändert durchgehen.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let (status, a) = einsatz_anlegen(&app, &admin, "Schlichte Lage").await;

    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(a["einsatzart"], "realeinsatz");
    // `is_null()` allein wäre wertblind: die Spalte ist NOT NULL, also kann dort
    // niemals `null` stehen — die Zeile wäre auch dann grün, wenn COALESCE einen
    // Unsinnswert einsetzte. Geprüft wird deshalb der WERT: der DB-Default ist
    // `datetime('now')` in UTC, die Alarmzeit muss also im selben Format vorliegen
    // und höchstens ein paar Minuten alt sein.
    let begonnen = a["begonnen_at"]
        .as_str()
        .expect("begonnen_at ist ein String");
    let gesetzt = chrono::NaiveDateTime::parse_from_str(begonnen, "%Y-%m-%d %H:%M:%S")
        .expect("begonnen_at im SQLite-Format");
    let jetzt = chrono::Utc::now().naive_utc();
    assert!(
        (jetzt - gesetzt).num_minutes().abs() <= 5,
        "begonnen_at {begonnen} liegt nicht bei jetzt ({jetzt})"
    );
}

#[tokio::test]
async fn anlegen_mit_unbekannter_einsatzart_ist_400() {
    // Statuscode-Konvention: das Feld scheitert für sich (unbekannter Enum-Wert),
    // nicht am Zusammenhang → 400. Dieselbe Linie wie im Kopfdaten-PATCH.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let (status, _) = einsatz_anlegen_roh(
        &app,
        &admin,
        json!({ "bezeichnung": "Krumme Lage", "einsatzart": "grossschadenslage" }),
    )
    .await;

    assert_eq!(status, StatusCode::BAD_REQUEST);
}

// --- LFH-23: Sperre der regulären Routen und Frist-PUT an Tombstones ---

/// Abgeschlossener Einsatz des Admins mit gesetzter Frist (per SQL).
async fn abgeschlossen_mit(
    app: &axum::Router,
    pool: &SqlitePool,
    admin: &str,
    retention_bis: &str,
) -> i64 {
    let (_, e) = einsatz_anlegen(app, admin, "Lage").await;
    let id = e["id"].as_i64().unwrap();
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(format!("/api/incidents/{id}/close"))
                .header(header::COOKIE, admin.to_string())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    sqlx::query("UPDATE einsatz SET retention_bis = ? WHERE id = ?")
        .bind(retention_bis)
        .bind(id)
        .execute(pool)
        .await
        .unwrap();
    id
}

#[tokio::test]
async fn abgelaufene_frist_ohne_tombstone_sperrt_admin_ueberall_403() {
    // LFH-23 (design.md D2): die ZWEITE Sperrvariante — Frist abgelaufen, noch nicht
    // vorgemerkt. Der Archiv-Namensraum öffnet daran nichts: auch der System-Admin bekommt
    // auf Detail, ETB, Personen, Anhängen und Live 403.
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = abgeschlossen_mit(&app, &pool, &admin, "2026-01-01 00:00:00").await;
    let aid: i64 = sqlx::query_scalar(
        "INSERT INTO anhang (einsatz_id, dateiname, mime, groesse, sha256, daten, hochgeladen_von) \
         VALUES (?, 'foto.jpg', 'image/jpeg', 3, 'deadbeef', X'414243', 1) RETURNING id",
    )
    .bind(id)
    .fetch_one(&pool)
    .await
    .unwrap();
    let g: Option<String> = sqlx::query_scalar("SELECT geloescht_at FROM einsatz WHERE id = ?")
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(g, None, "Vorbedingung: kein Tombstone");
    for uri in [
        format!("/api/incidents/{id}"),
        format!("/api/incidents/{id}/etb"),
        format!("/api/incidents/{id}/persons"),
        format!("/api/incidents/{id}/attachments/{aid}"),
        format!("/api/incidents/{id}/live"),
    ] {
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(&uri)
                    .header(header::COOKIE, admin.clone())
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(
            resp.status(),
            StatusCode::FORBIDDEN,
            "{uri} gesperrt (Admin)"
        );
    }
}

/// UTC im DB-Format, `tage` vor jetzt.
fn vor_tagen(tage: i64) -> String {
    (chrono::Utc::now() - chrono::Duration::days(tage))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string()
}

async fn frist_stand(pool: &SqlitePool, id: i64) -> (Option<String>, Option<String>, i64) {
    let (frist, g): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT retention_bis, geloescht_at FROM einsatz WHERE id = ?")
            .bind(id)
            .fetch_one(pool)
            .await
            .unwrap();
    let etb: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap();
    (frist, g, etb)
}

#[tokio::test]
async fn aufbewahrungsfrist_vorgemerkt_ist_422_und_aendert_nichts() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = abgeschlossen_mit(&app, &pool, &admin, "2026-01-01 00:00:00").await;
    // Echte Vormerkung INNERHALB der Karenz, relativ zu jetzt — ein fester Zeitpunkt läge
    // irgendwann jenseits der 30 Tage und träfe dann `schwaerzung_ausstehend`.
    sqlx::query("UPDATE einsatz SET geloescht_at = ? WHERE id = ?")
        .bind(vor_tagen(1))
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let vorher = frist_stand(&pool, id).await;
    // Verlängern, Aufheben, bestätigte Verkürzung — alles 422, nichts ändert sich.
    for body in [
        json!({ "retention_bis": "2099-01-01 00:00:00" }),
        json!({ "retention_bis": null }),
        json!({ "retention_bis": "2025-01-01 00:00:00", "bestaetigt": true }),
    ] {
        let (status, v) = frist_setzen(&app, &admin, id, body.clone()).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{body}: {v}");
        assert!(
            v["error"]
                .as_str()
                .unwrap_or("")
                .contains("wiederherstellen"),
            "Text nennt das Wiederherstellen: {v}"
        );
    }
    assert_eq!(frist_stand(&pool, id).await, vorher);
}

#[tokio::test]
async fn aufbewahrungsfrist_vorgemerkt_unveraendert_ist_auch_422() {
    // Die Prüfung steht VOR dem frühen Rücksprung „unverändert → 200“.
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = abgeschlossen_mit(&app, &pool, &admin, "2026-01-01 00:00:00").await;
    // Echte Vormerkung INNERHALB der Karenz, relativ zu jetzt — ein fester Zeitpunkt läge
    // irgendwann jenseits der 30 Tage und träfe dann `schwaerzung_ausstehend`.
    sqlx::query("UPDATE einsatz SET geloescht_at = ? WHERE id = ?")
        .bind(vor_tagen(1))
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let (status, _) = frist_setzen(
        &app,
        &admin,
        id,
        json!({ "retention_bis": "2026-01-01 00:00:00" }),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn aufbewahrungsfrist_geschwaerzt_ist_409() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = abgeschlossen_mit(&app, &pool, &admin, "2026-01-01 00:00:00").await;
    sqlx::query(
        "UPDATE einsatz SET geloescht_at = '2026-01-02 00:00:00', \
            geschwaerzt_at = '2026-02-02 00:00:00' WHERE id = ?",
    )
    .bind(id)
    .execute(&pool)
    .await
    .unwrap();
    let vorher = frist_stand(&pool, id).await;
    for body in [
        json!({ "retention_bis": "2099-01-01 00:00:00" }),
        json!({ "retention_bis": "2026-01-01 00:00:00" }),
    ] {
        let (status, v) = frist_setzen(&app, &admin, id, body.clone()).await;
        assert_eq!(status, StatusCode::CONFLICT, "{body}: {v}");
    }
    assert_eq!(frist_stand(&pool, id).await, vorher);
}

#[tokio::test]
async fn aufbewahrungsfrist_antwort_traegt_an_gesperrtem_einsatz_keinen_kopf_pii() {
    // LFH-23 (Review): der Frist-PUT hat bewusst kein Lesegate, damit eine abgelaufene Frist
    // reaktiv verlängert werden kann. Seine Antwort darf an einem gesperrten Einsatz aber nicht
    // Einsatzort, Koordinate, meldende Stelle und Sachverhalt ausliefern — auch nicht über den
    // frühen Rücksprung bei unveränderter Frist.
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = abgeschlossen_mit(&app, &pool, &admin, "2026-01-01 00:00:00").await;
    sqlx::query(
        "UPDATE einsatz SET einsatzort = 'Marktplatz-GEHEIM', einsatzort_lat = 50.1, \
            einsatzort_lon = 8.6, meldende_stelle = 'Anrufer-GEHEIM', sachverhalt = 'SV-GEHEIM' \
         WHERE id = ?",
    )
    .bind(id)
    .execute(&pool)
    .await
    .unwrap();
    // LLH-1168: der Name des Einsatzleiters ist Kopf-PII derselben Art (design.md D3).
    sqlx::query(
        "INSERT INTO einsatz_fuehrungsstelle (einsatz_id, einsatzleiter_art, einsatzleiter_name, \
            einsatzleiter_seit) VALUES (?, 'extern', 'EL-GEHEIM', '2026-01-01 00:00:00')",
    )
    .bind(id)
    .execute(&pool)
    .await
    .unwrap();
    for body in [
        json!({ "retention_bis": "2026-01-01 00:00:00" }),
        json!({ "retention_bis": "2025-06-01 00:00:00", "bestaetigt": true }),
    ] {
        let (status, v) = frist_setzen(&app, &admin, id, body.clone()).await;
        assert_eq!(status, StatusCode::OK, "{body}: {v}");
        assert!(!v.to_string().contains("GEHEIM"), "{body}: {v}");
    }
    // Wird der Einsatz durch die neue Frist wieder lesbar, trägt die Antwort den vollen Kopf.
    let (status, v) = frist_setzen(
        &app,
        &admin,
        id,
        json!({ "retention_bis": "2099-01-01 00:00:00" }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(v["einsatzort"], "Marktplatz-GEHEIM");
    assert_eq!(v["einsatzleiter"]["name"], "EL-GEHEIM");
}

#[tokio::test]
async fn aufbewahrungsfrist_nach_karenz_ist_409_und_aendert_nichts() {
    // Karenz abgelaufen, noch nicht geschwärzt (`schwaerzung_ausstehend`): auch das
    // Wiederherstellen ist dort 409, ein Hinweis darauf wäre ein Weg, den es nicht mehr gibt.
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = abgeschlossen_mit(&app, &pool, &admin, "2026-01-01 00:00:00").await;
    sqlx::query("UPDATE einsatz SET geloescht_at = ? WHERE id = ?")
        .bind(vor_tagen(31))
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
    let vorher = frist_stand(&pool, id).await;
    for body in [
        json!({ "retention_bis": "2099-01-01 00:00:00" }),
        json!({ "retention_bis": "2026-01-01 00:00:00" }),
    ] {
        let (status, v) = frist_setzen(&app, &admin, id, body.clone()).await;
        assert_eq!(status, StatusCode::CONFLICT, "{body}: {v}");
        assert!(
            !v["error"]
                .as_str()
                .unwrap_or("")
                .contains("wiederherstellen"),
            "kein Verweis auf einen geschlossenen Weg: {v}"
        );
    }
    assert_eq!(frist_stand(&pool, id).await, vorher);
}

// ---------- LFH-1175: Koordinate des Einsatzorts prüfen, Einsatzort beim Anlegen ----------

/// Wie [`einsatz_anlegen`], aber mit beliebigem Body.
async fn einsatz_anlegen_json(
    app: &axum::Router,
    cookie: &str,
    body: Value,
) -> (StatusCode, Value) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/incidents")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, cookie.to_string())
                .body(Body::from(body.to_string()))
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

/// Spec `ortsfeld`, „Koordinate des Einsatzorts wird geprüft“: Bereich ist 400 (das Feld für
/// sich), ein halbes Paar 422 (Zusammenhang). Nichts davon ändert den Einsatz.
#[tokio::test]
async fn patch_prueft_bereich_und_paar_der_koordinate() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let id = einsatz_mit_vollen_kopfdaten(&app, &admin).await;

    for (body, erwartet) in [
        (
            json!({"einsatzort_lat": 91.0, "einsatzort_lon": 10.0}),
            StatusCode::BAD_REQUEST,
        ),
        (
            json!({"einsatzort_lat": 51.0, "einsatzort_lon": -180.5}),
            StatusCode::BAD_REQUEST,
        ),
        (
            json!({"einsatzort_lon": 10.0}),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (
            json!({"einsatzort_lat": 51.0}),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (
            json!({"einsatzort_lat": 51.0, "einsatzort_lon": null}),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (
            json!({"einsatzort_lat": null, "einsatzort_lon": 10.0}),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
    ] {
        let (status, json) = patch_kopf(&app, &admin, id, body.clone()).await;
        assert_eq!(status, erwartet, "{body}: {json}");
        assert!(json["error"].is_string(), "{json}");
    }
    let (_, a) = patch_kopf(&app, &admin, id, json!({})).await;
    assert_eq!(a["einsatzort_lat"], 52.5, "unverändert");
    assert_eq!(a["einsatzort_lon"], 13.4);

    // Das Paar aus `null` leert, Grenzwerte gelten.
    let (status, a) = patch_kopf(
        &app,
        &admin,
        id,
        json!({"einsatzort_lat": null, "einsatzort_lon": null}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(a["einsatzort_lat"].is_null() && a["einsatzort_lon"].is_null());
    let (status, _) = patch_kopf(
        &app,
        &admin,
        id,
        json!({"einsatzort_lat": -90.0, "einsatzort_lon": 180.0}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
}

/// Spec `ortsfeld`, „Einsatzort beim Anlegen“: Treffer, Freitext, leer.
#[tokio::test]
async fn anlegen_nimmt_den_einsatzort_an() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let (status, a) = einsatz_anlegen_json(
        &app,
        &admin,
        json!({
            "bezeichnung": "Mit Treffer",
            "einsatzort": "  Bahnhofstraße 1, 12345 Musterstadt ",
            "einsatzort_lat": 51.1,
            "einsatzort_lon": 10.4
        }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{a}");
    assert_eq!(a["einsatzort"], "Bahnhofstraße 1, 12345 Musterstadt");
    assert_eq!(a["einsatzort_lat"], 51.1);
    assert_eq!(a["einsatzort_lon"], 10.4);

    let (status, a) = einsatz_anlegen_json(
        &app,
        &admin,
        json!({"bezeichnung": "Freitext", "einsatzort": "Waldweg hinter Sportplatz"}),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{a}");
    assert_eq!(a["einsatzort"], "Waldweg hinter Sportplatz");
    assert!(a["einsatzort_lat"].is_null());

    let (status, a) = einsatz_anlegen_json(
        &app,
        &admin,
        json!({"bezeichnung": "Leer", "einsatzort": "  "}),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{a}");
    assert!(a["einsatzort"].is_null());
    assert!(a["einsatzort_lat"].is_null());
}

#[tokio::test]
async fn anlegen_prueft_die_koordinate() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    for (body, erwartet) in [
        (
            json!({"bezeichnung": "X", "einsatzort_lat": 91.0, "einsatzort_lon": 10.0}),
            StatusCode::BAD_REQUEST,
        ),
        (
            json!({"bezeichnung": "X", "einsatzort_lat": 51.0}),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
    ] {
        let (status, json) = einsatz_anlegen_json(&app, &admin, body.clone()).await;
        assert_eq!(status, erwartet, "{body}: {json}");
    }
    let (_, liste) = {
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/incidents")
                    .header(header::COOKIE, admin.clone())
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let s = resp.status();
        let b = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        (s, serde_json::from_slice::<Value>(&b).unwrap())
    };
    assert_eq!(liste.as_array().unwrap().len(), 0, "nichts angelegt");
}

/// `src/AGENTS.md`, Eingabegrenzen und Statuscode-Konvention: der Einsatzort hat eine Grenze
/// (`einsatz::EINSATZORT_MAX`), und ein Feld, das für sich scheitert, ist 400 vor jedem 422 des
/// Zusammenhangs.
#[tokio::test]
async fn einsatzort_grenze_und_400_vor_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let zu_lang = "x".repeat(lifeline_hub::einsatz::EINSATZORT_MAX + 1);

    let (status, json) = einsatz_anlegen_json(
        &app,
        &admin,
        json!({"bezeichnung": "Zu lang", "einsatzort": zu_lang}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{json}");

    let id = einsatz_mit_vollen_kopfdaten(&app, &admin).await;
    for body in [
        json!({ "einsatzort": zu_lang }),
        // Ein halbes Paar, dessen Wert schon für sich außerhalb liegt: 400, nicht 422.
        json!({ "einsatzort_lat": 91.0 }),
        // Ein halbes Paar neben einem für sich kaputten Feld: das Feld zuerst.
        json!({ "einsatzort_lat": 51.0, "begonnen_at": "kaputt" }),
    ] {
        let (status, json) = patch_kopf(&app, &admin, id, body.clone()).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}: {json}");
    }
    // Genau an der Grenze geht es.
    let (status, _) = patch_kopf(
        &app,
        &admin,
        id,
        json!({ "einsatzort": "x".repeat(lifeline_hub::einsatz::EINSATZORT_MAX) }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
}
