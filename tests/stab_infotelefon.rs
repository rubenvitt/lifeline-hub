//! Integrationstests des Informationstelefons (LFH-554) unter
//! `/api/incidents/{id}/staff/info-line`: Statuscodes, Rechte, Lebenszyklus, Live. Seit
//! i6k6mzed (design.md D3) ist es das eigene Modul `infotelefon`; der Pfad bleibt. Die
//! Fachlogik prüft `crates/lifeline-fachmodule/src/infotelefon/repo/tests.rs`.

use axum::http::StatusCode;
use serde_json::Value;
use std::time::Duration;

use crate::common;
use common::*;

fn pfad(e: i64) -> String {
    format!("/api/incidents/{e}/staff/info-line")
}

const RUECKRUF: &str = r#"{"anliegen":"vermisstensuche","notiz":"sucht Vater","anrufer_name":"K. Meyer","rueckruf":"0171 000000","rueckruf_noetig":true}"#;

#[tokio::test]
async fn anruf_erfassen_erledigen_oeffnen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;

    let (s, a) = anfrage(
        &app,
        "POST",
        &pfad(e),
        &admin,
        Some(r#"{"anliegen":"auskunft_lage","notiz":"Sperrung B 3"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{a:?}");
    assert_eq!(a["status"], "erledigt", "ohne Rückruf erledigt");

    let (s, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    assert_eq!(s, StatusCode::CREATED, "{a:?}");
    assert_eq!(a["status"], "offen");
    let id = a["id"].as_i64().unwrap();

    let (s, a) = anfrage(
        &app,
        "POST",
        &format!("{}/{id}/status", pfad(e)),
        &admin,
        Some(r#"{"status":"erledigt"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{a:?}");
    assert_eq!(a["status"], "erledigt");
    assert!(a["erledigt_at"].is_string());

    let (s, a) = anfrage(
        &app,
        "POST",
        &format!("{}/{id}/status", pfad(e)),
        &admin,
        Some(r#"{"status":"offen"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{a:?}");
    assert_eq!(a["status"], "offen");

    let (s, l) = anfrage(&app, "GET", &pfad(e), &admin, None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(l.as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn statuscodes_des_infotelefons() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;

    for (body, erwartet, fall) in [
        (
            r#"{"anliegen":"spende"}"#,
            StatusCode::BAD_REQUEST,
            "unbekanntes Anliegen",
        ),
        (
            r#"{"notiz":"x"}"#,
            StatusCode::BAD_REQUEST,
            "Anliegen fehlt",
        ),
        (
            r#"{"anliegen":"hinweis","eingang_at":"gestern"}"#,
            StatusCode::BAD_REQUEST,
            "unlesbare Uhrzeit",
        ),
        (
            r#"{"anliegen":"hinweis","rueckruf_noetig":true}"#,
            StatusCode::UNPROCESSABLE_ENTITY,
            "Rückruf ohne Nummer",
        ),
    ] {
        let (s, _) = anfrage(&app, "POST", &pfad(e), &admin, Some(body)).await;
        assert_eq!(s, erwartet, "{fall}");
    }
    let (_, l) = anfrage(&app, "GET", &pfad(e), &admin, None).await;
    assert!(l.as_array().unwrap().is_empty(), "nichts angelegt");

    let (_, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    let id = a["id"].as_i64().unwrap();
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("{}/{id}/status", pfad(e)),
        &admin,
        Some(r#"{"status":"vergessen"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("{}/{id}/status", pfad(anderer)),
        &admin,
        Some(r#"{"status":"erledigt"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = anfrage(&app, "DELETE", &format!("{}/{id}", pfad(e)), &admin, None).await;
    assert!(
        s == StatusCode::NOT_FOUND || s == StatusCode::METHOD_NOT_ALLOWED,
        "kein Löschen: {s}"
    );
}

#[tokio::test]
async fn beobachter_liest_aber_erfasst_nicht() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (_, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    let id = a["id"].as_i64().unwrap();
    let bid = benutzer_anlegen(&app, &admin, "beobachter", "keine").await;
    rolle_setzen(&app, &admin, e, bid, "beobachter").await;
    let beob = login_cookie(&app, "beobachter", "beobachterpw1").await;

    for uri in [
        pfad(e),
        format!("{}/counts", pfad(e)),
        format!("{}/{id}", pfad(e)),
    ] {
        let (s, _) = anfrage(&app, "GET", &uri, &beob, None).await;
        assert_eq!(s, StatusCode::OK, "{uri}");
    }
    let (s, _) = anfrage(&app, "POST", &pfad(e), &beob, Some(RUECKRUF)).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("{}/{id}/status", pfad(e)),
        &beob,
        Some(r#"{"status":"erledigt"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    // LLH-2311: bearbeiten wie erfassen, die früheren Fassungen lesen wie den Anruf.
    let body = format!(
        r#"{{"anliegen":"hinweis","eingang_at":"{}","fassung":1}}"#,
        a["eingang_at"].as_str().unwrap()
    );
    let (s, _) = anfrage(
        &app,
        "PATCH",
        &format!("{}/{id}", pfad(e)),
        &beob,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("{}/{id}/versions", pfad(e)),
        &beob,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
}

/// LLH-2311: ein Tippfehler lässt sich korrigieren; die alte Fassung bleibt abrufbar, eine
/// überholte Fassung ist 409, das Live-Ereignis trägt nur die Kennung.
#[tokio::test]
async fn anruf_bearbeiten_und_fruehere_fassungen() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (_, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    let id = a["id"].as_i64().unwrap();
    assert_eq!(a["fassung"], 1);
    let uri = format!("{}/{id}", pfad(e));
    let eingang = a["eingang_at"].as_str().unwrap().to_string();

    let mut rx = live.abonniere(e);
    let body = format!(
        r#"{{"anliegen":"vermisstensuche","notiz":"sucht Vater, 82 J.","anrufer_name":"K. Meier",
            "rueckruf":"0171 000000","eingang_at":"{eingang}","fassung":1}}"#
    );
    let (s, b) = anfrage(&app, "PATCH", &uri, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::OK, "{b:?}");
    assert_eq!(b["fassung"], 2);
    assert_eq!(b["anrufer_name"], "K. Meier");
    assert_eq!(b["status"], "offen");
    assert!(b["bearbeitet_at"].is_string());
    assert!(b["bearbeitet_von_name"].is_string());
    let n = recv_until_tag(&mut rx, "infotelefon", Duration::from_secs(1)).await;
    for pii in ["Meier", "Meyer", "0171", "Vater"] {
        assert!(!n.data.contains(pii), "{pii} im Ereignis: {}", n.data);
    }

    let (s, f) = anfrage(&app, "GET", &format!("{uri}/versions"), &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{f:?}");
    let f = f.as_array().unwrap();
    assert_eq!(f.len(), 1);
    assert_eq!(f[0]["fassung"], 1);
    assert_eq!(f[0]["anrufer_name"], "K. Meyer");
    assert_eq!(f[0]["notiz"], "sucht Vater");

    // Auf der alten Fassung gespeichert: 409, nichts überschrieben.
    let (s, _) = anfrage(&app, "PATCH", &uri, &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::CONFLICT);

    for (body, erwartet, fall) in [
        (
            format!(r#"{{"anliegen":"spende","eingang_at":"{eingang}","fassung":2}}"#),
            StatusCode::BAD_REQUEST,
            "unbekanntes Anliegen",
        ),
        (
            r#"{"anliegen":"hinweis","eingang_at":"gestern","fassung":2}"#.to_string(),
            StatusCode::BAD_REQUEST,
            "unlesbare Uhrzeit",
        ),
        (
            format!(r#"{{"anliegen":"hinweis","eingang_at":"{eingang}"}}"#),
            StatusCode::BAD_REQUEST,
            "Fassung fehlt",
        ),
        (
            format!(
                r#"{{"anliegen":"hinweis","rueckruf":"","eingang_at":"{eingang}","fassung":2}}"#
            ),
            StatusCode::UNPROCESSABLE_ENTITY,
            "offener Rückruf ohne Nummer",
        ),
    ] {
        let (s, _) = anfrage(&app, "PATCH", &uri, &admin, Some(&body)).await;
        assert_eq!(s, erwartet, "{fall}");
    }
    let (_, f) = anfrage(&app, "GET", &format!("{uri}/versions"), &admin, None).await;
    assert_eq!(f.as_array().unwrap().len(), 1, "nichts dazugekommen");
}

#[tokio::test]
async fn abgeschlossener_einsatz_ist_409() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &admin,
        None,
    )
    .await;
    assert!(s.is_success(), "Einsatz abschließen: {s}");
    let (s, _) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    assert_eq!(s, StatusCode::CONFLICT);
    let (s, _) = anfrage(&app, "GET", &pfad(e), &admin, None).await;
    assert_eq!(s, StatusCode::OK);
}

/// Spec „Zwei Telefonplätze“: das Ereignis `infotelefon` trägt nur Kennungen.
#[tokio::test]
async fn live_ereignis_nur_mit_kennungen() {
    let (app, live) = setup_mit_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let mut rx = live.abonniere(e);
    let (_, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    let n = recv_until_tag(&mut rx, "infotelefon", Duration::from_secs(1)).await;
    let v: Value = serde_json::from_str(&n.data).unwrap();
    assert_eq!(v["anruf_id"], a["id"]);
    for pii in ["Meyer", "0171", "Vater"] {
        assert!(!n.data.contains(pii), "{pii} im Ereignis: {}", n.data);
    }
}

/// Spec „Einzelner Anruf“: für den Deeplink außerhalb der geladenen Seiten.
#[tokio::test]
async fn einzelner_anruf_und_fremder_ist_404() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let (_, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    let id = a["id"].as_i64().unwrap();

    let (s, d) = anfrage(&app, "GET", &format!("{}/{id}", pfad(e)), &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{d:?}");
    assert_eq!(d, a, "dieselbe Darstellung wie beim Erfassen");
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("{}/{id}", pfad(anderer)),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

/// Spec „Das Protokoll wird seitenweise geladen“: Statuscodes der Parameter.
#[tokio::test]
async fn parameter_der_liste() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    for (query, erwartet) in [
        ("?status=unsinn", StatusCode::BAD_REQUEST),
        (
            "?vor_zeit=2026-10-01%2010:00:00",
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        ("?vor_id=3", StatusCode::UNPROCESSABLE_ENTITY),
        (
            "?nach_zeit=2026-10-01%2010:00:00",
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        ("?nach_id=3", StatusCode::UNPROCESSABLE_ENTITY),
        (
            "?vor_zeit=2026-10-01%2010:00:00&vor_id=3&nach_zeit=2026-10-01%2009:00:00&nach_id=1",
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        ("?nach_zeit=2026-10-01%2010:00:00&nach_id=3", StatusCode::OK),
        ("?status=offen&limit=5", StatusCode::OK),
        ("?status=", StatusCode::OK),
    ] {
        let (s, v) = anfrage(&app, "GET", &format!("{}{query}", pfad(e)), &admin, None).await;
        assert_eq!(s, erwartet, "{query}: {v:?}");
    }
}

// ---------- Eigenes Modul `infotelefon` (i6k6mzed, design.md D3) ----------

/// Setzt einen Modul-Override im Einsatz (Sichtbarkeit und benötigte Rolle).
async fn override_setzen(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    modul: &str,
    sichtbar: bool,
    rolle: Option<&str>,
) {
    let rolle = rolle.map_or("null".to_string(), |r| format!(r#""{r}""#));
    let (s, j) = anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/{modul}"),
        cookie,
        Some(&format!(
            r#"{{"sichtbar":{sichtbar},"benoetigte_rolle":{rolle}}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Override {modul}: {j:?}");
}

/// Alle Routen des Informationstelefons mit Methode und Body, für einen vorhandenen Anruf.
fn alle_routen(e: i64, id: i64) -> Vec<(&'static str, String, Option<&'static str>)> {
    vec![
        ("GET", pfad(e), None),
        ("GET", format!("{}/counts", pfad(e)), None),
        ("GET", format!("{}/{id}", pfad(e)), None),
        ("POST", pfad(e), Some(RUECKRUF)),
        (
            "POST",
            format!("{}/{id}/status", pfad(e)),
            Some(r#"{"status":"erledigt"}"#),
        ),
    ]
}

/// Führungskraft mit Einsatzrolle Führungspersonal; liefert ihren Cookie.
async fn kraft(app: &axum::Router, admin: &str, e: i64, name: &str, org_rolle: &str) -> String {
    let id = benutzer_anlegen(app, admin, name, org_rolle).await;
    rolle_setzen(app, admin, e, id, "fuehrungspersonal").await;
    login_cookie(app, name, &format!("{name}pw1")).await
}

/// Spec `stab-infotelefon`, „Das Informationstelefon ist ein eigenes Modul“: ausgeblendet sind
/// alle Routen zu, auch die Zählung.
#[tokio::test]
async fn ausgeblendetes_infotelefon_sperrt_alle_routen() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (_, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    let id = a["id"].as_i64().unwrap();
    let frieda = kraft(&app, &admin, e, "frieda", "fuehrungskraft").await;
    override_setzen(&app, &admin, e, "infotelefon", false, None).await;

    for (methode, uri, body) in alle_routen(e, id) {
        let (s, _) = anfrage(&app, methode, &uri, &frieda, body).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{methode} {uri}");
    }
}

/// Seine Freigabe hängt von keinem anderen Modul ab: das Modul Stab gibt es nicht mehr
/// (i6k6mzed), das Informationstelefon bleibt unter seinem alten Pfad nutzbar.
#[tokio::test]
async fn ohne_stab_bleibt_das_infotelefon_nutzbar() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (_, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    let id = a["id"].as_i64().unwrap();
    let frieda = kraft(&app, &admin, e, "frieda", "fuehrungskraft").await;

    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/staff"),
        &frieda,
        None,
    )
    .await;
    assert_eq!(
        s,
        StatusCode::NOT_FOUND,
        "Vorbedingung: der Stab ist entfernt"
    );
    for (methode, uri, body) in alle_routen(e, id) {
        let (s, j) = anfrage(&app, methode, &uri, &frieda, body).await;
        assert!(s.is_success(), "{methode} {uri}: {s} {j:?}");
    }
}

/// Spec „Gesperrtes Modul“: auf eine Rolle beschränkt, 403 für alle anderen, auch beim Lesen.
#[tokio::test]
async fn auf_eine_rolle_beschraenkt_ist_403_fuer_andere() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (_, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    let id = a["id"].as_i64().unwrap();
    let frieda = kraft(&app, &admin, e, "frieda", "keine").await;
    let gustav = kraft(&app, &admin, e, "gustav", "fuehrungskraft").await;
    override_setzen(&app, &admin, e, "infotelefon", true, Some("fuehrungskraft")).await;

    for (methode, uri, body) in alle_routen(e, id) {
        let (s, _) = anfrage(&app, methode, &uri, &frieda, body).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "frieda {methode} {uri}");
        let (s, j) = anfrage(&app, methode, &uri, &gustav, body).await;
        assert!(s.is_success(), "gustav {methode} {uri}: {s} {j:?}");
    }
}

/// Spec „Live ohne Freigabe“: das Ereignis `infotelefon` erreicht nur Leser mit dem Recht
/// `infotelefon`; das Leserecht am Einsatz allein genügt nicht.
#[tokio::test]
async fn live_ereignis_nur_an_leser_mit_recht_infotelefon() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let frieda = kraft(&app, &admin, e, "frieda", "keine").await;
    let gustav = kraft(&app, &admin, e, "gustav", "fuehrungskraft").await;
    override_setzen(&app, &admin, e, "infotelefon", true, Some("fuehrungskraft")).await;
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/etb"),
        &frieda,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Vorbedingung: Frieda liest den Einsatz");
    let (s, _) = anfrage(&app, "GET", &pfad(e), &frieda, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Vorbedingung: Frieda ohne Recht");

    let feed_gustav = live_oeffnen(&app, &gustav, e).await;
    let feed_frieda = live_oeffnen(&app, &frieda, e).await;

    let (s, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    assert_eq!(s, StatusCode::CREATED, "{a:?}");
    // Ein Ereignis, das Frieda sehen darf, sonst bewiese ein leerer Feed nichts.
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        Some(r#"{"name":"Muster","vorname":"Max"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);

    let bei_gustav = sse_anfang_lesen(feed_gustav.into_body(), 400).await;
    let bei_frieda = sse_anfang_lesen(feed_frieda.into_body(), 400).await;
    assert!(
        bei_gustav.contains("event: infotelefon"),
        "Leser mit Recht bekommt das Ereignis: {bei_gustav:?}"
    );
    assert!(
        bei_frieda.contains("event: person"),
        "Friedas Feed läuft: {bei_frieda:?}"
    );
    assert!(
        !bei_frieda.contains("event: infotelefon"),
        "Leser ohne Recht bekommt kein Ereignis: {bei_frieda:?}"
    );
}

/// Fremde Organisation: 403 oder 404 auf jeder Route (wie `tests/cross_org.rs`), ohne Daten.
#[tokio::test]
async fn fremde_organisation_wird_auf_allen_routen_abgewiesen() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (_, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(RUECKRUF)).await;
    let id = a["id"].as_i64().unwrap();
    fremde_org_anlegen(&pool, "Fremd-Orga", "fremd", "fremdpw1", "fuehrungskraft").await;
    let fremd = login_cookie(&app, "fremd", "fremdpw1").await;

    for (methode, uri, body) in alle_routen(e, id) {
        let (s, j) = anfrage(&app, methode, &uri, &fremd, body).await;
        assert!(
            s == StatusCode::FORBIDDEN || s == StatusCode::NOT_FOUND,
            "{methode} {uri}: erwartet 403/404, war {s} {j:?}"
        );
        assert!(!j.to_string().contains("Meyer"), "keine Daten: {j:?}");
    }
}

/// LLH-2494: Ein Anruf, der ohne Netz vorgemerkt war, kommt mit seiner `client_id`; eine
/// Wiederholung (abgerissene Antwort, zweiter Tab) liefert denselben Anruf, keinen zweiten.
#[tokio::test]
async fn replay_derselben_client_id_liefert_denselben_anruf() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let body = r#"{"anliegen":"hinweis","notiz":"Baum auf Straße","client_id":"c-1"}"#;
    let (s, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(body)).await;
    assert_eq!(s, StatusCode::CREATED, "{a:?}");
    let (s, b) = anfrage(&app, "POST", &pfad(e), &admin, Some(body)).await;
    assert_eq!(s, StatusCode::CREATED, "{b:?}");
    assert_eq!(a["id"], b["id"]);
    let (_, l) = anfrage(&app, "GET", &pfad(e), &admin, None).await;
    assert_eq!(l.as_array().unwrap().len(), 1);
}

/// LLH-2494: Das Replay antwortet auch nach dem Einsatzabschluss (Muster Eintreffen, LLH-1075 D8);
/// ein neuer Anruf ist dann 409.
#[tokio::test]
async fn replay_nach_einsatzabschluss_liefert_den_anruf() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let body = r#"{"anliegen":"hinweis","client_id":"c-1"}"#;
    let (s, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(body)).await;
    assert_eq!(s, StatusCode::CREATED, "{a:?}");
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &admin,
        None,
    )
    .await;
    assert!(s.is_success(), "Einsatz abschließen: {s}");
    let (s, b) = anfrage(&app, "POST", &pfad(e), &admin, Some(body)).await;
    assert_eq!(s, StatusCode::CREATED, "{b:?}");
    assert_eq!(a["id"], b["id"]);
    let (s, _) = anfrage(
        &app,
        "POST",
        &pfad(e),
        &admin,
        Some(r#"{"anliegen":"hinweis","client_id":"c-2"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
    // Ein ungültiges Feld ist 400 vor dem Zustand des Einsatzes (Statuscode-Konvention).
    let zu_lang = format!(
        r#"{{"anliegen":"hinweis","client_id":"c-3","notiz":"{}"}}"#,
        "x".repeat(2_001)
    );
    let (s, _) = anfrage(&app, "POST", &pfad(e), &admin, Some(&zu_lang)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

/// LLH-2494: Der Schlüssel gilt je Einsatz.
#[tokio::test]
async fn client_id_gilt_je_einsatz() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let anderer = einsatz_anlegen(&app, &admin).await;
    let body = r#"{"anliegen":"hinweis","client_id":"c-1"}"#;
    let (s, a) = anfrage(&app, "POST", &pfad(e), &admin, Some(body)).await;
    assert_eq!(s, StatusCode::CREATED, "{a:?}");
    let (s, b) = anfrage(&app, "POST", &pfad(anderer), &admin, Some(body)).await;
    assert_eq!(s, StatusCode::CREATED, "{b:?}");
    assert_ne!(a["id"], b["id"]);
    assert_eq!(b["einsatz_id"], anderer);
}

/// LLH-2494: Eine zu lange `client_id` ist für sich unbrauchbar (400).
#[tokio::test]
async fn zu_lange_client_id_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let body = format!(
        r#"{{"anliegen":"hinweis","client_id":"{}"}}"#,
        "x".repeat(65)
    );
    let (s, _) = anfrage(&app, "POST", &pfad(e), &admin, Some(&body)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

/// LLH-2494: Ein vorgemerkter Anruf kommt mit seiner Erfassungszeit; der Eingang ist diese Zeit,
/// nicht die Zeit des Sendens.
#[tokio::test]
async fn vorgemerkter_anruf_behaelt_eingang_at() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s, a) = anfrage(
        &app,
        "POST",
        &pfad(e),
        &admin,
        Some(r#"{"anliegen":"hinweis","client_id":"c-1","eingang_at":"2026-01-02T03:04:05Z"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{a:?}");
    assert_eq!(a["eingang_at"], "2026-01-02 03:04:05");
}
