//! Integrationstests für GET/PUT /api/org-settings.
//!
//! Berechtigungsmatrix:
//!   GET  — admin ✓, fuehrungskraft ✓, nicht eingeloggt → 401
//!   PUT  — admin ✓ (200 + persistiert), fuehrungskraft → 403, ungültig → 400

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use lifeline_hub::org::einstellungen as org_einstellungen;
use serde_json::Value;
use tower::ServiceExt;

use crate::common;
use common::{anfrage, login_cookie, setup};

// ----------------------------- Test-Harness -----------------------------

/// Legt über die Admin-Benutzerverwaltung einen neuen Benutzer an.
async fn benutzer_anlegen(
    app: &axum::Router,
    admin_cookie: &str,
    benutzername: &str,
    passwort: &str,
    org_rolle: &str,
) {
    let body = format!(
        r#"{{"anzeigename":"{benutzername}","benutzername":"{benutzername}","passwort":"{passwort}","org_rolle":"{org_rolle}"}}"#
    );
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/users")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, admin_cookie)
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(
        resp.status(),
        StatusCode::CREATED,
        "Benutzer anlegen muss klappen"
    ); // Die Anlage stellt unter Änderungszwang (LFH-1121); die Tests melden sich gleich an.
    common::zwang_aufheben(benutzername).await;
}

/// GET /api/org-settings mit Cookie; liefert (StatusCode, Body).
async fn get_einstellungen(app: &axum::Router, cookie: Option<&str>) -> (StatusCode, Value) {
    let mut builder = Request::builder().method("GET").uri("/api/org-settings");
    if let Some(c) = cookie {
        builder = builder.header(header::COOKIE, c);
    }
    let resp = app
        .clone()
        .oneshot(builder.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let body = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    };
    (status, body)
}

/// PUT /api/org-settings mit Cookie und Body; liefert (StatusCode, Body).
async fn put_einstellungen(
    app: &axum::Router,
    cookie: &str,
    body: serde_json::Value,
) -> (StatusCode, Value) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PUT")
                .uri("/api/org-settings")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, cookie)
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let body = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    };
    (status, body)
}

// ----------------------------- Tests -----------------------------

/// GET als Führungskraft → 200 (darf lesen).
#[tokio::test]
async fn get_als_fuehrungskraft_liefert_200() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    benutzer_anlegen(&app, &admin_cookie, "fk", "fkpw1234", "fuehrungskraft").await;
    let fk_cookie = login_cookie(&app, "fk", "fkpw1234").await;

    let (status, _body) = get_einstellungen(&app, Some(&fk_cookie)).await;
    assert_eq!(status, StatusCode::OK);
}

/// PUT als Führungskraft → 403 (darf nicht schreiben).
#[tokio::test]
async fn put_als_fuehrungskraft_ist_403() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    benutzer_anlegen(&app, &admin_cookie, "fk", "fkpw1234", "fuehrungskraft").await;
    let fk_cookie = login_cookie(&app, "fk", "fkpw1234").await;

    let (status, _body) = put_einstellungen(
        &app,
        &fk_cookie,
        serde_json::json!({"zeitzone": "Europe/Berlin"}),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

/// PUT als Admin mit gültigen Daten → 200 und persistiert (Re-GET liefert Werte).
#[tokio::test]
async fn put_als_admin_gueltig_persistiert() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let body = serde_json::json!({
        "zeitzone": "Europe/Berlin",
        "zeitdarstellung": "taktisch",
        "einheiten": "metrisch",
        "koordinatenformat": "mgrs",
        "retention_dauer_tage": 365,
        "etb_nummer_praefix": "EB-",
        "meldung_bestaetigung_frist_min": 30,
        "auftrag_quittierung_frist_min": 45,
        "auto_etb_eintraege": false
    });

    let (status, resp_body) = put_einstellungen(&app, &admin_cookie, body).await;
    assert_eq!(
        status,
        StatusCode::OK,
        "PUT muss 200 liefern; body={resp_body}"
    );

    // Persistenz: Re-GET liefert dieselben Werte.
    let (get_status, get_body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(get_status, StatusCode::OK);
    assert_eq!(get_body["zeitzone"], "Europe/Berlin");
    assert_eq!(get_body["zeitdarstellung"], "taktisch");
    assert_eq!(get_body["einheiten"], "metrisch");
    assert_eq!(get_body["koordinatenformat"], "mgrs");
    assert_eq!(get_body["retention_dauer_tage"], 365);
    assert_eq!(get_body["etb_nummer_praefix"], "EB-");
    assert_eq!(get_body["meldung_bestaetigung_frist_min"], 30);
    assert_eq!(get_body["auftrag_quittierung_frist_min"], 45);
    assert_eq!(get_body["auto_etb_eintraege"], 0); // false → 0
}

/// PUT als Admin mit `retention_dauer_tage=0` → 400 (0 ist ungültig; 1..=3650).
#[tokio::test]
async fn put_als_admin_ungueltig_retention_null_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, _body) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"retention_dauer_tage": 0}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

/// PZC-Liste (LLH-2549): eine mitgelieferte Kennung wird gespeichert, eine unbekannte ist 400
/// (unbekannter Wert, `src/AGENTS.md`, Statuscode-Konvention), leer heißt Vorgabe.
#[tokio::test]
async fn pzc_liste_wird_gespeichert_und_unbekannte_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"pzc_liste": "by-2023-12"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    let (_, get_body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(get_body["pzc_liste"], "by-2023-12");

    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"pzc_liste": "bund-1.3.11"}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (_, get_body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(
        get_body["pzc_liste"], "by-2023-12",
        "abgelehnt ändert nichts"
    );

    let (status, _) =
        put_einstellungen(&app, &admin_cookie, serde_json::json!({"pzc_liste": "  "})).await;
    assert_eq!(status, StatusCode::OK);
    let (_, get_body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(get_body["pzc_liste"], Value::Null, "leer = Vorgabe");
}

/// GET /api/pzc-lists liest jede angemeldete Person, auch ohne Org-Rolle; ohne Anmeldung 401.
#[tokio::test]
async fn pzc_listen_liest_jede_angemeldete_person() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin_cookie, "helfer", "helferpw12", "keine").await;
    let cookie = login_cookie(&app, "helfer", "helferpw12").await;

    let (status, body) = anfrage(&app, "GET", "/api/pzc-lists", &cookie, None).await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    assert_eq!(body["default_key"], "ost-1.1");
    let listen = body["lists"].as_array().unwrap();
    let ost = listen.iter().find(|l| l["key"] == "ost-1.1").unwrap();
    assert!(listen.iter().any(|l| l["key"] == "by-2023-12"));
    assert_eq!(
        ost["region"],
        "Berlin, Brandenburg, Sachsen, Sachsen-Anhalt"
    );
    assert_eq!(ost["valid_from"], "2024-02-01");
    let codes = ost["codes"].as_array().unwrap();
    let stemi = codes.iter().find(|c| c["number"] == "332").unwrap();
    assert_eq!(stemi["urgencies"], serde_json::json!([1]));
    let reanimation = codes.iter().find(|c| c["number"] == "131").unwrap();
    assert_eq!(reanimation["group"], "Reanimation");
    assert!(
        !reanimation.as_object().unwrap().contains_key("urgencies"),
        "ohne Einschränkung fehlt das Feld"
    );

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/pzc-lists")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
}

/// GET ohne eingeloggten Benutzer → 401.
#[tokio::test]
async fn get_ohne_login_ist_401() {
    let app = setup().await;
    let (status, _body) = get_einstellungen(&app, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

// ─── Modul-Rollen-Defaults ─────────────────────────────────────────────────

/// PUT /api/org-module-settings/:modul_key mit Cookie und Body; liefert (StatusCode, Body).
async fn put_modul_einstellung(
    app: &axum::Router,
    cookie: &str,
    modul_key: &str,
    body: serde_json::Value,
) -> (StatusCode, Value) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("PUT")
                .uri(format!("/api/org-module-settings/{modul_key}"))
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, cookie)
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let body = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    };
    (status, body)
}

/// GET als Führungskraft → 200 (Map der Modul-Rollen-Defaults).
#[tokio::test]
async fn modul_get_als_fuehrungskraft_liefert_200() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    benutzer_anlegen(&app, &admin_cookie, "fk2", "fkpw5678", "fuehrungskraft").await;
    let fk_cookie = login_cookie(&app, "fk2", "fkpw5678").await;

    let (status, body) = anfrage(&app, "GET", "/api/org-module-settings", &fk_cookie, None).await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    // Leere Map, noch kein Default gesetzt.
    assert!(body.is_object(), "Antwort muss ein Objekt sein");
}

/// PUT als Führungskraft → 403 (nur admin darf schreiben).
#[tokio::test]
async fn modul_put_als_fuehrungskraft_ist_403() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    benutzer_anlegen(&app, &admin_cookie, "fk3", "fkpw9012", "fuehrungskraft").await;
    let fk_cookie = login_cookie(&app, "fk3", "fkpw9012").await;

    let (status, _body) = put_modul_einstellung(
        &app,
        &fk_cookie,
        "etb",
        serde_json::json!({"benoetigte_rolle": "fuehrungskraft"}),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

/// PUT als Admin mit gültigem modul_key + gültiger Rolle → 200, persistiert in GET.
#[tokio::test]
async fn modul_put_als_admin_gueltig_persistiert() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = put_modul_einstellung(
        &app,
        &admin_cookie,
        "etb",
        serde_json::json!({"benoetigte_rolle": "fuehrungskraft"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "PUT muss 200 liefern; body={body}");

    // Persistenz: Re-GET enthält den Eintrag.
    let (get_status, get_body) =
        anfrage(&app, "GET", "/api/org-module-settings", &admin_cookie, None).await;
    assert_eq!(get_status, StatusCode::OK);
    assert_eq!(
        get_body["etb"],
        serde_json::json!({"benoetigte_rolle": "fuehrungskraft", "sichtbar": true}),
        "Map muss etb→fuehrungskraft enthalten, sichtbar ohne Vorgabe; body={get_body}"
    );
}

/// PUT mit unbekanntem modul_key → 400.
#[tokio::test]
async fn modul_put_ungueltiiger_modul_key_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, _body) = put_modul_einstellung(
        &app,
        &admin_cookie,
        "gibtsnicht",
        serde_json::json!({"benoetigte_rolle": "admin"}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

/// PUT mit ungültiger Rolle ('quatsch') → 400.
#[tokio::test]
async fn modul_put_ungueltige_rolle_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, _body) = put_modul_einstellung(
        &app,
        &admin_cookie,
        "etb",
        serde_json::json!({"benoetigte_rolle": "quatsch"}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    // Nichts gespeichert (Spec `modul-freigabe`, LFH-1150): die Map bleibt ohne `etb`.
    let (_, map) = anfrage(&app, "GET", "/api/org-module-settings", &admin_cookie, None).await;
    assert!(map.get("etb").is_none(), "map={map}");
}

/// PUT mit der Stufe „Führung im Einsatz“ (LFH-1150) → 200; die Vorgabe trägt den Wert.
#[tokio::test]
async fn modul_put_einsatzfuehrung_ist_gueltig() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = put_modul_einstellung(
        &app,
        &admin_cookie,
        "schaeden",
        serde_json::json!({"benoetigte_rolle": "einsatzfuehrung"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    let (_, get_body) = anfrage(&app, "GET", "/api/org-module-settings", &admin_cookie, None).await;
    assert_eq!(
        get_body["schaeden"]["benoetigte_rolle"], "einsatzfuehrung",
        "body={get_body}"
    );
}

/// GET /api/org-settings als Benutzer mit org_rolle=keine → 403.
#[tokio::test]
async fn get_als_keine_liefert_403() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    benutzer_anlegen(&app, &admin_cookie, "kein1", "keinpw12", "keine").await;
    let kein_cookie = login_cookie(&app, "kein1", "keinpw12").await;

    let (status, _body) = get_einstellungen(&app, Some(&kein_cookie)).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

/// GET /api/org-module-settings als Benutzer mit org_rolle=keine → 403.
#[tokio::test]
async fn modul_get_als_keine_liefert_403() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    benutzer_anlegen(&app, &admin_cookie, "kein2", "keinpw12", "keine").await;
    let kein_cookie = login_cookie(&app, "kein2", "keinpw12").await;

    let (status, _body) =
        anfrage(&app, "GET", "/api/org-module-settings", &kein_cookie, None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

/// PUT mit modul_key aus NICHT_AUSBLENDBAR → 200 (Rollen-Default ≠ Sichtbarkeit, kein Sonderfall).
#[tokio::test]
async fn modul_put_nicht_ausblendbar_key_ist_erlaubt() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    // 'einsatzdaten' ist NICHT_AUSBLENDBAR, aber ein gültiger modul_key.
    let (status, body) = put_modul_einstellung(
        &app,
        &admin_cookie,
        "einsatzdaten",
        serde_json::json!({"benoetigte_rolle": "fuehrungskraft"}),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "NICHT_AUSBLENDBAR-Key muss als Rollen-Default setzbar sein; body={body}"
    );
}

// ─── Sichtbarkeits-Vorgabe je Modul (LLH-1179) ───────────────────────────────

async fn modul_vorgaben(app: &axum::Router, cookie: &str) -> Value {
    let (status, body) = anfrage(app, "GET", "/api/org-module-settings", cookie, None).await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    body
}

/// Ausblenden, nur die Rolle ändern (Ausblendung bleibt), wieder einblenden.
#[tokio::test]
async fn modul_sichtbarkeit_setzen_rolle_allein_und_zuruecknehmen() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = put_modul_einstellung(
        &app,
        &admin_cookie,
        "lagebesprechung",
        serde_json::json!({"benoetigte_rolle": null, "sichtbar": false}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    assert_eq!(
        modul_vorgaben(&app, &admin_cookie).await["lagebesprechung"],
        serde_json::json!({"benoetigte_rolle": null, "sichtbar": false})
    );

    // Ein Aufruf nur mit der Rolle hebt die Ausblendung nicht auf.
    let (status, _) = put_modul_einstellung(
        &app,
        &admin_cookie,
        "lagebesprechung",
        serde_json::json!({"benoetigte_rolle": "admin"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        modul_vorgaben(&app, &admin_cookie).await["lagebesprechung"],
        serde_json::json!({"benoetigte_rolle": "admin", "sichtbar": false})
    );

    let (status, _) = put_modul_einstellung(
        &app,
        &admin_cookie,
        "lagebesprechung",
        serde_json::json!({"benoetigte_rolle": "admin", "sichtbar": true}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        modul_vorgaben(&app, &admin_cookie).await["lagebesprechung"]["sichtbar"],
        true
    );
}

/// Die Führungskraft liest, ändert aber nichts: 403, die Vorgabe bleibt.
#[tokio::test]
async fn modul_sichtbarkeit_als_fuehrungskraft_ist_403() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin_cookie, "fk4", "fkpw3456", "fuehrungskraft").await;
    let fk_cookie = login_cookie(&app, "fk4", "fkpw3456").await;

    let (status, _) = put_modul_einstellung(
        &app,
        &fk_cookie,
        "lagebesprechung",
        serde_json::json!({"benoetigte_rolle": null, "sichtbar": false}),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert!(modul_vorgaben(&app, &fk_cookie)
        .await
        .get("lagebesprechung")
        .is_none());
}

/// Ein Nicht-Boolean wird abgewiesen, ohne etwas zu speichern.
#[tokio::test]
async fn modul_sichtbarkeit_ungueltiger_wert_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, _) = put_modul_einstellung(
        &app,
        &admin_cookie,
        "lagebesprechung",
        serde_json::json!({"benoetigte_rolle": null, "sichtbar": "nein"}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(modul_vorgaben(&app, &admin_cookie)
        .await
        .get("lagebesprechung")
        .is_none());
}

/// Selbst-Aussperr-Schutz: ein nicht ausblendbares Modul lässt sich nicht ausblenden.
#[tokio::test]
async fn modul_sichtbarkeit_nicht_ausblendbar_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    for key in ["einsatzdaten", "einsatz-einstellungen"] {
        let (status, _) = put_modul_einstellung(
            &app,
            &admin_cookie,
            key,
            serde_json::json!({"benoetigte_rolle": null, "sichtbar": false}),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{key}");
        assert!(
            modul_vorgaben(&app, &admin_cookie).await.get(key).is_none(),
            "{key}"
        );
    }
}

// ─── Einsatznummer-Präfix (LFH-617) ─────────────────────────────────────────

/// Das Präfix der Einsatznummer ist eine Org-Nummernkreis-Einstellung: PUT → GET liefert
/// es, und der nächste neue Einsatz trägt es (eingefroren in seine Nummer).
#[tokio::test]
async fn einsatz_nummer_praefix_persistiert_und_greift_beim_anlegen() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"einsatz_nummer_praefix": " WF- "}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    let (_, get_body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(
        get_body["einsatz_nummer_praefix"], "WF-",
        "getrimmt gespeichert"
    );

    let (status, einsatz) = anfrage(
        &app,
        "POST",
        "/api/incidents",
        &admin_cookie,
        Some(r#"{"bezeichnung":"Lage"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "body={einsatz}");
    let nr = einsatz["einsatznummer_intern"].as_str().unwrap();
    assert!(
        nr.starts_with("WF-") && nr.ends_with("-0001"),
        "Nummer {nr}"
    );
}

/// Dieselbe Whitelist wie die übrigen Präfixe: zu lang oder unerlaubtes Zeichen → 400,
/// der gespeicherte Wert bleibt stehen.
#[tokio::test]
async fn einsatz_nummer_praefix_ungueltig_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"einsatz_nummer_praefix": "WF-"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    for schlecht in ["NEUNZEICH", "E#"] {
        let (status, _) = put_einstellungen(
            &app,
            &admin_cookie,
            serde_json::json!({"einsatz_nummer_praefix": schlecht}),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{schlecht} muss 400 sein");
    }
    let (_, get_body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(get_body["einsatz_nummer_praefix"], "WF-");
}

// ------------------- Kategorie-Vorgaben (LFH-749) -------------------

/// Spec `aufbewahrung-kategorien`, „Dauer mit Rechtsgrundlage“ und „Neue Organisation“: eine
/// neue Organisation hat keine Kategorie-Dauer; der Admin speichert Dauer und Rechtsgrundlage,
/// GET liefert beides; ein PUT ohne das Feld lässt sie stehen.
#[tokio::test]
async fn kategorie_vorgabe_speichern_und_lesen() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (_, leer) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(leer["aufbewahrung_kategorien"], serde_json::json!([]));

    let (status, body) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"aufbewahrung_kategorien": [
            {"kategorie": "personenauskunft", "dauer_tage": 0,
             "rechtsgrundlage": "§ 46 Abs. 5 BHKG NRW"}
        ]}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "body={body}");

    let (_, gelesen) = get_einstellungen(&app, Some(&admin_cookie)).await;
    let erwartet = serde_json::json!([
        {"kategorie": "personenauskunft", "dauer_tage": 0,
         "rechtsgrundlage": "§ 46 Abs. 5 BHKG NRW"}
    ]);
    assert_eq!(gelesen["aufbewahrung_kategorien"], erwartet);

    // PUT ohne das Feld: die Vorgaben bleiben.
    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"zeitzone": "Europe/Berlin"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, gelesen) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(gelesen["aufbewahrung_kategorien"], erwartet);

    // Leere Liste: alle Vorgaben weg.
    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"aufbewahrung_kategorien": []}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, gelesen) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(gelesen["aufbewahrung_kategorien"], serde_json::json!([]));
}

/// „Dauer ohne Rechtsgrundlage“, Dauer außerhalb 0..=3650 und unbekannte Kategorie → 400 und
/// nichts geändert (Statuscode-Konvention, `src/AGENTS.md`: fehlendes Pflichtfeld).
#[tokio::test]
async fn kategorie_vorgabe_ungueltig() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"zeitzone": "Europe/Berlin", "aufbewahrung_kategorien": [
            {"kategorie": "anhaenge", "dauer_tage": 30}
        ]}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (_, gelesen) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(gelesen["aufbewahrung_kategorien"], serde_json::json!([]));
    assert_eq!(gelesen["zeitzone"], Value::Null, "nichts geändert");

    for falsch in [
        serde_json::json!({"kategorie": "anhaenge", "dauer_tage": 3651, "rechtsgrundlage": "x"}),
        serde_json::json!({"kategorie": "anhaenge", "dauer_tage": -1, "rechtsgrundlage": "x"}),
        serde_json::json!({"kategorie": "einsatzkraefte", "dauer_tage": 5, "rechtsgrundlage": "x"}),
    ] {
        let (status, _) = put_einstellungen(
            &app,
            &admin_cookie,
            serde_json::json!({"aufbewahrung_kategorien": [falsch]}),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{falsch}");
    }
}

/// „Führungskraft“: eine org-weite Führungskraft darf keine Kategorie-Dauer speichern.
#[tokio::test]
async fn kategorie_vorgabe_als_fuehrungskraft_ist_403() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin_cookie, "fk", "fkpw1234", "fuehrungskraft").await;
    let fk_cookie = login_cookie(&app, "fk", "fkpw1234").await;

    let (status, _) = put_einstellungen(
        &app,
        &fk_cookie,
        serde_json::json!({"aufbewahrung_kategorien": [
            {"kategorie": "anhaenge", "dauer_tage": 30, "rechtsgrundlage": "x"}
        ]}),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

// ------------------ Skelett-Frist (LFH-750, Spec `aufbewahrung`) ------------------

/// Erstmaliges Setzen ohne Bestätigung → 409, die Einstellung bleibt leer.
#[tokio::test]
async fn skelett_dauer_erstmals_ohne_bestaetigung_ist_409() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"skelett_dauer_tage": 3650}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (_, body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert!(
        !body.as_object().unwrap().contains_key("skelett_dauer_tage"),
        "body={body}"
    );
}

/// Erstmaliges Setzen mit Bestätigung → 200 und persistiert.
#[tokio::test]
async fn skelett_dauer_erstmals_mit_bestaetigung_persistiert() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"skelett_dauer_tage": 3650, "skelett_dauer_bestaetigt": true}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    let (_, body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(body["skelett_dauer_tage"], 3650);
}

/// Verlängern und Gleichlassen brauchen keine Bestätigung, Verkürzen schon.
#[tokio::test]
async fn skelett_dauer_verlaengern_ohne_verkuerzen_mit_bestaetigung() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"skelett_dauer_tage": 3650, "skelett_dauer_bestaetigt": true}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"skelett_dauer_tage": 3650}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "Gleichlassen ohne Bestätigung");

    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"skelett_dauer_tage": 4000}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "Verlängern ohne Bestätigung");

    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"skelett_dauer_tage": 365}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "Verkürzen ohne Bestätigung");
    let (_, body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(body["skelett_dauer_tage"], 4000, "409 schreibt nichts");

    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"skelett_dauer_tage": 365, "skelett_dauer_bestaetigt": true}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(body["skelett_dauer_tage"], 365);
}

/// Leeren gilt ohne Bestätigung.
#[tokio::test]
async fn skelett_dauer_leeren_ohne_bestaetigung() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"skelett_dauer_tage": 3650, "skelett_dauer_bestaetigt": true}),
    )
    .await;

    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"skelett_dauer_tage": null}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert!(
        !body.as_object().unwrap().contains_key("skelett_dauer_tage"),
        "body={body}"
    );
}

/// Außerhalb 1..=36500 → 400, auch mit Bestätigung.
#[tokio::test]
async fn skelett_dauer_ausserhalb_des_bereichs_ist_400() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    for v in [0, 36501] {
        let (status, _) = put_einstellungen(
            &app,
            &admin_cookie,
            serde_json::json!({"skelett_dauer_tage": v, "skelett_dauer_bestaetigt": true}),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "Wert {v}");
    }
}

/// Eine org-weite Führungskraft darf die Skelett-Frist nicht ändern → 403.
#[tokio::test]
async fn skelett_dauer_als_fuehrungskraft_ist_403() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin_cookie, "fk", "fkpw1234", "fuehrungskraft").await;
    let fk_cookie = login_cookie(&app, "fk", "fkpw1234").await;

    let (status, _) = put_einstellungen(
        &app,
        &fk_cookie,
        serde_json::json!({"skelett_dauer_tage": 3650, "skelett_dauer_bestaetigt": true}),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

// ------------------ Nachbereitung (LLH-1494, Spec `aufbewahrung`) ------------------

/// Setzen, Lesen und Leeren der Nachbereitung; außerhalb von 1–3650 Tagen → 400.
#[tokio::test]
async fn nachbereitung_tage_setzen_grenzen_und_leeren() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"nachbereitung_tage": 30}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    let (_, body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(body["nachbereitung_tage"], 30);

    for falsch in [0, -1, 3651] {
        let (status, _) = put_einstellungen(
            &app,
            &admin_cookie,
            serde_json::json!({"nachbereitung_tage": falsch}),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{falsch}");
    }
    let (_, body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(body["nachbereitung_tage"], 30, "400 schreibt nichts");

    let (status, _) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"nachbereitung_tage": 3650}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "Obergrenze gilt");

    let (status, _) = put_einstellungen(&app, &admin_cookie, serde_json::json!({})).await;
    assert_eq!(status, StatusCode::OK);
    let (_, body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert!(
        !body.as_object().unwrap().contains_key("nachbereitung_tage"),
        "Vollersatz leert: body={body}"
    );
}

// ----------------------------- Fremdebenen im eigenen Netz -----------------------------

/// Einträge der Admin-Spur zum Schalter: (Aktion, Ziel).
async fn lan_spur(pool: &sqlx::SqlitePool) -> Vec<(String, String)> {
    sqlx::query_as(
        "SELECT aktion, ziel FROM admin_audit \
         WHERE aktion LIKE 'fremdebenen_lan_%' ORDER BY id",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

/// PUT /api/org-settings/foreign-layers/lan (LLH-2131).
async fn put_lan(app: &axum::Router, cookie: &str, allowed: bool) -> (StatusCode, Value) {
    common::anfrage_json(
        app,
        "PUT",
        "/api/org-settings/foreign-layers/lan",
        cookie,
        Some(&serde_json::json!({ "allowed": allowed })),
    )
    .await
}

/// Ohne Zeile und ohne gesetzten Wert ist der Abruf im eigenen Netz aus.
#[tokio::test]
async fn fremdebenen_lan_ist_standardmaessig_aus() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = get_einstellungen(&app, Some(&admin)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["fremdebenen_lan_erlaubt"], false);
    assert!(!org_einstellungen::is_fremdebenen_lan_erlaubt(&pool, 1)
        .await
        .unwrap());

    // Eine Zeile aus einem anderen PUT ändert den Standard nicht.
    let (status, body) =
        put_einstellungen(&app, &admin, serde_json::json!({"zeitzone": "UTC"})).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["fremdebenen_lan_erlaubt"], false);
}

/// Der Admin erlaubt und entzieht über den eigenen Schreibweg; jede Änderung steht in der
/// Admin-Spur, ein gleicher Wert nicht.
#[tokio::test]
async fn fremdebenen_lan_setzen_schreibt_die_admin_spur_nur_bei_aenderung() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = put_lan(&app, &admin, true).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["fremdebenen_lan_erlaubt"], true);
    let (_, gelesen) = get_einstellungen(&app, Some(&admin)).await;
    assert_eq!(gelesen["fremdebenen_lan_erlaubt"], true);
    assert!(org_einstellungen::is_fremdebenen_lan_erlaubt(&pool, 1)
        .await
        .unwrap());
    assert_eq!(
        lan_spur(&pool).await,
        vec![("fremdebenen_lan_erlaubt".into(), "fremdebenen_lan".into())]
    );

    // Derselbe Wert noch einmal: keine neue Zeile in der Spur.
    let (status, _) = put_lan(&app, &admin, true).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(lan_spur(&pool).await.len(), 1);

    // Der Vollersatz der übrigen Einstellungen lässt den Schalter stehen.
    let (status, body) =
        put_einstellungen(&app, &admin, serde_json::json!({"zeitzone": "UTC"})).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["fremdebenen_lan_erlaubt"], true);
    assert_eq!(lan_spur(&pool).await.len(), 1);

    // Entziehen.
    let (status, body) = put_lan(&app, &admin, false).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["fremdebenen_lan_erlaubt"], false);
    assert_eq!(body["zeitzone"], "UTC", "nur der Schalter ändert sich");
    assert_eq!(
        lan_spur(&pool).await,
        vec![
            ("fremdebenen_lan_erlaubt".into(), "fremdebenen_lan".into()),
            ("fremdebenen_lan_entzogen".into(), "fremdebenen_lan".into()),
        ]
    );
}

/// Der allgemeine PUT schreibt den Schalter nicht mehr: ein älterer Client, der das Feld noch
/// sendet, ändert nichts und hinterlässt keine Spur.
#[tokio::test]
async fn allgemeiner_put_aendert_den_lan_schalter_nicht() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = put_einstellungen(
        &app,
        &admin,
        serde_json::json!({"fremdebenen_lan_erlaubt": true}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["fremdebenen_lan_erlaubt"], false);
    assert!(lan_spur(&pool).await.is_empty());
}

/// Eine Führungskraft darf den Schalter nicht setzen; nichts ändert sich.
#[tokio::test]
async fn fremdebenen_lan_als_fuehrungskraft_ist_403() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "fk", "fkpw1234", "fuehrungskraft").await;
    let fk = login_cookie(&app, "fk", "fkpw1234").await;

    let (status, _) = put_lan(&app, &fk, true).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert!(!org_einstellungen::is_fremdebenen_lan_erlaubt(&pool, 1)
        .await
        .unwrap());
    assert!(lan_spur(&pool).await.is_empty());
}

// ─── Ortung im Einsatz (Helfer-App, Spec 2026-11-24-vakwvkpg) ─────────────

/// Beide Schalter sind anfangs aus; wer „Ortung im Einsatz“ einschaltet, wird mit Zeitpunkt
/// festgehalten; „Auch Personen orten“ ohne den ersten Schalter ist ein unbrauchbarer
/// Zusammenhang (422) und schreibt nichts.
#[tokio::test]
async fn org_ortung_ist_anfangs_aus_und_braucht_bestaetigung() {
    let app = setup().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["ortung_im_einsatz"], false, "body={body}");
    assert_eq!(body["ortung_personen"], false, "body={body}");
    assert!(body["ortung_bestaetigt_at"].is_null(), "body={body}");

    let (status, body) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"ortung_personen": true, "ortung_im_einsatz": false}),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "body={body}");
    let (_, body) = get_einstellungen(&app, Some(&admin_cookie)).await;
    assert_eq!(body["ortung_personen"], false, "422 schreibt nichts");

    let (status, body) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"ortung_im_einsatz": true}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    assert_eq!(body["ortung_im_einsatz"], true);
    assert_eq!(body["ortung_personen"], false);
    let bestaetigt = body["ortung_bestaetigt_at"].clone();
    assert!(bestaetigt.is_string(), "Bestätigung gesetzt: body={body}");

    // Ein weiterer PUT, der den Schalter an lässt, schreibt die Bestätigung nicht neu; ein PUT
    // ohne die Felder lässt die Ortung stehen (kein stilles Abschalten durch ältere Clients).
    let (status, body) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"ortung_im_einsatz": true, "ortung_personen": true}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    assert_eq!(body["ortung_personen"], true);
    assert_eq!(body["ortung_bestaetigt_at"], bestaetigt);
    let (status, body) = put_einstellungen(&app, &admin_cookie, serde_json::json!({})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["ortung_im_einsatz"], true, "fehlend = unverändert");
    assert_eq!(body["ortung_personen"], true, "fehlend = unverändert");

    // Abschalten nimmt „Personen orten“ mit.
    let (status, body) = put_einstellungen(
        &app,
        &admin_cookie,
        serde_json::json!({"ortung_im_einsatz": false}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "body={body}");
    assert_eq!(body["ortung_im_einsatz"], false);
    assert_eq!(body["ortung_personen"], false);
}

/// Einträge der Admin-Spur zur Ortung: (Aktion, Ziel, akteur_name, Zeitpunkt gesetzt).
async fn ortung_spur(pool: &sqlx::SqlitePool) -> Vec<(String, String, Option<String>, bool)> {
    sqlx::query_as(
        "SELECT aktion, ziel, akteur_name, zeitpunkt IS NOT NULL FROM admin_audit \
         WHERE aktion LIKE 'ortung_%' ORDER BY id",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

/// LLH-2120: Jeder Wechsel eines Ortungsschalters steht mit Person und Zeitpunkt in der
/// Admin-Spur; ein gleicher oder fehlender Wert schreibt nichts. Geht die Ortung aus, während
/// „Personen orten“ an war, wechseln beide Schalter, also zwei Zeilen.
#[tokio::test]
async fn ortung_umschalten_schreibt_die_admin_spur_nur_bei_wechsel() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let zeile = |aktion: &str, ziel: &str| {
        (
            aktion.to_string(),
            ziel.to_string(),
            Some("admin".to_string()),
            true,
        )
    };

    let (status, body) =
        put_einstellungen(&app, &admin, serde_json::json!({"ortung_im_einsatz": true})).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(
        ortung_spur(&pool).await,
        vec![zeile("ortung_eingeschaltet", "ortung")]
    );

    // Gleicher Wert, fehlendes Feld: keine neue Zeile.
    for body in [
        serde_json::json!({"ortung_im_einsatz": true}),
        serde_json::json!({"zeitzone": "UTC"}),
    ] {
        let (status, _) = put_einstellungen(&app, &admin, body).await;
        assert_eq!(status, StatusCode::OK);
    }
    assert_eq!(ortung_spur(&pool).await.len(), 1);

    let (status, _) = put_einstellungen(
        &app,
        &admin,
        serde_json::json!({"ortung_im_einsatz": true, "ortung_personen": true}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Eine abgelehnte Anfrage (422) schreibt nichts.
    let (status, _) = put_einstellungen(
        &app,
        &admin,
        serde_json::json!({"ortung_im_einsatz": false, "ortung_personen": true}),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);

    let (status, _) = put_einstellungen(
        &app,
        &admin,
        serde_json::json!({"ortung_im_einsatz": false}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        ortung_spur(&pool).await,
        vec![
            zeile("ortung_eingeschaltet", "ortung"),
            zeile("ortung_personen_eingeschaltet", "ortung_personen"),
            zeile("ortung_ausgeschaltet", "ortung"),
            zeile("ortung_personen_ausgeschaltet", "ortung_personen"),
        ]
    );
}

/// Eine Führungskraft schaltet nicht (403) und hinterlässt keine Spur.
#[tokio::test]
async fn ortung_als_fuehrungskraft_schreibt_keine_spur() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "fk", "fkpw1234", "fuehrungskraft").await;
    let fk = login_cookie(&app, "fk", "fkpw1234").await;

    let (status, _) =
        put_einstellungen(&app, &fk, serde_json::json!({"ortung_im_einsatz": true})).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert!(ortung_spur(&pool).await.is_empty());
}

/// Zeilen der Fristen in der Admin-Spur (LLH-2140): Aktion, Ziel, Akteur, Detail als JSON.
async fn fristen_spur(pool: &sqlx::SqlitePool) -> Vec<(String, String, Option<String>, Value)> {
    let zeilen: Vec<(String, String, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT aktion, ziel, akteur_name, detail FROM admin_audit \
         WHERE aktion LIKE '%_frist_geaendert' ORDER BY id",
    )
    .fetch_all(pool)
    .await
    .unwrap();
    zeilen
        .into_iter()
        .map(|(a, z, n, d)| {
            let detail = d.map_or(Value::Null, |d| serde_json::from_str(&d).unwrap());
            (a, z, n, detail)
        })
        .collect()
}

/// LLH-2140: Eine geänderte Aufbewahrungs-Dauer, Skelett-Frist oder Nachbereitung steht mit
/// Person, altem und neuem Wert in der Admin-Spur. Dieselben Werte erneut speichern schreibt
/// nichts, eine abgewiesene Anfrage auch nicht; ein fehlendes Feld leert die Frist (Vollersatz)
/// und zählt als Wechsel.
#[tokio::test]
async fn fristen_aendern_schreibt_die_admin_spur_nur_bei_wechsel() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let zeile = |aktion: &str, ziel: &str, detail: Value| {
        (
            aktion.to_string(),
            ziel.to_string(),
            Some("admin".to_string()),
            detail,
        )
    };
    let alle = serde_json::json!({
        "retention_dauer_tage": 365,
        "skelett_dauer_tage": 3650,
        "skelett_dauer_bestaetigt": true,
        "nachbereitung_tage": 30,
    });

    let (status, body) = put_einstellungen(&app, &admin, alle.clone()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let erste = vec![
        zeile(
            "aufbewahrung_frist_geaendert",
            "aufbewahrung_frist",
            serde_json::json!({"tage": 365}),
        ),
        zeile(
            "skelett_frist_geaendert",
            "skelett_frist",
            serde_json::json!({"tage": 3650}),
        ),
        zeile(
            "nachbereitung_frist_geaendert",
            "nachbereitung_frist",
            serde_json::json!({"tage": 30}),
        ),
    ];
    assert_eq!(fristen_spur(&pool).await, erste);

    // Dieselben Fristen, nur ein anderes Feld geändert: keine Zeile.
    let mut gleich = alle.clone();
    gleich["zeitzone"] = serde_json::json!("UTC");
    let (status, _) = put_einstellungen(&app, &admin, gleich).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(fristen_spur(&pool).await, erste, "unverändert");

    // Verkürzen ohne Bestätigung: 409, nichts geschrieben.
    let (status, _) = put_einstellungen(
        &app,
        &admin,
        serde_json::json!({"retention_dauer_tage": 365, "skelett_dauer_tage": 365,
                           "nachbereitung_tage": 30}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(fristen_spur(&pool).await, erste, "abgewiesen");

    // Skelett verkürzt, Nachbereitung fehlt (geleert): zwei Zeilen.
    let (status, _) = put_einstellungen(
        &app,
        &admin,
        serde_json::json!({"retention_dauer_tage": 365, "skelett_dauer_tage": 365,
                           "skelett_dauer_bestaetigt": true}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let mut erwartet = erste.clone();
    erwartet.push(zeile(
        "skelett_frist_geaendert",
        "skelett_frist",
        serde_json::json!({"tage_vorher": 3650, "tage": 365}),
    ));
    erwartet.push(zeile(
        "nachbereitung_frist_geaendert",
        "nachbereitung_frist",
        serde_json::json!({"tage_vorher": 30}),
    ));
    assert_eq!(fristen_spur(&pool).await, erwartet);
}

/// LLH-2140: Eine Führungskraft ändert keine Frist (403) und hinterlässt keine Spur.
#[tokio::test]
async fn fristen_als_fuehrungskraft_schreiben_keine_spur() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "fk", "fkpw1234", "fuehrungskraft").await;
    let fk = login_cookie(&app, "fk", "fkpw1234").await;

    let (status, _) =
        put_einstellungen(&app, &fk, serde_json::json!({"retention_dauer_tage": 365})).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert!(fristen_spur(&pool).await.is_empty());
}

// ── Geocoder je Instanz (LLH-2183) ───────────────────────────────────────────────────────────

async fn put_geocoder(app: &axum::Router, cookie: &str, url: Value) -> (StatusCode, Value) {
    common::anfrage_json(
        app,
        "PUT",
        "/api/org-settings/geocoder",
        cookie,
        Some(&serde_json::json!({ "url": url })),
    )
    .await
}

#[tokio::test]
async fn geocoder_route_prueft_die_url() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let (status, body) = put_geocoder(&app, &admin, Value::from("ftp://x.example.org")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");

    let (status, body) =
        put_geocoder(&app, &admin, Value::from("  https://geo.example.org  ")).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["geocoder_url"], "https://geo.example.org");

    let (status, body) = put_geocoder(&app, &admin, Value::Null).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body["geocoder_url"].is_null());
    let gespeichert: Option<String> =
        sqlx::query_scalar("SELECT geocoder_url FROM org_einstellungen WHERE org_id = 1")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(gespeichert, None);
}

#[tokio::test]
async fn geocoder_route_nur_fuer_admins() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    benutzer_anlegen(&app, &admin, "fk", "fkpw1234", "fuehrungskraft").await;
    let fk = login_cookie(&app, "fk", "fkpw1234").await;
    let (status, body) = put_geocoder(&app, &fk, Value::from("https://geo.example.org")).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
}

#[tokio::test]
async fn allgemeiner_put_aendert_den_geocoder_nicht() {
    let (app, _pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (status, body) = put_geocoder(&app, &admin, Value::from("https://geo.example.org")).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    // Ein älterer Client schickt das Feld noch mit: es wird überlesen.
    let (status, body) = put_einstellungen(
        &app,
        &admin,
        serde_json::json!({"zeitzone": "UTC", "geocoder_url": "https://anders.example.org"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["geocoder_url"], "https://geo.example.org");
}
