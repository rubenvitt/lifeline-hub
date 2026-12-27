use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use serde_json::Value;
use tower::ServiceExt;

use crate::common;
use common::{
    anfrage, anfrage_mit_offline_queue_benutzer, benutzer_anlegen, einsatz_anlegen, login_cookie,
    person_anlegen, rolle_setzen, setup, setup_mit_pool, setup_mit_pool_und_live,
    system_etb_inhalte, EtbLive,
};

// ---------- Cross-cutting: ETB-Leak + SSE-Payload ----------

#[tokio::test]
async fn etb_enthaelt_keine_identitaet_und_keinen_befundtext() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Mustermann","vorname":"Max"}"#).await;
    // Sichtung + Verbleib + Notiz
    sichten(
        &app,
        &admin,
        e,
        p,
        r#"{"kategorie":"sk1","notiz":"GANZ_GEHEIME_KURZBEGRUENDUNG"}"#,
    )
    .await;
    anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/whereabouts"),
        &admin,
        Some(r#"{"art":"transport","ziel":"KH Mitte"}"#),
    )
    .await;
    anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/notes"),
        &admin,
        Some(r#"{"text":"VERTRAULICHER_BEFUND_XYZ"}"#),
    )
    .await;
    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    for i in &inhalte {
        assert!(!i.contains("Mustermann"), "ETB-Leak (name): {i}");
        assert!(!i.contains("Max"), "ETB-Leak (vorname): {i}");
        assert!(
            !i.contains("VERTRAULICHER_BEFUND_XYZ"),
            "ETB-Leak (befundtext): {i}"
        );
        assert!(
            !i.contains("GANZ_GEHEIME_KURZBEGRUENDUNG"),
            "ETB-Leak (sichtungsnotiz): {i}"
        );
    }
    // Notiz darf KEINEN ETB-Eintrag erzeugt haben → kein Eintrag mit "Notiz" o.ä.
    assert!(
        inhalte.iter().all(|i| !i.to_lowercase().contains("notiz")),
        "Notiz darf kein ETB schreiben: {inhalte:?}"
    );
}

#[tokio::test]
async fn sse_person_event_enthaelt_nur_ids_keinen_befundtext() {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Mustermann"}"#).await;
    let mut rx = live.abonniere(e);

    // Eine Notiz auslösen (enthält sensiblen Text → muss im SSE NICHT auftauchen)
    anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/notes"),
        &admin,
        Some(r#"{"text":"GEHEIM_XYZ_BEFUND"}"#),
    )
    .await;

    // Es gibt potenziell mehrere Events (etb für vorherige Anlegen-ETB-Einträge); wir
    // suchen das nach der Notiz erwartete `person`-Event und prüfen seinen Payload.
    let mut gefunden = false;
    for _ in 0..10 {
        match tokio::time::timeout(std::time::Duration::from_millis(100), rx.recv()).await {
            Ok(Ok(n)) if n.event.as_str() == "person" => {
                assert!(
                    !n.data.contains("GEHEIM_XYZ_BEFUND"),
                    "SSE leakt Befundtext: {}",
                    n.data
                );
                assert!(!n.data.contains("Mustermann"), "SSE leakt Name: {}", n.data);
                // Erwartetes Format: { einsatz_id, person_id }
                let v: Value = serde_json::from_str(&n.data).unwrap();
                assert!(v.get("einsatz_id").is_some() && v.get("person_id").is_some());
                assert_eq!(
                    v.as_object().unwrap().len(),
                    2,
                    "person-SSE darf NUR einsatz_id+person_id enthalten"
                );
                gefunden = true;
                break;
            }
            Ok(Ok(_)) => continue, // andere Events ignorieren
            Ok(Err(_)) | Err(_) => break,
        }
    }
    assert!(gefunden, "Kein `person`-SSE-Event empfangen");
}

// ---------- Tests ----------

#[tokio::test]
async fn detail_liefert_person_mit_feldern() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Test","antreff_ort":"Brücke"}"#).await;
    let (status, json) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["id"], p);
    assert_eq!(json["name"], "Test");
    assert_eq!(json["antreff_ort"], "Brücke");
    assert_eq!(json["registrier_nr"], 1);
}

#[tokio::test]
async fn patch_bearbeitet_felder() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Alt"}"#).await;
    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        Some(r#"{"name":"Neu","notiz":"verletzt"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["name"], "Neu");
    assert_eq!(json["notiz"], "verletzt");
}

#[tokio::test]
async fn detail_fremder_einsatz_ist_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{anderer}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn anlegen_vergibt_registriernummer_und_status_erfasst() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (status, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{"geschlecht":"maennlich","alter_geschaetzt":40,"antreff_ort":"Brücke"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(json["registrier_nr"], 1);
    assert_eq!(json["status"], "erfasst");
    assert_eq!(json["geschlecht"], "maennlich");
}

#[tokio::test]
async fn anlegen_mit_ungueltigem_geschlecht_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{"geschlecht":"alien"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn anlegen_schreibt_pseudonymen_etb_eintrag_ohne_identitaet() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (_, _json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{"name":"Mustermann","vorname":"Max"}"#),
    )
    .await;
    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    assert_eq!(inhalte.len(), 1);
    assert!(
        inhalte[0].contains("R-001"),
        "ETB nennt die Registriernummer"
    );
    assert!(inhalte[0].contains("erfasst"));
    assert!(
        !inhalte[0].contains("Mustermann"),
        "ETB darf den Namen NICHT enthalten"
    );
    assert!(
        !inhalte[0].contains("Max"),
        "ETB darf den Vornamen NICHT enthalten"
    );
}

#[tokio::test]
async fn liste_filtert_nach_status() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{}"#),
    )
    .await;
    anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{}"#),
    )
    .await;
    let (status, json) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons?status=erfasst"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json.as_array().unwrap().len(), 2);
    let (_, leer) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons?status=vermisst"),
        &admin,
        None,
    )
    .await;
    assert_eq!(leer.as_array().unwrap().len(), 0);
}

#[tokio::test]
async fn beobachter_kann_nicht_anlegen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let beob_id = benutzer_anlegen(&app, &admin, "beobacht", "keine").await;
    let e = einsatz_anlegen(&app, &admin).await;
    rolle_setzen(&app, &admin, e, beob_id, "beobachter").await;
    let beob = login_cookie(&app, "beobacht", "beobachtpw1").await;
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &beob,
        Some(r#"{}"#),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn gueltiger_status_wechsel_schreibt_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (status, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/status"),
        &admin,
        Some(r#"{"status":"vermisst"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["status"], "vermisst");
    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    assert!(inhalte
        .iter()
        .any(|i| i.contains("R-001") && i.contains("erfasst") && i.contains("vermisst")));
}

#[tokio::test]
async fn ungueltiger_status_wechsel_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    // erfasst → erfasst ist kein gültiger Übergang.
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/status"),
        &admin,
        Some(r#"{"status":"erfasst"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn unbekannter_zielstatus_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/status"),
        &admin,
        Some(r#"{"status":"quatsch"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn stornieren_blendet_aus_liste_und_schreibt_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (status, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste.as_array().unwrap().len(), 0);
    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    assert!(inhalte
        .iter()
        .any(|i| i.contains("R-001") && i.contains("storniert")));
}

/// Zählt Audit-Einträge einer Person (über die Audit-Einsicht der Leitung).
async fn audit_anzahl(app: &axum::Router, leit_cookie: &str, einsatz: i64, person: i64) -> usize {
    let (status, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{person}/audit"),
        leit_cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    json.as_array().unwrap().len()
}

#[tokio::test]
async fn detail_oeffnen_schreibt_genau_einen_audit_liste_keinen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await; // admin = Einsatzleitung → darf Audit sehen
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    // Liste schreibt keinen Audit:
    anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        None,
    )
    .await;
    assert_eq!(audit_anzahl(&app, &admin, e, p).await, 0);
    // Eine Detail-Öffnung → genau ein Eintrag (die Audit-Einsicht selbst schreibt keinen):
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(audit_anzahl(&app, &admin, e, p).await, 1);
    // Zweite Öffnung → zwei Einträge:
    anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(audit_anzahl(&app, &admin, e, p).await, 2);
}

#[tokio::test]
async fn audit_einsicht_nur_fuer_einsatzleitung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    // admin legt den Einsatz an → wird Einsatzleitung. Ein Führungs-User wird hinzugefügt.
    let fueh_id = benutzer_anlegen(&app, &admin, "fuehrung", "keine").await;
    let e = einsatz_anlegen(&app, &admin).await;
    rolle_setzen(&app, &admin, e, fueh_id, "fuehrungspersonal").await;
    let fueh = login_cookie(&app, "fuehrung", "fuehrungpw1").await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    // Führungspersonal darf NICHT in die Audit-Einsicht:
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}/audit"),
        &fueh,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    // Einsatzleitung (admin) darf:
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}/audit"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn fremder_einsatz_anlegen_ist_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    // Ein Nicht-Mitglied (keine Einsatz-Rolle), kein System-Admin.
    benutzer_anlegen(&app, &admin, "aussen", "keine").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let aussen = login_cookie(&app, "aussen", "aussenpw1").await;
    // Lesen ohne Mitgliedschaft: 403 (darf_lesen = false).
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        &aussen,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    // Schreiben ohne Mitgliedschaft: 403.
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &aussen,
        Some(r#"{}"#),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn abgeschlossener_einsatz_ist_readonly() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    // Einsatz abschließen:
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // Lesen weiterhin erlaubt (in der Nachlauffrist):
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // Schreiben blockiert (409 Conflict via fordere_aktiv):
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/status"),
        &admin,
        Some(r#"{"status":"vermisst"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn person_client_id_replay_nach_abschluss_aber_neuer_insert_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let body =
        r#"{"name":"Replay","status":"vermisst","client_id":"offline-person-abgeschlossen"}"#;
    let (status, original) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(body),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{original:?}");

    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    let (status, replay) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(body),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{replay:?}");
    assert_eq!(replay["id"], original["id"]);
    assert_eq!(replay["registrier_nr"], original["registrier_nr"]);

    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{"name":"Neu","client_id":"offline-person-neu-nach-abschluss"}"#),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::CONFLICT,
        "echter Insert bleibt gesperrt"
    );
}

#[tokio::test]
async fn person_offline_replay_mit_falschem_queue_besitzer_ist_412() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let body = r#"{"name":"Besitzgebunden","client_id":"owner-person-1"}"#;
    assert_eq!(
        anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{e}/persons"),
            &admin,
            Some(body),
        )
        .await
        .0,
        StatusCode::CREATED
    );

    let (status, _) = anfrage_mit_offline_queue_benutzer(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(body),
        i64::MAX,
    )
    .await;
    assert_eq!(status, StatusCode::PRECONDITION_FAILED);
}

#[tokio::test]
async fn beobachter_liest_aber_schreibt_nicht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let beob_id = benutzer_anlegen(&app, &admin, "beob2", "keine").await;
    let e = einsatz_anlegen(&app, &admin).await;
    rolle_setzen(&app, &admin, e, beob_id, "beobachter").await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let beob = login_cookie(&app, "beob2", "beob2pw1").await;
    // Lesen erlaubt:
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        &beob,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // Detail lesen erlaubt (und auditiert):
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &beob,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // Status-Wechsel verboten:
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/status"),
        &beob,
        Some(r#"{"status":"vermisst"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn status_wechsel_auf_stornierte_person_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (status, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    // Status-Wechsel auf bereits stornierte Person → 409 Conflict, KEIN zusätzlicher ETB-Eintrag.
    let vorher = system_etb_inhalte(&app, &admin, e).await.len();
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/status"),
        &admin,
        Some(r#"{"status":"vermisst"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(
        system_etb_inhalte(&app, &admin, e).await.len(),
        vorher,
        "kein ETB-Eintrag bei abgelehntem Wechsel"
    );
}

#[tokio::test]
async fn doppeltes_stornieren_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (s1, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s1, StatusCode::NO_CONTENT);
    let (s2, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s2, StatusCode::CONFLICT);
}

#[tokio::test]
async fn export_entschaerft_formel_injektion() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    // Name mit Formel-Präfix:
    person_anlegen(&app, &admin, e, r#"{"name":"=SUM(A1)"}"#).await;
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(format!("/api/incidents/{e}/persons/export"))
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let csv = String::from_utf8(bytes.to_vec()).unwrap();
    // Der Name darf NICHT roh als Formel erscheinen; er ist mit ' neutralisiert:
    assert!(
        csv.contains("\"'=SUM(A1)\""),
        "Formel-Präfix muss mit Apostroph entschärft sein, CSV war:\n{csv}"
    );
    assert!(
        !csv.contains("\"=SUM(A1)\""),
        "roher Formel-Wert darf nicht im CSV stehen"
    );
}

#[tokio::test]
async fn export_enthaelt_sichtung_spalte() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    // Eine gesichtete Person (SK I) und eine ungesichtete:
    let p1 = person_anlegen(&app, &admin, e, r#"{"name":"Gesichtet"}"#).await;
    sichten(&app, &admin, e, p1, r#"{"kategorie":"sk1"}"#).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Ungesichtet"}"#).await;

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(format!("/api/incidents/{e}/persons/export"))
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let csv = String::from_utf8(bytes.to_vec()).unwrap();

    // Header trägt `sichtung` an Position 3 (direkt nach `status`):
    assert_eq!(
        csv.lines().next().unwrap(),
        "registrier_nr;status;sichtung;name;vorname;geschlecht;alter;antreff_ort"
    );
    // Gesichtete Person trägt den SK-Code in der sichtung-Spalte:
    assert!(
        csv.contains(";\"sk1\";"),
        "gesichtete Person muss sk1 tragen, CSV:\n{csv}"
    );
    // Ungesichtete Person hat ein leeres sichtung-Feld:
    assert!(
        csv.lines()
            .any(|z| z.contains("Ungesichtet") && z.contains(";\"\";\"Ungesichtet\"")),
        "ungesichtete Person muss ein leeres sichtung-Feld haben, CSV:\n{csv}"
    );
}

#[tokio::test]
async fn detail_enthaelt_medizinischen_verlauf_und_genau_einen_audit() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (status, json) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // E-2: vier Verlaufs-Arrays sind Teil der Detail-Antwort:
    assert!(json["sichtungen"].is_array());
    assert!(json["notizen"].is_array());
    assert!(json["verbleib"].is_array());
    assert!(json["abgleiche"].is_array());
    // E-1-Felder bleiben top-level (serde flatten):
    assert_eq!(json["registrier_nr"], 1);
    // Cache-Felder sind initial null:
    assert!(json["aktuelle_sichtung"].is_null());
    assert!(json["aktueller_verbleib"].is_null());
    // Genau EIN detail-Audit-Eintrag — auch mit angereicherter Antwort:
    assert_eq!(audit_anzahl(&app, &admin, e, p).await, 1);
}

async fn sichten(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    person: i64,
    body: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/triage"),
        cookie,
        Some(body),
    )
    .await
}

#[tokio::test]
async fn verbleib_transport_setzt_cache_und_etb_mit_ziel() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (s, _) = anfrage(
        &app, "POST", &format!("/api/incidents/{e}/persons/{p}/whereabouts"), &admin,
        Some(r#"{"art":"transport","transportmittel":"RTW 1","ziel":"KH Mitte","status":"abtransportiert"}"#),
    ).await;
    assert_eq!(s, StatusCode::CREATED);
    let (_, detail) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(detail["aktueller_verbleib"], "Transport → KH Mitte");
    assert_eq!(detail["verbleib"].as_array().unwrap().len(), 1);
    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    // LFH-752: Das Ziel ist Scrub des Verbleibs und bleibt aus dem ETB.
    assert!(inhalte
        .iter()
        .any(|i| i.as_str() == "Person R-001: abtransportiert"));
    assert!(
        inhalte.iter().all(|i| !i.contains("KH Mitte")),
        "Leak: Verbleib-Ziel im ETB: {inhalte:?}"
    );
}

#[tokio::test]
async fn verbleib_ungueltige_art_ist_400_und_ungueltiger_status_auch() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/whereabouts"),
        &admin,
        Some(r#"{"art":"teleportation"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/whereabouts"),
        &admin,
        Some(r#"{"art":"transport","status":"unterwegs"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn sichtung_ist_append_only_cache_und_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Geheim","vorname":"Sehr"}"#).await;
    // erfasst → Sichtung sk2: hebt Status auf betroffen + Cache + ETB
    let (s, _) = sichten(&app, &admin, e, p, r#"{"kategorie":"sk2"}"#).await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, _) = sichten(
        &app,
        &admin,
        e,
        p,
        r#"{"kategorie":"sk1","notiz":"verschlechtert"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    // Detail: zwei Sichtungen, neuester Cache + Person ist betroffen
    let (_, detail) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        detail["status"], "betroffen",
        "Sichtung hebt erfasst → betroffen"
    );
    assert_eq!(detail["aktuelle_sichtung"], "sk1");
    assert_eq!(detail["sichtungen"].as_array().unwrap().len(), 2);
    // ETB: zwei Sichtungs-Einträge, kein Identitäts-Leak
    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    let sichtung_etb: Vec<_> = inhalte.iter().filter(|i| i.contains("Sichtung")).collect();
    assert_eq!(sichtung_etb.len(), 2);
    assert!(sichtung_etb.iter().all(|i| i.contains("R-001")));
    assert!(sichtung_etb.iter().any(|i| i.contains("SK II")));
    assert!(sichtung_etb.iter().any(|i| i.contains("SK I")));
    assert!(sichtung_etb
        .iter()
        .all(|i| !i.contains("Geheim") && !i.contains("Sehr") && !i.contains("verschlechtert")));
}

#[tokio::test]
async fn sichtung_tot_aendert_admin_status_nicht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    // Vorab betroffen setzen (kein erfasst-Anheben verfälscht den Test)
    anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/status"),
        &admin,
        Some(r#"{"status":"betroffen"}"#),
    )
    .await;
    let (s, _) = sichten(&app, &admin, e, p, r#"{"kategorie":"tot"}"#).await;
    assert_eq!(s, StatusCode::CREATED);
    let (_, detail) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        detail["status"], "betroffen",
        "Sichtung tot ändert Admin-Status NICHT"
    );
    assert_eq!(detail["aktuelle_sichtung"], "tot");
}

#[tokio::test]
async fn sichtung_bei_vermisst_ist_422_und_unbekannte_kategorie_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/status"),
        &admin,
        Some(r#"{"status":"vermisst"}"#),
    )
    .await;
    let (s, _) = sichten(&app, &admin, e, p, r#"{"kategorie":"sk2"}"#).await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "vermisste Person ist nicht anwesend"
    );
    let p2 = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (s, _) = sichten(&app, &admin, e, p2, r#"{"kategorie":"sk7"}"#).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "unbekannte Kategorie");
}

#[tokio::test]
async fn notiz_erscheint_im_detail_und_erzeugt_keinen_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let vorher_etb = system_etb_inhalte(&app, &admin, e).await.len();
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/notes"),
        &admin,
        Some(r#"{"text":"Platzwunde Stirn, stabil"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (_, detail) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    let notizen = detail["notizen"].as_array().unwrap();
    assert_eq!(notizen.len(), 1);
    assert_eq!(notizen[0]["text"], "Platzwunde Stirn, stabil");
    // KEIN ETB-Eintrag (besondere Kategorie):
    assert_eq!(
        system_etb_inhalte(&app, &admin, e).await.len(),
        vorher_etb,
        "Befundnotiz darf KEINEN ETB-Eintrag erzeugen"
    );
}

#[tokio::test]
async fn notiz_mit_leerem_text_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/notes"),
        &admin,
        Some(r#"{"text":"  "}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

async fn status_setzen(app: &axum::Router, cookie: &str, einsatz: i64, person: i64, status: &str) {
    let body = format!(r#"{{"status":"{status}"}}"#);
    let (s, _) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/status"),
        cookie,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
}

async fn abgleich_anlegen_helper(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    vermisst: i64,
    gefunden: i64,
) -> i64 {
    let body = format!(r#"{{"gefunden_person_id":{gefunden}}}"#);
    let (s, j) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{vermisst}/matches"),
        cookie,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    j["id"].as_i64().unwrap()
}

#[tokio::test]
async fn abgleich_anlegen_verdacht_erlaubt_und_in_beiden_details_sichtbar() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let v = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, v, "vermisst").await;
    let g = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, g, "betroffen").await;
    let (s, j) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{v}/matches"),
        &admin,
        Some(&format!(r#"{{"gefunden_person_id":{g}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(j["status"], "verdacht");
    // Sichtbar in beiden Detail-Antworten:
    let (_, dv) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{v}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(dv["abgleiche"].as_array().unwrap().len(), 1);
    let (_, dg) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{g}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(dg["abgleiche"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn abgleich_falsche_status_kombination_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let v = person_anlegen(&app, &admin, e, r#"{}"#).await; // erfasst, NICHT vermisst
    let g = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, g, "betroffen").await;
    // pid-Person ist nicht vermisst → 422
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{v}/matches"),
        &admin,
        Some(&format!(r#"{{"gefunden_person_id":{g}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    // Jetzt vermisst, aber gefunden ist erfasst → 422
    status_setzen(&app, &admin, e, v, "vermisst").await;
    let g2 = person_anlegen(&app, &admin, e, r#"{}"#).await; // erfasst
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{v}/matches"),
        &admin,
        Some(&format!(r#"{{"gefunden_person_id":{g2}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn export_schreibt_export_audit() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    // Export liefert CSV (text/csv), kein JSON — daher roher Request:
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(format!("/api/incidents/{e}/persons/export"))
                .header(header::COOKIE, admin.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let ct = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .unwrap()
        .to_str()
        .unwrap()
        .to_string();
    assert!(
        ct.starts_with("text/csv"),
        "Content-Type ist CSV, war: {ct}"
    );
    // Verifiziere: genau eine export-Audit-Zeile mit person_id IS NULL.
    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM person_zugriff_audit WHERE einsatz_id = ? AND art = 'export' AND person_id IS NULL")
        .bind(e).fetch_one(&pool).await.unwrap();
    assert_eq!(
        count, 1,
        "Export muss genau einen export-Audit-Eintrag schreiben"
    );
}

#[tokio::test]
async fn entscheidung_bestaetigt_meldet_ab_und_schreibt_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let v = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, v, "vermisst").await;
    let g = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, g, "betroffen").await;
    let aid = abgleich_anlegen_helper(&app, &admin, e, v, g).await;
    let (s, j) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{v}/matches/{aid}/decision"),
        &admin,
        Some(r#"{"entscheidung":"bestaetigt"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(j["status"], "bestaetigt");
    // Vermisstmeldung ist abgemeldet:
    let (_, dv) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{v}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(dv["status"], "abgemeldet");
    // ETB „Vermisstmeldung R-001 aufgeklärt — identisch mit R-002"
    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    assert!(
        inhalte.iter().any(|i| i.contains("Vermisstmeldung R-001")
            && i.contains("aufgeklärt")
            && i.contains("R-002")),
        "ETB-Bestätigung fehlt oder unvollständig: {inhalte:?}"
    );
}

#[tokio::test]
async fn zweiter_bestaetigter_je_vermisstmeldung_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let v = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, v, "vermisst").await;
    let g1 = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, g1, "betroffen").await;
    let g2 = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, g2, "betroffen").await;
    let a1 = abgleich_anlegen_helper(&app, &admin, e, v, g1).await;
    let a2 = abgleich_anlegen_helper(&app, &admin, e, v, g2).await;
    anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{v}/matches/{a1}/decision"),
        &admin,
        Some(r#"{"entscheidung":"bestaetigt"}"#),
    )
    .await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{v}/matches/{a2}/decision"),
        &admin,
        Some(r#"{"entscheidung":"bestaetigt"}"#),
    )
    .await;
    // Achtung: nach dem ersten bestaetigt ist v=abgemeldet → der Status-Check des zweiten Aufrufs greift, BEVOR der Unique-Index feuert. Spec verlangt 409 für den Doppel-bestaetigt; der Unique-Index ist die Garantie, der Status-Check ist freundlicher: beides ist akzeptabel und konsistent.
    assert_eq!(s, StatusCode::CONFLICT);
}

#[tokio::test]
async fn entscheidung_nur_einsatzleitung_und_pid_invariante() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let fueh_id = benutzer_anlegen(&app, &admin, "fuehr2", "keine").await;
    let e = einsatz_anlegen(&app, &admin).await;
    rolle_setzen(&app, &admin, e, fueh_id, "fuehrungspersonal").await;
    let v = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, v, "vermisst").await;
    let g = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, g, "betroffen").await;
    let aid = abgleich_anlegen_helper(&app, &admin, e, v, g).await;
    // Führungspersonal (Schreibrecht, aber keine Leitung) → 403
    let fueh = login_cookie(&app, "fuehr2", "fuehr2pw1").await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{v}/matches/{aid}/decision"),
        &fueh,
        Some(r#"{"entscheidung":"verworfen"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    // pid-Invariante: Aufruf mit falscher pid → 404 (Abgleich gehört dort nicht hin)
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{g}/matches/{aid}/decision"),
        &admin,
        Some(r#"{"entscheidung":"verworfen"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    // Verworfen lässt den Status unverändert:
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{v}/matches/{aid}/decision"),
        &admin,
        Some(r#"{"entscheidung":"verworfen"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (_, dv) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{v}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        dv["status"], "vermisst",
        "verworfen ändert den Status nicht"
    );
}

/// LLH-1883: Der Fall aus der Aufgabe am Wire, nacheinander ohne Wettlauf. Verdacht anlegen,
/// dann die vermisste Person umstellen (422) bzw. stornieren (409): das Bestätigen meldet sie
/// nicht ab und schreibt kein „aufgeklärt“ ins ETB; Verwerfen räumt den Verdacht ab.
#[tokio::test]
async fn bestaetigen_nach_statuswechsel_oder_storno_wird_abgelehnt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let v = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, v, "vermisst").await;
    let g = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, g, "betroffen").await;
    let aid = abgleich_anlegen_helper(&app, &admin, e, v, g).await;
    let bestaetigen = |aid: i64| {
        let app = app.clone();
        let admin = admin.clone();
        async move {
            anfrage(
                &app,
                "POST",
                &format!("/api/incidents/{e}/persons/{v}/matches/{aid}/decision"),
                &admin,
                Some(r#"{"entscheidung":"bestaetigt"}"#),
            )
            .await
        }
    };
    let person_status = |pid: i64| {
        let app = app.clone();
        let admin = admin.clone();
        async move {
            let (_, d) = anfrage(
                &app,
                "GET",
                &format!("/api/incidents/{e}/persons/{pid}"),
                &admin,
                None,
            )
            .await;
            d["status"].as_str().unwrap().to_string()
        }
    };

    // Umgestellt auf betroffen: 422, Person bleibt betroffen.
    status_setzen(&app, &admin, e, v, "betroffen").await;
    let (s, j) = bestaetigen(aid).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{j}");
    assert_eq!(person_status(v).await, "betroffen");

    // Zurück auf vermisst und storniert: 409, nicht abgemeldet.
    status_setzen(&app, &admin, e, v, "vermisst").await;
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{v}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, j) = bestaetigen(aid).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_eq!(person_status(v).await, "vermisst");

    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    assert!(
        !inhalte.iter().any(|i| i.contains("aufgeklärt")),
        "kein „aufgeklärt“ im ETB: {inhalte:?}"
    );

    // Der Verdacht bleibt offen und lässt sich verwerfen.
    let (s, j) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{v}/matches/{aid}/decision"),
        &admin,
        Some(r#"{"entscheidung":"verworfen"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["status"], "verworfen");
}

/// LLH-1883: Die gefundene Person wird beim Bestätigen erneut geprüft; storniert → 409.
#[tokio::test]
async fn bestaetigen_mit_stornierter_gefundener_person_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let v = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, v, "vermisst").await;
    let g = person_anlegen(&app, &admin, e, r#"{}"#).await;
    status_setzen(&app, &admin, e, g, "betroffen").await;
    let aid = abgleich_anlegen_helper(&app, &admin, e, v, g).await;
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{g}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, j) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{v}/matches/{aid}/decision"),
        &admin,
        Some(r#"{"entscheidung":"bestaetigt"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
}

// ── LFH-266/F12: PATCH-Tri-State-Semantik am HTTP-Wire ───────────────────────────────
//
// Bewusste Wire-Semantik-Änderung: vor dem Fix behielt der Server bei `null` oder `""`
// still den Altwert und antwortete 200. Ein Client, der heute `""` schickt um NICHTS zu
// ändern, leert das Feld nach dem Fix. Kein Gate fängt das — nur diese Tests halten die
// Entscheidung fest.

/// Der eigentliche DSGVO-Defekt (Art. 16 Berichtigung): PII-Felder ließen sich über die
/// API nicht leeren. `null` muss die Spalte auf NULL setzen.
#[tokio::test]
async fn patch_null_leert_feld() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(
        &app,
        &admin,
        e,
        r#"{"name":"Alt","melder_kontakt":"0170-1234","notiz":"Notiz"}"#,
    )
    .await;

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        Some(r#"{"melder_kontakt":null}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(json["melder_kontakt"].is_null(), "null leert das Feld");
    assert_eq!(json["notiz"], "Notiz", "nicht genanntes Feld bleibt");
    assert_eq!(json["name"], "Alt", "nicht genanntes Feld bleibt");
}

/// Leerstring wird wie `null` als Leerwunsch behandelt — das Frontend sendet aus einem
/// geleerten Textfeld `""`, und der Server soll dafür nicht den Altwert konservieren.
#[tokio::test]
async fn patch_leerstring_leert_feld() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Alt","notiz":"Notiz"}"#).await;

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        Some(r#"{"notiz":"   "}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(json["notiz"].is_null(), "Whitespace-only leert das Feld");
}

/// Gegenprobe zum Leeren: ein leerer Patch darf NICHTS anfassen. Ohne diesen Test könnte
/// der Umbau ins andere Extrem kippen und ungenannte Felder mitleeren.
#[tokio::test]
async fn patch_leeres_objekt_laesst_alles_stehen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(
        &app,
        &admin,
        e,
        r#"{"name":"Alt","vorname":"Vor","notiz":"Notiz"}"#,
    )
    .await;

    let (status, json) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        Some(r#"{}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json["name"], "Alt");
    assert_eq!(json["vorname"], "Vor");
    assert_eq!(json["notiz"], "Notiz");
}

/// `geschlecht` ist der Sonderfall: die Spalte trägt einen CHECK ohne `IS NULL OR`, und der
/// Wert lief vor dem Fix ungetrimmt in `Geschlecht::parse` — ein geleertes Select lieferte
/// damit 400 „Unbekanntes Geschlecht" statt zu leeren. Beide Schreibweisen müssen jetzt
/// leeren, ohne den CHECK zu verletzen (SQLite wertet einen CHECK mit NULL-Ergebnis als erfüllt).
#[tokio::test]
async fn patch_geschlecht_leeren_ist_kein_fehler() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;

    for leerwert in [r#"{"geschlecht":null}"#, r#"{"geschlecht":""}"#] {
        let p = person_anlegen(&app, &admin, e, r#"{"geschlecht":"divers"}"#).await;
        let (status, json) = anfrage(
            &app,
            "PATCH",
            &format!("/api/incidents/{e}/persons/{p}"),
            &admin,
            Some(leerwert),
        )
        .await;
        assert_eq!(
            status,
            StatusCode::OK,
            "Leeren via {leerwert} ist kein Fehler"
        );
        assert!(json["geschlecht"].is_null(), "Leeren via {leerwert}");
    }
}

/// Ein unbekannter Geschlechtswert bleibt ein Eingabefehler (400) — der Tri-State-Umbau
/// darf die Validierung nicht aushebeln.
#[tokio::test]
async fn patch_unbekanntes_geschlecht_bleibt_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Alt"}"#).await;

    let (status, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        Some(r#"{"geschlecht":"tuerkis"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

// ---------- Erst-Sichtung beim Anlegen (LFH-340 · C5) ----------
//
// Die Sichtungskategorie gehört in die Schnellerfassung: ohne sie kostet eine gesichtete
// Person neun Interaktionen und zwei Seitenwechsel (anlegen, Detailseite öffnen, sichten).
// Der Client schiebt sie NICHT als zweiten Request nach — die Personen-Erfassung hat eine
// Offline-Queue mit `client_id`-Idempotenz, ein nachgeschobener Sichtungs-Call hätte keine.

#[tokio::test]
async fn anlegen_mit_sichtung_setzt_kategorie_und_hebt_auf_betroffen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (status, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{"antreff_ort":"Sammelstelle","sichtung":"sk2"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    // Beides in EINER Antwort: der Status ist angehoben, die Kategorie steht im Cache-Feld.
    assert_eq!(json["status"], "betroffen");
    assert_eq!(json["aktuelle_sichtung"], "sk2");
    assert!(!json["aktuelle_sichtung_at"].is_null());
}

#[tokio::test]
async fn anlegen_mit_sichtung_schreibt_die_sichtung_in_den_verlauf() {
    // Der Cache-Wert allein bewiese nichts: er könnte auch ohne Zeile in `person_sichtung`
    // gesetzt sein, und die Sichtungskette wäre still leer.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"sichtung":"sk1"}"#).await;
    let (_, detail) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    let sichtungen = detail["sichtungen"].as_array().unwrap();
    assert_eq!(sichtungen.len(), 1);
    assert_eq!(sichtungen[0]["kategorie"], "sk1");
}

#[tokio::test]
async fn anlegen_mit_sichtung_und_status_betroffen_laesst_den_status_stehen() {
    // `hebe_auf_betroffen` gilt nur für `erfasst`. Eine schon als betroffen angelegte Person
    // darf durch die Erst-Sichtung keinen zweiten Statuswechsel erfahren.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (status, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{"status":"betroffen","sichtung":"sk3"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(json["status"], "betroffen");
    assert_eq!(json["aktuelle_sichtung"], "sk3");
}

#[tokio::test]
async fn anlegen_mit_sichtung_und_status_vermisst_ist_422() {
    // Jedes Feld für sich ist in Ordnung — erst die KOMBINATION verbietet die Aktion
    // (LFH-267/F22): eine vermisste Person ist nicht angetroffen und damit nicht sichtbar.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{"status":"vermisst","sichtung":"sk1"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn anlegen_mit_unbekannter_sichtung_ist_400() {
    // Das Feld ist schon für sich unbrauchbar → 400, nicht 422.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{"sichtung":"sk9"}"#),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn replay_derselben_client_id_legt_die_sichtung_nicht_doppelt_an() {
    // Der Fall, der diese Erweiterung überhaupt rechtfertigt: der Offline-Replay schickt
    // denselben Body erneut, und danach steht genau EINE Person mit genau EINER Sichtung da.
    //
    // WAS DIESER FALL NICHT BELEGT, und das ist wichtiger als was er belegt: er trifft die
    // `war_neu`-Bedingung im Handler NICHT. Der Replay-Lookup vor der Transaktion
    // (`repo::laden_nach_client_id`) trägt dasselbe Prädikat wie der In-Tx-Zweig und gibt
    // vorher zurück — der zweite POST erreicht die Transaktion gar nicht. Der Test bliebe
    // also auch dann grün, wenn jemand das `if war_neu` um den Sichtungs-Block entfernte.
    //
    // Geprüft wird deshalb der WEG (Replay → keine zweite Person, keine zweite Sichtung),
    // nicht der Riegel. Der ist gegen ein Rennen zwischen Pool-Read und `BEGIN IMMEDIATE`
    // gebaut, das ein sequentieller HTTP-Test nicht erzeugen kann; die Begründung steht am
    // Code. Ein ehrlicher Beweis wäre ein Tx-Test nach dem Muster von
    // `crates/lifeline-fachmodule/src/person/repo.rs` (zweimal `anlegen_tx_mit_optionen`, `neu1` / `!neu2`) — er müsste
    // die Sichtungslogik allerdings erst aus dem Handler herauslösen.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let body = r#"{"client_id":"abc-123","sichtung":"sk2"}"#;
    let p = person_anlegen(&app, &admin, e, body).await;
    let zweite = person_anlegen(&app, &admin, e, body).await;
    assert_eq!(
        p, zweite,
        "derselbe client_id-Replay liefert dieselbe Person"
    );

    let (_, detail) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(detail["sichtungen"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn anlegen_mit_sichtung_schreibt_zwei_etb_zeilen_ohne_identitaet() {
    // Erfassung UND Sichtung sind je ein Vorgang im Tagebuch. Der ETB bleibt dabei
    // pseudonym — dieselbe Zusicherung wie beim dedizierten Sichtungs-Endpunkt.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Mustermann","sichtung":"sk1"}"#).await;
    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    let eigene: Vec<&String> = inhalte.iter().filter(|i| i.contains("Person R-")).collect();
    assert_eq!(eigene.len(), 2, "Erfassung und Sichtung, je eine Zeile");
    assert!(eigene.iter().any(|i| i.contains("erfasst")));
    assert!(eigene.iter().any(|i| i.contains("Sichtung")));
    assert!(
        !inhalte.iter().any(|i| i.contains("Mustermann")),
        "der ETB bleibt pseudonym"
    );
}

// ---------- LFH-613: Zustand, Fundort-Koordinate, strukturierter Verbleib, vermisst seit ----------

/// Anfrage an die Personenliste bzw. eine Person; liefert Status + JSON.
async fn personen_post(
    app: &axum::Router,
    cookie: &str,
    e: i64,
    body: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        cookie,
        Some(body),
    )
    .await
}

async fn person_patch(
    app: &axum::Router,
    cookie: &str,
    e: i64,
    p: i64,
    body: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "PATCH",
        &format!("/api/incidents/{e}/persons/{p}"),
        cookie,
        Some(body),
    )
    .await
}

async fn person_detail(app: &axum::Router, cookie: &str, e: i64, p: i64) -> Value {
    let (s, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    json
}

async fn personen_anzahl(app: &axum::Router, cookie: &str, e: i64) -> usize {
    let (_, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        cookie,
        None,
    )
    .await;
    json.as_array().unwrap().len()
}

/// Jetzt als Wire-Zeitstempel (UTC, `YYYY-MM-DD HH:MM:SS`). Lexikografisch vergleichbar.
fn jetzt_wire(versatz_sek: i64) -> String {
    (chrono::Utc::now() + chrono::Duration::seconds(versatz_sek))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string()
}

#[tokio::test]
async fn neue_leere_felder_fehlen_im_json_statt_null() {
    // Norm ab LFH-265: neue Option-Felder mit skip_serializing_if. `== Value::Null` sähe einen
    // fehlenden Key und ein `null` gleich — deshalb contains_key.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Leer"}"#).await;
    let detail = person_detail(&app, &admin, e, p).await;
    let obj = detail.as_object().unwrap();
    for feld in [
        "zustand",
        "antreff_lat",
        "antreff_lon",
        "vermisst_seit",
        "aktuelle_verbleib_art",
        "aktuelles_verbleib_ziel",
        "aktueller_verbleib_status",
    ] {
        assert!(!obj.contains_key(feld), "{feld} fehlt, wenn leer");
    }
    // Gegenprobe: die Bestandsfelder bleiben beim expliziten null.
    assert!(obj.contains_key("aktueller_verbleib"));
}

#[tokio::test]
async fn zustand_beim_anlegen_wird_getrimmt_und_liste_liefert_ihn() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s, json) = personen_post(&app, &admin, e, r#"{"zustand":"  Beinfraktur "}"#).await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(json["zustand"], "Beinfraktur");
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste[0]["zustand"], "Beinfraktur");

    // Ein nur aus Leerraum bestehender Zustand ist „kein Zustand".
    let (_, json) = personen_post(&app, &admin, e, r#"{"zustand":"   "}"#).await;
    assert!(!json.as_object().unwrap().contains_key("zustand"));
}

#[tokio::test]
async fn zustand_leeren_per_patch_laesst_andere_felder_stehen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(
        &app,
        &admin,
        e,
        r#"{"name":"Muster","zustand":"unterkühlt"}"#,
    )
    .await;
    let (s, json) = person_patch(&app, &admin, e, p, r#"{"zustand":"gehfähig"}"#).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(json["zustand"], "gehfähig");
    let (s, json) = person_patch(&app, &admin, e, p, r#"{"zustand":null}"#).await;
    assert_eq!(s, StatusCode::OK);
    assert!(!json.as_object().unwrap().contains_key("zustand"));
    assert_eq!(json["name"], "Muster");
}

#[tokio::test]
async fn koordinate_beim_anlegen_und_halbe_oder_ungueltige_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s, json) = personen_post(
        &app,
        &admin,
        e,
        r#"{"antreff_lat":52.2691,"antreff_lon":9.1342}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(json["antreff_lat"], 52.2691);
    assert_eq!(json["antreff_lon"], 9.1342);

    for body in [
        r#"{"antreff_lat":52.2691}"#,
        r#"{"antreff_lon":9.1342}"#,
        r#"{"antreff_lat":95,"antreff_lon":9}"#,
        r#"{"antreff_lat":52,"antreff_lon":-181}"#,
    ] {
        let (s, _) = personen_post(&app, &admin, e, body).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{body}");
    }
    assert_eq!(
        personen_anzahl(&app, &admin, e).await,
        1,
        "eine abgewiesene Anlage legt keine Person an"
    );
    // POST-Semantik: null heißt „nicht gesetzt", nicht halbe Koordinate.
    let (s, _) = personen_post(
        &app,
        &admin,
        e,
        r#"{"antreff_lat":null,"antreff_lon":null}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
}

#[tokio::test]
async fn halbe_koordinate_im_patch_gegen_den_bestand_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(
        &app,
        &admin,
        e,
        r#"{"antreff_lat":52.2691,"antreff_lon":9.1342}"#,
    )
    .await;
    let (s, _) = person_patch(&app, &admin, e, p, r#"{"antreff_lon":null}"#).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let (s, _) = person_patch(&app, &admin, e, p, r#"{"antreff_lat":95}"#).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let detail = person_detail(&app, &admin, e, p).await;
    assert_eq!(detail["antreff_lat"], 52.2691, "Koordinate unverändert");
    assert_eq!(detail["antreff_lon"], 9.1342);

    // Nur ein Wert neu, der andere aus dem Bestand → gültiges Paar.
    let (s, json) = person_patch(&app, &admin, e, p, r#"{"antreff_lat":53.0}"#).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(json["antreff_lat"], 53.0);
    assert_eq!(json["antreff_lon"], 9.1342);
    // Gemeinsam leeren geht.
    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"antreff_lat":null,"antreff_lon":null}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert!(!json.as_object().unwrap().contains_key("antreff_lat"));
    assert!(!json.as_object().unwrap().contains_key("antreff_lon"));
    // Und eine halbe Koordinate auf einer Person ohne Koordinate ist ebenfalls 422.
    let (s, _) = person_patch(&app, &admin, e, p, r#"{"antreff_lat":52.0}"#).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn verbleib_notunterkunft_setzt_struktur_kurzform_und_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (s, json) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/whereabouts"),
        &admin,
        Some(r#"{"art":"notunterkunft","ziel":"Turnhalle Ost"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(json["art"], "notunterkunft");
    let detail = person_detail(&app, &admin, e, p).await;
    assert_eq!(detail["aktuelle_verbleib_art"], "notunterkunft");
    assert_eq!(detail["aktuelles_verbleib_ziel"], "Turnhalle Ost");
    assert_eq!(
        detail["aktueller_verbleib"],
        "Notunterkunft → Turnhalle Ost"
    );
    assert!(
        !detail
            .as_object()
            .unwrap()
            .contains_key("aktueller_verbleib_status"),
        "ohne Status kein Status-Key"
    );
    let inhalte = system_etb_inhalte(&app, &admin, e).await;
    // LFH-752: Das Ziel ist Scrub des Verbleibs und bleibt aus dem ETB.
    assert!(inhalte
        .iter()
        .any(|i| i.as_str() == "Person R-001: in Notunterkunft"));
    assert!(
        inhalte.iter().all(|i| !i.contains("Turnhalle Ost")),
        "Leak: Verbleib-Ziel im ETB: {inhalte:?}"
    );
}

#[tokio::test]
async fn verbleib_transport_liefert_status_strukturiert() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{p}/whereabouts"),
        &admin,
        Some(r#"{"art":"transport","ziel":"KH Mitte","status":"angemeldet"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let detail = person_detail(&app, &admin, e, p).await;
    assert_eq!(detail["aktuelle_verbleib_art"], "transport");
    assert_eq!(detail["aktuelles_verbleib_ziel"], "KH Mitte");
    assert_eq!(detail["aktueller_verbleib_status"], "angemeldet");
}

#[tokio::test]
async fn vermisst_seit_angabe_beim_anlegen_wird_uebernommen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s, json) = personen_post(
        &app,
        &admin,
        e,
        r#"{"status":"vermisst","vermisst_seit":"2026-09-22 06:00:00"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(json["vermisst_seit"], "2026-09-22 06:00:00");
}

#[tokio::test]
async fn vermisst_seit_fehlt_dann_gilt_die_meldezeit() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let vorher = jetzt_wire(0);
    let (s, json) = personen_post(&app, &admin, e, r#"{"status":"vermisst"}"#).await;
    let nachher = jetzt_wire(0);
    assert_eq!(s, StatusCode::CREATED);
    let seit = json["vermisst_seit"]
        .as_str()
        .expect("vermisst_seit gesetzt");
    assert!(
        vorher.as_str() <= seit && seit <= nachher.as_str(),
        "{vorher} <= {seit} <= {nachher}"
    );
    // Ohne Status vermisst wird nichts gesetzt.
    let (_, json) = personen_post(&app, &admin, e, r#"{"status":"betroffen"}"#).await;
    assert!(!json.as_object().unwrap().contains_key("vermisst_seit"));
}

#[tokio::test]
async fn vermisst_seit_unbrauchbar_ist_400_ohne_vermisst_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let zukunft = jetzt_wire(3600);
    let knapp = jetzt_wire(120);
    for (body, erwartet) in [
        (
            format!(r#"{{"status":"vermisst","vermisst_seit":"{zukunft}"}}"#),
            StatusCode::BAD_REQUEST,
        ),
        (
            r#"{"status":"vermisst","vermisst_seit":"22.09.2026 06:00"}"#.to_string(),
            StatusCode::BAD_REQUEST,
        ),
        (
            r#"{"status":"vermisst","vermisst_seit":"2026-09-22T06:00:00Z"}"#.to_string(),
            StatusCode::BAD_REQUEST,
        ),
        (
            r#"{"status":"betroffen","vermisst_seit":"2026-09-22 06:00:00"}"#.to_string(),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (
            r#"{"vermisst_seit":"2026-09-22 06:00:00"}"#.to_string(),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        // Feld isoliert vor dem Zusammenhang (LFH-267): kaputt UND falscher Status → 400.
        (
            r#"{"status":"betroffen","vermisst_seit":"gestern"}"#.to_string(),
            StatusCode::BAD_REQUEST,
        ),
    ] {
        let (s, _) = personen_post(&app, &admin, e, &body).await;
        assert_eq!(s, erwartet, "{body}");
    }
    assert_eq!(personen_anzahl(&app, &admin, e).await, 0);

    // Innerhalb der Uhrentoleranz (5 min) wird eine vorgehende Geräteuhr akzeptiert.
    let (s, json) = personen_post(
        &app,
        &admin,
        e,
        &format!(r#"{{"status":"vermisst","vermisst_seit":"{knapp}"}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(json["vermisst_seit"], knapp.as_str());
}

#[tokio::test]
async fn vermisst_seit_im_patch_nur_bei_vermisst_und_nicht_leerbar() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let v = person_anlegen(
        &app,
        &admin,
        e,
        r#"{"status":"vermisst","vermisst_seit":"2026-09-22 06:00:00"}"#,
    )
    .await;
    let b = person_anlegen(&app, &admin, e, r#"{"status":"betroffen"}"#).await;

    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        v,
        r#"{"vermisst_seit":"2026-09-22 05:30:00"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(json["vermisst_seit"], "2026-09-22 05:30:00");

    let (s, _) = person_patch(&app, &admin, e, v, r#"{"vermisst_seit":null}"#).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "Leeren ist nicht vorgesehen");
    let (s, _) = person_patch(&app, &admin, e, v, r#"{"vermisst_seit":""}"#).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "Leerstring ist ein Leerwunsch");
    let zukunft = jetzt_wire(3600);
    let (s, _) = person_patch(
        &app,
        &admin,
        e,
        v,
        &format!(r#"{{"vermisst_seit":"{zukunft}"}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    assert_eq!(
        person_detail(&app, &admin, e, v).await["vermisst_seit"],
        "2026-09-22 05:30:00",
        "der Zeitpunkt bleibt unverändert"
    );

    let (s, _) = person_patch(
        &app,
        &admin,
        e,
        b,
        r#"{"vermisst_seit":"2026-09-22 05:30:00"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn wechsel_nach_vermisst_setzt_den_zeitpunkt_des_wechsels() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    // Angelegt als vermisst mit altem Zeitpunkt, dann gefunden (betroffen): der Wert bleibt
    // dokumentarisch stehen.
    let p = person_anlegen(
        &app,
        &admin,
        e,
        r#"{"status":"vermisst","vermisst_seit":"2026-01-01 00:00:00"}"#,
    )
    .await;
    status_setzen(&app, &admin, e, p, "betroffen").await;
    assert_eq!(
        person_detail(&app, &admin, e, p).await["vermisst_seit"],
        "2026-01-01 00:00:00",
        "beim Verlassen von vermisst bleibt der Wert stehen"
    );

    // Erneut vermisst: der Zeitpunkt des Wechsels, nicht der alte und nicht der der Anlage.
    let vorher = jetzt_wire(0);
    status_setzen(&app, &admin, e, p, "vermisst").await;
    let nachher = jetzt_wire(0);
    let detail = person_detail(&app, &admin, e, p).await;
    let seit = detail["vermisst_seit"].as_str().unwrap();
    assert!(
        vorher.as_str() <= seit && seit <= nachher.as_str(),
        "{vorher} <= {seit} <= {nachher}"
    );
}

#[tokio::test]
async fn replay_derselben_client_id_aendert_koordinate_und_vermisst_seit_nicht() {
    // Der zweite POST trägt ANDERE Werte: bliebe davon etwas hängen, hätte der Replay
    // geschrieben. Erwartet: dieselbe Person mit den Werten des ersten Requests.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s1, erste) = personen_post(
        &app,
        &admin,
        e,
        r#"{"client_id":"lfh613-1","status":"vermisst","vermisst_seit":"2026-09-22 06:00:00",
            "antreff_lat":52.2691,"antreff_lon":9.1342,"zustand":"unklar"}"#,
    )
    .await;
    assert_eq!(s1, StatusCode::CREATED);
    let (s2, zweite) = personen_post(
        &app,
        &admin,
        e,
        r#"{"client_id":"lfh613-1","status":"vermisst","vermisst_seit":"2026-09-22 07:00:00",
            "antreff_lat":50.0,"antreff_lon":8.0,"zustand":"anders"}"#,
    )
    .await;
    assert_eq!(s2, StatusCode::CREATED);
    assert_eq!(zweite["id"], erste["id"]);
    assert_eq!(zweite["vermisst_seit"], "2026-09-22 06:00:00");
    assert_eq!(zweite["antreff_lat"], 52.2691);
    assert_eq!(zweite["antreff_lon"], 9.1342);
    assert_eq!(zweite["zustand"], "unklar");
    assert_eq!(personen_anzahl(&app, &admin, e).await, 1);
}

// ---------- Personendruck mit Protokoll (LFH-727, design.md D1) ----------

async fn druck_audit_anzahl(pool: &sqlx::SqlitePool, e: i64) -> i64 {
    sqlx::query_scalar(
        "SELECT COUNT(*) FROM person_zugriff_audit \
         WHERE einsatz_id = ? AND art = 'druck' AND person_id IS NULL",
    )
    .bind(e)
    .fetch_one(pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn druck_schreibt_genau_einen_druck_audit_und_liefert_liste() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Mustermann","vorname":"Max"}"#).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Musterfrau"}"#).await;

    let (status, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        druck_audit_anzahl(&pool, e).await,
        0,
        "die Liste bleibt unprotokolliert"
    );

    let (status, druck) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/print"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        druck, liste,
        "der Druck liefert dieselbe Menge wie die Liste"
    );
    assert_eq!(druck_audit_anzahl(&pool, e).await, 1);
    let (benutzer, art): (String, String) = sqlx::query_as(
        "SELECT b.benutzername, a.art FROM person_zugriff_audit a \
         JOIN benutzer b ON b.id = a.benutzer_id WHERE a.einsatz_id = ?",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!((benutzer.as_str(), art.as_str()), ("admin", "druck"));

    // Jeder Abruf ist ein eigener Eintrag (Neu laden).
    anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/print"),
        &admin,
        None,
    )
    .await;
    assert_eq!(druck_audit_anzahl(&pool, e).await, 2);
}

#[tokio::test]
async fn druck_als_beobachter_erlaubt() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    let erika = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    rolle_setzen(&app, &admin, e, erika, "beobachter").await;
    let erika_c = login_cookie(&app, "erika", "erikapw1").await;

    let (status, druck) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/print"),
        &erika_c,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(druck.as_array().unwrap().len(), 1);
    assert_eq!(druck_audit_anzahl(&pool, e).await, 1);
}

#[tokio::test]
async fn druck_ohne_modulzugriff_ist_403_ohne_audit() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    let frieda = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, e, frieda, "fuehrungspersonal").await;
    let frieda_c = login_cookie(&app, "frieda", "friedapw1").await;
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/print"),
        &frieda_c,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "Vorbedingung: sichtbar druckt sie");
    assert_eq!(druck_audit_anzahl(&pool, e).await, 1);
    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{e}/module-overrides/personen"),
        &admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Override: {v}");

    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/print"),
        &frieda_c,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(
        druck_audit_anzahl(&pool, e).await,
        1,
        "der abgewiesene Abruf schreibt keinen Eintrag"
    );
}

#[tokio::test]
async fn druck_liefert_ohne_protokolleintrag_keine_personen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Mustermann"}"#).await;
    // Der Protokolleintrag scheitert (wie bei voller Platte oder gesperrter DB).
    sqlx::query(
        "CREATE TRIGGER druck_audit_kaputt BEFORE INSERT ON person_zugriff_audit \
         WHEN NEW.art = 'druck' BEGIN SELECT RAISE(ABORT, 'kaputt'); END",
    )
    .execute(&pool)
    .await
    .unwrap();

    let (status, body) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/print"),
        &admin,
        None,
    )
    .await;
    // 500 (nicht 400/404): der Fehler kommt aus dem Protokolleintrag, nicht aus dem Routing.
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "{body}");
    assert!(
        !body.to_string().contains("Mustermann"),
        "keine Personendaten ohne Protokoll: {body}"
    );
}

// ---------- Einsicht in die Listenzugriffe (LFH-916, Spec `personen-zugriffsprotokoll`) ----------

async fn csv_export(app: &axum::Router, cookie: &str, e: i64) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(format!("/api/incidents/{e}/persons/export"))
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
}

async fn protokoll_zeilen(pool: &sqlx::SqlitePool, e: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM person_zugriff_audit WHERE einsatz_id = ?")
        .bind(e)
        .fetch_one(pool)
        .await
        .unwrap()
}

// ---------- Druckansicht einer Person (LLH-1120, Spec `druck-dokumente`) ----------

async fn audit_je_person(pool: &sqlx::SqlitePool, e: i64, pid: i64) -> Vec<String> {
    sqlx::query_scalar(
        "SELECT art FROM person_zugriff_audit WHERE einsatz_id = ? AND person_id = ? ORDER BY id",
    )
    .bind(e)
    .bind(pid)
    .fetch_all(pool)
    .await
    .unwrap()
}

#[tokio::test]
async fn druckansicht_der_person_liefert_das_detail_und_steht_als_druck_im_protokoll() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let pid = person_anlegen(
        &app,
        &admin,
        e,
        r#"{"name":"Mustermann","status":"betroffen"}"#,
    )
    .await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons/{pid}/injuries"),
        &admin,
        Some(r#"{"ansicht":"vorn","region":"unterarm_l","art":"fraktur_verdacht"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);

    let (s, detail) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{pid}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, druck) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{pid}/print"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(druck, detail, "der Druck liefert dasselbe Detail");
    assert_eq!(druck["verletzungen"].as_array().unwrap().len(), 1);
    assert_eq!(
        audit_je_person(&pool, e, pid).await,
        ["detail", "druck"],
        "das Öffnen der Druckansicht steht als Druck an der Person, nicht als Detail"
    );

    // „Neu laden“ ist ein weiterer Abruf und ein weiterer Eintrag.
    anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{pid}/print"),
        &admin,
        None,
    )
    .await;
    assert_eq!(
        audit_je_person(&pool, e, pid).await,
        ["detail", "druck", "druck"]
    );
}

#[tokio::test]
async fn druckansicht_als_beobachter_erlaubt_unbekannte_person_404_ohne_eintrag() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let pid = person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    let erika = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    rolle_setzen(&app, &admin, e, erika, "beobachter").await;
    let erika_c = login_cookie(&app, "erika", "erikapw1").await;

    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{pid}/print"),
        &erika_c,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Leserecht genügt");
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/999999/print"),
        &erika_c,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let gesamt: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM person_zugriff_audit WHERE einsatz_id = ? AND art = 'druck'",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(gesamt, 1, "die unbekannte Person schreibt keinen Eintrag");
}

#[tokio::test]
async fn listenzugriffe_zeigt_export_und_druck_neueste_zuerst() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    csv_export(&app, &admin, e).await;
    anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/print"),
        &admin,
        None,
    )
    .await;
    // Personenbezogene Zeile und fremder Einsatz bleiben draußen.
    anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    csv_export(&app, &admin, anderer).await;

    let (status, json) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/list-accesses"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let eintraege = json.as_array().unwrap();
    let arten: Vec<&str> = eintraege
        .iter()
        .map(|z| z["art"].as_str().unwrap())
        .collect();
    // Beide in derselben Sekunde möglich: die spätere Zeile (Druck) steht vorn.
    assert_eq!(arten, vec!["druck", "export"]);
    assert!(eintraege.iter().all(|z| z["person_id"].is_null()));
    assert!(eintraege
        .iter()
        .all(|z| z["benutzer_name"].as_str().is_some() && z["zugriff_at"].as_str().is_some()));

    // Die Einsicht schreibt selbst keine Zeile, auch beim zweiten Öffnen nicht.
    let vorher = protokoll_zeilen(&pool, e).await;
    for _ in 0..2 {
        let (status, _) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{e}/persons/list-accesses"),
            &admin,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
    }
    assert_eq!(protokoll_zeilen(&pool, e).await, vorher);
}

#[tokio::test]
async fn listenzugriffe_nur_fuer_einsatzleitung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let fueh_id = benutzer_anlegen(&app, &admin, "fuehrung", "keine").await;
    let beob_id = benutzer_anlegen(&app, &admin, "beobachter", "keine").await;
    let e = einsatz_anlegen(&app, &admin).await;
    rolle_setzen(&app, &admin, e, fueh_id, "fuehrungspersonal").await;
    rolle_setzen(&app, &admin, e, beob_id, "beobachter").await;
    csv_export(&app, &admin, e).await;
    for (name, pw) in [("fuehrung", "fuehrungpw1"), ("beobachter", "beobachterpw1")] {
        let cookie = login_cookie(&app, name, pw).await;
        let (status, json) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{e}/persons/list-accesses"),
            &cookie,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{name}");
        assert!(
            json.get("error").is_some(),
            "{name}: kein Eintrag, nur Fehler"
        );
    }
}

#[tokio::test]
async fn listenzugriffe_im_abgeschlossenen_einsatz() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    csv_export(&app, &admin, e).await;
    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, json) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/list-accesses"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json.as_array().unwrap().len(), 1);
}

/// D3: Die Einsicht je Person zeigt den Export, in dem die Person stand — nicht den einer
/// später erfassten Person vorausgehenden.
#[tokio::test]
async fn einsicht_je_person_zeigt_export_nach_erfassung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let frueh = person_anlegen(&app, &admin, e, r#"{"name":"Frueh"}"#).await;
    csv_export(&app, &admin, e).await;
    // Export vor die zweite Erfassung legen (die echte Uhr liegt danach), die erste davor.
    sqlx::query(
        "UPDATE person_zugriff_audit SET zugriff_at = '2026-05-27 10:00:00' WHERE einsatz_id = ?",
    )
    .bind(e)
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("UPDATE einsatz_person SET erfasst_at = '2026-05-27 09:00:00' WHERE id = ?")
        .bind(frueh)
        .execute(&pool)
        .await
        .unwrap();
    let spaet = person_anlegen(&app, &admin, e, r#"{"name":"Spaet"}"#).await;

    let (status, json) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{frueh}/audit"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let arten: Vec<&str> = json
        .as_array()
        .unwrap()
        .iter()
        .map(|z| z["art"].as_str().unwrap())
        .collect();
    assert_eq!(arten, vec!["export"]);
    assert_eq!(audit_anzahl(&app, &admin, e, spaet).await, 0);
}

// ---------- LLH-1329: Grenzen der Personen-Freitexte (Spec `eingabegrenzen`, D7) ----------

/// Wire-Feld, Etikett der Meldung und Grenze je Freitext der Person (design.md D7 der Change
/// `f8218h1i-personendaten-feldweise`).
const PERSONEN_FREITEXTE: [(&str, &str, usize); 7] = [
    ("name", "Name", 200),
    ("vorname", "Vorname", 200),
    ("herkunft_adresse", "Herkunft / Adresse", 500),
    ("antreff_ort", "Fundort", 500),
    ("melder_kontakt", "Melder / Kontakt", 500),
    ("zustand", "Zustand / Verdacht", 500),
    ("notiz", "Notiz", 2_000),
];

/// Ein Wert mit genau `n` Zeichen; „ä“ hat zwei Bytes, zählt aber als ein Zeichen. Der Rand-
/// Leerraum zählt nach dem Trimmen nicht mit.
fn text_mit(n: usize) -> String {
    format!("  {}  ", "ä".repeat(n))
}

/// Anlegen: genau an der Grenze angenommen, ein Zeichen mehr ist 400 mit dem Wortlaut der Regel,
/// und es entsteht keine Person. Mutationsprobe: die Prüfung eines Felds in `anlegen` entfernt →
/// der Fall „ein Zeichen mehr“ dieses Felds legt an (201) und wird rot.
#[tokio::test]
async fn anlegen_prueft_jeden_personen_freitext_an_der_grenze() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    for (feld, etikett, max) in PERSONEN_FREITEXTE {
        let (s, json) = personen_post(
            &app,
            &admin,
            e,
            &serde_json::json!({ feld: text_mit(max) }).to_string(),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{feld} an der Grenze: {json}");
        assert_eq!(json[feld].as_str().unwrap().chars().count(), max, "{feld}");

        let vorher = personen_anzahl(&app, &admin, e).await;
        let (s, json) = personen_post(
            &app,
            &admin,
            e,
            &serde_json::json!({ feld: text_mit(max + 1) }).to_string(),
        )
        .await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{feld} über der Grenze: {json}");
        assert_eq!(
            json["error"],
            format!("{etikett} darf höchstens {max} Zeichen lang sein")
        );
        assert_eq!(personen_anzahl(&app, &admin, e).await, vorher, "{feld}");
    }
}

/// PATCH: genau an der Grenze angenommen, ein Zeichen mehr ist 400, und der gespeicherte Wert
/// bleibt. Mutationsprobe: die Prüfung eines Felds in `aktualisieren` entfernt → der Fall „ein
/// Zeichen mehr“ dieses Felds schreibt (200) und wird rot.
#[tokio::test]
async fn patch_prueft_jeden_personen_freitext_an_der_grenze() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    for (feld, etikett, max) in PERSONEN_FREITEXTE {
        let (s, json) = person_patch(
            &app,
            &admin,
            e,
            p,
            &serde_json::json!({ feld: text_mit(max) }).to_string(),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{feld} an der Grenze: {json}");
        let gespeichert = json[feld].clone();
        assert_eq!(gespeichert.as_str().unwrap().chars().count(), max);

        let (s, json) = person_patch(
            &app,
            &admin,
            e,
            p,
            &serde_json::json!({ feld: text_mit(max + 1) }).to_string(),
        )
        .await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{feld} über der Grenze: {json}");
        assert_eq!(
            json["error"],
            format!("{etikett} darf höchstens {max} Zeichen lang sein")
        );
        assert_eq!(
            person_detail(&app, &admin, e, p).await[feld],
            gespeichert,
            "{feld} unverändert"
        );
    }
}

/// Ein PATCH prüft nur die Felder, die er nennt: ein Altbestand über der Grenze (vor LLH-1329
/// gespeichert) hält die Änderung eines anderen Felds nicht auf. Mutationsprobe: die Prüfung
/// gegen den geladenen Bestand statt gegen den Body → 400 und rot.
#[tokio::test]
async fn patch_eines_anderen_felds_bei_altbestand_ueber_der_grenze_geht_durch() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"vorname":"Alt"}"#).await;
    let altbestand = "x".repeat(600);
    sqlx::query("UPDATE einsatz_person SET melder_kontakt = ? WHERE id = ?")
        .bind(&altbestand)
        .bind(p)
        .execute(&pool)
        .await
        .unwrap();

    let (s, json) = person_patch(&app, &admin, e, p, r#"{"vorname":"Neu"}"#).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["vorname"], "Neu");
    assert_eq!(
        json["melder_kontakt"],
        altbestand.as_str(),
        "Altbestand bleibt"
    );
}

/// Verlaufsnotiz: 2 000 Zeichen angenommen, eines mehr ist 400, und der Verlauf bleibt ohne
/// neue Notiz. Mutationsprobe: `pflicht_max` in `notiz` zurück auf `pflicht` → rot.
#[tokio::test]
async fn notiz_post_prueft_die_grenze() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let pfad = format!("/api/incidents/{e}/persons/{p}/notes");

    let body = serde_json::json!({ "text": text_mit(2_000) }).to_string();
    let (s, json) = anfrage(&app, "POST", &pfad, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::CREATED, "{json}");

    let body = serde_json::json!({ "text": text_mit(2_001) }).to_string();
    let (s, json) = anfrage(&app, "POST", &pfad, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{json}");
    assert_eq!(
        json["error"],
        "Notiztext darf höchstens 2000 Zeichen lang sein"
    );
    let notizen = person_detail(&app, &admin, e, p).await["notizen"].clone();
    assert_eq!(notizen.as_array().unwrap().len(), 1, "keine zweite Notiz");
}

// ---------- LLH-1103: Feld-CAS über `erwartet` (design.md D1) ----------
//
// Der PATCH trägt neben dem neuen Wert den Wert, den das Feld beim Öffnen hatte. Der Server
// schreibt nur, wenn die Spalte noch diesen Wert hat; sonst 409 und nichts geschrieben. Andere
// Felder, Sichtung, Status und PAT ändern `geaendert_at`, lösen aber keinen Konflikt aus.

/// Gleicher Altwert schreibt; derselbe Altwert nach einer fremden Änderung ist 409, und der fremde
/// Wert bleibt. Mutationsprobe: das Suffix `AND name IS ?` nicht anhängen → der zweite PATCH
/// schreibt (200) und wird rot.
#[tokio::test]
async fn feld_cas_schreibt_beim_gleichen_altwert_und_ist_409_nach_fremder_aenderung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Alt","vorname":"Vor"}"#).await;

    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"name":"Meier","erwartet":{"name":"Alt"}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["name"], "Meier");

    // A hatte das Feld noch mit „Alt“ geöffnet.
    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"name":"Müller","erwartet":{"name":"Alt"}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_eq!(
        json["error"],
        "Das Feld wurde zwischenzeitlich geändert. Bitte neu laden."
    );
    let detail = person_detail(&app, &admin, e, p).await;
    assert_eq!(detail["name"], "Meier", "nichts geschrieben");
    assert_eq!(detail["vorname"], "Vor");
}

/// Ein leerer Altwert (`null`) trifft nur ein leeres Feld: „+ Name“ an einer Person ohne Namen
/// schreibt, nach einer fremden Ergänzung ist derselbe PATCH 409. Mutationsprobe: `=` statt `IS`
/// im Suffix → `name = NULL` ist nie wahr, der erste PATCH wird 409 und rot.
#[tokio::test]
async fn feld_cas_leerer_altwert_trifft_nur_ein_leeres_feld() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;

    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"name":"Meier","erwartet":{"name":null}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");

    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"name":"Müller","erwartet":{"name":null}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    assert_eq!(person_detail(&app, &admin, e, p).await["name"], "Meier");

    // Ein leerer Text als Altwert heißt ebenfalls „leer“.
    let q = person_anlegen(&app, &admin, e, "{}").await;
    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        q,
        r#"{"melder_kontakt":"0170","erwartet":{"melder_kontakt":""}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
}

/// Sichtung, Statuswechsel, PAT-Nummer, Kontamination und ein anderes Feld ändern `geaendert_at`
/// (dort fiele das Zeilen-CAS), aber nicht den Namen: der Feld-CAS auf den Namen schreibt.
/// Mutationsprobe: im Repo zusätzlich `AND geaendert_at = <Stand beim Öffnen>` → 409 und rot.
#[tokio::test]
async fn feld_cas_kein_konflikt_durch_sichtung_status_pat_oder_anderes_feld() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Alt"}"#).await;
    // Stand beim Öffnen, sicher verschieden von „jetzt“ (Sekundenauflösung).
    sqlx::query("UPDATE einsatz_person SET geaendert_at = '2000-01-01 00:00:00' WHERE id = ?")
        .bind(p)
        .execute(&pool)
        .await
        .unwrap();

    let (s, _) = sichten(&app, &admin, e, p, r#"{"kategorie":"sk2"}"#).await;
    assert_eq!(s, StatusCode::CREATED);
    status_setzen(&app, &admin, e, p, "vermisst").await;
    let (s, _) = person_patch(&app, &admin, e, p, r#"{"pat_nummer":"A-1"}"#).await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = person_patch(&app, &admin, e, p, r#"{"kontamination":true}"#).await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"vorname":"Neu","erwartet":{"vorname":null}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let detail = person_detail(&app, &admin, e, p).await;
    assert_ne!(detail["geaendert_at"], "2000-01-01 00:00:00");

    // Das Zeilen-CAS mit dem Stand beim Öffnen fiele hier: Gegenprobe.
    let (s, _) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"name":"X","basis_geaendert_at":"2000-01-01 00:00:00"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "basis_geaendert_at bleibt nutzbar");

    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"name":"Meier","erwartet":{"name":"Alt"}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["name"], "Meier");
    assert_eq!(json["vorname"], "Neu");
    assert_eq!(json["pat_nummer"], "A-1");
}

/// Ohne `erwartet` schreibt der PATCH wie bisher ohne Feldvergleich, auch über eine fremde
/// Änderung hinweg (Überschreiben aus der Rückfrage, design.md D2).
#[tokio::test]
async fn ohne_erwartet_schreibt_der_patch_wie_bisher() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Alt"}"#).await;
    let (s, _) = person_patch(&app, &admin, e, p, r#"{"name":"Meier"}"#).await;
    assert_eq!(s, StatusCode::OK);
    let (s, json) = person_patch(&app, &admin, e, p, r#"{"name":"Müller"}"#).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["name"], "Müller");
}

/// Die Koordinate ist ein Feld aus zwei Spalten: `erwartet` trägt Breite und Länge zusammen, sonst
/// 422; weicht eine der beiden ab, ist es 409. Mutationsprobe: die Länge nicht ins Suffix nehmen
/// → der PATCH mit veralteter Länge schreibt und wird rot.
#[tokio::test]
async fn feld_cas_koordinate_als_paar() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(
        &app,
        &admin,
        e,
        r#"{"antreff_lat":52.2691,"antreff_lon":9.1342}"#,
    )
    .await;

    // Nur eine Hälfte als Altwert → 422 (Feldkombination, `src/AGENTS.md`,
    // Statuscode-Konvention), nichts geschrieben.
    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"antreff_lat":53.0,"antreff_lon":10.0,"erwartet":{"antreff_lat":52.2691}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert_eq!(
        person_detail(&app, &admin, e, p).await["antreff_lat"],
        52.2691
    );

    // Breite stimmt, Länge ist veraltet → 409.
    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"antreff_lat":53.0,"antreff_lon":10.0,"erwartet":{"antreff_lat":52.2691,"antreff_lon":9.5}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{json}");
    let detail = person_detail(&app, &admin, e, p).await;
    assert_eq!(detail["antreff_lat"], 52.2691);
    assert_eq!(detail["antreff_lon"], 9.1342);

    // Genau die Zahlen aus der Antwort → schreibt.
    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"antreff_lat":53.0,"antreff_lon":10.0,"erwartet":{"antreff_lat":52.2691,"antreff_lon":9.1342}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["antreff_lat"], 53.0);
    assert_eq!(json["antreff_lon"], 10.0);

    // Leeren mit dem Paar als Altwert.
    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"antreff_lat":null,"antreff_lon":null,"erwartet":{"antreff_lat":53.0,"antreff_lon":10.0}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert!(!json.as_object().unwrap().contains_key("antreff_lat"));
}

/// Ein Altwert für ein Feld, das der PATCH nicht ändert, ist 422 (design.md D1: eine
/// Feldkombination, `src/AGENTS.md`, Statuscode-Konvention), und nichts wird geschrieben.
/// Mutationsprobe: die Prüfung entfernen → der PATCH schreibt den Vornamen (200); sie als 400
/// melden → rot.
#[tokio::test]
async fn erwartet_ohne_aenderung_desselben_felds_ist_422() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Alt","vorname":"Vor"}"#).await;
    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"vorname":"Neu","erwartet":{"name":"Alt"}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{json}");
    assert_eq!(person_detail(&app, &admin, e, p).await["vorname"], "Vor");
}

/// Ein leerer Altwert (`null` oder `""`) trifft bei einer Textspalte auch eine gespeicherte leere
/// oder nur aus Leerraum bestehende Zeichenkette (design.md D1): die Oberfläche zeigt beides als
/// „ohne Angabe“ und schickt `null`. Ein gesetzter Wert bleibt ein Konflikt. Mutationsprobe: im
/// Suffix nur `IS ?` → „“ und „  “ ergeben dauerhaft 409 und werden rot.
#[tokio::test]
async fn leerer_altwert_trifft_auch_leere_zeichenkette() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    for (gespeichert, erwartet) in [("", "null"), ("  ", "null"), ("\t", r#""""#)] {
        let p = person_anlegen(&app, &admin, e, "{}").await;
        sqlx::query("UPDATE einsatz_person SET melder_kontakt = ? WHERE id = ?")
            .bind(gespeichert)
            .bind(p)
            .execute(&pool)
            .await
            .unwrap();
        let body =
            format!(r#"{{"melder_kontakt":"Neu","erwartet":{{"melder_kontakt":{erwartet}}}}}"#);
        let (s, json) = person_patch(&app, &admin, e, p, &body).await;
        assert_eq!(s, StatusCode::OK, "{gespeichert:?}: {json}");
        assert_eq!(json["melder_kontakt"], "Neu");
    }
    let p = person_anlegen(&app, &admin, e, r#"{"melder_kontakt":"Alt"}"#).await;
    let (s, json) = person_patch(
        &app,
        &admin,
        e,
        p,
        r#"{"melder_kontakt":"Neu","erwartet":{"melder_kontakt":null}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "gesetzt bleibt Konflikt: {json}");
}

/// Zahl, Wahrheitswert, Auswahl und Zeitpunkt vergleichen ebenso; eine unbekannte Person bleibt
/// 404, auch mit `erwartet`.
#[tokio::test]
async fn feld_cas_vergleicht_zahl_wahrheitswert_auswahl_und_zeitpunkt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(
        &app,
        &admin,
        e,
        r#"{"alter_geschaetzt":40,"geschlecht":"divers","status":"vermisst","vermisst_seit":"2026-01-02 03:04:05"}"#,
    )
    .await;
    let (s, _) = person_patch(&app, &admin, e, p, r#"{"kontamination":true}"#).await;
    assert_eq!(s, StatusCode::OK);

    for (veraltet, aktuell) in [
        (
            r#"{"alter_geschaetzt":41,"erwartet":{"alter_geschaetzt":39}}"#,
            r#"{"alter_geschaetzt":41,"erwartet":{"alter_geschaetzt":40}}"#,
        ),
        (
            r#"{"kontamination":false,"erwartet":{"kontamination":false}}"#,
            r#"{"kontamination":false,"erwartet":{"kontamination":true}}"#,
        ),
        (
            r#"{"geschlecht":"weiblich","erwartet":{"geschlecht":"maennlich"}}"#,
            r#"{"geschlecht":"weiblich","erwartet":{"geschlecht":"divers"}}"#,
        ),
        (
            r#"{"vermisst_seit":"2026-01-01 00:00:00","erwartet":{"vermisst_seit":"2026-01-02 03:04:06"}}"#,
            r#"{"vermisst_seit":"2026-01-01 00:00:00","erwartet":{"vermisst_seit":"2026-01-02 03:04:05"}}"#,
        ),
    ] {
        let (s, json) = person_patch(&app, &admin, e, p, veraltet).await;
        assert_eq!(s, StatusCode::CONFLICT, "{veraltet}: {json}");
        let (s, json) = person_patch(&app, &admin, e, p, aktuell).await;
        assert_eq!(s, StatusCode::OK, "{aktuell}: {json}");
    }

    let (s, _) = person_patch(
        &app,
        &admin,
        e,
        999_999,
        r#"{"name":"X","erwartet":{"name":null}}"#,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

// ---------- LLH-1103: Geburtsdatum im PATCH (design.md D6) ----------

/// `YYYY-MM-DD`, gültiger Kalendertag, nicht nach heute (UTC plus ein Tag Spielraum), sonst 400
/// und nichts geschrieben; Leeren geht. Mutationsprobe: die Prüfung im PATCH entfernen → die
/// Fälle „31.02.“, „1980-2-1“ und „übermorgen“ schreiben und werden rot.
#[tokio::test]
async fn geburtsdatum_im_patch_wird_geprueft() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;

    let heute = chrono::Utc::now().date_naive();
    let morgen = (heute + chrono::Duration::days(1))
        .format("%Y-%m-%d")
        .to_string();
    let uebermorgen = (heute + chrono::Duration::days(2))
        .format("%Y-%m-%d")
        .to_string();

    for gut in ["1980-02-01", "2024-02-29", morgen.as_str()] {
        let body = serde_json::json!({ "geburtsdatum": gut }).to_string();
        let (s, json) = person_patch(&app, &admin, e, p, &body).await;
        assert_eq!(s, StatusCode::OK, "{gut}: {json}");
        assert_eq!(json["geburtsdatum"], gut);
    }
    for schlecht in [
        "2023-02-29",
        "1980-02-31",
        "1980-2-1",
        "01.02.1980",
        "+1980-02-01",
        "1980-02-01T00:00:00",
        "ca. 1980",
        uebermorgen.as_str(),
    ] {
        let body = serde_json::json!({ "geburtsdatum": schlecht }).to_string();
        let (s, json) = person_patch(&app, &admin, e, p, &body).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{schlecht}: {json}");
        assert_eq!(
            person_detail(&app, &admin, e, p).await["geburtsdatum"],
            morgen.as_str(),
            "{schlecht}: nichts geschrieben"
        );
    }

    let (s, json) = person_patch(&app, &admin, e, p, r#"{"geburtsdatum":" 1980-02-01 "}"#).await;
    assert_eq!(s, StatusCode::OK, "getrimmt: {json}");
    assert_eq!(json["geburtsdatum"], "1980-02-01");
    for leer in [r#"{"geburtsdatum":null}"#, r#"{"geburtsdatum":""}"#] {
        let (s, _) = person_patch(&app, &admin, e, p, r#"{"geburtsdatum":"1980-02-01"}"#).await;
        assert_eq!(s, StatusCode::OK);
        let (s, json) = person_patch(&app, &admin, e, p, leer).await;
        assert_eq!(s, StatusCode::OK, "{leer}: {json}");
        assert!(json["geburtsdatum"].is_null(), "{leer} leert");
    }
}

/// Beim Anlegen gilt dieselbe Prüfung wie im PATCH (design.md D6, Spec
/// `personendaten-bearbeiten`, „Geburtsdatum als Kalenderdatum“): `YYYY-MM-DD`, gültiger
/// Kalendertag, nicht nach morgen (UTC), sonst 400 und keine Person; leer heißt ohne Angabe.
/// Mutationsprobe: die Prüfung im Anlegen entfernen → „ca. 1980“, „31.02.“ und „übermorgen“
/// legen an (201) und werden rot.
#[tokio::test]
async fn geburtsdatum_beim_anlegen_wird_geprueft() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;

    let heute = chrono::Utc::now().date_naive();
    let morgen = (heute + chrono::Duration::days(1))
        .format("%Y-%m-%d")
        .to_string();
    let uebermorgen = (heute + chrono::Duration::days(2))
        .format("%Y-%m-%d")
        .to_string();

    for schlecht in [
        "ca. 1980",
        "01.02.1980",
        "1980-02-31",
        "1980-2-1",
        uebermorgen.as_str(),
    ] {
        let body = serde_json::json!({ "geburtsdatum": schlecht }).to_string();
        let (s, json) = personen_post(&app, &admin, e, &body).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{schlecht}: {json}");
    }
    assert_eq!(personen_anzahl(&app, &admin, e).await, 0, "nichts angelegt");

    for gut in ["1980-02-01", morgen.as_str()] {
        let body = serde_json::json!({ "geburtsdatum": gut }).to_string();
        let (s, json) = personen_post(&app, &admin, e, &body).await;
        assert_eq!(s, StatusCode::CREATED, "{gut}: {json}");
        assert_eq!(json["geburtsdatum"], gut);
    }
    let (s, json) = personen_post(&app, &admin, e, r#"{"geburtsdatum":" 1980-02-01 "}"#).await;
    assert_eq!(s, StatusCode::CREATED, "getrimmt: {json}");
    assert_eq!(json["geburtsdatum"], "1980-02-01");
    let (s, json) = personen_post(&app, &admin, e, r#"{"geburtsdatum":"  "}"#).await;
    assert_eq!(s, StatusCode::CREATED, "leer: {json}");
    assert!(json["geburtsdatum"].is_null());
}

/// Ein schon gespeicherter Wert in anderer Form bleibt stehen und hält die Änderung eines
/// anderen Felds nicht auf; geprüft wird nur ein geschriebenes Geburtsdatum. Der Altbestand
/// kommt direkt in die Tabelle: weder Anlegen noch PATCH nehmen ihn heute noch an.
#[tokio::test]
async fn altes_geburtsdatum_in_freier_form_haelt_andere_felder_nicht_auf() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    sqlx::query("UPDATE einsatz_person SET geburtsdatum = 'ca. 1980' WHERE id = ?")
        .bind(p)
        .execute(&pool)
        .await
        .unwrap();
    let (s, json) = person_patch(&app, &admin, e, p, r#"{"name":"Meier"}"#).await;
    assert_eq!(s, StatusCode::OK, "{json}");
    assert_eq!(json["geburtsdatum"], "ca. 1980");
}

// ---------- Zeilenabruf für den Live-Abgleich (LLH-1682) ----------

#[tokio::test]
async fn zeile_liefert_listenzeile_ohne_audit() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Zeile","antreff_ort":"Halle"}"#).await;
    let (status, zeile) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}/row"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        None,
    )
    .await;
    assert_eq!(zeile, liste[0], "dieselbe Form wie die Listenzeile");
    assert!(
        zeile.get("sichtungen").is_none(),
        "kein medizinischer Verlauf"
    );
    assert_eq!(audit_anzahl(&app, &admin, e, p).await, 0);
}

#[tokio::test]
async fn zeile_einer_stornierten_person_ist_404_ohne_personalien() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Storniert"}"#).await;
    let (status, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, antwort) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}/row"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "die Liste führt sie nicht");
    assert_eq!(antwort["grund"], "nicht_in_liste", "{antwort}");
    assert!(
        !antwort.to_string().contains("Storniert"),
        "keine Personalien: {antwort}"
    );
}

#[tokio::test]
async fn zeile_fremder_einsatz_ist_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let (status, antwort) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{anderer}/persons/{p}/row"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(antwort["grund"], "nicht_in_liste", "{antwort}");
}

#[tokio::test]
async fn zeile_ohne_modulzugriff_ist_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let frieda = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, e, frieda, "fuehrungspersonal").await;
    let frieda_c = login_cookie(&app, "frieda", "friedapw1").await;
    let pfad = format!("/api/incidents/{e}/persons/{p}/row");
    let (status, _) = anfrage(&app, "GET", &pfad, &frieda_c, None).await;
    assert_eq!(status, StatusCode::OK, "Vorbedingung: mit Modul sichtbar");
    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{e}/module-overrides/personen"),
        &admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Override: {v}");
    let (status, _) = anfrage(&app, "GET", &pfad, &frieda_c, None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

// ---------- Stand einer Person für die offene Detailseite (LLH-1832) ----------

#[tokio::test]
async fn stand_ohne_audit_und_storniert_mit_namen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Stand"}"#).await;
    let pfad = format!("/api/incidents/{e}/persons/{p}/state");
    let (status, stand) = anfrage(&app, "GET", &pfad, &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{stand}");
    assert!(stand["storniert_at"].is_null(), "{stand}");
    assert!(stand["storniert_von_name"].is_null(), "{stand}");
    assert!(
        !stand.to_string().contains("Stand\""),
        "keine Personalien: {stand}"
    );
    let (status, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{p}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, stand) = anfrage(&app, "GET", &pfad, &admin, None).await;
    assert_eq!(status, StatusCode::OK, "storniert bleibt 200: {stand}");
    assert!(stand["storniert_at"].is_string(), "{stand}");
    assert!(stand["storniert_von_name"].is_string(), "{stand}");
    assert_eq!(audit_anzahl(&app, &admin, e, p).await, 0);
}

#[tokio::test]
async fn stand_fremder_einsatz_ist_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let (status, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{anderer}/persons/{p}/state"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn stand_ohne_modulzugriff_ist_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{}"#).await;
    let frieda = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, e, frieda, "fuehrungspersonal").await;
    let frieda_c = login_cookie(&app, "frieda", "friedapw1").await;
    let pfad = format!("/api/incidents/{e}/persons/{p}/state");
    let (status, _) = anfrage(&app, "GET", &pfad, &frieda_c, None).await;
    assert_eq!(status, StatusCode::OK, "Vorbedingung: mit Modul sichtbar");
    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{e}/module-overrides/personen"),
        &admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Override: {v}");
    let (status, _) = anfrage(&app, "GET", &pfad, &frieda_c, None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

/// Eine unbekannte Route unter `/api` antwortet mit 404 ohne `grund`: so unterscheidet der Client
/// sie vom 404 der Zeilen-Route, etwa nach einem Server-Rollback (LLH-1682, design.md D4).
#[tokio::test]
async fn unbekannte_route_ist_404_ohne_grund() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (status, antwort) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/1/gibt-es-nicht"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert!(antwort.get("grund").is_none(), "{antwort}");
}

/// LLH-1976: Das Anlegen einer Person, ohne und mit Erst-Sichtung, geht mit jedem seiner
/// System-Einträge als Ereignis `etb` hinaus.
#[tokio::test]
async fn person_anlegen_etb_eintraege_gehen_live_hinaus() {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mut etb = EtbLive::neu(&app, &admin, e, &live).await;
    person_anlegen(&app, &admin, e, "{}").await;
    etb.pruefe(&app, &admin, e, "anlegen").await;
    person_anlegen(&app, &admin, e, r#"{"sichtung":"sk2"}"#).await;
    etb.pruefe(&app, &admin, e, "anlegen mit Sichtung").await;
}

// ---------- PASS-Liste (LLH-1198, Entwurf 2026-11-24-sco62ku3-pass-liste) ----------

async fn roh_get(app: &axum::Router, cookie: &str, uri: &str) -> (StatusCode, String) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(uri)
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (status, String::from_utf8(bytes.to_vec()).unwrap())
}

async fn protokoll_arten(pool: &sqlx::SqlitePool, e: i64) -> Vec<String> {
    sqlx::query_scalar("SELECT art FROM person_zugriff_audit WHERE einsatz_id = ? ORDER BY id")
        .bind(e)
        .fetch_all(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn pass_export_liefert_bom_kopf_und_betroffenheit() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, r#"{"name":"Verletzt"}"#).await;
    sichten(&app, &admin, e, p, r#"{"kategorie":"sk2"}"#).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Heil"}"#).await;

    let (status, csv) = roh_get(
        &app,
        &admin,
        &format!("/api/incidents/{e}/persons/export?profile=pass"),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(
        csv.starts_with("\u{FEFF}Kennung;Name;Vorname;Geburtsdatum;Alter (geschätzt);Geschlecht;Anschrift;Art der Betroffenheit;Verbleib;Erfasst am\r\n"),
        "{csv}"
    );
    assert!(csv.contains("\"verletzt/erkrankt\""), "{csv}");
    assert!(csv.contains("\"unverletzt\""), "{csv}");
}

#[tokio::test]
async fn pass_export_schreibt_pass_export_ins_protokoll() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    let (status, _) = roh_get(
        &app,
        &admin,
        &format!("/api/incidents/{e}/persons/export?profile=pass"),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(protokoll_arten(&pool, e).await, vec!["pass_export"]);
    let (status, json) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/list-accesses"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(json[0]["art"], "pass_export");
}

#[tokio::test]
async fn pass_druck_liefert_zeilen_und_protokolliert() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Muster","vorname":"Erika"}"#).await;
    let (status, json) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/print?profile=pass"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{json}");
    let zeilen = json.as_array().expect("Array von PassZeile");
    assert_eq!(zeilen.len(), 1);
    assert_eq!(zeilen[0]["last_name"], "Muster");
    assert_eq!(zeilen[0]["first_name"], "Erika");
    assert_eq!(zeilen[0]["affectedness"], "unverletzt");
    assert_eq!(protokoll_arten(&pool, e).await, vec!["pass_druck"]);
}

#[tokio::test]
async fn pass_profil_nur_fuer_einsatzleitung() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let fueh_id = benutzer_anlegen(&app, &admin, "fuehrung", "keine").await;
    let e = einsatz_anlegen(&app, &admin).await;
    rolle_setzen(&app, &admin, e, fueh_id, "fuehrungspersonal").await;
    person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    let fuehrung = login_cookie(&app, "fuehrung", "fuehrungpw1").await;
    for pfad in ["export", "print"] {
        let (status, _) = roh_get(
            &app,
            &fuehrung,
            &format!("/api/incidents/{e}/persons/{pfad}?profile=pass"),
        )
        .await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{pfad}");
    }
    assert!(
        protokoll_arten(&pool, e).await.is_empty(),
        "eine Abweisung schreibt keinen Protokolleintrag"
    );
    // Ohne Profil bleibt der Export für Führungspersonal offen wie bisher.
    let (status, _) = roh_get(
        &app,
        &fuehrung,
        &format!("/api/incidents/{e}/persons/export"),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn unbekanntes_profil_ist_400() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    for pfad in ["export", "print"] {
        let (status, _) = roh_get(
            &app,
            &admin,
            &format!("/api/incidents/{e}/persons/{pfad}?profile=xyz"),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{pfad}");
    }
    assert!(protokoll_arten(&pool, e).await.is_empty());
}

#[tokio::test]
async fn pass_export_ohne_stornierte_und_aufgehobene_massnahme_zaehlt_nicht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let weg = person_anlegen(&app, &admin, e, r#"{"name":"Storniert"}"#).await;
    let (status, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{weg}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let aufgehoben = person_anlegen(&app, &admin, e, r#"{"name":"Aufgehoben"}"#).await;
    let offen = person_anlegen(&app, &admin, e, r#"{"name":"Offen"}"#).await;
    for p in [aufgehoben, offen] {
        let (status, m) = anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{e}/persons/{p}/interventions"),
            &admin,
            Some(r#"{"art":"blutstillung"}"#),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED, "{m}");
        if p == aufgehoben {
            let (status, v) = anfrage(
                &app,
                "POST",
                &format!(
                    "/api/incidents/{e}/persons/{p}/interventions/{}/void",
                    m["id"].as_i64().unwrap()
                ),
                &admin,
                Some("{}"),
            )
            .await;
            assert_eq!(status, StatusCode::OK, "{v}");
        }
    }

    let (status, json) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons/print?profile=pass"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{json}");
    let art = |name: &str| {
        json.as_array()
            .unwrap()
            .iter()
            .find(|z| z["last_name"] == name)
            .map(|z| z["affectedness"].as_str().unwrap().to_string())
    };
    assert_eq!(art("Storniert"), None);
    assert_eq!(art("Aufgehoben").as_deref(), Some("unverletzt"));
    assert_eq!(art("Offen").as_deref(), Some("verletzt/erkrankt"));
}

#[tokio::test]
async fn export_ohne_profil_unveraendert() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    let (status, csv) = roh_get(&app, &admin, &format!("/api/incidents/{e}/persons/export")).await;
    assert_eq!(status, StatusCode::OK);
    assert!(csv.starts_with("registrier_nr;status;"), "{csv}");
    assert_eq!(protokoll_arten(&pool, e).await, vec!["export"]);
}

// ---------- Herkunftsprüfung der GET-Routen mit Wirkung (LLH-2190, ADR-0141) ----------

/// GET mit Sitzung und den gegebenen Browser-Köpfen; liefert nur den Status.
async fn get_mit_koepfen(
    app: &axum::Router,
    cookie: &str,
    uri: &str,
    koepfe: &[(&str, &str)],
) -> StatusCode {
    let mut req = Request::builder()
        .method("GET")
        .uri(uri)
        .header(header::COOKIE, cookie);
    for (name, wert) in koepfe {
        req = req.header(*name, *wert);
    }
    app.clone()
        .oneshot(req.body(Body::empty()).unwrap())
        .await
        .unwrap()
        .status()
}

/// Ein `<img src>` auf den Export lädt mit dem Sitzungscookie, auch von der eigenen Site: der
/// Export läuft nicht und schreibt nichts ins Zugriffsprotokoll.
#[tokio::test]
async fn personen_export_als_bild_ergibt_403_ohne_audit() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    let uri = format!("/api/incidents/{e}/persons/export");
    let vorher = protokoll_zeilen(&pool, e).await;

    for site in ["same-origin", "same-site", "cross-site"] {
        let s = get_mit_koepfen(
            &app,
            &admin,
            &uri,
            &[("sec-fetch-site", site), ("sec-fetch-dest", "image")],
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{site}");
    }
    assert_eq!(protokoll_zeilen(&pool, e).await, vorher, "kein Eintrag");
}

#[tokio::test]
async fn personen_export_aus_oberflaeche_und_ohne_koepfe_laeuft() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    let uri = format!("/api/incidents/{e}/persons/export");
    let vorher = protokoll_zeilen(&pool, e).await;

    let faelle: [&[(&str, &str)]; 3] = [
        &[
            ("sec-fetch-site", "same-origin"),
            ("sec-fetch-dest", "empty"),
        ],
        &[
            ("sec-fetch-site", "same-origin"),
            ("sec-fetch-dest", "document"),
        ],
        &[],
    ];
    for koepfe in faelle {
        assert_eq!(
            get_mit_koepfen(&app, &admin, &uri, koepfe).await,
            StatusCode::OK,
            "{koepfe:?}"
        );
    }
    assert_eq!(protokoll_zeilen(&pool, e).await, vorher + 3);
}

/// Jede weitere GET-Route mit Wirkung dieses Bündels weist eine Einbettung ab, bevor sie liest,
/// protokolliert oder einen Bauplatz belegt.
#[tokio::test]
async fn get_routen_mit_wirkung_als_bild_ergeben_403_ohne_audit() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let pid = person_anlegen(&app, &admin, e, r#"{"name":"Test"}"#).await;
    let eingebettet = [
        ("sec-fetch-site", "same-origin"),
        ("sec-fetch-dest", "image"),
    ];
    let vorher = protokoll_zeilen(&pool, e).await;

    for uri in [
        format!("/api/incidents/{e}/persons/print"),
        format!("/api/incidents/{e}/persons/{pid}"),
        format!("/api/incidents/{e}/persons/{pid}/print"),
        format!("/api/incidents/{e}/care/positions/1/registrations/print"),
        format!("/api/incidents/{e}/case-file/attachments.zip"),
        format!("/api/retention/incidents/{e}/archive"),
    ] {
        assert_eq!(
            get_mit_koepfen(&app, &admin, &uri, &eingebettet).await,
            StatusCode::FORBIDDEN,
            "{uri}"
        );
    }
    assert_eq!(protokoll_zeilen(&pool, e).await, vorher, "kein Eintrag");
}
