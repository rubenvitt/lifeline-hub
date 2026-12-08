//! Integrationstests zu LLH-2296 (Entwurf Variante A, freigegeben 08.12.2026): „Eintreffen
//! melden“ an der Karte in einem Schritt über `POST …/resource-requests/{nid}/arrival` — Stufe
//! „Eingetroffen“ aus „Zugesagt“ oder „Unterwegs“ und je nach `als` die Übernahme als Einheiten
//! (Verbleib Raum, Abschnitt oder nur Einsatz) oder als Material (mit Ort), ein ETB-Eintrag.
//! Dazu die Prüfkette und der freie Verbleib an „Als Einheit übernehmen“. Die Gegenrichtung
//! (Buchung am Raum meldet das Eintreffen) prüfen `nachforderung_erwartet` und `geraet_kopplung`.

use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::common;
use common::*;

async fn raum(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, j) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas"),
        cookie,
        Some(&json!({ "bezeichnung": name }).to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Raum: {j:?}");
    let br = j["id"].as_i64().unwrap();
    let (s, j) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas/{br}/status"),
        cookie,
        Some(&json!({ "status": "aktiv" }).to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "aktiv: {j:?}");
    br
}

async fn abschnitt(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, j) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/sectors"),
        cookie,
        Some(&json!({ "name": name }).to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Abschnitt: {j:?}");
    j["id"].as_i64().unwrap()
}

/// `body` an die Leitstelle, bis zur Stufe `bis` geschaltet, mit Zusage „83-1“, „83-2“.
async fn nachforderung(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    body: Value,
    bis: &str,
) -> i64 {
    let mut b = json!({ "adressat_kategorie": "leitstelle" });
    for (k, v) in body.as_object().unwrap() {
        b[k] = v.clone();
    }
    let (s, n) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        cookie,
        Some(&b.to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{n:?}");
    let id = n["id"].as_i64().unwrap();
    if bis == "angefordert" {
        return id;
    }
    let (s, n) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/resource-requests/{id}/commitment"),
        cookie,
        Some(&json!({ "rufnamen": ["83-1", "83-2"] }).to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Zusage: {n:?}");
    if bis == "unterwegs" {
        let (s, n) = anfrage(
            app,
            "POST",
            &format!("/api/incidents/{einsatz}/resource-requests/{id}/status"),
            cookie,
            Some(&json!({ "status": "unterwegs" }).to_string()),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "unterwegs: {n:?}");
    }
    id
}

fn rtw(extra: Value) -> Value {
    let mut b = json!({ "art": "RTW", "anzahl": 2 });
    for (k, v) in extra.as_object().unwrap() {
        b[k] = v.clone();
    }
    b
}

async fn eintreffen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    id: i64,
    body: Value,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/resource-requests/{id}/arrival"),
        cookie,
        Some(&body.to_string()),
    )
    .await
}

async fn liste(app: &axum::Router, cookie: &str, pfad: &str) -> Vec<Value> {
    let (s, j) = anfrage(app, "GET", pfad, cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{pfad}: {j:?}");
    j.as_array().unwrap().clone()
}

async fn lade(app: &axum::Router, cookie: &str, einsatz: i64, id: i64) -> Value {
    liste(
        app,
        cookie,
        &format!("/api/incidents/{einsatz}/resource-requests"),
    )
    .await
    .into_iter()
    .find(|n| n["id"] == id)
    .expect("Nachforderung in der Liste")
}

async fn etb(app: &axum::Router, cookie: &str, einsatz: i64) -> Vec<Value> {
    liste(app, cookie, &format!("/api/incidents/{einsatz}/etb")).await
}

async fn einheiten(app: &axum::Router, cookie: &str, einsatz: i64) -> Vec<Value> {
    liste(app, cookie, &format!("/api/incidents/{einsatz}/units")).await
}

/// Der neue ETB-Eintrag seit `vorher`; genau einer.
async fn ein_neuer_eintrag(app: &axum::Router, cookie: &str, einsatz: i64, vorher: usize) -> Value {
    let nach = etb(app, cookie, einsatz).await;
    assert_eq!(nach.len(), vorher + 1, "genau ein ETB-Eintrag: {nach:#?}");
    nach.into_iter()
        .find(|x| {
            x["inhalt"]
                .as_str()
                .is_some_and(|i| i.starts_with("Nachforderung "))
        })
        .expect("Eintrag der Nachforderung")
}

/// Akzeptanzkriterium „Eintreffen und Verbleib vollständig im Modul Nachforderungen“: aus
/// „Zugesagt“ (ohne Abfahrt) als Einheiten in den Abschnitt Deich, in einem Aufruf; die Einheiten
/// tragen den Abschnitt, die Nachforderung steht auf „Eingetroffen“, ein ETB-Eintrag.
#[tokio::test]
async fn aus_zugesagt_als_einheiten_in_den_abschnitt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let deich = abschnitt(&app, &admin, e, "Deich").await;
    let n = nachforderung(&app, &admin, e, rtw(json!({})), "zugesagt").await;
    let vorher = etb(&app, &admin, e).await.len();

    let (s, antwort) = eintreffen(
        &app,
        &admin,
        e,
        n,
        json!({
            "als": "einheiten",
            "einheiten": [{ "name": "83-1" }, { "name": "83-2" }],
            "abschnitt_id": deich,
        }),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{antwort:?}");
    assert_eq!(antwort["status"], "eingetroffen");
    assert!(antwort["eingetroffen_at"].is_string(), "{antwort:?}");
    assert!(
        antwort["unterwegs_at"].is_null(),
        "Abfahrt bleibt leer: {antwort:?}"
    );
    let ids = antwort["einheit_ids"].as_array().unwrap().clone();
    assert_eq!(ids.len(), 2, "{antwort:?}");

    let alle = einheiten(&app, &admin, e).await;
    for id in &ids {
        let x = alle.iter().find(|x| x["id"] == *id).expect("Einheit");
        assert_eq!(x["abschnitt_id"], deich, "{x:?}");
        assert!(x["aktueller_br_id"].is_null(), "in keinem Raum: {x:?}");
        assert_eq!(x["nachforderung_id"], n);
    }
    let eintrag = ein_neuer_eintrag(&app, &admin, e, vorher).await;
    assert_eq!(
        eintrag["inhalt"],
        "Nachforderung 2× RTW: eingetroffen, als Einheiten übernommen (83-1, 83-2), Abschnitt Deich"
    );
    assert_eq!(eintrag["nachforderung_id"], n);
}

/// Aus „Unterwegs“ in einen frei gewählten Raum (nicht das Ziel): Buchung und Zeitachse wie bei
/// der Übernahme, der ETB-Satz nennt Eintreffen und Raum in einem.
#[tokio::test]
async fn aus_unterwegs_als_einheiten_in_einen_anderen_raum() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let nord = raum(&app, &admin, e, "Nord").await;
    let sued = raum(&app, &admin, e, "Süd").await;
    let n = nachforderung(
        &app,
        &admin,
        e,
        rtw(json!({ "ziel_br_id": nord })),
        "unterwegs",
    )
    .await;
    let vorher = etb(&app, &admin, e).await.len();

    let (s, antwort) = eintreffen(
        &app,
        &admin,
        e,
        n,
        json!({ "als": "einheiten", "einheiten": [{ "name": "83-1" }], "br_id": sued }),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{antwort:?}");
    assert_eq!(antwort["status"], "eingetroffen");
    assert_eq!(
        antwort["ziel_br_id"], nord,
        "das Ziel bleibt (Entscheidung 3)"
    );
    let id = antwort["einheit_ids"][0].as_i64().unwrap();
    let x = einheiten(&app, &admin, e)
        .await
        .into_iter()
        .find(|x| x["id"] == id)
        .unwrap();
    assert_eq!(x["aktueller_br_id"], sued, "{x:?}");
    assert!(x["abschnitt_id"].is_null(), "{x:?}");
    let eintrag = ein_neuer_eintrag(&app, &admin, e, vorher).await;
    assert_eq!(
        eintrag["inhalt"],
        "Nachforderung 2× RTW: eingetroffen, als Einheit übernommen (83-1), im BR Süd"
    );
}

/// „Nur melden“ tut, was der Klick bisher tat, auch direkt aus „Zugesagt“; ein ETB-Eintrag.
#[tokio::test]
async fn nur_melden_aus_zugesagt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let n = nachforderung(&app, &admin, e, rtw(json!({})), "zugesagt").await;
    let vorher = etb(&app, &admin, e).await.len();

    let (s, antwort) = eintreffen(&app, &admin, e, n, json!({ "als": "melden" })).await;
    assert_eq!(s, StatusCode::OK, "{antwort:?}");
    assert_eq!(antwort["status"], "eingetroffen");
    assert_eq!(antwort["einheit_ids"], json!([]));
    let eintrag = ein_neuer_eintrag(&app, &admin, e, vorher).await;
    assert_eq!(eintrag["nachforderung_id"], n);

    // Schon gemeldet: 422, nichts Zweites.
    let (s, j) = eintreffen(&app, &admin, e, n, json!({ "als": "melden" })).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{j:?}");
    assert_eq!(etb(&app, &admin, e).await.len(), vorher + 1);
}

/// Als Material mit Ort: ein Posten mit Bezug am gewählten Ort, die Stufe, ein ETB-Eintrag.
#[tokio::test]
async fn als_material_mit_ort_im_raum() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let nord = raum(&app, &admin, e, "Nord").await;
    let n = nachforderung(
        &app,
        &admin,
        e,
        json!({ "art": "Sandsack", "anzahl": 200, "ziel_br_id": nord }),
        "unterwegs",
    )
    .await;
    let vorher = etb(&app, &admin, e).await.len();

    let (s, antwort) = eintreffen(
        &app,
        &admin,
        e,
        n,
        json!({
            "als": "material",
            "material": { "art": "verbrauchsgut", "menge": 200, "br_id": nord },
        }),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{antwort:?}");
    assert_eq!(antwort["status"], "eingetroffen");
    let posten_ids = antwort["material_ids"].as_array().unwrap().clone();
    assert_eq!(posten_ids.len(), 1, "{antwort:?}");
    let posten = liste(&app, &admin, &format!("/api/incidents/{e}/material"))
        .await
        .into_iter()
        .find(|p| p["id"] == posten_ids[0])
        .expect("Posten");
    assert_eq!(posten["bezeichnung"], "Sandsack");
    assert_eq!(posten["menge"], 200);
    assert_eq!(posten["art"], "verbrauchsgut");
    assert_eq!(posten["br_id"], nord);
    let eintrag = ein_neuer_eintrag(&app, &admin, e, vorher).await;
    assert!(
        eintrag["inhalt"]
            .as_str()
            .unwrap()
            .starts_with("Nachforderung 200× Sandsack: eingetroffen, als Material übernommen: "),
        "{eintrag:?}"
    );
}

/// Prüfkette: 400 (Felder) → 422 (Kombination) → 403 (Modul) → 404 → 422 (Stufe). Nichts wird
/// geschrieben: die Stufe bleibt, kein ETB-Eintrag, keine Einheit.
#[tokio::test]
async fn pruefkette_des_eintreffens() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let nord = raum(&app, &admin, e, "Nord").await;
    let deich = abschnitt(&app, &admin, e, "Deich").await;
    let n = nachforderung(&app, &admin, e, rtw(json!({})), "unterwegs").await;
    let offen = nachforderung(&app, &admin, e, rtw(json!({})), "angefordert").await;
    let vorher = etb(&app, &admin, e).await.len();
    let einheiten_vorher = einheiten(&app, &admin, e).await.len();

    let faelle: Vec<(Value, StatusCode, i64)> = vec![
        // 400: unbekanntes `als`, Menge unter 1.
        (json!({ "als": "fliegen" }), StatusCode::BAD_REQUEST, n),
        (
            json!({ "als": "material", "material": { "art": "verbrauchsgut", "menge": 0 } }),
            StatusCode::BAD_REQUEST,
            n,
        ),
        // 422: zwei Verbleibe; Angaben, die nicht zu `als` passen; keine Einheit.
        (
            json!({ "als": "einheiten", "einheiten": [{ "name": "83-1" }],
                    "br_id": nord, "abschnitt_id": deich }),
            StatusCode::UNPROCESSABLE_ENTITY,
            n,
        ),
        (
            json!({ "als": "melden", "einheiten": [{ "name": "83-1" }] }),
            StatusCode::UNPROCESSABLE_ENTITY,
            n,
        ),
        (
            json!({ "als": "melden", "material": { "menge": 1 } }),
            StatusCode::UNPROCESSABLE_ENTITY,
            n,
        ),
        // 404: fremde Nachforderung.
        (json!({ "als": "melden" }), StatusCode::NOT_FOUND, 999_999),
        // 422: noch nicht zugesagt.
        (
            json!({ "als": "melden" }),
            StatusCode::UNPROCESSABLE_ENTITY,
            offen,
        ),
    ];
    for (body, erwartet, id) in faelle {
        let (s, j) = eintreffen(&app, &admin, e, id, body.clone()).await;
        assert_eq!(s, erwartet, "{body}: {j:?}");
    }
    assert_eq!(lade(&app, &admin, e, n).await["status"], "unterwegs");
    assert_eq!(lade(&app, &admin, e, offen).await["status"], "angefordert");
    assert_eq!(etb(&app, &admin, e).await.len(), vorher);
    assert_eq!(einheiten(&app, &admin, e).await.len(), einheiten_vorher);
}

/// Entscheidung 4: Raum als Verbleib nur mit Modul Bereitstellungsräume. Eine Führungskraft ohne
/// das Modul bekommt 403 für einen Raum, „nur im Einsatz“ geht.
#[tokio::test]
async fn raum_als_verbleib_braucht_das_modul() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let nord = raum(&app, &admin, e, "Nord").await;
    let n = nachforderung(&app, &admin, e, rtw(json!({})), "unterwegs").await;
    let id = benutzer_anlegen(&app, &admin, "fuehrung", "keine").await;
    rolle_setzen(&app, &admin, e, id, "fuehrungspersonal").await;
    let fuehrung = login_cookie(&app, "fuehrung", "fuehrungpw1").await;
    let (s, j) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{e}/module-overrides/bereitstellungsraeume"),
        &admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Override: {j:?}");

    let (s, j) = eintreffen(
        &app,
        &fuehrung,
        e,
        n,
        json!({ "als": "einheiten", "einheiten": [{ "name": "83-1" }], "br_id": nord }),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{j:?}");
    assert_eq!(lade(&app, &admin, e, n).await["status"], "unterwegs");

    let (s, j) = eintreffen(
        &app,
        &fuehrung,
        e,
        n,
        json!({ "als": "einheiten", "einheiten": [{ "name": "83-1" }] }),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j:?}");
    assert_eq!(j["status"], "eingetroffen");
}

/// „Als Einheit übernehmen“ an der eingetroffenen Karte mit demselben freien Verbleib: ein
/// Abschnitt per `abschnitt_id`, ein anderer Raum per `br_id`.
#[tokio::test]
async fn uebernahme_mit_freiem_verbleib() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let sued = raum(&app, &admin, e, "Süd").await;
    let deich = abschnitt(&app, &admin, e, "Deich").await;
    let n = nachforderung(&app, &admin, e, rtw(json!({})), "unterwegs").await;
    let (s, j) = eintreffen(&app, &admin, e, n, json!({ "als": "melden" })).await;
    assert_eq!(s, StatusCode::OK, "{j:?}");
    let url = format!("/api/incidents/{e}/units/from-resource-request");

    let (s, j) = anfrage(
        &app,
        "POST",
        &url,
        &admin,
        Some(
            &json!({ "nachforderung_id": n, "einheiten": [{ "name": "83-1" }],
                     "abschnitt_id": deich })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{j:?}");
    let (s, j) = anfrage(
        &app,
        "POST",
        &url,
        &admin,
        Some(
            &json!({ "nachforderung_id": n, "einheiten": [{ "name": "83-2" }], "br_id": sued })
                .to_string(),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{j:?}");
    let alle = einheiten(&app, &admin, e).await;
    let x = |name: &str| alle.iter().find(|x| x["name"] == name).unwrap().clone();
    assert_eq!(x("83-1")["abschnitt_id"], deich);
    assert!(x("83-1")["aktueller_br_id"].is_null());
    assert_eq!(x("83-2")["aktueller_br_id"], sued);
}
