//! HTTP-Integrationstests für Unfallhilfsstellen (E-3):
//! Lifecycle/Status, Belegung, Plätze (1:1-Garantie + Reservierung +
//! Auto-Aufbereitung), Cross-Modul-Wirkung (Person-Status/Verbleib/Storno),
//! ETB-Pseudonymisierung, Rechte-Matrix, Cross-Einsatz-404 und
//! Read-only-409 für abgeschlossene Einsätze.

use axum::http::StatusCode;
use serde_json::json;

use crate::common;
use common::{anfrage_json, einsatz_anlegen, login_cookie, person_anlegen, setup_mit_pool};

// ---------- Domänen-Helfer ----------

/// Legt eine UHS an und versetzt sie sofort in den Status `aktiv`.
async fn uhs_anlegen_und_aktivieren(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    bez: &str,
) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": bez})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let uhs = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/status"),
        cookie,
        Some(&json!({"status": "aktiv"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    uhs
}

/// Legt einen Platz in einer UHS an.
async fn platz_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, uhs: i64, bez: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/seats"),
        cookie,
        Some(&json!({"typ": "bett", "bezeichnung": bez})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    v["id"].as_i64().unwrap()
}

/// Inhalte aller System-ETB-Einträge eines Einsatzes (chronologisch).
async fn etb_inhalte(app: &axum::Router, cookie: &str, einsatz: i64) -> Vec<String> {
    let (_, v) = anfrage_json(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        cookie,
        None,
    )
    .await;
    v.as_array()
        .unwrap()
        .iter()
        .filter(|e| e["typ"] == "system")
        .map(|e| e["inhalt"].as_str().unwrap_or("").to_string())
        .collect()
}

// ============================== Tests ==============================

#[tokio::test]
async fn anlegen_liefert_geplant_und_keinen_etb() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(v["status"], "geplant");
    let inhalte = etb_inhalte(&app, &cookie, einsatz).await;
    assert!(
        inhalte.iter().all(|s| !s.contains("BHP 50")),
        "Anlegen schreibt KEINEN ETB-Eintrag (Spec): {inhalte:?}"
    );
}

/// LLH-1114, design.md D6: das Ortsfeld im Anlege-Drawer speichert Standort und Koordinate in
/// einem Schritt. Das Paar und der Bereich gelten wie beim PATCH (422).
#[tokio::test]
async fn anlegen_mit_standort_und_koordinate_halbes_paar_ist_422() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let pfad = format!("/api/incidents/{einsatz}/uhs");
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &pfad,
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 51",
                     "standort": "Turnhalle Nord", "lat": 53.08, "lon": 8.81})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["standort"], "Turnhalle Nord");
    assert_eq!(
        (v["lat"].as_f64(), v["lon"].as_f64()),
        (Some(53.08), Some(8.81))
    );

    for (bez, extra) in [
        ("BHP 52", json!({"lat": 53.08})),
        ("BHP 53", json!({"lat": 53.08, "lon": 190.0})),
    ] {
        let mut body = json!({"typ": "behandlungsplatz", "bezeichnung": bez});
        body.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        let (s, v) = anfrage_json(&app, "POST", &pfad, &cookie, Some(&body)).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{bez}: {v}");
    }
}

#[tokio::test]
async fn status_aktiv_schreibt_etb_in_betrieb_genommen() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let _uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let inhalte = etb_inhalte(&app, &cookie, einsatz).await;
    assert!(
        inhalte
            .iter()
            .any(|s| s.contains("BHP 50") && s.contains("in Betrieb genommen")),
        "Inbetriebnahme-ETB-Eintrag mit Typ-Label erwartet, gefunden: {inhalte:?}"
    );
}

#[tokio::test]
async fn ungueltiger_status_uebergang_ist_422() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let (_, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"})),
    )
    .await;
    let uhs = v["id"].as_i64().unwrap();
    // geplant → aufgeloest (terminal) → versuch aktiv:
    let (s_ok, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/status"),
        &cookie,
        Some(&json!({"status": "aufgeloest"})),
    )
    .await;
    assert_eq!(s_ok, StatusCode::OK);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/status"),
        &cookie,
        Some(&json!({"status": "aktiv"})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn geplante_uhs_akzeptiert_keine_belegung() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let person = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let (_, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"})),
    )
    .await;
    let uhs = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn aufloesen_blockt_bei_aktiver_belegung_409() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let person = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    // Status-Wechsel aufgeloest:
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/status"),
        &cookie,
        Some(&json!({"status": "aufgeloest"})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "Auflösung bei Belegung → 409");
    // Storno-Verhalten identisch:
    let (s, _) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "Storno bei Belegung → 409");
}

#[tokio::test]
async fn inbox_mehrfach_belegung_erlaubt() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let p1 = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let p2 = person_anlegen(&app, &cookie, einsatz, "{}").await;
    for p in [p1, p2] {
        let (s, _) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/persons/{p}/uhs-occupancy"),
            &cookie,
            Some(&json!({"art": "eintritt", "uhs_id": uhs})),
        )
        .await;
        assert_eq!(
            s,
            StatusCode::CREATED,
            "Inbox-Mehrfach-Belegung erlaubt (kein 1:1-Zwang ohne Platz)"
        );
    }
}

#[tokio::test]
async fn doppelbelegung_eines_platzes_ist_konflikt() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let platz = platz_anlegen(&app, &cookie, einsatz, uhs, "Bett 3").await;
    let p1 = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let p2 = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let body = json!({"art": "eintritt", "uhs_id": uhs, "platz_id": platz});
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{p1}/uhs-occupancy"),
        &cookie,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{p2}/uhs-occupancy"),
        &cookie,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "1:1-Belegung pro Platz erzwungen");
}

#[tokio::test]
async fn auto_aufbereitung_und_etb_text_inbox() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let platz = platz_anlegen(&app, &cookie, einsatz, uhs, "Bett 3").await;
    let person = person_anlegen(&app, &cookie, einsatz, "{}").await;
    // Eintritt auf Platz + expliziter Austritt → Aufbereitung + zwei ETB-Texte:
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs, "platz_id": platz})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "austritt"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let verf: String = sqlx::query_scalar("SELECT verfuegbarkeit FROM uhs_platz WHERE id = ?")
        .bind(platz)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        verf, "aufbereitung",
        "Platz wechselt nach Austritt automatisch in Aufbereitung"
    );
    let inhalte = etb_inhalte(&app, &cookie, einsatz).await;
    assert!(
        inhalte
            .iter()
            .any(|s| s.contains("Aufnahme in BHP 50") && s.contains("Bett 3")),
        "Eintritt-ETB-Text mit Platz, fand: {inhalte:?}"
    );
    assert!(
        inhalte.iter().any(|s| s.contains("verlässt BHP 50")),
        "Austritt-ETB-Text, fand: {inhalte:?}"
    );
}

/// LFH-752: Die Notiz beim manuellen Austritt ist Scrub der Belegung und bleibt aus dem ETB
/// (Spec `aufbewahrung`, „Kein Scrub-Wert von Betroffenen und Dokumenten im ETB“).
#[tokio::test]
async fn manueller_austritt_nennt_die_notiz_nicht_im_etb() {
    let (app, _pool) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let person = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, austritt) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "austritt", "notiz": "an Hausarzt Dr. Geheim"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(
        austritt["notiz"], "an Hausarzt Dr. Geheim",
        "die Belegung führt die Notiz weiter"
    );
    let inhalte = etb_inhalte(&app, &cookie, einsatz).await;
    assert!(
        inhalte.iter().any(|s| s == "Person R-001: verlässt BHP 50"),
        "Austritt-ETB-Text ohne Notiz, fand: {inhalte:?}"
    );
    assert!(
        inhalte.iter().all(|s| !s.contains("Hausarzt")),
        "Leak: Belegungsnotiz im ETB: {inhalte:?}"
    );
}

#[tokio::test]
async fn reservierte_person_belegt_loest_reservierung() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let platz = platz_anlegen(&app, &cookie, einsatz, uhs, "Bett 3").await;
    let person = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/seats/{platz}/availability"),
        &cookie,
        Some(&json!({"verfuegbarkeit": "reserviert", "reserviert_fuer_person_id": person})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    // Belegen mit der reservierten Person → erlaubt + Reservierung weg:
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs, "platz_id": platz})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (v, fk): (String, Option<i64>) = sqlx::query_as(
        "SELECT verfuegbarkeit, reserviert_fuer_person_id FROM uhs_platz WHERE id = ?",
    )
    .bind(platz)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        v, "frei",
        "Reservierung wird durch Eintritt der gleichen Person eingelöst"
    );
    assert!(fk.is_none(), "reserviert_fuer_person_id wird zurückgesetzt");
}

#[tokio::test]
async fn fremde_person_auf_reservierten_platz_ist_422() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let platz = platz_anlegen(&app, &cookie, einsatz, uhs, "Bett 3").await;
    let p_res = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let p_andere = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/seats/{platz}/availability"),
        &cookie,
        Some(&json!({"verfuegbarkeit": "reserviert", "reserviert_fuer_person_id": p_res})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{p_andere}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs, "platz_id": platz})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn cross_modul_status_verstorben_loest_auto_austritt_aus() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let person = person_anlegen(&app, &cookie, einsatz, "{}").await;
    // Status auf betroffen (für sauberen Übergang):
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/status"),
        &cookie,
        Some(&json!({"status": "betroffen"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    // Status → verstorben löst Auto-Austritt aus:
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/status"),
        &cookie,
        Some(&json!({"status": "verstorben"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let inhalte = etb_inhalte(&app, &cookie, einsatz).await;
    // ZWEI relevante Einträge: Status-Wechsel + Auto-Austritt mit Anlass:
    assert!(
        inhalte
            .iter()
            .any(|s| s.contains("betroffen") && s.contains("verstorben")),
        "Status-Wechsel-ETB erwartet, fand: {inhalte:?}"
    );
    assert!(
        inhalte
            .iter()
            .any(|s| s.contains("verlässt BHP 50") && s.contains("Status-Wechsel zu verstorben")),
        "Auto-Austritt-ETB mit Anlass erwartet, fand: {inhalte:?}"
    );
}

#[tokio::test]
async fn cross_modul_verbleib_transport_loest_auto_austritt_aus() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let person = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/status"),
        &cookie,
        Some(&json!({"status": "betroffen"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/whereabouts"),
        &cookie,
        Some(&json!({"art": "transport", "ziel": "KH Mitte"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let inhalte = etb_inhalte(&app, &cookie, einsatz).await;
    assert!(
        inhalte
            .iter()
            .any(|s| s.contains("verlässt BHP 50") && s.contains("Verbleib transport")),
        "Auto-Austritt-ETB mit Verbleib-Anlass erwartet, fand: {inhalte:?}"
    );
}

#[tokio::test]
async fn cross_modul_verbleib_notunterkunft_loest_auto_austritt_aus() {
    // LFH-613: Notunterkunft beendet den UHS-Aufenthalt wie transport/entlassung.
    let (app, pool) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let person = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/status"),
        &cookie,
        Some(&json!({"status": "betroffen"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/whereabouts"),
        &cookie,
        Some(&json!({"art": "notunterkunft", "ziel": "Turnhalle Ost"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let inhalte = etb_inhalte(&app, &cookie, einsatz).await;
    assert!(
        inhalte
            .iter()
            .any(|s| s.contains("verlässt BHP 50") && s.contains("Verbleib notunterkunft")),
        "Auto-Austritt-ETB mit Verbleib-Anlass erwartet, fand: {inhalte:?}"
    );
    let aktuelle_uhs: Option<i64> =
        sqlx::query_scalar("SELECT aktuelle_uhs_id FROM einsatz_person WHERE id = ?")
            .bind(person)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(aktuelle_uhs, None, "die Person ist aus der UHS ausgetreten");
}

/// LLH-2375: Der Verbleib des Leichnams beendet den UHS-Aufenthalt wie ein Transport: Platz in
/// Aufbereitung, Austritt im ETB, die Person steht in keiner UHS mehr. Der Status bleibt.
#[tokio::test]
async fn cross_modul_verbleib_leichnam_loest_auto_austritt_aus() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let platz = platz_anlegen(&app, &cookie, einsatz, uhs, "Bett 3").await;
    let person = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/status"),
        &cookie,
        Some(&json!({"status": "betroffen"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs, "platz_id": platz})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/whereabouts"),
        &cookie,
        Some(&json!({"art": "verstorben"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v:?}");
    let inhalte = etb_inhalte(&app, &cookie, einsatz).await;
    assert!(
        inhalte
            .iter()
            .any(|s| s.contains("verlässt BHP 50") && s.contains("Verbleib verstorben")),
        "Auto-Austritt-ETB mit Verbleib-Anlass erwartet, fand: {inhalte:?}"
    );
    let (aktuelle_uhs, status): (Option<i64>, String) =
        sqlx::query_as("SELECT aktuelle_uhs_id, status FROM einsatz_person WHERE id = ?")
            .bind(person)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(aktuelle_uhs, None, "die Person ist aus der UHS ausgetreten");
    assert_eq!(status, "betroffen", "der Verbleib ändert den Status nicht");
    let verf: String = sqlx::query_scalar("SELECT verfuegbarkeit FROM uhs_platz WHERE id = ?")
        .bind(platz)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(verf, "aufbereitung", "der Platz geht in Aufbereitung");
}

#[tokio::test]
async fn cross_modul_storno_loest_reservierung_auf_auch_ohne_belegung() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let platz = platz_anlegen(&app, &cookie, einsatz, uhs, "Bett 3").await;
    let person = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/seats/{platz}/availability"),
        &cookie,
        Some(&json!({"verfuegbarkeit": "reserviert", "reserviert_fuer_person_id": person})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    // Person stornieren (NICHT belegt) → Reservierungs-Cleanup muss trotzdem laufen:
    let (s, _) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/persons/{person}"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (v, fk): (String, Option<i64>) = sqlx::query_as(
        "SELECT verfuegbarkeit, reserviert_fuer_person_id FROM uhs_platz WHERE id = ?",
    )
    .bind(platz)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        v, "frei",
        "Reservierung wird durch Storno der Person aufgelöst"
    );
    assert!(fk.is_none(), "reserviert_fuer_person_id wird zurückgesetzt");
}

#[tokio::test]
async fn etb_text_enthaelt_nur_pseudonym_keinen_namen() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &cookie,
        Some(&json!({"name": "Müller", "vorname": "Anna"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let person = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy"),
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let inhalte = etb_inhalte(&app, &cookie, einsatz).await;
    for inh in &inhalte {
        assert!(!inh.contains("Müller"), "ETB-Leak Name: {inh}");
        assert!(!inh.contains("Anna"), "ETB-Leak Vorname: {inh}");
    }
}

/// LLH-1224 D11: die Verortung an einer UHS ist ein Ortswechsel und schreibt genau einen
/// ETB-Eintrag mit altem und neuem Ort (bis LLH-1224 schrieb sie keinen).
#[tokio::test]
async fn material_verortung_schreibt_den_ortswechsel() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    // Material ad-hoc disponieren (schreibt selbst einen ETB-Eintrag):
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &cookie,
        Some(&json!({"adhoc": {"bezeichnung": "Wolldecke"}, "menge": 10})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let em = v["id"].as_i64().unwrap();
    // Snapshot NACH Disponierung — wir messen nur die Wirkung der Verortung:
    let vorher = etb_inhalte(&app, &cookie, einsatz).await;
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{em}"),
        &cookie,
        Some(&json!({"uhs_id": uhs})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let nachher = etb_inhalte(&app, &cookie, einsatz).await;
    let neu: Vec<_> = nachher.iter().filter(|t| !vorher.contains(t)).collect();
    assert_eq!(
        neu,
        ["Material «Wolldecke» (×10): ohne Ort → UHS «BHP 50»"],
        "genau ein Eintrag für den Ortswechsel"
    );
}

#[tokio::test]
async fn beobachter_kann_keine_uhs_anlegen() {
    let (app, _) = setup_mit_pool().await;
    let admin_cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin_cookie).await;
    // Beobachter-Benutzer (org_rolle default `keine`):
    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/users",
        &admin_cookie,
        Some(&json!({
            "anzeigename": "Beob",
            "benutzername": "beob",
            "passwort": "startpw12"
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let beob_id = v["id"].as_i64().unwrap();
    // Mitgliedschaft als Beobachter:
    let (s, _) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/members/{beob_id}"),
        &admin_cookie,
        Some(&json!({"einsatz_rolle": "beobachter"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    common::zwang_aufheben("beob").await;
    let beob_cookie = login_cookie(&app, "beob", "startpw12").await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &beob_cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Beobachter darf nicht schreiben");
}

#[tokio::test]
async fn fremder_einsatz_ist_404() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz_a = einsatz_anlegen(&app, &cookie).await;
    let einsatz_b = einsatz_anlegen(&app, &cookie).await;
    let uhs_a = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz_a, "BHP A").await;
    // UHS aus Einsatz A über Einsatz B abrufen → 404:
    let (s, _) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz_b}/uhs/{uhs_a}"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn abgeschlossener_einsatz_blockt_schreibrouten() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    // Einsatz direkt in DB abschließen (Test-Shortcut, umgeht Abschluss-Route mit
    // Nachlauffrist-Effekten — wir wollen nur `fordere_aktiv` testen):
    sqlx::query(
        "UPDATE einsatz SET status = 'abgeschlossen', \
         abgeschlossen_at = strftime('%Y-%m-%d %H:%M:%S','now') WHERE id = ?",
    )
    .bind(einsatz)
    .execute(&pool)
    .await
    .unwrap();
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/status"),
        &cookie,
        Some(&json!({"status": "aufgeloest"})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::CONFLICT,
        "fordere_aktiv blockt Schreibrouten auf abgeschlossenen Einsätzen"
    );
}

#[tokio::test]
async fn verorten_setzt_lat_lon_und_liste_liefert_sie() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let uhs_id = v["id"].as_i64().unwrap();

    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/uhs/{uhs_id}"),
        &cookie,
        Some(&json!({"lat": 50.1, "lon": 8.6})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v["lat"].as_f64(), Some(50.1));
    assert_eq!(v["lon"].as_f64(), Some(8.6));

    let (s, liste) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(liste[0]["lat"].as_f64(), Some(50.1));
}

#[tokio::test]
async fn verorten_loeschen_setzt_beide_auf_null() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let (_s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"})),
    )
    .await;
    let uhs_id = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/uhs/{uhs_id}"),
        &cookie,
        Some(&json!({"lat": 50.1, "lon": 8.6})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/uhs/{uhs_id}"),
        &cookie,
        Some(&json!({"lat": null, "lon": null})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert!(v["lat"].is_null());
    assert!(v["lon"].is_null());
}

#[tokio::test]
async fn patch_auf_storniertem_uhs_ist_409() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let (_s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"})),
    )
    .await;
    let uhs_id = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/uhs/{uhs_id}"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/uhs/{uhs_id}"),
        &cookie,
        Some(&json!({"bezeichnung": "BHP 99"})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::CONFLICT,
        "PATCH auf stornierte UHS muss 409 sein (Asymmetrie zu Schaden)"
    );
}

/// LLH-1948: Aufgelöstes ist wie Storniertes Lebenszyklus (409 mit Grund, nicht „veraltet“) —
/// auch das blinde Überschreiben ohne Basisstand und die reine Verortung.
#[tokio::test]
async fn patch_auf_aufgeloester_uhs_ist_409() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let (_s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 51"})),
    )
    .await;
    let uhs_id = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs_id}/status"),
        &cookie,
        Some(&json!({"status": "aufgeloest"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for body in [
        json!({"bezeichnung": "BHP 99"}),
        json!({"lat": 51.9, "lon": 8.8}),
    ] {
        let (s, v) = anfrage_json(
            &app,
            "PATCH",
            &format!("/api/incidents/{einsatz}/uhs/{uhs_id}"),
            &cookie,
            Some(&body),
        )
        .await;
        assert_eq!(s, StatusCode::CONFLICT, "{v}");
        assert!(v.get("grund").is_none(), "kein Sperrkonflikt: {v}");
        assert_eq!(
            v["error"], "Aufgelöste UHS kann nicht geändert werden",
            "{v}"
        );
    }
    let (_s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs/{uhs_id}"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(v["bezeichnung"], "BHP 51", "{v}");
}

#[tokio::test]
async fn plaetze_bulk_legt_mehrere_mit_auto_namen_an() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/seats/bulk"),
        &cookie,
        Some(&json!({"typ": "bett", "menge": 3})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let namen: Vec<String> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["bezeichnung"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(namen, vec!["Bett 1", "Bett 2", "Bett 3"]);
}

#[tokio::test]
async fn plaetze_bulk_unbekannter_typ_ist_400() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/seats/bulk"),
        &cookie,
        Some(&json!({"typ": "zeltbett", "menge": 2})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::BAD_REQUEST,
        "unbekannter Platz-Typ → 400 (Validation)"
    );
}

#[tokio::test]
async fn plaetze_bulk_menge_null_oder_zu_gross_ist_422() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    for menge in [0, 51] {
        let (s, _) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/uhs/{uhs}/seats/bulk"),
            &cookie,
            Some(&json!({"typ": "bett", "menge": menge})),
        )
        .await;
        assert_eq!(
            s,
            StatusCode::UNPROCESSABLE_ENTITY,
            "menge {menge} muss 422 sein"
        );
    }
}

#[tokio::test]
async fn verorten_nur_lat_ist_422() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let (_s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"})),
    )
    .await;
    let uhs_id = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/uhs/{uhs_id}"),
        &cookie,
        Some(&json!({"lat": 50.1})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "darf 422 sein, NICHT 500"
    );
}

#[tokio::test]
async fn verorten_nur_lon_ist_422() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let (_s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"})),
    )
    .await;
    let uhs_id = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/uhs/{uhs_id}"),
        &cookie,
        Some(&json!({"lon": 8.6})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "darf 422 sein, NICHT 500"
    );
}

#[tokio::test]
async fn verorten_ausserhalb_range_ist_422() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let (_s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"})),
    )
    .await;
    let uhs_id = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/uhs/{uhs_id}"),
        &cookie,
        Some(&json!({"lat": 99.0, "lon": 8.6})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn verorten_lon_ausserhalb_range_ist_422() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let (_s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP 50"})),
    )
    .await;
    let uhs_id = v["id"].as_i64().unwrap();
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/uhs/{uhs_id}"),
        &cookie,
        Some(&json!({"lat": 50.0, "lon": 200.0})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

/// Legt einen Einsatzabschnitt an.
async fn abschnitt_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/sectors"),
        cookie,
        Some(&json!({"name": name})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Abschnitt: {v}");
    v["id"].as_i64().unwrap()
}

/// LFH-735: der Fremdschlüssel allein lässt den Abschnitt eines anderen Einsatzes zu. Anlage
/// und PATCH prüfen ihn wie bei den Einheiten (`einheit::repo`) → 404, nichts geschrieben.
#[tokio::test]
async fn abschnitt_eines_fremden_einsatzes_ist_404() {
    let (app, _) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let fremder_einsatz = einsatz_anlegen(&app, &cookie).await;
    let eigener = abschnitt_anlegen(&app, &cookie, einsatz, "Nord").await;
    let fremder = abschnitt_anlegen(&app, &cookie, fremder_einsatz, "Fremd").await;
    let pfad = format!("/api/incidents/{einsatz}/uhs");

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &pfad,
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP X", "abschnitt_id": fremder})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::NOT_FOUND,
        "Anlage mit fremdem Abschnitt: {v}"
    );
    let (_, liste) = anfrage_json(&app, "GET", &pfad, &cookie, None).await;
    assert_eq!(
        liste.as_array().unwrap().len(),
        0,
        "nichts angelegt: {liste}"
    );

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &pfad,
        &cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "BHP N", "abschnitt_id": eigener})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "eigener Abschnitt geht: {v}");
    let uhs = v["id"].as_i64().unwrap();

    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{pfad}/{uhs}"),
        &cookie,
        Some(&json!({"abschnitt_id": fremder})),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "PATCH mit fremdem Abschnitt: {v}");
    let (_, v) = anfrage_json(&app, "GET", &format!("{pfad}/{uhs}"), &cookie, None).await;
    assert_eq!(v["abschnitt_id"], eigener, "Abschnitt unverändert: {v}");
}

/// LLH-1924 (Spec `personen-detail`, „Austritt aus der UHS zurücknehmen“): die Rücknahme bringt
/// die Person auf ihren Platz zurück, der Platz verlässt die Aufbereitung, `seit` bleibt, das ETB
/// nennt nur das Pseudonym. Steht sie inzwischen in einer anderen UHS, 409.
#[tokio::test]
async fn austragen_zuruecknehmen() {
    let (app, pool) = setup_mit_pool().await;
    let cookie = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &cookie).await;
    let uhs = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "BHP 50").await;
    let zelt = uhs_anlegen_und_aktivieren(&app, &cookie, einsatz, "Zelt Nord").await;
    let platz = platz_anlegen(&app, &cookie, einsatz, uhs, "Bett 3").await;
    let person = person_anlegen(&app, &cookie, einsatz, "{}").await;
    let belegung = format!("/api/incidents/{einsatz}/persons/{person}/uhs-occupancy");
    let (s, ein) = anfrage_json(
        &app,
        "POST",
        &belegung,
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": uhs, "platz_id": platz})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{ein}");
    sqlx::query("UPDATE person_uhs_belegung SET zeitpunkt_at = '2026-05-28 13:10:00' WHERE id = ?")
        .bind(ein["id"].as_i64().unwrap())
        .execute(&pool)
        .await
        .unwrap();
    let austragen = || async {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &belegung,
            &cookie,
            Some(&json!({"art": "austritt"})),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v
    };
    let aus = austragen().await;
    let pfad = |id: &serde_json::Value| format!("{belegung}/{id}/undo");

    let (s, v) = anfrage_json(&app, "POST", &pfad(&aus["id"]), &cookie, None).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["ohne_platz"], false);
    assert_eq!(v["ereignis"]["platz_id"], platz);
    assert_eq!(v["ereignis"]["ruecknahme_von"], aus["id"]);
    let (_, p) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{person}"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(p["aufenthalt"]["platz_id"], platz, "{p}");
    assert_eq!(p["aufenthalt"]["seit"], "2026-05-28 13:10:00", "{p}");
    let inhalte = etb_inhalte(&app, &cookie, einsatz).await;
    assert!(
        inhalte
            .iter()
            .any(|s| s == "Person R-001: wieder in BHP 50 (Bett 3), Austragen zurückgenommen"),
        "{inhalte:?}"
    );

    // Ausgetragen, inzwischen im Zelt Nord: 409, sie bleibt dort.
    let aus = austragen().await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &belegung,
        &cookie,
        Some(&json!({"art": "eintritt", "uhs_id": zelt})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, v) = anfrage_json(&app, "POST", &pfad(&aus["id"]), &cookie, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    let (_, p) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{person}"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(p["aufenthalt"]["uhs_id"], zelt, "{p}");
}
