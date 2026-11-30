use axum::http::StatusCode;
use serde_json::Value;

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einsatz_anlegen, login_cookie, person_anlegen, rolle_setzen, setup,
};

/// GET kanaele legt den Default-Kanal an und gibt ihn zurück.
async fn default_kanal(app: &axum::Router, einsatz: i64, cookie: &str) -> i64 {
    let (status, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels"),
        cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let arr = json.as_array().unwrap();
    assert_eq!(arr.len(), 1);
    assert_eq!(arr[0]["name"], "Allgemein");
    arr[0]["id"].as_i64().unwrap()
}

#[tokio::test]
async fn senden_und_lesen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;

    let (s, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(r#"{"inhalt":"Funktionsabstimmung S2/S3"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(m["inhalt"], "Funktionsabstimmung S2/S3");

    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste.as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn kanal_ungelesen_und_gelesenmarke_sind_pro_benutzer_persistent() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let leser_id = benutzer_anlegen(&app, &admin, "leser", "keine").await;
    rolle_setzen(&app, &admin, einsatz, leser_id, "beobachter").await;
    let leser = login_cookie(&app, "leser", "leserpw1").await;

    for inhalt in ["Erste Lage", "Zweite Lage"] {
        assert_eq!(
            anfrage(
                &app,
                "POST",
                &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
                &admin,
                Some(&format!(r#"{{"inhalt":"{inhalt}"}}"#)),
            )
            .await
            .0,
            StatusCode::CREATED,
        );
    }

    let (_, kanaele) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels"),
        &leser,
        None,
    )
    .await;
    assert_eq!(kanaele[0]["ungelesen_anzahl"], 2);
    assert!(kanaele[0]["letzte_nachricht_at"].is_string());

    let (status, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/read"),
        &leser,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (_, nachher) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels"),
        &leser,
        None,
    )
    .await;
    assert_eq!(nachher[0]["ungelesen_anzahl"], 0);

    // Die Markierung gilt nur für den bisherigen Bestand: neue Nachricht → wieder 1.
    anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(r#"{"inhalt":"Dritte Lage"}"#),
    )
    .await;
    let (_, neu) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels"),
        &leser,
        None,
    )
    .await;
    assert_eq!(neu[0]["ungelesen_anzahl"], 1);
}

#[tokio::test]
async fn gelesenmarke_lehnt_fremden_kanal_ab() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz_a = einsatz_anlegen(&app, &admin).await;
    let einsatz_b = einsatz_anlegen(&app, &admin).await;
    let kid_b = default_kanal(&app, einsatz_b, &admin).await;

    assert_eq!(
        anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz_a}/chat/channels/{kid_b}/read"),
            &admin,
            None,
        )
        .await
        .0,
        StatusCode::NOT_FOUND,
    );
}

#[tokio::test]
async fn beobachter_liest_aber_schreibt_nicht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let beo = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    rolle_setzen(&app, &admin, einsatz, beo, "beobachter").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;

    assert_eq!(
        anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
            &erika,
            None
        )
        .await
        .0,
        StatusCode::OK
    );
    assert_eq!(
        anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
            &erika,
            Some(r#"{"inhalt":"darf nicht"}"#)
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn fremde_nachricht_nicht_bearbeitbar_auch_nicht_durch_leitung() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await; // Einsatzleitung (Anleger)
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let fp = benutzer_anlegen(&app, &admin, "frank", "keine").await;
    rolle_setzen(&app, &admin, einsatz, fp, "fuehrungspersonal").await;
    let frank = login_cookie(&app, "frank", "frankpw1").await;

    let (_, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &frank,
        Some(r#"{"inhalt":"von frank"}"#),
    )
    .await;
    let mid = m["id"].as_i64().unwrap();

    let (s, _) = anfrage(
        &app,
        "PATCH",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}"),
        &admin,
        Some(r#"{"inhalt":"fremd geändert"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    // Eigene Nachricht darf der Autor löschen → 204.
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}"),
        &frank,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn kanal_eines_anderen_einsatzes_ist_nicht_erreichbar() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz_a = einsatz_anlegen(&app, &admin).await;
    let einsatz_b = einsatz_anlegen(&app, &admin).await;
    let kid_b = default_kanal(&app, einsatz_b, &admin).await;

    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz_a}/chat/channels/{kid_b}/messages"),
        &admin,
        Some(r#"{"inhalt":"falscher Einsatz"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn heraufstufen_erzeugt_etb_und_sperrt_doppelt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let (_, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(r#"{"inhalt":"Deich km12 instabil"}"#),
    )
    .await;
    let mid = m["id"].as_i64().unwrap();

    let (s, hoch) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-etb"),
        &admin,
        Some(r#"{"typ":"meldung"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert!(hoch["etb_eintrag_id"].is_i64());

    let (_, etb) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        &admin,
        None,
    )
    .await;
    let meldungen: Vec<&Value> = etb
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e["typ"] == "meldung")
        .collect();
    assert_eq!(meldungen.len(), 1);
    assert!(meldungen[0]["inhalt"]
        .as_str()
        .unwrap()
        .contains("Deich km12 instabil"));

    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-etb"),
        &admin,
        Some(r#"{"typ":"meldung"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
}

#[tokio::test]
async fn heraufstufen_lehnt_unzulaessige_typen_ab() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let (_, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(r#"{"inhalt":"x"}"#),
    )
    .await;
    let mid = m["id"].as_i64().unwrap();

    for typ in ["system", "berichtigung", "quatsch"] {
        let (s, _) = anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-etb"),
            &admin,
            Some(&format!(r#"{{"typ":"{typ}"}}"#)),
        )
        .await;
        assert_eq!(
            s,
            StatusCode::BAD_REQUEST,
            "Typ {typ} muss abgelehnt werden"
        );
    }
}

#[tokio::test]
async fn heraufstufen_zu_auftrag_erzeugt_auftrag_und_markiert_nachricht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let (_, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(r#"{"inhalt":"Tank 5000 anfordern"}"#),
    )
    .await;
    let mid = m["id"].as_i64().unwrap();

    // Heraufstufen zu Auftrag mit Funktions-Empfänger + Priorität.
    let body = r#"{"auftrag_text":"Tank 5000 anfordern","prioritaet":"dringend","empfaenger":[{"empfaenger_typ":"funktion","funktion_text":"S4"}]}"#;
    let (s, hoch) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-task"),
        &admin,
        Some(body),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert!(
        hoch["auftrag_id"].is_i64(),
        "Nachricht trägt den Rückverweis auf den Auftrag"
    );

    // Auftrag landet dokumentiert im Auftrag-Modul (inkl. Priorität).
    let (_, auftraege) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/tasks"),
        &admin,
        None,
    )
    .await;
    let arr = auftraege.as_array().unwrap();
    assert_eq!(arr.len(), 1);
    assert_eq!(arr[0]["auftrag_text"], "Tank 5000 anfordern");
    assert_eq!(arr[0]["prioritaet"], "dringend");
    assert!(
        arr[0]["etb_anordnung_id"].is_i64(),
        "ETB-Anordnung im selben Commit"
    );

    // Doppel-Heraufstufung zu Auftrag → Conflict.
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-task"),
        &admin,
        Some(body),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
}

#[tokio::test]
async fn heraufstufen_zu_auftrag_ohne_empfaenger_wird_abgelehnt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let (_, m) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        Some(r#"{"inhalt":"x"}"#),
    )
    .await;
    let mid = m["id"].as_i64().unwrap();

    // Gleiche Validierung wie POST /auftraege: ohne Empfänger → 400, keine Heraufstufung.
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-task"),
        &admin,
        Some(r#"{"auftrag_text":"x","empfaenger":[]}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let (_, nachher) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        None,
    )
    .await;
    assert!(
        nachher.as_array().unwrap()[0]["auftrag_id"].is_null(),
        "keine Markierung bei Validierungsfehler"
    );
}

// ---- Sachbezug (LFH-103) ----

/// Legt einen minimalen Schaden an und liefert dessen id (Bezug-Ziel der Tests).
async fn schaden_anlegen(app: &axum::Router, einsatz: i64, cookie: &str) -> i64 {
    let (s, j) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/damages"),
        cookie,
        Some(r#"{"typ":"sachschaden","ausmass":"gering","ort":"B5 km12"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    j["id"].as_i64().unwrap()
}

async fn nachricht_anlegen(
    app: &axum::Router,
    einsatz: i64,
    kid: i64,
    cookie: &str,
    inhalt: &str,
) -> i64 {
    let (s, m) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        cookie,
        Some(&format!(r#"{{"inhalt":"{inhalt}"}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    m["id"].as_i64().unwrap()
}

#[tokio::test]
async fn bezug_setzen_anzeigen_und_loesen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let mid = nachricht_anlegen(&app, einsatz, kid, &admin, "Lage am Deich").await;
    let sid = schaden_anlegen(&app, einsatz, &admin).await;

    // Setzen → 200, Antwort trägt den Bezug.
    let (s, n) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/reference"),
        &admin,
        Some(&format!(r#"{{"typ":"schaden","ziel_id":{sid}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(n["bezug_typ"], "schaden");
    assert_eq!(n["bezug_id"], sid);

    // In der Liste sichtbar.
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste.as_array().unwrap()[0]["bezug_typ"], "schaden");
    assert_eq!(liste.as_array().unwrap()[0]["bezug_id"], sid);

    // Lösen → 200, Bezug wieder leer (both-or-neither).
    let (s, n) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/reference"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert!(n["bezug_typ"].is_null());
    assert!(n["bezug_id"].is_null());
}

#[tokio::test]
async fn bezug_auf_fremden_einsatz_abgelehnt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz_a = einsatz_anlegen(&app, &admin).await;
    let einsatz_b = einsatz_anlegen(&app, &admin).await;
    let kid_a = default_kanal(&app, einsatz_a, &admin).await;
    let mid = nachricht_anlegen(&app, einsatz_a, kid_a, &admin, "in A").await;
    let sid_b = schaden_anlegen(&app, einsatz_b, &admin).await;

    // Bezug auf ein Objekt aus einem anderen Einsatz → Cross-Einsatz-Guard, 400.
    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz_a}/chat/messages/{mid}/reference"),
        &admin,
        Some(&format!(r#"{{"typ":"schaden","ziel_id":{sid_b}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn bezug_ungueltiger_typ_abgelehnt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let mid = nachricht_anlegen(&app, einsatz, kid, &admin, "x").await;

    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/reference"),
        &admin,
        Some(r#"{"typ":"quatsch","ziel_id":1}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn bezug_durch_schreibberechtigten_nicht_nur_autor() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let mid = nachricht_anlegen(&app, einsatz, kid, &admin, "von admin").await;
    let sid = schaden_anlegen(&app, einsatz, &admin).await;

    // Anderer Schreibberechtigter (kein Autor) darf den Bezug setzen — anders als
    // Bearbeiten/Löschen (fordere_autor); hier zählt nur das Schreibrecht.
    let fp = benutzer_anlegen(&app, &admin, "frank", "keine").await;
    rolle_setzen(&app, &admin, einsatz, fp, "fuehrungspersonal").await;
    let frank = login_cookie(&app, "frank", "frankpw1").await;

    let (s, n) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/reference"),
        &frank,
        Some(&format!(r#"{{"typ":"schaden","ziel_id":{sid}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(n["bezug_typ"], "schaden");
}

#[tokio::test]
async fn bezug_durch_beobachter_verboten() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let mid = nachricht_anlegen(&app, einsatz, kid, &admin, "x").await;
    let sid = schaden_anlegen(&app, einsatz, &admin).await;
    let beo = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    rolle_setzen(&app, &admin, einsatz, beo, "beobachter").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;

    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/reference"),
        &erika,
        Some(&format!(r#"{{"typ":"schaden","ziel_id":{sid}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn bezug_an_geloeschter_nachricht_ist_konflikt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let mid = nachricht_anlegen(&app, einsatz, kid, &admin, "x").await;
    let sid = schaden_anlegen(&app, einsatz, &admin).await;
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);

    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/reference"),
        &admin,
        Some(&format!(r#"{{"typ":"schaden","ziel_id":{sid}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
}

// ---------------- Heraufstufen verlangt die Freigabe des Zielmoduls (LFH-904) ----------------

/// Führungsperson „frieda" im Einsatz: Chat-Schreibrecht, aber kein System-Admin.
async fn fuehrungsperson(app: &axum::Router, admin: &str, einsatz: i64) -> String {
    let id = benutzer_anlegen(app, admin, "frieda", "keine").await;
    rolle_setzen(app, admin, einsatz, id, "fuehrungspersonal").await;
    login_cookie(app, "frieda", "friedapw1").await
}

/// Beschränkt ein Modul des Einsatzes auf System-Admins (Override, LFH-132).
async fn nur_fuer_admins(app: &axum::Router, admin: &str, einsatz: i64, modul: &str) {
    let (s, v) = anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/{modul}"),
        admin,
        Some(r#"{"sichtbar":true,"benoetigte_rolle":"admin"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// Sendet als `cookie` eine Nachricht in den Default-Kanal; liefert (Kanal-ID, Nachrichten-ID).
async fn nachricht(app: &axum::Router, einsatz: i64, cookie: &str, inhalt: &str) -> (i64, i64) {
    let kid = default_kanal(app, einsatz, cookie).await;
    let (s, m) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        cookie,
        Some(&format!(r#"{{"inhalt":"{inhalt}"}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{m}");
    (kid, m["id"].as_i64().unwrap())
}

async fn etb_meldungen(app: &axum::Router, einsatz: i64, admin: &str) -> usize {
    let (_, etb) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        admin,
        None,
    )
    .await;
    etb.as_array()
        .unwrap()
        .iter()
        .filter(|e| e["typ"] == "meldung")
        .count()
}

const AUFTRAG_BODY: &str = r#"{"auftrag_text":"Sandsäcke","empfaenger":[{"empfaenger_typ":"funktion","funktion_text":"S4"}]}"#;

#[tokio::test]
async fn heraufstufen_etb_ohne_etb_freigabe_ist_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let frieda = fuehrungsperson(&app, &admin, einsatz).await;
    nur_fuer_admins(&app, &admin, einsatz, "etb").await;
    let (kid, mid) = nachricht(&app, einsatz, &frieda, "Deich km12 instabil").await;

    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-etb"),
        &frieda,
        Some(r#"{"typ":"meldung"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    assert_eq!(
        etb_meldungen(&app, einsatz, &admin).await,
        0,
        "kein Eintrag"
    );
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        None,
    )
    .await;
    assert!(
        liste.as_array().unwrap()[0].get("etb_eintrag_id") == Some(&Value::Null),
        "kein Rückverweis an der Nachricht"
    );
}

#[tokio::test]
async fn heraufstufen_etb_mit_etb_freigabe_gelingt() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let frieda = fuehrungsperson(&app, &admin, einsatz).await;
    // Ein anderes Modul gesperrt: stört das Heraufstufen ins ETB nicht.
    nur_fuer_admins(&app, &admin, einsatz, "auftraege").await;
    let (_, mid) = nachricht(&app, einsatz, &frieda, "Deich km12 instabil").await;

    let (s, hoch) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-etb"),
        &frieda,
        Some(r#"{"typ":"meldung"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{hoch}");
    assert!(hoch["etb_eintrag_id"].is_i64());
    assert_eq!(etb_meldungen(&app, einsatz, &admin).await, 1);
}

#[tokio::test]
async fn heraufstufen_auftrag_ohne_auftrags_freigabe_ist_403() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let frieda = fuehrungsperson(&app, &admin, einsatz).await;
    nur_fuer_admins(&app, &admin, einsatz, "auftraege").await;
    let (kid, mid) = nachricht(&app, einsatz, &frieda, "Sandsäcke").await;
    let anordnungen_vorher = anordnungen(&app, einsatz, &admin).await;

    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-task"),
        &frieda,
        Some(AUFTRAG_BODY),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    let (_, auftraege) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/tasks"),
        &admin,
        None,
    )
    .await;
    assert!(auftraege.as_array().unwrap().is_empty(), "kein Auftrag");
    assert_eq!(
        anordnungen(&app, einsatz, &admin).await,
        anordnungen_vorher,
        "keine ETB-Anordnung"
    );
    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
        &admin,
        None,
    )
    .await;
    assert!(
        liste.as_array().unwrap()[0].get("auftrag_id") == Some(&Value::Null),
        "kein Rückverweis an der Nachricht"
    );
}

#[tokio::test]
async fn heraufstufen_auftrag_verlangt_kein_etb() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let frieda = fuehrungsperson(&app, &admin, einsatz).await;
    // Wie POST /auftraege: die ETB-Anordnung ist Nebeneffekt, kein zweites Gate (design.md D2).
    nur_fuer_admins(&app, &admin, einsatz, "etb").await;
    let (_, mid) = nachricht(&app, einsatz, &frieda, "Sandsäcke").await;

    let (s, hoch) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/messages/{mid}/promote-to-task"),
        &frieda,
        Some(AUFTRAG_BODY),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{hoch}");
    assert!(hoch["auftrag_id"].is_i64());
}

async fn anordnungen(app: &axum::Router, einsatz: i64, admin: &str) -> usize {
    let (_, etb) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        admin,
        None,
    )
    .await;
    etb.as_array()
        .unwrap()
        .iter()
        .filter(|e| e["typ"] == "anordnung")
        .count()
}

#[tokio::test]
async fn heraufstufen_ohne_freigabe_ist_403_vor_404() {
    // design.md D3: Die Modulsperre greift vor der Zugehörigkeit der Nachricht; wer nicht ins
    // Zielmodul darf, erfährt nichts über Nachrichten-IDs.
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let frieda = fuehrungsperson(&app, &admin, einsatz).await;
    nur_fuer_admins(&app, &admin, einsatz, "etb").await;
    nur_fuer_admins(&app, &admin, einsatz, "auftraege").await;

    for (pfad, body) in [
        ("promote-to-etb", r#"{"typ":"meldung"}"#),
        ("promote-to-task", AUFTRAG_BODY),
    ] {
        let (s, _) = anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/chat/messages/999999/{pfad}"),
            &frieda,
            Some(body),
        )
        .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{pfad}");
    }
}

/// LLH-1886: `after_id` liefert die Seite direkt über dem Cursor, absteigend wie jede Seite; mit
/// `before_id` zusammen ist der Cursor widersprüchlich (422).
#[tokio::test]
async fn seite_ueber_dem_cursor_und_beide_cursor_zugleich() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let pfad = format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages");
    let mut ids = Vec::new();
    for i in 1..=5 {
        let body = format!(r#"{{"inhalt":"N{i}"}}"#);
        let (s, m) = anfrage(&app, "POST", &pfad, &admin, Some(&body)).await;
        assert_eq!(s, StatusCode::CREATED);
        ids.push(m["id"].as_i64().unwrap());
    }

    let (s, seite) = anfrage(
        &app,
        "GET",
        &format!("{pfad}?after_id={}&limit=2", ids[1]),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let geliefert: Vec<i64> = seite
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["id"].as_i64().unwrap())
        .collect();
    assert_eq!(geliefert, vec![ids[3], ids[2]]);

    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("{pfad}?after_id={}&before_id={}", ids[0], ids[4]),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

// ---- LLH-2195 (GER-07): Sachbezug nur mit Leserecht am Zielmodul ----

/// Ohne Recht am Modul Personen ist ein Bezug auf eine Person 403, ob es sie gibt oder nicht:
/// der Bezug darf nicht verraten, welche IDs existieren.
#[tokio::test]
async fn bezug_ohne_recht_am_zielmodul_ist_403_ob_das_ziel_existiert_oder_nicht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let frieda = fuehrungsperson(&app, &admin, einsatz).await;
    let pid = person_anlegen(&app, &admin, einsatz, r#"{"name":"Mustermann"}"#).await;
    let (_, mid) = nachricht(&app, einsatz, &frieda, "Patient am Deich").await;

    let setzen = |ziel: i64| {
        let app = app.clone();
        let frieda = frieda.clone();
        async move {
            anfrage(
                &app,
                "PUT",
                &format!("/api/incidents/{einsatz}/chat/messages/{mid}/reference"),
                &frieda,
                Some(&format!(r#"{{"typ":"person","ziel_id":{ziel}}}"#)),
            )
            .await
            .0
        }
    };
    assert_eq!(
        setzen(pid).await,
        StatusCode::OK,
        "mit Recht am Modul Personen"
    );

    nur_fuer_admins(&app, &admin, einsatz, "personen").await;
    assert_eq!(
        setzen(pid).await,
        StatusCode::FORBIDDEN,
        "vorhandene Person"
    );
    assert_eq!(
        setzen(pid + 1000).await,
        StatusCode::FORBIDDEN,
        "unbekannte Person"
    );
}

// ---- LLH-2195 (GER-08): Grenzen für Kanäle und Anhanglisten ----

async fn kanal_anlegen(
    app: &axum::Router,
    einsatz: i64,
    cookie: &str,
    body: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/chat/channels"),
        cookie,
        Some(body),
    )
    .await
}

#[tokio::test]
async fn kanalname_ueber_der_grenze_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let max = lifeline_hub::chat::KANAL_NAME_MAX;

    let genau = "k".repeat(max);
    let (s, v) = kanal_anlegen(&app, einsatz, &admin, &format!(r#"{{"name":"{genau}"}}"#)).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let zu_lang = "k".repeat(max + 1);
    let (s, v) = kanal_anlegen(&app, einsatz, &admin, &format!(r#"{{"name":"{zu_lang}"}}"#)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    assert_eq!(
        v["error"],
        format!("Kanalname darf höchstens {max} Zeichen lang sein")
    );
}

#[tokio::test]
async fn kanalbeschreibung_ueber_der_grenze_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let max = lifeline_hub::chat::KANAL_BESCHREIBUNG_MAX;

    let genau = "b".repeat(max);
    let (s, v) = kanal_anlegen(
        &app,
        einsatz,
        &admin,
        &format!(r#"{{"name":"Abschnitt Nord","beschreibung":"{genau}"}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let zu_lang = "b".repeat(max + 1);
    let (s, v) = kanal_anlegen(
        &app,
        einsatz,
        &admin,
        &format!(r#"{{"name":"Abschnitt Süd","beschreibung":"{zu_lang}"}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    assert_eq!(
        v["error"],
        format!("Kanalbeschreibung darf höchstens {max} Zeichen lang sein")
    );
}

/// Mehr Anhänge als ein ETB-Eintrag tragen kann, sind 400, bevor eine ID geprüft wird; doppelte
/// IDs zählen als eine.
#[tokio::test]
async fn zu_viele_anhaenge_an_einer_nachricht_sind_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let kid = default_kanal(&app, einsatz, &admin).await;
    let max = lifeline_hub::routes::etb::MAX_ANHAENGE_JE_EINTRAG as i64;

    let senden = |ids: Vec<i64>| {
        let app = app.clone();
        let admin = admin.clone();
        async move {
            let ids = ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
            anfrage(
                &app,
                "POST",
                &format!("/api/incidents/{einsatz}/chat/channels/{kid}/messages"),
                &admin,
                Some(&format!(r#"{{"inhalt":"m","anhang_ids":[{ids}]}}"#)),
            )
            .await
        }
    };
    let (s, v) = senden((1..=max + 1).collect()).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    assert_eq!(v["error"], format!("Höchstens {max} Anhänge je Nachricht"));

    // Doppelte zählen einfach: elf Nennungen derselben unbekannten ID scheitern an der ID.
    let (s, v) = senden(vec![999_999; (max + 1) as usize]).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    assert_eq!(v["error"], "Unbekannter oder fremder Anhang");
}
