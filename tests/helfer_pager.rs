//! Helfer-App Stufe 2 (Pager, Spec `docs/superpowers/specs/2026-11-25-c19brpvf-helfer-pager-design.md`,
//! ADR-0111): Aufträge an die Helfer-App, Quittung, Push-Anmeldung und Zustellung.

use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::common;
use common::{anfrage_json, einsatz_anlegen, login_cookie};

// ---------- Aufbau ----------

/// Antwort eines Gerätewegs.
struct Antwort {
    status: StatusCode,
    body: Value,
}

/// Anfrage mit einem Gerätecookie (oder ohne).
async fn geraet(
    app: &axum::Router,
    methode: &str,
    uri: &str,
    cookie: Option<&str>,
    body: Option<Value>,
) -> (Antwort, Option<String>) {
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
    (
        Antwort {
            status,
            body: serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        },
        cookie,
    )
}

/// Ein Einsatz mit Ortung, zwei Einheiten, einem Fahrzeug, einem Abschnitt und einer Einladung.
pub struct Lage {
    pub app: axum::Router,
    pub pool: sqlx::SqlitePool,
    pub live: lifeline_hub::live::LiveHub,
    pub admin: String,
    pub einsatz: i64,
    pub einheit: i64,
    pub einheit_f: i64,
    pub fahrzeug: i64,
    pub abschnitt: i64,
    pub code: String,
}

pub async fn lage() -> Lage {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    lage_auf(app, pool, live).await
}

pub async fn lage_auf(
    app: axum::Router,
    pool: sqlx::SqlitePool,
    live: lifeline_hub::live::LiveHub,
) -> Lage {
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        "/api/org-settings",
        &admin,
        Some(&json!({"ortung_im_einsatz": true, "ortung_personen": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let einheit = common::einheit_bilden(&app, &admin, einsatz, "San-Trupp 2").await;
    let einheit_f = common::einheit_bilden(&app, &admin, einsatz, "San-Trupp 3").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles"),
        &admin,
        Some(&json!({"adhoc": {"funkrufname": "Rotkreuz 10/83-1", "fahrzeugtyp": "RTW"}})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let fahrzeug = v["id"].as_i64().unwrap();
    let abschnitt: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES (?, 'Nord') RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/helpers/invitations"),
        &admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let code = v["code"].as_str().unwrap().to_string();
    Lage {
        app,
        pool,
        live,
        admin,
        einsatz,
        einheit,
        einheit_f,
        fahrzeug,
        abschnitt,
        code,
    }
}

/// Meldet einen Helfer an (unbestätigt); liefert Kennung der Kopplung und Cookie.
pub async fn anmelden(l: &Lage, kind: &str, id: i64, name: &str) -> (i64, String) {
    let (a, cookie) = geraet(
        &l.app,
        "POST",
        "/api/devices/helpers/redeem",
        None,
        Some(json!({
            "code": l.code,
            "display_name": name,
            "target": {"kind": kind, "id": id},
            "track_person": true,
        })),
    )
    .await;
    assert_eq!(a.status, StatusCode::CREATED, "{}", a.body);
    let gid: i64 = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung WHERE ansicht = 'helfer' ORDER BY id DESC LIMIT 1",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    (gid, cookie.unwrap())
}

/// Bestätigt einen Helfer (ohne Ortungsrolle, optional mit Person) an dem Ziel, das er gewählt
/// hat, wie der Dialog der Leitung (`expected_target`, LLH-2194).
pub async fn bestaetigen(l: &Lage, gid: i64, person: Option<i64>) {
    let (einheit, fahrzeug): (Option<i64>, Option<i64>) =
        sqlx::query_as("SELECT einheit_id, fahrzeug_id FROM geraet_kopplung WHERE id = ?")
            .bind(gid)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    let gesehen = match (einheit, fahrzeug) {
        (Some(id), _) => json!({"kind": "unit", "id": id}),
        (None, Some(id)) => json!({"kind": "vehicle", "id": id}),
        (None, None) => panic!("Helfer ohne Ziel"),
    };
    let mut body = json!({"is_tracker": false, "expected_target": gesehen});
    if let Some(p) = person {
        body["person_id"] = json!(p);
    }
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/helpers/{gid}/confirm", l.einsatz),
        &l.admin,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// Ein bestätigter Helfer; liefert Kennung der Kopplung und Cookie.
pub async fn helfer(l: &Lage, kind: &str, id: i64, name: &str) -> (i64, String) {
    let (gid, cookie) = anmelden(l, kind, id, name).await;
    bestaetigen(l, gid, None).await;
    (gid, cookie)
}

/// Erteilt einen Auftrag an die Empfänger; liefert ID und Antwort.
pub async fn erteilen(l: &Lage, text: &str, empfaenger: Value) -> (i64, Value) {
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/tasks", l.einsatz),
        &l.admin,
        Some(&json!({"auftrag_text": text, "empfaenger": empfaenger})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    (v["id"].as_i64().unwrap(), v)
}

fn an_einheit(id: i64) -> Value {
    json!({"empfaenger_typ": "einheit", "einheit_id": id})
}

/// Die Aufträge der Helfer-App.
async fn meine_auftraege(l: &Lage, cookie: &str) -> Antwort {
    geraet(&l.app, "GET", "/api/devices/me/tasks", Some(cookie), None)
        .await
        .0
}

async fn quittieren(l: &Lage, cookie: &str, auftrag: i64, empf: i64) -> Antwort {
    geraet(
        &l.app,
        "POST",
        &format!("/api/devices/me/tasks/{auftrag}/recipients/{empf}/acknowledge"),
        Some(cookie),
        None,
    )
    .await
    .0
}

fn texte(a: &Antwort) -> Vec<String> {
    a.body["tasks"]
        .as_array()
        .unwrap_or_else(|| panic!("{}", a.body))
        .iter()
        .map(|t| t["text"].as_str().unwrap().to_string())
        .collect()
}

/// Empfängerzeile des Auftrags `auftrag` an `einheit_id`.
async fn zeile(pool: &sqlx::SqlitePool, auftrag: i64) -> i64 {
    sqlx::query_scalar("SELECT id FROM auftrag_empfaenger WHERE auftrag_id = ? ORDER BY id")
        .bind(auftrag)
        .fetch_one(pool)
        .await
        .unwrap()
}

// ---------- Aufträge lesen ----------

#[tokio::test]
async fn bestaetigter_helfer_sieht_auftraege_an_seine_einheit() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    erteilen(&l, "An E", json!([an_einheit(l.einheit)])).await;
    erteilen(&l, "An F", json!([an_einheit(l.einheit_f)])).await;
    erteilen(
        &l,
        "An Abschnitt",
        json!([{"empfaenger_typ": "abschnitt", "abschnitt_id": l.abschnitt}]),
    )
    .await;
    let a = meine_auftraege(&l, &cookie).await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    assert_eq!(texte(&a), vec!["An E"]);
    let r = &a.body["tasks"][0]["recipients"][0];
    assert_eq!(r["kind"], "unit", "{r}");
    assert!(r["acknowledged_at"].is_null(), "{r}");
}

#[tokio::test]
async fn helfer_mit_fahrzeug_sieht_auftraege_ans_fahrzeug() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "vehicle", l.fahrzeug, "RTW").await;
    erteilen(
        &l,
        "An RTW",
        json!([{"empfaenger_typ": "fahrzeug", "fahrzeug_id": l.fahrzeug}]),
    )
    .await;
    erteilen(&l, "An E", json!([an_einheit(l.einheit)])).await;
    let a = meine_auftraege(&l, &cookie).await;
    assert_eq!(texte(&a), vec!["An RTW"]);
    assert_eq!(a.body["tasks"][0]["recipients"][0]["kind"], "vehicle");
}

#[tokio::test]
async fn zugeordnete_person_sieht_auftrag_an_sich() {
    let l = lage().await;
    let person = common::stammpersonal_disponieren(&l.app, &l.admin, l.einsatz, "Erika M.").await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit_f, "Erika").await;
    bestaetigen(&l, gid, Some(person)).await;
    erteilen(
        &l,
        "An Erika",
        json!([{"empfaenger_typ": "person", "person_id": person}]),
    )
    .await;
    let a = meine_auftraege(&l, &cookie).await;
    assert_eq!(texte(&a), vec!["An Erika"]);
    assert_eq!(a.body["tasks"][0]["recipients"][0]["kind"], "person");
}

#[tokio::test]
async fn unbestaetigter_helfer_bekommt_403() {
    let l = lage().await;
    let (_, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let a = meine_auftraege(&l, &cookie).await;
    assert_eq!(a.status, StatusCode::FORBIDDEN, "{}", a.body);
    assert_eq!(a.body["reason"], "not_confirmed", "{}", a.body);
}

#[tokio::test]
async fn neueste_auftraege_zuerst_aufgehobene_bleiben_markiert() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (alt, _) = erteilen(&l, "Alt", json!([an_einheit(l.einheit)])).await;
    sqlx::query("UPDATE auftrag SET erteilt_at = datetime('now', '-5 minutes') WHERE id = ?")
        .bind(alt)
        .execute(&l.pool)
        .await
        .unwrap();
    let (neu, _) = erteilen(&l, "Neu", json!([an_einheit(l.einheit)])).await;
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/tasks/{neu}/void", l.einsatz),
        &l.admin,
        Some(&json!({"grund": "erledigt sich"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let a = meine_auftraege(&l, &cookie).await;
    assert_eq!(texte(&a), vec!["Neu", "Alt"]);
    assert!(a.body["tasks"][0]["cancelled_at"].is_string(), "{}", a.body);
    assert!(a.body["tasks"][1]["cancelled_at"].is_null(), "{}", a.body);
}

// ---------- Quittung ----------

#[tokio::test]
async fn quittung_aus_der_app_schreibt_die_empfaengerzeile() {
    let l = lage().await;
    let (gid, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let empf = zeile(&l.pool, auftrag).await;
    let a = quittieren(&l, &cookie, auftrag, empf).await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    assert_eq!(a.body["text"], "Zelt 3");
    assert!(
        a.body["recipients"][0]["acknowledged_at"].is_string(),
        "{}",
        a.body
    );
    assert_eq!(a.body["recipients"][0]["acknowledged_by"], "Max M.");
    let (von, konto): (Option<i64>, i64) = sqlx::query_as(
        "SELECT ae.quittiert_von_id, gk.benutzer_id FROM auftrag_empfaenger ae, geraet_kopplung gk \
         WHERE ae.id = ? AND gk.id = ?",
    )
    .bind(empf)
    .bind(gid)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(von, Some(konto));
    let quittiert: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung WHERE art = 'auftrag_quittiert'")
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert_eq!(quittiert, 1, "der Ersteller erfährt die Quittung");
}

/// Auch ein Schritt aus der App ist eine Handlung am Auftrag: wer ihn übernommen hat, behält ihn
/// weitere 15 Minuten (LLH-2662, die übrigen Schreibwege in `tests/uebernahme_ablauf.rs`).
#[tokio::test]
async fn schritte_aus_der_app_setzen_die_frist_der_uebernahme_neu() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/takeovers", l.einsatz),
        &l.admin,
        Some(&json!({"reference_type": "auftrag", "reference_id": auftrag})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let empf = zeile(&l.pool, auftrag).await;
    for schritt in ["acknowledge", "accept", "complete"] {
        let knapp = (chrono::Utc::now() + chrono::Duration::minutes(2))
            .format("%Y-%m-%d %H:%M:%S")
            .to_string();
        sqlx::query("UPDATE uebernahme SET frist_at = ?")
            .bind(&knapp)
            .execute(&l.pool)
            .await
            .unwrap();
        let pfad = format!("/api/devices/me/tasks/{auftrag}/recipients/{empf}/{schritt}");
        let (a, _) = geraet(&l.app, "POST", &pfad, Some(&cookie), Some(json!({}))).await;
        assert_eq!(a.status, StatusCode::OK, "{schritt}: {}", a.body);
        let frist: String = sqlx::query_scalar("SELECT frist_at FROM uebernahme")
            .fetch_one(&l.pool)
            .await
            .unwrap();
        assert!(frist > knapp, "{schritt}: {frist} statt später als {knapp}");
    }
}

#[tokio::test]
async fn fremde_zeile_ist_404() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (auftrag, _) = erteilen(&l, "An F", json!([an_einheit(l.einheit_f)])).await;
    let empf = zeile(&l.pool, auftrag).await;
    let a = quittieren(&l, &cookie, auftrag, empf).await;
    assert_eq!(a.status, StatusCode::NOT_FOUND, "{}", a.body);
}

#[tokio::test]
async fn aufgehobener_auftrag_ist_422() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (auftrag, _) = erteilen(&l, "Weg", json!([an_einheit(l.einheit)])).await;
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/tasks/{auftrag}/void", l.einsatz),
        &l.admin,
        Some(&json!({"grund": "Lage geändert"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let empf = zeile(&l.pool, auftrag).await;
    let a = quittieren(&l, &cookie, auftrag, empf).await;
    assert_eq!(a.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", a.body);
}

#[tokio::test]
async fn zweiter_helfer_sieht_uebernommen_von() {
    let l = lage().await;
    let (_, h1) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (_, h2) = helfer(&l, "unit", l.einheit, "Lisa K.").await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let empf = zeile(&l.pool, auftrag).await;
    let erste = quittieren(&l, &h1, auftrag, empf).await;
    assert_eq!(erste.status, StatusCode::OK, "{}", erste.body);
    let zeit = erste.body["recipients"][0]["acknowledged_at"].clone();
    let zweite = quittieren(&l, &h2, auftrag, empf).await;
    assert_eq!(zweite.status, StatusCode::OK, "{}", zweite.body);
    assert_eq!(zweite.body["recipients"][0]["acknowledged_by"], "Max M.");
    assert_eq!(zweite.body["recipients"][0]["acknowledged_at"], zeit);
}

#[tokio::test]
async fn helfer_darf_nicht_die_auftraege_des_einsatzes() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (a, _) = geraet(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/tasks", l.einsatz),
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(a.status, StatusCode::FORBIDDEN, "{}", a.body);
}

// ---------- Push-Anmeldung ----------

fn push_body(token: &str) -> Value {
    json!({
        "registration_id": "0b7e4e0a-3c1d-4f2a-9a55-1d2f6a7c8e90",
        "token": token,
        "environment": "sandbox",
        "key": "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE",
    })
}

async fn push_anmelden(l: &Lage, cookie: &str, token: &str) -> Antwort {
    geraet(
        &l.app,
        "PUT",
        "/api/devices/me/push",
        Some(cookie),
        Some(push_body(token)),
    )
    .await
    .0
}

async fn push_token(pool: &sqlx::SqlitePool, gid: i64) -> Option<String> {
    sqlx::query_scalar("SELECT token FROM helfer_push_anmeldung WHERE kopplung_id = ?")
        .bind(gid)
        .fetch_optional(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn push_anmeldung_ersetzt_die_vorige() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let a = push_anmelden(&l, &cookie, "ab12").await;
    assert_eq!(a.status, StatusCode::NO_CONTENT, "{}", a.body);
    push_anmelden(&l, &cookie, "cd34").await;
    assert_eq!(push_token(&l.pool, gid).await.as_deref(), Some("cd34"));
    let (a, _) = geraet(
        &l.app,
        "DELETE",
        "/api/devices/me/push",
        Some(&cookie),
        None,
    )
    .await;
    assert_eq!(a.status, StatusCode::NO_CONTENT, "{}", a.body);
    assert_eq!(push_token(&l.pool, gid).await, None);
}

#[tokio::test]
async fn push_anmeldung_mit_kurzem_schluessel_ist_400() {
    let l = lage().await;
    let (_, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let mut body = push_body("ab12");
    body["key"] = json!("AQEB");
    let (a, _) = geraet(
        &l.app,
        "PUT",
        "/api/devices/me/push",
        Some(&cookie),
        Some(body),
    )
    .await;
    assert_eq!(a.status, StatusCode::BAD_REQUEST, "{}", a.body);
    let mut body = push_body("ab12");
    body["environment"] = json!("test");
    let (a, _) = geraet(
        &l.app,
        "PUT",
        "/api/devices/me/push",
        Some(&cookie),
        Some(body),
    )
    .await;
    assert_eq!(a.status, StatusCode::BAD_REQUEST, "{}", a.body);
}

/// Ein bestätigter Helfer mit Push-Anmeldung.
async fn helfer_mit_push(l: &Lage, name: &str) -> (i64, String) {
    let (gid, cookie) = helfer(l, "unit", l.einheit, name).await;
    let a = push_anmelden(l, &cookie, "ab12").await;
    assert_eq!(a.status, StatusCode::NO_CONTENT, "{}", a.body);
    (gid, cookie)
}

async fn leitung_post(l: &Lage, pfad: &str) {
    let (s, v) = anfrage_json(&l.app, "POST", pfad, &l.admin, Some(&json!({}))).await;
    assert_eq!(s, StatusCode::OK, "{pfad}: {v}");
}

#[tokio::test]
async fn push_anmeldung_endet_mit_dem_widerruf() {
    let l = lage().await;
    let (gid, _) = helfer_mit_push(&l, "Max M.").await;
    leitung_post(
        &l,
        &format!("/api/incidents/{}/helpers/{gid}/revoke", l.einsatz),
    )
    .await;
    assert_eq!(push_token(&l.pool, gid).await, None);
}

#[tokio::test]
async fn push_anmeldung_endet_mit_der_ablehnung() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    push_anmelden(&l, &cookie, "ab12").await;
    leitung_post(
        &l,
        &format!("/api/incidents/{}/helpers/{gid}/reject", l.einsatz),
    )
    .await;
    assert_eq!(push_token(&l.pool, gid).await, None);
}

#[tokio::test]
async fn push_anmeldung_endet_mit_dem_abmelden() {
    let l = lage().await;
    let (gid, cookie) = helfer_mit_push(&l, "Max M.").await;
    let (a, _) = geraet(&l.app, "POST", "/api/auth/logout", Some(&cookie), None).await;
    assert!(a.status.is_success(), "{}", a.body);
    assert_eq!(push_token(&l.pool, gid).await, None);
}

#[tokio::test]
async fn push_anmeldung_endet_mit_alle_entfernen() {
    let l = lage().await;
    let (gid, _) = helfer_mit_push(&l, "Max M.").await;
    leitung_post(&l, &format!("/api/incidents/{}/helpers/revoke", l.einsatz)).await;
    assert_eq!(push_token(&l.pool, gid).await, None);
}

#[tokio::test]
async fn push_anmeldung_endet_mit_dem_einsatz() {
    let l = lage().await;
    let (gid, _) = helfer_mit_push(&l, "Max M.").await;
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/close", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(push_token(&l.pool, gid).await, None);
}

#[tokio::test]
async fn push_anmeldung_endet_mit_dem_ablauf() {
    let l = lage().await;
    let (gid, _) = helfer_mit_push(&l, "Max M.").await;
    sqlx::query(
        "UPDATE geraet_kopplung SET laeuft_ab_at = datetime('now', '-1 minute') WHERE id = ?",
    )
    .bind(gid)
    .execute(&l.pool)
    .await
    .unwrap();
    lifeline_hub::geraet::ablauf::raeume_helfer(&l.pool, &l.live)
        .await
        .unwrap();
    assert_eq!(push_token(&l.pool, gid).await, None);
}

// ---------- Zustellung (helfer::pager) ----------

use common::relais::{relais_doppel, RelaisDoppel};

const HELFER_BUNDLE: &str = "dev.rubeen.lifeline.helfer";

/// Eine Lage mit iOS-Push an ein Relais-Doppel.
async fn lage_mit_relais() -> (Lage, RelaisDoppel) {
    let (app, pool, live) = common::setup_mit_pool_und_live().await;
    let relais = relais_doppel().await;
    live.ios_push_einrichten(relais.ios_push(&pool));
    (lage_auf(app, pool, live).await, relais)
}

/// Ein bestätigter Helfer mit eigenem Token (`n` als Hex, 64 Zeichen).
async fn pager(l: &Lage, kind: &str, id: i64, name: &str, n: u8) -> (i64, String) {
    let (gid, cookie) = helfer(l, kind, id, name).await;
    let mut body = push_body(&format!("{n:02x}").repeat(32));
    body["key"] = json!(lifeline_hub::web_push::krypto::b64(&[n; 32]));
    let (a, _) = geraet(
        &l.app,
        "PUT",
        "/api/devices/me/push",
        Some(&cookie),
        Some(body),
    )
    .await;
    assert_eq!(a.status, StatusCode::NO_CONTENT, "{}", a.body);
    (gid, cookie)
}

fn tokens(nachrichten: &Value) -> Vec<String> {
    let mut t: Vec<String> = nachrichten["nachrichten"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["token"].as_str().unwrap().to_string())
        .collect();
    t.sort();
    t
}

fn token(n: u8) -> String {
    format!("{n:02x}").repeat(32)
}

async fn gesendet(pool: &sqlx::SqlitePool, auftrag: i64) -> Vec<Option<i64>> {
    sqlx::query_scalar(
        "SELECT helfer_gesendet FROM auftrag_empfaenger WHERE auftrag_id = ? ORDER BY id",
    )
    .bind(auftrag)
    .fetch_all(pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn auftrag_an_einheit_geht_an_alle_bestaetigten_helfer() {
    let (l, mut relais) = lage_mit_relais().await;
    pager(&l, "unit", l.einheit, "Max M.", 1).await;
    pager(&l, "unit", l.einheit, "Lisa K.", 2).await;
    // Ein unbestätigter Helfer derselben Einheit bekommt nichts.
    let (_, cookie) = anmelden(&l, "unit", l.einheit, "Neu").await;
    let mut body = push_body(&token(3));
    body["key"] = json!(lifeline_hub::web_push::krypto::b64(&[3; 32]));
    geraet(
        &l.app,
        "PUT",
        "/api/devices/me/push",
        Some(&cookie),
        Some(body),
    )
    .await;

    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let n = relais.naechste().await;
    assert_eq!(tokens(&n), vec![token(1), token(2)]);
    for m in n["nachrichten"].as_array().unwrap() {
        assert_eq!(m["thema"], HELFER_BUNDLE, "{m}");
        assert_eq!(m["stufe"], "alarm", "{m}");
    }
    relais.keine().await;
    assert_eq!(gesendet(&l.pool, auftrag).await, vec![Some(2)]);
}

#[tokio::test]
async fn critical_alerts_nur_an_geraete_mit_freigabe() {
    let (l, mut relais) = lage_mit_relais().await;
    pager(&l, "unit", l.einheit, "Max M.", 1).await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Lisa K.").await;
    let mut body = push_body(&token(2));
    body["key"] = json!(lifeline_hub::web_push::krypto::b64(&[2; 32]));
    body["critical_alerts"] = json!(true);
    let (a, _) = geraet(
        &l.app,
        "PUT",
        "/api/devices/me/push",
        Some(&cookie),
        Some(body),
    )
    .await;
    assert_eq!(a.status, StatusCode::NO_CONTENT, "{}", a.body);

    erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let n = relais.naechste().await;
    let mut stufen: Vec<(String, String)> = n["nachrichten"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| {
            (
                m["token"].as_str().unwrap().to_string(),
                m["stufe"].as_str().unwrap().to_string(),
            )
        })
        .collect();
    stufen.sort();
    assert_eq!(
        stufen,
        vec![
            (token(1), "alarm".to_string()),
            (token(2), "kritisch".to_string())
        ]
    );
}

#[tokio::test]
async fn pausierter_helfer_bekommt_auftraege() {
    let (l, mut relais) = lage_mit_relais().await;
    let (gid, _) = pager(&l, "unit", l.einheit, "Max M.", 1).await;
    sqlx::query("UPDATE geraet_kopplung SET pausiert_at = datetime('now') WHERE id = ?")
        .bind(gid)
        .execute(&l.pool)
        .await
        .unwrap();
    erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    assert_eq!(tokens(&relais.naechste().await), vec![token(1)]);
}

#[tokio::test]
async fn helfer_mit_einheit_und_person_bekommt_eine_nachricht() {
    let (l, mut relais) = lage_mit_relais().await;
    let person = common::stammpersonal_disponieren(&l.app, &l.admin, l.einsatz, "Erika M.").await;
    let (gid, _) = anmelden(&l, "unit", l.einheit, "Erika").await;
    bestaetigen(&l, gid, Some(person)).await;
    // Push-Anmeldung direkt (Kopplung bestätigt, Cookie nicht nötig).
    lifeline_hub::helfer::push::save_registration(
        &l.pool,
        &lifeline_hub::helfer::push::HelferPushAnmeldung {
            kopplung_id: gid,
            kennung: "0b7e4e0a-3c1d-4f2a-9a55-1d2f6a7c8e90".into(),
            token: token(1),
            umgebung: lifeline_hub::ios_push::relais::Umgebung::Sandbox,
            schluessel: [1; 32],
            kritisch: false,
        },
    )
    .await
    .unwrap();
    let (auftrag, _) = erteilen(
        &l,
        "Zelt 3",
        json!([an_einheit(l.einheit), {"empfaenger_typ": "person", "person_id": person}]),
    )
    .await;
    assert_eq!(tokens(&relais.naechste().await), vec![token(1)]);
    relais.keine().await;
    assert_eq!(gesendet(&l.pool, auftrag).await, vec![Some(1), Some(1)]);
}

#[tokio::test]
async fn nach_einsatzende_wird_nichts_zugestellt() {
    let (l, mut relais) = lage_mit_relais().await;
    pager(&l, "unit", l.einheit, "Max M.", 1).await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    relais.naechste().await;
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/close", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    // Neue Zeile ohne Zustellung, dann die Zustellung direkt: nichts geht hinaus.
    sqlx::query("UPDATE auftrag_empfaenger SET helfer_gesendet = NULL WHERE auftrag_id = ?")
        .bind(auftrag)
        .execute(&l.pool)
        .await
        .unwrap();
    let ziele = lifeline_hub::helfer::pager::resolve(&l.pool, l.einsatz, auftrag)
        .await
        .unwrap();
    assert!(ziele.is_empty(), "{ziele:?}");
    relais.keine().await;
}

#[tokio::test]
async fn widerrufener_helfer_bekommt_nichts() {
    let (l, mut relais) = lage_mit_relais().await;
    let (gid, _) = pager(&l, "unit", l.einheit, "Max M.", 1).await;
    pager(&l, "unit", l.einheit, "Lisa K.", 2).await;
    leitung_post(
        &l,
        &format!("/api/incidents/{}/helpers/{gid}/revoke", l.einsatz),
    )
    .await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    assert_eq!(tokens(&relais.naechste().await), vec![token(2)]);
    assert_eq!(gesendet(&l.pool, auftrag).await, vec![Some(1)]);
}

#[tokio::test]
async fn auftrag_ohne_helfer_zaehlt_null() {
    let (l, mut relais) = lage_mit_relais().await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    relais.keine().await;
    assert_eq!(gesendet(&l.pool, auftrag).await, vec![Some(0)]);
}

#[tokio::test]
async fn berichtigung_stellt_nur_neu_betroffenen_zu() {
    let (l, mut relais) = lage_mit_relais().await;
    pager(&l, "unit", l.einheit, "Max M.", 1).await;
    pager(&l, "unit", l.einheit_f, "Lisa K.", 2).await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    assert_eq!(tokens(&relais.naechste().await), vec![token(1)]);
    let (s, v) = anfrage_json(
        &l.app,
        "PATCH",
        &format!("/api/incidents/{}/tasks/{auftrag}", l.einsatz),
        &l.admin,
        Some(&json!({"empfaenger": [an_einheit(l.einheit), an_einheit(l.einheit_f)]})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(tokens(&relais.naechste().await), vec![token(2)]);
    relais.keine().await;
    assert_eq!(gesendet(&l.pool, auftrag).await, vec![Some(1), Some(1)]);
}

#[tokio::test]
async fn nutzlast_ist_entschluesselbar() {
    let (l, mut relais) = lage_mit_relais().await;
    pager(&l, "unit", l.einheit, "Max M.", 1).await;
    let (auftrag, _) = erteilen(
        &l,
        "Verletzte Person, Zelt 3",
        json!([an_einheit(l.einheit)]),
    )
    .await;
    let n = relais.naechste().await;
    let umschlag = n["nachrichten"][0]["nutzlast"].as_str().unwrap();
    let (kennung, nonce, chiffrat) =
        lifeline_hub::ios_push::krypto::umschlag_lesen(umschlag).unwrap();
    assert_eq!(kennung, "0b7e4e0a-3c1d-4f2a-9a55-1d2f6a7c8e90");
    let klar =
        lifeline_hub::ios_push::krypto::entschluesseln(&[1; 32], &kennung, &nonce, &chiffrat)
            .unwrap();
    let k: Value = serde_json::from_slice(&klar).unwrap();
    assert_eq!(k["art"], "auftrag", "{k}");
    assert_eq!(k["t"], auftrag, "{k}");
    assert_eq!(k["e"], l.einsatz, "{k}");
    assert_eq!(k["titel"], "San-Trupp 2", "{k}");
    assert_eq!(k["text"], "Verletzte Person, Zelt 3", "{k}");
    assert!(n["nachrichten"][0]["kollaps"].is_string());
}

/// Die Erinnerungen (LLH-2157) ohne Wartezeit: Stufe 1 und 2 nacheinander.
fn sofort() -> Vec<(u8, std::time::Duration)> {
    vec![
        (1, std::time::Duration::ZERO),
        (2, std::time::Duration::ZERO),
    ]
}

#[tokio::test]
async fn erinnerung_geht_an_offene_helfer_mit_stufe_und_gleichem_kollaps() {
    let (l, mut relais) = lage_mit_relais().await;
    let (gid1, _) = pager(&l, "unit", l.einheit, "Max M.", 1).await;
    let (gid2, _) = pager(&l, "unit", l.einheit, "Lisa K.", 2).await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let erst = relais.naechste().await;
    let kollaps = erst["nachrichten"][0]["kollaps"].clone();

    lifeline_hub::helfer::pager::erinnern(
        l.pool.clone(),
        l.live.clone(),
        l.einsatz,
        auftrag,
        vec![gid1, gid2],
        sofort(),
    )
    .await;
    for stufe in [1, 2] {
        let n = relais.naechste().await;
        assert_eq!(tokens(&n), vec![token(1), token(2)]);
        for m in n["nachrichten"].as_array().unwrap() {
            assert_eq!(m["kollaps"], kollaps, "{m}");
            assert_eq!(m["stufe"], "alarm", "{m}");
            let schluessel = if m["token"] == token(1) {
                [1; 32]
            } else {
                [2; 32]
            };
            let (_, k) = common::relais::oeffnen(m["nutzlast"].as_str().unwrap(), &schluessel);
            assert_eq!(k["w"], stufe, "{k}");
            assert_eq!(k["t"], auftrag, "{k}");
        }
    }
    relais.keine().await;
}

#[tokio::test]
async fn nach_der_quittung_keine_erinnerung() {
    let (l, mut relais) = lage_mit_relais().await;
    let (gid, cookie) = pager(&l, "unit", l.einheit, "Max M.", 1).await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    relais.naechste().await;
    let empf = zeile(&l.pool, auftrag).await;
    assert_eq!(
        quittieren(&l, &cookie, auftrag, empf).await.status,
        StatusCode::OK
    );

    lifeline_hub::helfer::pager::erinnern(
        l.pool.clone(),
        l.live.clone(),
        l.einsatz,
        auftrag,
        vec![gid],
        sofort(),
    )
    .await;
    relais.keine().await;
}

#[tokio::test]
async fn erinnerung_nicht_an_spaeter_hinzugekommene_oder_beendete_helfer() {
    let (l, mut relais) = lage_mit_relais().await;
    let (gid1, _) = pager(&l, "unit", l.einheit, "Max M.", 1).await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    relais.naechste().await;
    // Kommt nach dem Erteilen hinzu: keine Erinnerung an einen Auftrag, den er nie bekam.
    pager(&l, "unit", l.einheit, "Lisa K.", 2).await;
    // Der erste Helfer ist beendet: nichts mehr.
    sqlx::query("UPDATE geraet_kopplung SET widerrufen_at = datetime('now') WHERE id = ?")
        .bind(gid1)
        .execute(&l.pool)
        .await
        .unwrap();

    lifeline_hub::helfer::pager::erinnern(
        l.pool.clone(),
        l.live.clone(),
        l.einsatz,
        auftrag,
        vec![gid1],
        sofort(),
    )
    .await;
    relais.keine().await;
}

#[tokio::test]
async fn ungueltiges_token_loescht_die_anmeldung() {
    let (l, mut relais) = lage_mit_relais().await;
    let (gid, _) = pager(&l, "unit", l.einheit, "Max M.", 1).await;
    *relais.ergebnis.lock().unwrap() = "token_ungueltig";
    erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    relais.naechste().await;
    for _ in 0..50 {
        if push_token(&l.pool, gid).await.is_none() {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    panic!("Anmeldung mit ungültigem Token blieb stehen");
}

#[tokio::test]
async fn live_ereignis_nur_im_strom_der_betroffenen_kopplung() {
    let l = lage().await;
    let (_, h1) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (_, h3) = helfer(&l, "unit", l.einheit_f, "Lisa K.").await;
    let mut strom_h1 = common::live_oeffnen(&l.app, &h1, l.einsatz)
        .await
        .into_body();
    let mut strom_h3 = common::live_oeffnen(&l.app, &h3, l.einsatz)
        .await
        .into_body();
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let d = std::time::Duration::from_millis(800);
    let text_h1 = common::sse_lesen_fuer(&mut strom_h1, d).await;
    let text_h3 = common::sse_lesen_fuer(&mut strom_h3, d).await;
    assert!(
        text_h1.contains("event: helfer_auftrag")
            && text_h1.contains(&format!("\"task_id\":{auftrag}")),
        "{text_h1}"
    );
    assert!(!text_h3.contains("helfer_auftrag"), "{text_h3}");
    // Der Einsatz-Feed der Einheitenansicht kennt das Ereignis nicht (es ist kein LiveEvent).
    assert!(!text_h1.contains("event: auftrag\n"), "{text_h1}");
}

#[tokio::test]
async fn quittung_meldet_den_anderen_helfern_live() {
    let l = lage().await;
    let (_, h1) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (_, h2) = helfer(&l, "unit", l.einheit, "Lisa K.").await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let mut strom_h2 = common::live_oeffnen(&l.app, &h2, l.einsatz)
        .await
        .into_body();
    let d = std::time::Duration::from_millis(300);
    common::sse_lesen_fuer(&mut strom_h2, d).await;
    let empf = zeile(&l.pool, auftrag).await;
    quittieren(&l, &h1, auftrag, empf).await;
    let text = common::sse_lesen_fuer(&mut strom_h2, std::time::Duration::from_millis(800)).await;
    assert!(text.contains("event: helfer_auftrag"), "{text}");
}

// ---------- Leitung ----------

#[tokio::test]
async fn auftragsdetail_zeigt_helfer_gesendet_und_quittierenden_helfer() {
    let l = lage().await;
    let (_, h1) = helfer(&l, "unit", l.einheit, "Max M.").await;
    helfer(&l, "unit", l.einheit, "Lisa K.").await;
    let (auftrag, v) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    // Die Antwort des Erteilens entsteht vor der Zustellung; das Detail zählt.
    assert!(
        v["empfaenger"][0].get("quittiert_von_helfer").is_none(),
        "{v}"
    );
    let empf = zeile(&l.pool, auftrag).await;
    quittieren(&l, &h1, auftrag, empf).await;
    let (s, d) = anfrage_json(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/tasks/{auftrag}", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{d}");
    assert_eq!(d["empfaenger"][0]["helfer_gesendet"], 2, "{d}");
    assert_eq!(d["empfaenger"][0]["quittiert_von_helfer"], "Max M.", "{d}");
}

// ---------- Weitere Wege zum Auftrag (Review) ----------

async fn post_admin(l: &Lage, pfad: String, body: Value) -> Value {
    let (s, v) = anfrage_json(&l.app, "POST", &pfad, &l.admin, Some(&body)).await;
    assert!(s.is_success(), "{pfad}: {s} {v}");
    v
}

#[tokio::test]
async fn auftraege_aus_etb_chat_und_meldung_gehen_an_die_helfer_app() {
    let (l, mut relais) = lage_mit_relais().await;
    pager(&l, "unit", l.einheit, "Max M.", 1).await;
    let e = l.einsatz;
    let auftrag = json!({"auftrag_text": "Zelt 3", "empfaenger": [an_einheit(l.einheit)]});

    let etb = post_admin(
        &l,
        format!("/api/incidents/{e}/etb"),
        json!({"von": "ELW 1", "an": "ELW 1", "typ": "meldung", "inhalt": "Deich km12"}),
    )
    .await;
    post_admin(
        &l,
        format!("/api/incidents/{e}/etb/{}/task", etb["id"]),
        auftrag.clone(),
    )
    .await;
    assert_eq!(
        tokens(&relais.naechste().await),
        vec![token(1)],
        "aus dem ETB"
    );

    let meldung = post_admin(
        &l,
        format!("/api/incidents/{e}/reports"),
        json!({"absender": "Florian Nord 1", "empfaenger": "ELW 1", "meldeweg": "funk",
               "inhalt": "Deich km12", "ereigniszeit": "2026-06-12 09:00:00"}),
    )
    .await;
    post_admin(
        &l,
        format!("/api/incidents/{e}/reports/{}/task", meldung["id"]),
        auftrag.clone(),
    )
    .await;
    assert_eq!(
        tokens(&relais.naechste().await),
        vec![token(1)],
        "aus der Meldung"
    );

    let (_, kanaele) = anfrage_json(
        &l.app,
        "GET",
        &format!("/api/incidents/{e}/chat/channels"),
        &l.admin,
        None,
    )
    .await;
    let nachricht = post_admin(
        &l,
        format!(
            "/api/incidents/{e}/chat/channels/{}/messages",
            kanaele[0]["id"]
        ),
        json!({"inhalt": "Deich sichern"}),
    )
    .await;
    post_admin(
        &l,
        format!(
            "/api/incidents/{e}/chat/messages/{}/promote-to-task",
            nachricht["id"]
        ),
        auftrag,
    )
    .await;
    assert_eq!(
        tokens(&relais.naechste().await),
        vec![token(1)],
        "aus dem Chat"
    );

    let offen: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM auftrag_empfaenger WHERE helfer_gesendet IS NULL")
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert_eq!(offen, 0, "jede Zeile ist gezählt");
}

#[tokio::test]
async fn berichtigung_meldet_entfernten_empfaengern_live() {
    let l = lage().await;
    helfer(&l, "unit", l.einheit, "Max M.").await;
    let (_, h2) = helfer(&l, "unit", l.einheit_f, "Lisa K.").await;
    let (auftrag, _) = erteilen(
        &l,
        "Zelt 3",
        json!([an_einheit(l.einheit), an_einheit(l.einheit_f)]),
    )
    .await;
    let mut strom = common::live_oeffnen(&l.app, &h2, l.einsatz)
        .await
        .into_body();
    common::sse_lesen_fuer(&mut strom, std::time::Duration::from_millis(300)).await;
    let (s, v) = anfrage_json(
        &l.app,
        "PATCH",
        &format!("/api/incidents/{}/tasks/{auftrag}", l.einsatz),
        &l.admin,
        Some(&json!({"empfaenger": [an_einheit(l.einheit)]})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let text = common::sse_lesen_fuer(&mut strom, std::time::Duration::from_millis(800)).await;
    assert!(
        text.contains(&format!("\"task_id\":{auftrag}")),
        "der entfernte Helfer lädt neu: {text}"
    );
    let a = meine_auftraege(&l, &h2).await;
    assert!(texte(&a).is_empty(), "{}", a.body);
}

// ---------- Annehmen, Ablehnen, Erledigt (LLH-2154) ----------

/// Ein Zeilenschritt aus der App: `accept`, `decline` oder `complete`.
async fn schritt(
    l: &Lage,
    cookie: &str,
    auftrag: i64,
    empf: i64,
    weg: &str,
    body: Option<Value>,
) -> Antwort {
    let body = body.or_else(|| (weg != "accept").then(|| json!({})));
    geraet(
        &l.app,
        "POST",
        &format!("/api/devices/me/tasks/{auftrag}/recipients/{empf}/{weg}"),
        Some(cookie),
        body,
    )
    .await
    .0
}

/// FMS-Anker des Handstatus einer Einheit.
async fn hand_fms(pool: &sqlx::SqlitePool, einheit: i64) -> Option<i64> {
    sqlx::query_scalar(
        "SELECT fs.fms_anker FROM einsatz_einheit ee JOIN fahrzeug_status fs ON fs.id = ee.status_id \
         WHERE ee.id = ?",
    )
    .bind(einheit)
    .fetch_optional(pool)
    .await
    .unwrap()
    .flatten()
}

/// FMS-Anker des Status eines Fahrzeugs im Einsatz.
async fn fahrzeug_fms(pool: &sqlx::SqlitePool, ef: i64) -> Option<i64> {
    sqlx::query_scalar(
        "SELECT fs.fms_anker FROM einsatz_fahrzeug ef JOIN fahrzeug_status fs ON fs.id = ef.status_id \
         WHERE ef.id = ?",
    )
    .bind(ef)
    .fetch_optional(pool)
    .await
    .unwrap()
    .flatten()
}

async fn anzahl_benachrichtigungen(pool: &sqlx::SqlitePool, art: &str) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM benachrichtigung WHERE art = ?")
        .bind(art)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn etb_texte(pool: &sqlx::SqlitePool, einsatz: i64) -> Vec<String> {
    sqlx::query_scalar("SELECT inhalt FROM etb_eintrag WHERE einsatz_id = ? ORDER BY id")
        .bind(einsatz)
        .fetch_all(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn annehmen_quittiert_bindet_und_setzt_in_bearbeitung() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let empf = zeile(&l.pool, auftrag).await;
    let a = schritt(&l, &cookie, auftrag, empf, "accept", None).await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    let r = &a.body["recipients"][0];
    assert!(r["acknowledged_at"].is_string(), "{}", a.body);
    assert!(r["accepted_at"].is_string(), "{}", a.body);
    assert_eq!(a.body["execution"], "in_progress");
    assert_eq!(
        hand_fms(&l.pool, l.einheit).await,
        Some(3),
        "Einheit ohne Fahrzeug: Handstatus"
    );
    assert_eq!(
        anzahl_benachrichtigungen(&l.pool, "auftrag_quittiert").await,
        1
    );

    // Doppeltipp: gleicher Stand, nichts doppelt.
    let b = schritt(&l, &cookie, auftrag, empf, "accept", None).await;
    assert_eq!(b.status, StatusCode::OK, "{}", b.body);
    assert_eq!(b.body["recipients"][0]["accepted_at"], r["accepted_at"]);
    assert_eq!(
        anzahl_benachrichtigungen(&l.pool, "auftrag_quittiert").await,
        1
    );

    // Ablehnen nach der Annahme geht nicht.
    let c = schritt(&l, &cookie, auftrag, empf, "decline", None).await;
    assert_eq!(c.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", c.body);
}

#[tokio::test]
async fn erledigt_meldet_vollzug_und_macht_frei() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let empf = zeile(&l.pool, auftrag).await;
    let ohne = schritt(&l, &cookie, auftrag, empf, "complete", None).await;
    assert_eq!(
        ohne.status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "erst annehmen: {}",
        ohne.body
    );
    schritt(&l, &cookie, auftrag, empf, "accept", None).await;
    let a = schritt(
        &l,
        &cookie,
        auftrag,
        empf,
        "complete",
        Some(json!({"report": "  Patient übergeben  "})),
    )
    .await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    assert_eq!(a.body["execution"], "done");
    assert!(a.body["recipients"][0]["done_at"].is_string(), "{}", a.body);
    assert_eq!(a.body["recipients"][0]["report"], "Patient übergeben");
    assert_eq!(hand_fms(&l.pool, l.einheit).await, Some(1));
    assert_eq!(
        anzahl_benachrichtigungen(&l.pool, "auftrag_erledigt").await,
        1
    );
    let meldung: Option<String> =
        sqlx::query_scalar("SELECT vollzugsmeldung FROM auftrag WHERE id = ?")
            .bind(auftrag)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert_eq!(meldung.as_deref(), Some("Patient übergeben"));

    // Danach nimmt der Auftrag keinen Schritt mehr an, die Wiederholung bleibt 200.
    let b = schritt(&l, &cookie, auftrag, empf, "complete", None).await;
    assert_eq!(b.status, StatusCode::OK, "{}", b.body);
    assert_eq!(
        anzahl_benachrichtigungen(&l.pool, "auftrag_erledigt").await,
        1
    );
}

#[tokio::test]
async fn ablehnen_mit_grund_benachrichtigt_ohne_statuswechsel() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let empf = zeile(&l.pool, auftrag).await;
    let zu_lang = schritt(
        &l,
        &cookie,
        auftrag,
        empf,
        "decline",
        Some(json!({"reason": "x".repeat(501)})),
    )
    .await;
    assert!(zu_lang.status.is_client_error(), "{}", zu_lang.body);
    let a = schritt(
        &l,
        &cookie,
        auftrag,
        empf,
        "decline",
        Some(json!({"reason": "Kein Fahrer"})),
    )
    .await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    let r = &a.body["recipients"][0];
    assert!(
        r["declined_at"].is_string() && r["acknowledged_at"].is_string(),
        "{}",
        a.body
    );
    assert_eq!(r["decline_reason"], "Kein Fahrer");
    assert_eq!(
        a.body["execution"], "open",
        "alle abgelehnt: der Auftrag bleibt offen"
    );
    assert_eq!(hand_fms(&l.pool, l.einheit).await, None);
    assert_eq!(
        anzahl_benachrichtigungen(&l.pool, "auftrag_abgelehnt").await,
        1
    );
    assert!(
        etb_texte(&l.pool, l.einsatz)
            .await
            .iter()
            .any(|t| t.contains("abgelehnt") && t.contains("Kein Fahrer")),
        "ETB nennt den Grund"
    );
    let b = schritt(&l, &cookie, auftrag, empf, "accept", None).await;
    assert_eq!(b.status, StatusCode::UNPROCESSABLE_ENTITY, "{}", b.body);
}

#[tokio::test]
async fn mehrere_empfaenger_erledigt_erst_mit_der_letzten_offenen_zeile() {
    let l = lage().await;
    let (_, h1) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (_, h2) = helfer(&l, "unit", l.einheit_f, "Lisa K.").await;
    let (auftrag, _) = erteilen(
        &l,
        "Zelt 3",
        json!([an_einheit(l.einheit), an_einheit(l.einheit_f)]),
    )
    .await;
    let zeilen: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT id, einheit_id FROM auftrag_empfaenger WHERE auftrag_id = ? ORDER BY id",
    )
    .bind(auftrag)
    .fetch_all(&l.pool)
    .await
    .unwrap();
    let e1 = zeilen.iter().find(|z| z.1 == l.einheit).unwrap().0;
    let e2 = zeilen.iter().find(|z| z.1 == l.einheit_f).unwrap().0;
    schritt(&l, &h1, auftrag, e1, "accept", None).await;
    let a = schritt(
        &l,
        &h1,
        auftrag,
        e1,
        "complete",
        Some(json!({"report": "Fertig"})),
    )
    .await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    assert_eq!(
        a.body["execution"], "in_progress",
        "die zweite Zeile ist noch neu"
    );
    assert!(
        etb_texte(&l.pool, l.einsatz)
            .await
            .iter()
            .any(|t| t.contains("Teil erledigt")),
        "Teil erledigt im ETB"
    );
    assert_eq!(
        anzahl_benachrichtigungen(&l.pool, "auftrag_erledigt").await,
        0
    );
    // Die zweite lehnt ab: keine Zeile mehr offen, eine erledigt → Auftrag erledigt.
    let b = schritt(&l, &h2, auftrag, e2, "decline", None).await;
    assert_eq!(b.status, StatusCode::OK, "{}", b.body);
    assert_eq!(b.body["execution"], "done");
    assert_eq!(
        anzahl_benachrichtigungen(&l.pool, "auftrag_erledigt").await,
        1
    );
    // Fremde Zeile bleibt 404.
    let c = schritt(&l, &h1, auftrag, e2, "accept", None).await;
    assert_eq!(c.status, StatusCode::NOT_FOUND, "{}", c.body);
}

#[tokio::test]
async fn fahrzeug_und_einheit_mit_fahrzeug_folgen_am_fahrzeug() {
    let l = lage().await;
    // Zeile ans Fahrzeug.
    let (_, rtw) = helfer(&l, "vehicle", l.fahrzeug, "RTW").await;
    let (a1, _) = erteilen(
        &l,
        "An RTW",
        json!([{"empfaenger_typ": "fahrzeug", "fahrzeug_id": l.fahrzeug}]),
    )
    .await;
    let z1 = zeile(&l.pool, a1).await;
    let a = schritt(&l, &rtw, a1, z1, "accept", None).await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    assert_eq!(fahrzeug_fms(&l.pool, l.fahrzeug).await, Some(3));
    schritt(&l, &rtw, a1, z1, "complete", None).await;
    assert_eq!(fahrzeug_fms(&l.pool, l.fahrzeug).await, Some(1));

    // Zeile an eine Einheit mit diesem Fahrzeug: das Fahrzeug übernimmt den Status.
    sqlx::query("UPDATE einsatz_fahrzeug SET einheit_id = ? WHERE id = ?")
        .bind(l.einheit)
        .bind(l.fahrzeug)
        .execute(&l.pool)
        .await
        .unwrap();
    let (_, trupp) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (a2, _) = erteilen(&l, "An Trupp", json!([an_einheit(l.einheit)])).await;
    let z2 = zeile(&l.pool, a2).await;
    let b = schritt(&l, &trupp, a2, z2, "accept", None).await;
    assert_eq!(b.status, StatusCode::OK, "{}", b.body);
    assert_eq!(fahrzeug_fms(&l.pool, l.fahrzeug).await, Some(3));
    assert_eq!(
        hand_fms(&l.pool, l.einheit).await,
        None,
        "kein Handstatus neben Fahrzeugen"
    );
}

#[tokio::test]
async fn person_ist_im_einsatz_bis_erledigt() {
    let l = lage().await;
    let person = common::stammpersonal_disponieren(&l.app, &l.admin, l.einsatz, "Erika M.").await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit_f, "Erika").await;
    bestaetigen(&l, gid, Some(person)).await;
    let (auftrag, _) = erteilen(
        &l,
        "Streife",
        json!([{"empfaenger_typ": "person", "person_id": person}]),
    )
    .await;
    let empf = zeile(&l.pool, auftrag).await;
    let status = |pool: sqlx::SqlitePool| async move {
        sqlx::query_scalar::<_, Option<String>>(
            "SELECT ps.label FROM einsatz_personal ep LEFT JOIN personal_status ps \
             ON ps.id = ep.status_id WHERE ep.id = ?",
        )
        .bind(person)
        .fetch_one(&pool)
        .await
        .unwrap()
    };
    let a = schritt(&l, &cookie, auftrag, empf, "accept", None).await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    assert_eq!(status(l.pool.clone()).await.as_deref(), Some("im Einsatz"));
    schritt(&l, &cookie, auftrag, empf, "complete", None).await;
    assert_eq!(status(l.pool.clone()).await.as_deref(), Some("verfügbar"));
}

#[tokio::test]
async fn ohne_katalogeintrag_gilt_der_schritt_und_der_status_bleibt() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    sqlx::query("UPDATE fahrzeug_status SET aktiv = 0 WHERE fms_anker = 3")
        .execute(&l.pool)
        .await
        .unwrap();
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let empf = zeile(&l.pool, auftrag).await;
    let a = schritt(&l, &cookie, auftrag, empf, "accept", None).await;
    assert_eq!(a.status, StatusCode::OK, "{}", a.body);
    assert!(a.body["recipients"][0]["accepted_at"].is_string());
    assert_eq!(hand_fms(&l.pool, l.einheit).await, None);
}

#[tokio::test]
async fn zeilenschritte_vor_bestaetigung_und_nach_aufhebung() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let (auftrag, _) = erteilen(&l, "Weg", json!([an_einheit(l.einheit)])).await;
    let empf = zeile(&l.pool, auftrag).await;
    let a = schritt(&l, &cookie, auftrag, empf, "accept", None).await;
    assert_eq!(a.status, StatusCode::FORBIDDEN, "{}", a.body);
    assert_eq!(a.body["reason"], "not_confirmed");
    bestaetigen(&l, gid, None).await;
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/tasks/{auftrag}/void", l.einsatz),
        &l.admin,
        Some(&json!({"grund": "Lage geändert"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for weg in ["accept", "decline", "complete"] {
        let b = schritt(&l, &cookie, auftrag, empf, weg, None).await;
        assert_eq!(
            b.status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{weg}: {}",
            b.body
        );
    }
}

#[tokio::test]
async fn auftrag_zeigt_das_befehlsschema() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/tasks", l.einsatz),
        &l.admin,
        Some(&json!({
            "auftrag_text": "Verletzte versorgen",
            "lage": "Sturz", "absicht": "Transportfähig machen", "weg": "über Tor 2",
            "zeit": "sofort", "mittel": "Trage", "verbindung": "Kanal 2", "sicherheit": "Glas",
            "empfaenger": [an_einheit(l.einheit)],
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let a = meine_auftraege(&l, &cookie).await;
    let t = &a.body["tasks"][0];
    assert_eq!(t["situation"], "Sturz");
    assert_eq!(t["intent"], "Transportfähig machen");
    assert_eq!(t["route"], "über Tor 2");
    assert_eq!(t["time"], "sofort");
    assert_eq!(t["means"], "Trage");
    assert_eq!(t["communication"], "Kanal 2");
    assert_eq!(t["safety"], "Glas");
    assert_eq!(t["execution"], "open");
}

// ---------- „Frei“ ohne Auftrag (LLH-2156) ----------

/// „Frei“ aus der App: `POST /api/devices/me/available`.
async fn frei(l: &Lage, cookie: &str) -> Antwort {
    geraet(
        &l.app,
        "POST",
        "/api/devices/me/available",
        Some(cookie),
        Some(json!({})),
    )
    .await
    .0
}

/// Der Eintrag des Fahrzeug-Statuskatalogs mit dem FMS-Anker `fms`.
async fn fms_status(pool: &sqlx::SqlitePool, fms: i64) -> i64 {
    sqlx::query_scalar("SELECT id FROM fahrzeug_status WHERE fms_anker = ? ORDER BY id LIMIT 1")
        .bind(fms)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Setzt den Status von Hand, wie die Leitung über Funk (ohne Auftrag).
async fn fahrzeug_setzen(pool: &sqlx::SqlitePool, ef: i64, fms: i64) {
    let sid = fms_status(pool, fms).await;
    sqlx::query("UPDATE einsatz_fahrzeug SET status_id = ? WHERE id = ?")
        .bind(sid)
        .bind(ef)
        .execute(pool)
        .await
        .unwrap();
}

async fn hand_setzen(pool: &sqlx::SqlitePool, einheit: i64, fms: i64) {
    let sid = fms_status(pool, fms).await;
    sqlx::query("UPDATE einsatz_einheit SET status_id = ? WHERE id = ?")
        .bind(sid)
        .bind(einheit)
        .execute(pool)
        .await
        .unwrap();
}

#[tokio::test]
async fn frei_ohne_auftrag_macht_das_fahrzeug_frei() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "vehicle", l.fahrzeug, "RTW").await;
    fahrzeug_setzen(&l.pool, l.fahrzeug, 4).await;
    let a = frei(&l, &cookie).await;
    assert_eq!(a.status, StatusCode::NO_CONTENT, "{}", a.body);
    assert_eq!(fahrzeug_fms(&l.pool, l.fahrzeug).await, Some(1));
    // Noch einmal: schon frei, nichts ändert sich, weiter 204.
    let b = frei(&l, &cookie).await;
    assert_eq!(b.status, StatusCode::NO_CONTENT, "{}", b.body);
    assert_eq!(fahrzeug_fms(&l.pool, l.fahrzeug).await, Some(1));
}

#[tokio::test]
async fn frei_laesst_nicht_einsatzbereit_und_ohne_status_stehen() {
    let l = lage().await;
    let (_, rtw) = helfer(&l, "vehicle", l.fahrzeug, "RTW").await;
    fahrzeug_setzen(&l.pool, l.fahrzeug, 6).await;
    let a = frei(&l, &rtw).await;
    assert_eq!(a.status, StatusCode::NO_CONTENT, "{}", a.body);
    assert_eq!(
        fahrzeug_fms(&l.pool, l.fahrzeug).await,
        Some(6),
        "nicht einsatzbereit bleibt"
    );
    let (_, trupp) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let b = frei(&l, &trupp).await;
    assert_eq!(b.status, StatusCode::NO_CONTENT, "{}", b.body);
    assert_eq!(
        hand_fms(&l.pool, l.einheit).await,
        None,
        "ohne Status bleibt ohne"
    );
}

#[tokio::test]
async fn frei_macht_einheit_und_zugeordnete_person_frei() {
    let l = lage().await;
    let person = common::stammpersonal_disponieren(&l.app, &l.admin, l.einsatz, "Erika M.").await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Erika").await;
    bestaetigen(&l, gid, Some(person)).await;
    hand_setzen(&l.pool, l.einheit, 3).await;
    let im_einsatz: i64 = sqlx::query_scalar(
        "SELECT id FROM personal_status WHERE kategorie = 'gebunden' \
         AND lower(label) = 'im einsatz' LIMIT 1",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    sqlx::query("UPDATE einsatz_personal SET status_id = ? WHERE id = ?")
        .bind(im_einsatz)
        .bind(person)
        .execute(&l.pool)
        .await
        .unwrap();

    let a = frei(&l, &cookie).await;
    assert_eq!(a.status, StatusCode::NO_CONTENT, "{}", a.body);
    assert_eq!(hand_fms(&l.pool, l.einheit).await, Some(1), "Handstatus");
    let status: Option<String> = sqlx::query_scalar(
        "SELECT ps.label FROM einsatz_personal ep LEFT JOIN personal_status ps \
         ON ps.id = ep.status_id WHERE ep.id = ?",
    )
    .bind(person)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(status.as_deref(), Some("verfügbar"));
    assert!(
        etb_texte(&l.pool, l.einsatz).await.len() >= 2,
        "Statuswechsel stehen im ETB"
    );
}

#[tokio::test]
async fn frei_mit_einheit_und_fahrzeugen_meldet_die_gebundenen_fahrzeuge() {
    let l = lage().await;
    sqlx::query("UPDATE einsatz_fahrzeug SET einheit_id = ? WHERE id = ?")
        .bind(l.einheit)
        .bind(l.fahrzeug)
        .execute(&l.pool)
        .await
        .unwrap();
    fahrzeug_setzen(&l.pool, l.fahrzeug, 3).await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let a = frei(&l, &cookie).await;
    assert_eq!(a.status, StatusCode::NO_CONTENT, "{}", a.body);
    assert_eq!(fahrzeug_fms(&l.pool, l.fahrzeug).await, Some(1));
    assert_eq!(
        hand_fms(&l.pool, l.einheit).await,
        None,
        "kein Handstatus neben Fahrzeugen"
    );
}

#[tokio::test]
async fn frei_vor_bestaetigung_und_mit_angenommenem_auftrag() {
    let l = lage().await;
    let (gid, cookie) = anmelden(&l, "unit", l.einheit, "Max M.").await;
    let a = frei(&l, &cookie).await;
    assert_eq!(a.status, StatusCode::FORBIDDEN, "{}", a.body);
    assert_eq!(a.body["reason"], "not_confirmed");
    bestaetigen(&l, gid, None).await;

    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let empf = zeile(&l.pool, auftrag).await;
    // Nur neu: „Frei“ geht.
    hand_setzen(&l.pool, l.einheit, 3).await;
    assert_eq!(frei(&l, &cookie).await.status, StatusCode::NO_CONTENT);
    assert_eq!(hand_fms(&l.pool, l.einheit).await, Some(1));

    schritt(&l, &cookie, auftrag, empf, "accept", None).await;
    let b = frei(&l, &cookie).await;
    assert_eq!(b.status, StatusCode::CONFLICT, "{}", b.body);
    assert_eq!(b.body["reason"], "task_accepted");
    assert_eq!(
        hand_fms(&l.pool, l.einheit).await,
        Some(3),
        "bleibt gebunden"
    );

    schritt(&l, &cookie, auftrag, empf, "complete", None).await;
    assert_eq!(frei(&l, &cookie).await.status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn frei_nach_aufgehobenem_auftrag_geht() {
    let l = lage().await;
    let (_, cookie) = helfer(&l, "unit", l.einheit, "Max M.").await;
    let (auftrag, _) = erteilen(&l, "Zelt 3", json!([an_einheit(l.einheit)])).await;
    let empf = zeile(&l.pool, auftrag).await;
    schritt(&l, &cookie, auftrag, empf, "accept", None).await;
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/tasks/{auftrag}/void", l.einsatz),
        &l.admin,
        Some(&json!({"grund": "Lage geändert"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let a = frei(&l, &cookie).await;
    assert_eq!(
        a.status,
        StatusCode::NO_CONTENT,
        "aufgehoben zählt nicht: {}",
        a.body
    );
    assert_eq!(hand_fms(&l.pool, l.einheit).await, Some(1));
}
