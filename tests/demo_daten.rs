//! LFH-690: Demo-Daten zur Laufzeit — Freischaltung und Rechte der Endpunkte, die Routen für
//! Status, Import, Neu-Import und Entfernen samt `lagged`, „DB wie vorher“ und die Messung der
//! Dauer, alles über HTTP.

use crate::common;

use axum::body::{to_bytes, Body};
use axum::http::{header, Request, StatusCode};
use lifeline_hub::app::RouterOptionen;
use serde_json::Value;
use tower::ServiceExt;

/// Alle Demo-Endpunkte als `(Methode, Pfad)`.
const ENDPUNKTE: &[(&str, &str)] = &[
    ("GET", "/api/demo-data"),
    ("POST", "/api/demo-data/starkregen"),
    ("DELETE", "/api/demo-data/starkregen"),
    ("POST", "/api/demo-data/starkregen/reimport"),
    ("POST", "/api/demo-data/stadtfest"),
    ("DELETE", "/api/demo-data/stadtfest"),
    ("POST", "/api/demo-data/stadtfest/reimport"),
];

/// Ein garantiert nicht registrierter `/api/`-Pfad als Vergleichsmaßstab.
const UNBEKANNT: &str = "/api/gibt-es-garantiert-nicht";

/// Antwort in Rohform: Status, Content-Type und Body-Bytes.
async fn roh(
    app: &axum::Router,
    methode: &str,
    uri: &str,
    cookie: Option<&str>,
) -> (StatusCode, String, Vec<u8>) {
    let mut req = Request::builder().method(methode).uri(uri);
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c.to_string());
    }
    let resp = app
        .clone()
        .oneshot(req.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = resp.status();
    let ct = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("<fehlt>")
        .to_string();
    let bytes = to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap()
        .to_vec();
    (status, ct, bytes)
}

/// Ohne Freischaltung ist jeder Demo-Pfad von einem unbekannten `/api/`-Pfad nicht zu
/// unterscheiden: 404, gleicher Content-Type, gleicher Body — anonym wie als Admin, bei jeder
/// Methode. Ein 401/403/405 verriete, dass der Pfad existiert.
#[tokio::test]
async fn ohne_freischaltung_antworten_alle_demo_pfade_wie_ein_unbekannter_pfad() {
    let (app, _pool) = common::setup_mit_optionen(RouterOptionen::default()).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;

    for cookie in [None, Some(admin.as_str())] {
        let wer = if cookie.is_some() { "Admin" } else { "anonym" };
        for (methode, pfad) in ENDPUNKTE {
            let (ref_status, ref_ct, ref_body) = roh(&app, methode, UNBEKANNT, cookie).await;
            assert_eq!(
                ref_status,
                StatusCode::NOT_FOUND,
                "Vergleichspfad muss 404 sein"
            );

            let (status, ct, body) = roh(&app, methode, pfad, cookie).await;
            assert!(
                ![
                    StatusCode::UNAUTHORIZED,
                    StatusCode::FORBIDDEN,
                    StatusCode::METHOD_NOT_ALLOWED
                ]
                .contains(&status),
                "[{wer}] {methode} {pfad}: {status} verrät den Pfad"
            );
            assert_eq!(status, ref_status, "[{wer}] {methode} {pfad}: Status");
            assert_eq!(ct, ref_ct, "[{wer}] {methode} {pfad}: Content-Type");
            assert_eq!(
                body,
                ref_body,
                "[{wer}] {methode} {pfad}: Body {:?}",
                String::from_utf8_lossy(&body)
            );
            let json: Value = serde_json::from_slice(&body).expect("Body ist JSON");
            assert!(json["error"].is_string(), "Envelope mit `error`: {json}");
        }
    }
}

/// Mit Freischaltung: anonym 401 auf jedem Endpunkt.
#[tokio::test]
async fn mit_freischaltung_anonym_401() {
    let (app, _pool) = common::setup_mit_optionen(RouterOptionen {
        demo_daten: true,
        zulassungs_budget: None,
        heic_decoder_verzeichnis: None,
        tls: false,
        einwurf_allow_http: false,
        dokument_eingang_allow_http: false,
        upload_durchsatz: None,
        hsts: false,
        csp_mode: lifeline_hub::schutzkoepfe::CspMode::Enforce,
    })
    .await;
    for (methode, pfad) in ENDPUNKTE {
        let (status, _ct, _body) = roh(&app, methode, pfad, None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{methode} {pfad}");
    }
}

/// Mit Freischaltung: eine Führungskraft (Zugang zur Verwaltung, aber kein System-Admin)
/// bekommt auf jedem Endpunkt 403.
#[tokio::test]
async fn mit_freischaltung_fuehrungskraft_403() {
    let (app, _pool) = common::setup_mit_optionen(RouterOptionen {
        demo_daten: true,
        zulassungs_budget: None,
        heic_decoder_verzeichnis: None,
        tls: false,
        einwurf_allow_http: false,
        dokument_eingang_allow_http: false,
        upload_durchsatz: None,
        hsts: false,
        csp_mode: lifeline_hub::schutzkoepfe::CspMode::Enforce,
    })
    .await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    common::benutzer_anlegen(&app, &admin, "fuehrung", "fuehrungskraft").await;
    let fk = common::login_cookie(&app, "fuehrung", "fuehrungpw1").await;

    for (methode, pfad) in ENDPUNKTE {
        let (status, _ct, _body) = roh(&app, methode, pfad, Some(&fk)).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{methode} {pfad}");
    }
}

/// Mit Freischaltung: der Admin bekommt den Status „nicht importiert“ ohne Kopf und ohne
/// Bericht. Die Felder sind abwesend, nicht `null` (LFH-265).
#[tokio::test]
async fn mit_freischaltung_admin_status_nicht_importiert() {
    let (app, _pool) = common::setup_mit_optionen(RouterOptionen {
        demo_daten: true,
        zulassungs_budget: None,
        heic_decoder_verzeichnis: None,
        tls: false,
        einwurf_allow_http: false,
        dokument_eingang_allow_http: false,
        upload_durchsatz: None,
        hsts: false,
        csp_mode: lifeline_hub::schutzkoepfe::CspMode::Enforce,
    })
    .await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;

    let (status, v) = common::anfrage(&app, "GET", "/api/demo-data", &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{v}");
    let lagen: Vec<&Value> = v["lagen"].as_array().expect("lagen").iter().collect();
    assert_eq!(
        lagen.iter().map(|l| l["lage"].clone()).collect::<Vec<_>>(),
        ["starkregen", "stadtfest"],
        "beide Lagen in fester Reihenfolge"
    );
    for l in lagen {
        assert_eq!(l["importiert"], Value::Bool(false));
        let o = l.as_object().expect("Objekt");
        assert!(!o.contains_key("import"), "import muss ABSENT sein: {v}");
        assert!(!o.contains_key("bericht"), "bericht muss ABSENT sein: {v}");
    }
}

/// Mit Freischaltung: die schreibenden Endpunkte tragen die echten Codes. Ohne aktiven Import
/// ist Entfernen 409, Import 201 und Neu-Import 200; der Rumpf ist in jedem Fall der Status im
/// Envelope-freien DTO, beim Fehler der `{error}`-Envelope.
#[tokio::test]
async fn mit_freischaltung_schreibende_endpunkte_tragen_die_codes_aus_d3() {
    let (app, _pool) = common::setup_mit_optionen(RouterOptionen {
        demo_daten: true,
        zulassungs_budget: None,
        heic_decoder_verzeichnis: None,
        tls: false,
        einwurf_allow_http: false,
        dokument_eingang_allow_http: false,
        upload_durchsatz: None,
        hsts: false,
        csp_mode: lifeline_hub::schutzkoepfe::CspMode::Enforce,
    })
    .await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;

    let (status, v) =
        common::anfrage(&app, "DELETE", "/api/demo-data/starkregen", &admin, None).await;
    assert_eq!(status, StatusCode::CONFLICT, "DELETE ohne Import: {v}");
    assert!(v["error"].is_string(), "{v}");

    let (status, v) =
        common::anfrage(&app, "POST", "/api/demo-data/starkregen", &admin, None).await;
    assert_eq!(status, StatusCode::CREATED, "POST: {v}");
    assert_eq!(
        lage(&v, "starkregen")["importiert"],
        Value::Bool(true),
        "{v}"
    );

    let (status, v) = common::anfrage(
        &app,
        "POST",
        "/api/demo-data/starkregen/reimport",
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "POST /reimport: {v}");
    assert_eq!(
        lage(&v, "starkregen")["importiert"],
        Value::Bool(true),
        "{v}"
    );

    let (status, v) =
        common::anfrage(&app, "DELETE", "/api/demo-data/starkregen", &admin, None).await;
    assert_eq!(status, StatusCode::OK, "DELETE: {v}");
    assert_eq!(
        lage(&v, "starkregen")["importiert"],
        Value::Bool(false),
        "{v}"
    );
}

/// `build_router` ist die Vorgabe „aus“: ohne Optionen gibt es keinen Demo-Pfad.
#[tokio::test]
async fn build_router_ohne_optionen_hat_keinen_demo_pfad() {
    let app = common::setup().await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let (status, _ct, _body) = roh(&app, "GET", "/api/demo-data", Some(&admin)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

/// Importiert direkt über `importieren_tx` gegen den Pool des Test-States, ohne die HTTP-Route,
/// damit der Lesetest nicht an den Routen hängt. `write_retry!` ist außerhalb des Crates nicht
/// nutzbar (seine Helfer in `tx` sind crate-privat); `BEGIN IMMEDIATE` plus Commit ist derselbe
/// Transaktionsmodus ohne Retry, und in diesem Test schreibt niemand nebenher. `jetzt` ist die
/// echte Uhr, damit die Lese-Endpunkte „überfällig“ gegen ihre eigene Zeit rechnen.
async fn demo_importieren(pool: &sqlx::SqlitePool) -> (i64, chrono::NaiveDateTime) {
    let (org, admin_id): (i64, i64) =
        sqlx::query_as("SELECT org_id, id FROM benutzer WHERE benutzername = 'admin'")
            .fetch_one(pool)
            .await
            .unwrap();
    let jetzt = chrono::Utc::now().naive_utc();
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
    let erg = lifeline_hub::demo::import::importieren_tx(
        &mut tx,
        org,
        admin_id,
        lifeline_hub::demo::DemoLage::Starkregen,
        jetzt,
    )
    .await
    .expect("importieren");
    tx.commit().await.unwrap();
    (erg.einsatz_id, jetzt)
}

/// LFH-894: Nach dem Import trägt jeder ETB-Eintrag des Demo-Einsatzes Von und An, über alle
/// Kopplungspfade des Drehbuchs (Systemkennung für die fehlende Seite, eigener Rufname für die
/// Vermerke der Einsatzleitung).
#[tokio::test]
async fn demo_import_schreibt_kein_etb_ohne_von_und_an() {
    let (_app, pool) = common::setup_mit_pool().await;
    let (e, _) = demo_importieren(&pool).await;
    let (gesamt, ohne): (i64, i64) = sqlx::query_as(
        "SELECT COUNT(*), \
                COALESCE(SUM(von IS NULL OR TRIM(von) = '' OR an IS NULL OR TRIM(an) = ''), 0) \
         FROM etb_eintrag WHERE einsatz_id = ?",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(
        gesamt > 10,
        "das Drehbuch schreibt viele Einträge, waren {gesamt}"
    );
    assert_eq!(ohne, 0, "{ohne} von {gesamt} Einträgen ohne Von oder An");
    let vermerk: (String, String) = sqlx::query_as(
        "SELECT von, an FROM etb_eintrag WHERE einsatz_id = ? AND typ = 'entscheidung' LIMIT 1",
    )
    .bind(e)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(vermerk, ("Einsatzleitung".into(), "Einsatzleitung".into()));
}

/// Liste eines Lese-Endpunkts des Demo-Einsatzes, als der importierende Admin über den echten
/// GET-Endpunkt gelesen. Belegt wird, dass das Modul Daten trägt und wie viele. Die Sichtbarkeit
/// für andere Rollen belegt das nicht: der System-Admin kommt am Modul-Guard immer vorbei
/// (`einsatz::berechtigung::fordere_modul_zugriff`), ein ausgeblendetes Modul liefert ihm also
/// kein 403.
async fn liste(app: &axum::Router, cookie: &str, einsatz: i64, pfad: &str) -> Vec<Value> {
    let (status, v) = common::anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}{pfad}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{pfad}: {v}");
    v.as_array()
        .unwrap_or_else(|| panic!("{pfad}: keine Liste: {v}"))
        .clone()
}

/// Nach dem Import trägt jedes Modul des Demo-Einsatzes Datensätze, gelesen über die echten
/// GET-Endpunkte als der importierende Admin. Dazu die Szenarien „Überblick zeigt die Lage“
/// (Übung in der Einsatzliste, Lagekennzahl `evakuiert`, keine `pegel`), „Sichtung nach BBK“
/// und „Einzige Mitgliedschaft“ über die API.
#[tokio::test]
async fn import_ist_je_modul_ueber_die_lese_endpunkte_sichtbar() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let (e, jetzt) = demo_importieren(&pool).await;

    // Überblick zeigt die Lage.
    let (status, einsatz) =
        common::anfrage(&app, "GET", &format!("/api/incidents/{e}"), &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{einsatz}");
    assert_eq!(einsatz["einsatzart"], "uebung");
    assert_eq!(einsatz["lagekennzahlen"], serde_json::json!(["evakuiert"]));
    // Einsatzort für Lagekarte und Kopf (LLH-2496): fiktive Adresse, Punkt in der Unterstadt.
    assert!(
        einsatz["einsatzort"]
            .as_str()
            .is_some_and(|o| o.contains("Musterstadt")),
        "{einsatz}"
    );
    assert!(einsatz["einsatzort_lat"]
        .as_f64()
        .is_some_and(|l| (50.94..50.97).contains(&l)));
    assert!(einsatz["einsatzort_lon"]
        .as_f64()
        .is_some_and(|l| (10.23..10.27).contains(&l)));
    let (status, alle) = common::anfrage(&app, "GET", "/api/incidents", &admin, None).await;
    assert_eq!(status, StatusCode::OK);
    let in_liste: Vec<&Value> = alle
        .as_array()
        .unwrap()
        .iter()
        .filter(|x| x["id"] == e)
        .collect();
    assert_eq!(in_liste.len(), 1);
    assert_eq!(in_liste[0]["einsatzart"], "uebung");
    assert_eq!(
        in_liste[0]["lagekennzahlen"],
        serde_json::json!(["evakuiert"])
    );

    // Einzige Mitgliedschaft.
    let mitglieder = liste(&app, &admin, e, "/members").await;
    assert_eq!(mitglieder.len(), 1, "{mitglieder:?}");

    // Je Modul die Zahl aus dem Drehbuch.
    for (pfad, n) in [
        ("/sectors", 5),
        ("/units", 11),
        ("/vehicles", 8),
        ("/personnel", 19),
        ("/persons", 12),
        ("/uhs", 1),
        ("/staging-areas", 1),
        ("/zones", 2),
        ("/hazard-areas", 2),
        ("/reports", 13),
        ("/tasks", 6),
        ("/orders", 1),
        ("/situation-reports", 1),
        // Ohne Parameter nur offene (LFH-940); das Drehbuch zählt alle: 3 aus dem Drehbuch, 9
        // Fristen der drei Schichten (Planung, Vorwarnung, fällig).
        ("/reminders?nur_offen=false", 12),
        // LLH-2316: Module, die bis dahin leer blieben.
        ("/resource-requests", 3),
        ("/animals", 2),
        ("/damages", 2),
        ("/reliefs", 3),
    ] {
        assert_eq!(liste(&app, &admin, e, pfad).await.len(), n, "{pfad}");
    }
    assert!(!liste(&app, &admin, e, "/etb").await.is_empty());

    // Betreuung: ein Bezirk, eine Stelle.
    let (status, betreuung) = common::anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/care"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{betreuung}");
    assert_eq!(betreuung["stellen"].as_array().unwrap().len(), 1);
    let (status, evakuierung) = common::anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/evacuation"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{evakuierung}");
    assert_eq!(evakuierung["bezirke"].as_array().unwrap().len(), 1);

    // Sichtung nach BBK: jede Kategorie SK I–IV mindestens einmal.
    let personen = liste(&app, &admin, e, "/persons").await;
    for sk in ["sk1", "sk2", "sk3", "sk4"] {
        assert!(
            personen.iter().any(|p| p["aktuelle_sichtung"] == sk),
            "{sk} fehlt"
        );
    }

    // Rückmeldungen: neun Einheiten, keine überfällig (Frist gegen die echte Uhr): der abgelöste
    // Logistiktrupp ruht (LLH-2512).
    let (status, rm) = common::anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/reports/check-ins"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{rm}");
    let einheiten = rm["einheiten"].as_array().unwrap();
    assert_eq!(einheiten.len(), 9, "{rm}");
    let jetzt = jetzt.format("%Y-%m-%d %H:%M:%S").to_string();
    let ruhend = |r: &&serde_json::Value| r["ruht"] == true;
    let ueberfaellig = einheiten
        .iter()
        .filter(|r| !ruhend(r) && r["faellig_at"].as_str().unwrap() < jetzt.as_str())
        .count();
    assert_eq!(ueberfaellig, 0, "{rm}");
    assert_eq!(einheiten.iter().filter(ruhend).count(), 1, "{rm}");

    // Befehl und Lagebericht freigegeben.
    assert_eq!(
        liste(&app, &admin, e, "/orders").await[0]["status"],
        "freigegeben"
    );
    assert_eq!(
        liste(&app, &admin, e, "/situation-reports").await[0]["status"],
        "freigegeben"
    );

    // Verpflegung (LLH-2316): eine Stelle, zwei Zeitfenster.
    let (status, verpflegung) = common::anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/catering"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{verpflegung}");
    assert_eq!(verpflegung["stellen"].as_array().unwrap().len(), 1);
    assert_eq!(verpflegung["zeitfenster"].as_array().unwrap().len(), 2);
}

// ---------------------------------------------------------------------------------------------
// Routen, Neu-Import, Live
// ---------------------------------------------------------------------------------------------

const AN: RouterOptionen = RouterOptionen {
    demo_daten: true,
    zulassungs_budget: None,
    heic_decoder_verzeichnis: None,
    tls: false,
    einwurf_allow_http: false,
    dokument_eingang_allow_http: false,
    upload_durchsatz: None,
    hsts: false,
    csp_mode: lifeline_hub::schutzkoepfe::CspMode::Enforce,
};

/// Einen Demo-Endpunkt aufrufen; liefert `(Status, Body)`. Ein Status (`{lagen}`) kommt als
/// Eintrag der Starkregen-Lage zurück, die diese Tests treiben (LLH-1576); ein Fehler als
/// `{error}`-Envelope.
async fn demo(app: &axum::Router, cookie: &str, methode: &str, pfad: &str) -> (StatusCode, Value) {
    let (status, v) = common::anfrage(app, methode, pfad, cookie, None).await;
    if v.get("lagen").is_some() {
        (status, lage(&v, "starkregen").clone())
    } else {
        (status, v)
    }
}

/// Der Eintrag einer Lage im Status `{lagen: [...]}`.
fn lage<'a>(status: &'a Value, lage: &str) -> &'a Value {
    status["lagen"]
        .as_array()
        .unwrap_or_else(|| panic!("kein Status: {status}"))
        .iter()
        .find(|l| l["lage"] == lage)
        .unwrap_or_else(|| panic!("Lage {lage} fehlt: {status}"))
}

/// Der Status über GET. Jede Schreibantwort muss ihm gleichen: sie trägt den neuen Stand, damit
/// das Frontend ohne zweiten Abruf weiß, wo es steht.
async fn status_lesen(app: &axum::Router, cookie: &str) -> Value {
    let (status, v) = demo(app, cookie, "GET", "/api/demo-data").await;
    assert_eq!(status, StatusCode::OK, "{v}");
    v
}

fn einsatz_id(status: &Value) -> i64 {
    status["import"]["einsatz_id"]
        .as_i64()
        .unwrap_or_else(|| panic!("kein aktiver Import: {status}"))
}

async fn aktive_koepfe(pool: &sqlx::SqlitePool, org_id: i64) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM demo_import WHERE org_id = ? AND entfernt_at IS NULL")
        .bind(org_id)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn einsatz_existiert(pool: &sqlx::SqlitePool, id: i64) -> bool {
    sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM einsatz WHERE id = ?")
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap()
        == 1
}

async fn org_von(pool: &sqlx::SqlitePool, benutzername: &str) -> i64 {
    sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername = ?")
        .bind(benutzername)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Wartet kurz auf die nächste Nachricht eines Live-Empfängers. `None`, wenn keine kommt.
async fn naechste(
    rx: &mut tokio::sync::broadcast::Receiver<lifeline_hub::live::LiveNachricht>,
) -> Option<lifeline_hub::live::LiveNachricht> {
    tokio::time::timeout(std::time::Duration::from_millis(200), rx.recv())
        .await
        .ok()
        .and_then(|r| r.ok())
}

/// Status und 409-Paare: vorher „nicht importiert“ ohne Bericht, nach dem Import Kopf und
/// Bericht mit „angelegt“, ein zweiter Import ist 409, nach dem Entfernen „nicht importiert“ mit
/// dem Bericht des Entfernens, ein zweites Entfernen ist 409. Jede Schreibantwort gleicht dem
/// GET danach, und ein 409 ändert nichts.
#[tokio::test]
async fn status_vorher_nachher_und_409_paare() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;

    let vorher = status_lesen(&app, &admin).await;
    assert_eq!(
        vorher,
        serde_json::json!({ "lage": "starkregen", "importiert": false })
    );

    let (status, importiert) = demo(&app, &admin, "POST", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::CREATED, "{importiert}");
    assert_eq!(importiert, status_lesen(&app, &admin).await);
    assert_eq!(importiert["importiert"], true);
    let e = einsatz_id(&importiert);
    assert!(einsatz_existiert(&pool, e).await);
    assert_eq!(
        importiert["import"]["einsatz_bezeichnung"],
        "ÜBUNG – Starkregen Musterstadt"
    );
    assert!(importiert["import"]["id"].is_i64(), "{importiert}");
    assert!(
        importiert["import"]["importiert_at"].is_string(),
        "{importiert}"
    );
    assert_eq!(importiert["bericht"]["vorgang"], "importiert");
    let je_art = importiert["bericht"]["je_art"].as_array().unwrap();
    // Neun Arten plus der Zeichenbegriff (LLH-2579) und das Beispiel-Drehbuch (LLH-2716), die
    // die Lage einer frischen Org anlegt.
    assert_eq!(je_art.len(), 11, "{importiert}");
    for zeile in je_art {
        // Eine Planung bringt nur die Lage „Stadtfest“ mit, Übungskonten nur das Häkchen.
        let erwartet_leer = zeile["art"] == "planung" || zeile["art"] == "konto";
        assert_eq!(
            zeile["angelegt"].as_i64().unwrap() == 0,
            erwartet_leer,
            "{zeile}"
        );
    }

    // Zweiter Import: 409, und der Stand bleibt.
    let (status, v) = demo(&app, &admin, "POST", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::CONFLICT, "{v}");
    assert!(v["error"].is_string(), "{v}");
    assert_eq!(status_lesen(&app, &admin).await, importiert);

    let (status, entfernt) = demo(&app, &admin, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::OK, "{entfernt}");
    assert_eq!(entfernt, status_lesen(&app, &admin).await);
    assert_eq!(entfernt["importiert"], false);
    assert!(
        !entfernt.as_object().unwrap().contains_key("import"),
        "import muss ABSENT sein: {entfernt}"
    );
    assert_eq!(entfernt["bericht"]["vorgang"], "entfernt");
    for zeile in entfernt["bericht"]["je_art"].as_array().unwrap() {
        // Starkregen plant nichts vor; Übungskonten gibt es nur mit Häkchen.
        let erwartet_leer = zeile["art"] == "planung" || zeile["art"] == "konto";
        assert_eq!(
            zeile["entfernt"].as_i64().unwrap() == 0,
            erwartet_leer,
            "{zeile}"
        );
        assert_eq!(zeile["behalten"], 0, "{zeile}");
    }
    assert!(!einsatz_existiert(&pool, e).await);

    // Zweites Entfernen: 409, und der Bericht des Entfernens bleibt stehen.
    let (status, v) = demo(&app, &admin, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::CONFLICT, "{v}");
    assert!(v["error"].is_string(), "{v}");
    assert_eq!(status_lesen(&app, &admin).await, entfernt);
}

/// Import, Entfernen, Import gegen das aktuelle Schema: gegen die voll migrierte Test-DB
/// gelingen alle drei Schritte über HTTP, und der zweite Import meldet dieselben Zahlen wie der
/// erste. `zeitpunkt` folgt der Uhr und bleibt außen vor.
#[tokio::test]
async fn import_entfernen_import_meldet_dieselben_zahlen() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let org = org_von(&pool, "admin").await;

    let (s1, erster) = demo(&app, &admin, "POST", "/api/demo-data/starkregen").await;
    assert_eq!(s1, StatusCode::CREATED, "{erster}");
    let (s2, entfernt) = demo(&app, &admin, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(s2, StatusCode::OK, "{entfernt}");
    let (s3, zweiter) = demo(&app, &admin, "POST", "/api/demo-data/starkregen").await;
    assert_eq!(s3, StatusCode::CREATED, "{zweiter}");

    assert_eq!(zweiter["bericht"]["vorgang"], "importiert");
    assert_eq!(zweiter["bericht"]["je_art"], erster["bericht"]["je_art"]);
    assert_ne!(zweiter["import"]["id"], erster["import"]["id"]);
    assert!(einsatz_id(&zweiter) > einsatz_id(&erster), "ID-Sperre (D6)");
    assert!(!einsatz_existiert(&pool, einsatz_id(&erster)).await);
    assert_eq!(aktive_koepfe(&pool, org).await, 1);
}

/// Neu importieren ersetzt den Stand: danach besteht genau ein aktiver Import mit einem neuen
/// Demo-Einsatz, der alte existiert nicht mehr (auch nicht über die API), und ein vorher
/// abonnierter Live-Strom des alten Einsatzes erhält `lagged`.
#[tokio::test]
async fn neu_import_ersetzt_den_einsatz_und_sendet_lagged() {
    let (app, pool, live) = common::setup_mit_optionen_und_live(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let org = org_von(&pool, "admin").await;

    let (_, erster) = demo(&app, &admin, "POST", "/api/demo-data/starkregen").await;
    let alt = einsatz_id(&erster);
    let mut rx = live.abonniere(alt);

    let (status, neu) = demo(&app, &admin, "POST", "/api/demo-data/starkregen/reimport").await;
    assert_eq!(status, StatusCode::OK, "{neu}");
    assert_eq!(neu, status_lesen(&app, &admin).await);
    assert_eq!(neu["importiert"], true);
    assert_eq!(neu["bericht"]["vorgang"], "importiert");
    assert_eq!(neu["bericht"]["je_art"], erster["bericht"]["je_art"]);
    let e = einsatz_id(&neu);
    assert!(e > alt, "neuer Demo-Einsatz über der gesperrten ID");
    assert_ne!(neu["import"]["id"], erster["import"]["id"]);
    assert_eq!(aktive_koepfe(&pool, org).await, 1);
    assert!(!einsatz_existiert(&pool, alt).await);
    let (status, _) =
        common::anfrage(&app, "GET", &format!("/api/incidents/{alt}"), &admin, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let n = naechste(&mut rx).await.expect("lagged auf dem alten Kanal");
    assert_eq!(n.event, lifeline_hub::live::LiveEvent::Lagged);
    assert_eq!(n.data, "resync");
    assert!(naechste(&mut rx).await.is_none(), "genau ein Signal");
}

/// Ohne aktiven Import läuft „Neu importieren“ wie ein erstmaliger Import (200 statt 201, weil
/// `/reimport` keinen neuen Kopf „erzeugt“, sondern den Stand setzt).
#[tokio::test]
async fn neu_import_ohne_aktiven_import_importiert() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let org = org_von(&pool, "admin").await;

    let (status, v) = demo(&app, &admin, "POST", "/api/demo-data/starkregen/reimport").await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(v, status_lesen(&app, &admin).await);
    assert_eq!(v["importiert"], true);
    assert!(einsatz_existiert(&pool, einsatz_id(&v)).await);
    assert_eq!(aktive_koepfe(&pool, org).await, 1);
}

/// LLH-1576: Eine unbekannte Lage im Pfad ist 404, bei jeder schreibenden Methode, und ändert
/// nichts.
#[tokio::test]
async fn unbekannte_lage_ist_404() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let org = org_von(&pool, "admin").await;

    for (methode, pfad) in [
        ("POST", "/api/demo-data/erdbeben"),
        ("DELETE", "/api/demo-data/erdbeben"),
        ("POST", "/api/demo-data/erdbeben/reimport"),
        ("POST", "/api/demo-data/Stadtfest"),
    ] {
        let (status, v) = common::anfrage(&app, methode, pfad, &admin, None).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{methode} {pfad}: {v}");
    }
    assert_eq!(aktive_koepfe(&pool, org).await, 0);
}

/// LLH-1576: Beide Lagen stehen nebeneinander. Jede eigene Lage hat ihren eigenen Einsatz und
/// ihr eigenes 409, „Neu importieren“ und „Entfernen“ der einen lassen die andere stehen.
#[tokio::test]
async fn beide_lagen_nebeneinander_ueber_http() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let org = org_von(&pool, "admin").await;

    let (s, regen) = common::anfrage(&app, "POST", "/api/demo-data/starkregen", &admin, None).await;
    assert_eq!(s, StatusCode::CREATED, "{regen}");
    let (s, fest) = common::anfrage(&app, "POST", "/api/demo-data/stadtfest", &admin, None).await;
    assert_eq!(s, StatusCode::CREATED, "{fest}");
    // Die Importantwort ist der Status plus die (hier leeren) Zugänge der Übungskonten.
    assert_eq!(fest["uebungskonten"], serde_json::json!([]), "{fest}");
    assert_eq!(fest["lagen"], status_lesen_roh(&app, &admin).await["lagen"]);
    assert_eq!(aktive_koepfe(&pool, org).await, 2);

    let e_regen = einsatz_id(lage(&fest, "starkregen"));
    let e_fest = einsatz_id(lage(&fest, "stadtfest"));
    assert_ne!(e_regen, e_fest);
    assert_eq!(
        lage(&fest, "stadtfest")["import"]["einsatz_bezeichnung"],
        "ÜBUNG – Sanitätsdienst Stadtfest Musterstadt"
    );
    assert_eq!(lage(&fest, "stadtfest")["bericht"]["vorgang"], "importiert");
    // Das Stadtfest zeigt die Eigenheiten eines Sanitätsdienstes (LLH-2316): Reihe
    // „Sanitätsdienst“ im Kopf, ein Schichtplan an beiden Streifen, und bleibt eine Übung.
    let (s, kopf) = common::anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e_fest}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{kopf}");
    assert_eq!(kopf["einsatzart"], "uebung");
    assert_eq!(
        kopf["lagekennzahlen"],
        serde_json::json!(["sanitaetsdienst"]),
        "{kopf}"
    );
    let (s, plan) = common::anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e_fest}/reliefs/shift-plan"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{plan}");
    assert_eq!(plan["bloecke"].as_array().map(Vec::len), Some(4), "{plan}");
    // Jede Lage trägt ihren eigenen Bericht: das Stadtfest legt zwei Fahrzeuge an, der
    // Starkregen mehr.
    let fahrzeuge = |l: &Value| {
        l["bericht"]["je_art"]
            .as_array()
            .unwrap()
            .iter()
            .find(|a| a["art"] == "fahrzeug")
            .map(|a| a["angelegt"].clone())
            .unwrap()
    };
    assert_eq!(fahrzeuge(lage(&fest, "stadtfest")), 2);
    assert_eq!(
        fahrzeuge(lage(&fest, "starkregen")),
        fahrzeuge(lage(&regen, "starkregen"))
    );
    assert_ne!(fahrzeuge(lage(&fest, "starkregen")), 2);

    let (s, v) = common::anfrage(&app, "POST", "/api/demo-data/stadtfest", &admin, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");

    // Neu importieren der Stadtfest-Lage lässt den Starkregen-Einsatz stehen.
    let (s, neu) = common::anfrage(
        &app,
        "POST",
        "/api/demo-data/stadtfest/reimport",
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{neu}");
    assert_eq!(einsatz_id(lage(&neu, "starkregen")), e_regen);
    assert!(einsatz_id(lage(&neu, "stadtfest")) > e_fest);
    assert!(!einsatz_existiert(&pool, e_fest).await);
    assert!(einsatz_existiert(&pool, e_regen).await);

    // Entfernen trifft nur die eigene Lage.
    let (s, weg) = common::anfrage(&app, "DELETE", "/api/demo-data/stadtfest", &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{weg}");
    assert_eq!(lage(&weg, "stadtfest")["importiert"], false);
    assert_eq!(lage(&weg, "stadtfest")["bericht"]["vorgang"], "entfernt");
    assert_eq!(lage(&weg, "starkregen")["importiert"], true);
    assert!(einsatz_existiert(&pool, e_regen).await);
    assert_eq!(aktive_koepfe(&pool, org).await, 1);

    let (s, v) = common::anfrage(&app, "DELETE", "/api/demo-data/stadtfest", &admin, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    let (s, v) = common::anfrage(&app, "DELETE", "/api/demo-data/starkregen", &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(aktive_koepfe(&pool, org).await, 0);
}

/// Der ganze Status über GET, mit allen Lagen.
async fn status_lesen_roh(app: &axum::Router, cookie: &str) -> Value {
    let (status, v) = common::anfrage(app, "GET", "/api/demo-data", cookie, None).await;
    assert_eq!(status, StatusCode::OK, "{v}");
    v
}

/// Alle Zeilen einer Tabelle, jede als Text aus `quote()` aller Spalten, nach diesem Text
/// sortiert. Zeilengleich statt bloß gleich viele: eine geänderte Spalte fällt auf. Sortiert wird
/// nach dem Zeilentext, nicht nach `rowid`: Tabellen `WITHOUT ROWID` (etwa
/// `plan_wechsel_hinweis`) haben keine.
async fn tabellen_zeilen(pool: &sqlx::SqlitePool, tabelle: &str) -> Vec<String> {
    let spalten: Vec<String> =
        sqlx::query_scalar("SELECT name FROM pragma_table_info(?) ORDER BY cid")
            .bind(tabelle)
            .fetch_all(pool)
            .await
            .unwrap();
    assert!(!spalten.is_empty(), "Tabelle {tabelle} hat keine Spalten");
    let ausdruck = spalten
        .iter()
        .map(|s| format!("quote(\"{s}\")"))
        .collect::<Vec<_>>()
        .join(" || '|' || ");
    // `tabelle` kommt aus `sqlite_master` bzw. aus festen Literalen dieser Datei, nie aus
    // einer Eingabe.
    let sql = format!("SELECT {ausdruck} FROM \"{tabelle}\" ORDER BY 1");
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .fetch_all(pool)
        .await
        .unwrap()
}

/// Wie [`tabellen_zeilen`], aber nur die Zeilen unter einer Bedingung mit genau einem
/// Parameter. `bedingung` ist ein festes Literal dieser Datei.
async fn zeilen_wo(
    pool: &sqlx::SqlitePool,
    tabelle: &str,
    bedingung: &str,
    wert: i64,
) -> Vec<String> {
    let spalten: Vec<String> =
        sqlx::query_scalar("SELECT name FROM pragma_table_info(?) ORDER BY cid")
            .bind(tabelle)
            .fetch_all(pool)
            .await
            .unwrap();
    let ausdruck = spalten
        .iter()
        .map(|s| format!("quote(\"{s}\")"))
        .collect::<Vec<_>>()
        .join(" || '|' || ");
    let sql = format!("SELECT {ausdruck} FROM \"{tabelle}\" WHERE {bedingung} ORDER BY rowid");
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(wert)
        .fetch_all(pool)
        .await
        .unwrap()
}

/// Die Zeilen der Demo-Verwaltung und aller Einsätze, zeilengleich.
async fn demo_stand(pool: &sqlx::SqlitePool) -> Vec<(String, Vec<String>)> {
    let mut stand = Vec::new();
    for t in [
        "demo_import",
        "demo_herkunft",
        "einsatz",
        "fahrzeug",
        "personal",
        "material",
    ] {
        stand.push((t.to_string(), tabellen_zeilen(pool, t).await));
    }
    stand
}

/// Scheitert der Neu-Import, bleibt der bisherige Demo-Stand erhalten (ein `write_retry!` um
/// Entfernen und Import). Der Fehler kommt spät im Drehbuch aus einem Trigger auf `lagebericht`
/// — nach dem Entfernen und nach Einsatz, Kopf und Stammdaten des neuen Imports. Der Trigger ist
/// ein normaler (kein TEMP-)Trigger, weil er für jede Verbindung des Pools gelten muss; der Test
/// legt ihn erst nach dem ersten Import an und entfernt ihn danach. Die Gegenprobe ohne Trigger
/// zeigt, dass er die Ursache war.
#[tokio::test]
async fn neu_import_mit_importfehler_laesst_den_alten_stand_stehen() {
    let (app, pool, live) = common::setup_mit_optionen_und_live(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;

    let (_, erster) = demo(&app, &admin, "POST", "/api/demo-data/starkregen").await;
    let alt = einsatz_id(&erster);
    let mut rx = live.abonniere(alt);

    sqlx::query(
        "CREATE TRIGGER test_lagebericht_nicht_anlegen BEFORE INSERT ON lagebericht \
         BEGIN SELECT RAISE(ABORT, 'Testfehler: Lagebericht'); END",
    )
    .execute(&pool)
    .await
    .unwrap();
    let vorher = demo_stand(&pool).await;

    let (status, v) = demo(&app, &admin, "POST", "/api/demo-data/starkregen/reimport").await;
    // Der Trigger-Abbruch ist kein fachlicher Fall, sondern ein unerwarteter DB-Fehler: 500 mit
    // Envelope. Tragend ist der unveränderte Stand darunter.
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "{v}");
    assert!(v["error"].is_string(), "{v}");

    assert_eq!(
        demo_stand(&pool).await,
        vorher,
        "alter Stand bleibt zeilengleich"
    );
    assert_eq!(status_lesen(&app, &admin).await, erster);
    assert!(einsatz_existiert(&pool, alt).await);
    assert!(
        naechste(&mut rx).await.is_none(),
        "kein lagged nach Rollback"
    );

    sqlx::query("DROP TRIGGER test_lagebericht_nicht_anlegen")
        .execute(&pool)
        .await
        .unwrap();
    let (status, v) = demo(&app, &admin, "POST", "/api/demo-data/starkregen/reimport").await;
    assert_eq!(status, StatusCode::OK, "Gegenprobe ohne Trigger: {v}");
    assert!(!einsatz_existiert(&pool, alt).await);
}

/// Legt eine zweite Organisation mit eigenem System-Admin per SQL an (bootstrap läuft nur
/// einmal) und seedet ihre Kataloge wie `bootstrap_admin`. Liefert `(org_id, cookie)`.
async fn zweite_org_mit_admin(app: &axum::Router, pool: &sqlx::SqlitePool) -> (i64, String) {
    let org: i64 = sqlx::query_scalar(
        "INSERT INTO organisation (name, tz_organisation) \
         VALUES ('Org B', 'hilfsorganisation') RETURNING id",
    )
    .fetch_one(pool)
    .await
    .unwrap();
    let hash = lifeline_hub::auth::password::hash("adminbpw12").unwrap();
    sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle) \
         VALUES (?, 'Admin B', 'admin-b', ?, 'admin')",
    )
    .bind(org)
    .bind(&hash)
    .execute(pool)
    .await
    .unwrap();
    for (label, kategorie, fms_anker, sortier) in lifeline_hub::fahrzeug::STATUS_STARTLISTE {
        sqlx::query(
            "INSERT INTO fahrzeug_status (org_id, label, kategorie, fms_anker, sortier) \
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(org)
        .bind(label)
        .bind(kategorie)
        .bind(fms_anker)
        .bind(sortier)
        .execute(pool)
        .await
        .unwrap();
    }
    for (label, sortier) in lifeline_hub::personal::QUALIFIKATION_STARTLISTE {
        sqlx::query("INSERT INTO qualifikation (org_id, label, sortier) VALUES (?, ?, ?)")
            .bind(org)
            .bind(label)
            .bind(sortier)
            .execute(pool)
            .await
            .unwrap();
    }
    for (label, kategorie, sortier) in lifeline_hub::personal::PERSONAL_STATUS_STARTLISTE {
        sqlx::query(
            "INSERT INTO personal_status (org_id, label, kategorie, sortier) VALUES (?, ?, ?, ?)",
        )
        .bind(org)
        .bind(label)
        .bind(kategorie)
        .bind(sortier)
        .execute(pool)
        .await
        .unwrap();
    }
    for (label, f, u, m, sortier) in lifeline_hub::einheit::EINHEIT_TYP_STARTLISTE {
        sqlx::query(
            "INSERT INTO einheit_typ \
                (org_id, label, soll_fuehrer, soll_unterfuehrer, soll_mannschaft, sortier) \
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(org)
        .bind(label)
        .bind(f)
        .bind(u)
        .bind(m)
        .bind(sortier)
        .execute(pool)
        .await
        .unwrap();
    }
    let cookie = common::login_cookie(app, "admin-b", "adminbpw12").await;
    (org, cookie)
}

/// Zwei Organisationen: Status, Import und Entfernen beziehen sich immer auf die Org des Admins.
/// B importiert, während A schon importiert hat; der Einsatz entsteht in B, jeder Status zeigt
/// nur den eigenen Import, und Entfernen durch B lässt A samt Live-Kanal unberührt.
#[tokio::test]
async fn zwei_organisationen_bleiben_getrennt() {
    let (app, pool, live) = common::setup_mit_optionen_und_live(AN).await;
    let admin_a = common::login_cookie(&app, "admin", "startpw12").await;
    let org_a = org_von(&pool, "admin").await;
    let (org_b, admin_b) = zweite_org_mit_admin(&app, &pool).await;
    assert_ne!(org_a, org_b);

    let (status, a) = demo(&app, &admin_a, "POST", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::CREATED, "{a}");
    assert_eq!(
        status_lesen(&app, &admin_b).await,
        serde_json::json!({ "lage": "starkregen", "importiert": false }),
        "B sieht den Import von A nicht"
    );
    // B hat nichts zu entfernen, auch wenn A importiert hat.
    let (status, v) = demo(&app, &admin_b, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::CONFLICT, "{v}");

    let (status, b) = demo(&app, &admin_b, "POST", "/api/demo-data/starkregen").await;
    assert_eq!(
        status,
        StatusCode::CREATED,
        "B importiert trotz aktivem Import von A: {b}"
    );
    let (e_a, e_b) = (einsatz_id(&a), einsatz_id(&b));
    assert_ne!(e_a, e_b);
    let org_des_einsatzes = |id: i64| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>("SELECT org_id FROM einsatz WHERE id = ?")
                .bind(id)
                .fetch_one(&pool)
                .await
                .unwrap()
        }
    };
    assert_eq!(org_des_einsatzes(e_a).await, org_a);
    assert_eq!(org_des_einsatzes(e_b).await, org_b);
    assert_eq!(status_lesen(&app, &admin_a).await, a);
    assert_eq!(status_lesen(&app, &admin_b).await, b);

    // Die Stammdaten jeder Org sind ihre eigenen: beide Orgs starten leer, also legt auch B
    // alles neu an, statt Fahrzeuge von A über die gleiche Kennung mitzubenutzen.
    assert_eq!(b["bericht"]["je_art"], a["bericht"]["je_art"]);
    for zeile in b["bericht"]["je_art"].as_array().unwrap() {
        assert_eq!(
            zeile["mitbenutzt"], 0,
            "B benutzt nichts von A mit: {zeile}"
        );
    }

    let kopf_a = a["import"]["id"].as_i64().unwrap();
    let stand_a = || async {
        let mut stand = Vec::new();
        for t in ["fahrzeug", "personal", "material"] {
            stand.push(zeilen_wo(&pool, t, "org_id = ?", org_a).await);
        }
        stand.push(zeilen_wo(&pool, "demo_herkunft", "import_id = ?", kopf_a).await);
        stand
    };
    let vorher_a = stand_a().await;
    assert!(
        vorher_a.iter().all(|z| !z.is_empty()),
        "A hat Stammdaten und Marken"
    );

    let mut rx_a = live.abonniere(e_a);
    let mut rx_b = live.abonniere(e_b);
    let (status, v) = demo(&app, &admin_b, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(v["importiert"], false);
    assert!(!einsatz_existiert(&pool, e_b).await);
    assert!(einsatz_existiert(&pool, e_a).await, "A bleibt");
    assert_eq!(
        status_lesen(&app, &admin_a).await,
        a,
        "Status von A unverändert"
    );
    assert_eq!(aktive_koepfe(&pool, org_a).await, 1);
    assert_eq!(
        naechste(&mut rx_b).await.map(|n| n.event),
        Some(lifeline_hub::live::LiveEvent::Lagged)
    );
    assert!(naechste(&mut rx_a).await.is_none(), "A bekommt kein Signal");
    assert_eq!(
        stand_a().await,
        vorher_a,
        "Stammdaten und Marken von A zeilengleich"
    );
}

/// Offener Tab beim Entfernen: ein vorher abonnierter Live-Strom des Demo-Einsatzes erhält das
/// Resynchronisations-Signal, das vorhandene Kontrollereignis `lagged`. Ein Strom eines anderen
/// Einsatzes bekommt nichts.
#[tokio::test]
async fn entfernen_sendet_lagged_an_den_kanal_des_demo_einsatzes() {
    let (app, _pool, live) = common::setup_mit_optionen_und_live(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let nachbar = common::einsatz_anlegen(&app, &admin).await;

    let (_, v) = demo(&app, &admin, "POST", "/api/demo-data/starkregen").await;
    let e = einsatz_id(&v);
    let mut rx = live.abonniere(e);
    let mut rx_nachbar = live.abonniere(nachbar);

    let (status, v) = demo(&app, &admin, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::OK, "{v}");

    let n = naechste(&mut rx).await.expect("lagged nach dem Entfernen");
    assert_eq!(n.event, lifeline_hub::live::LiveEvent::Lagged);
    assert_eq!(n.data, "resync");
    assert!(naechste(&mut rx).await.is_none(), "genau ein Signal");
    assert!(naechste(&mut rx_nachbar).await.is_none());
}

// ---------------------------------------------------------------------------------------------
// Org-Ereignisse (LFH-734): andere Schirme sehen Liste und Kataloge ohne Refetch
// ---------------------------------------------------------------------------------------------

/// Schnappschuss eines Abonnenten des Org-Kanals, wie ihn die SSE-Route beim Aufbau nimmt.
async fn org_abonnent(
    pool: &sqlx::SqlitePool,
    benutzername: &str,
) -> lifeline_hub::live::org::OrgAbonnent {
    let b: lifeline_hub::auth::Benutzer =
        sqlx::query_as("SELECT * FROM benutzer WHERE benutzername = ?")
            .bind(benutzername)
            .fetch_one(pool)
            .await
            .unwrap();
    lifeline_hub::live::org::OrgAbonnent::aus(&b)
}

/// Welche Org-Ereignisse `wer` aus dem bisher Publizierten erhält, in Reihenfolge.
fn org_erreicht(
    rx: &mut tokio::sync::broadcast::Receiver<lifeline_hub::live::org::OrgNachricht>,
    wer: &[&lifeline_hub::live::org::OrgAbonnent],
) -> Vec<Vec<&'static str>> {
    let mut alle = Vec::new();
    while let Ok(n) = rx.try_recv() {
        alle.push(n);
    }
    wer.iter()
        .map(|a| {
            alle.iter()
                .filter(|n| a.sieht(n))
                .map(|n| n.event.as_str())
                .collect()
        })
        .collect()
}

/// Import, Neu-Import und Entfernen melden `einsatzliste` an die Leser des Demo-Einsatzes und
/// `stammdaten` an die eigene Organisation (Fahrzeuge, Personal, Material). Ein Mitglied des
/// alten Demo-Einsatzes erfährt auch dessen Entfernen, obwohl die Mitgliedschaft mit dem
/// Einsatz verschwindet. Eine fremde Organisation erfährt nichts.
#[tokio::test]
async fn import_neuimport_und_entfernen_melden_liste_und_stammdaten() {
    let (app, pool, live) = common::setup_mit_optionen_und_live(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let mitglied_id = common::benutzer_anlegen(&app, &admin, "mitglied", "keine").await;
    common::fremde_org_anlegen(
        &pool,
        "Fremd-Org",
        "fremdfk",
        "fremdfkpw1",
        "fuehrungskraft",
    )
    .await;
    let a = org_abonnent(&pool, "admin").await;
    let m = org_abonnent(&pool, "mitglied").await;
    let fremd = org_abonnent(&pool, "fremdfk").await;
    let mut rx = live.abonniere_org();

    let (status, v) = demo(&app, &admin, "POST", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::CREATED, "{v}");
    assert_eq!(
        org_erreicht(&mut rx, &[&a, &m, &fremd]),
        vec![
            vec!["einsatzliste", "stammdaten"],
            vec!["stammdaten"],
            vec![]
        ],
        "Import"
    );

    common::rolle_setzen(&app, &admin, einsatz_id(&v), mitglied_id, "beobachter").await;
    org_erreicht(&mut rx, &[]);
    let (status, v) = demo(&app, &admin, "POST", "/api/demo-data/starkregen/reimport").await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(
        org_erreicht(&mut rx, &[&a, &m, &fremd]),
        vec![
            vec!["einsatzliste", "einsatzliste", "stammdaten"],
            vec!["einsatzliste", "stammdaten"],
            vec![]
        ],
        "Neu-Import: alter und neuer Einsatz"
    );

    common::rolle_setzen(&app, &admin, einsatz_id(&v), mitglied_id, "beobachter").await;
    org_erreicht(&mut rx, &[]);
    let (status, v) = demo(&app, &admin, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(
        org_erreicht(&mut rx, &[&a, &m, &fremd]),
        vec![
            vec!["einsatzliste", "stammdaten"],
            vec!["einsatzliste", "stammdaten"],
            vec![]
        ],
        "Entfernen"
    );
}

/// Scheitert der Vorgang (409: nichts importiert), meldet er nichts.
#[tokio::test]
async fn abgelehntes_entfernen_meldet_nichts() {
    let (app, _pool, live) = common::setup_mit_optionen_und_live(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let mut rx = live.abonniere_org();
    let (status, _) = demo(&app, &admin, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert!(rx.try_recv().is_err());
}

/// Keine Wiederverwendung der Einsatz-ID: der Demo-Einsatz ist der jüngste (frische DB, kein
/// anderer Einsatz), wird entfernt, und der danach über `POST /api/incidents` angelegte echte
/// Einsatz liegt über seiner ID.
#[tokio::test]
async fn echter_einsatz_nach_dem_entfernen_hat_eine_groessere_id() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;

    let (_, v) = demo(&app, &admin, "POST", "/api/demo-data/starkregen").await;
    let demo_id = einsatz_id(&v);
    let hoechste: i64 = sqlx::query_scalar("SELECT MAX(id) FROM einsatz")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        hoechste, demo_id,
        "Vorbedingung: Demo-Einsatz ist der jüngste"
    );

    let (status, _) = demo(&app, &admin, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::OK);
    let echt = common::einsatz_anlegen(&app, &admin).await;
    assert!(
        echt > demo_id,
        "echt {echt} muss über dem Demo-Einsatz {demo_id} liegen"
    );
}

// ---------------------------------------------------------------------------------------------
// „DB wie vorher“
// ---------------------------------------------------------------------------------------------

/// Tabellen, die der Vergleich bewusst auslässt, als Präfix (`sqlite_*`, `etb_eintrag_fts*`)
/// oder als Name: SQLite-Verwaltung (auch `sqlite_sequence`), Migrationsbuch, die
/// Schattentabellen der Volltextsuche, Sitzungen und Anmeldeprotokoll, Benutzereinstellungen
/// und der Kopf als Historie. Das Präfix wird in Rust geprüft, nicht per `LIKE`: dort wäre `_`
/// ein Platzhalter.
const AUSNAHME_PRAEFIXE: &[&str] = &["sqlite_", "etb_eintrag_fts"];
const AUSNAHMEN: &[&str] = &[
    "_sqlx_migrations",
    "session",
    "auth_audit",
    "benutzer_einstellungen",
    "demo_import",
    // Änderungslog der Stammdaten-Verteilung (LLH-1493): wächst nur, auch beim Entfernen; ein
    // gekoppelter ELW sieht so, dass die Demo-Zeilen wieder weg sind.
    "stammdaten_aenderung",
];

/// Das Bild aller Nutzdatentabellen: die Tabellenliste aus dem Schema **entdeckt**, nicht
/// aufgezählt, damit eine künftige Tabelle ohne Nachtrag mitgeprüft wird.
async fn db_bild(pool: &sqlx::SqlitePool) -> Vec<(String, Vec<String>)> {
    let tabellen: Vec<String> =
        sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
            .fetch_all(pool)
            .await
            .unwrap();
    let mut bild = Vec::new();
    for t in tabellen {
        if AUSNAHME_PRAEFIXE.iter().any(|p| t.starts_with(p)) || AUSNAHMEN.contains(&t.as_str()) {
            continue;
        }
        let zeilen = tabellen_zeilen(pool, &t).await;
        bild.push((t, zeilen));
    }
    bild
}

/// Ein echter Nachbar-Einsatz mit ETB, Person und disponierten echten Stammdaten, per HTTP.
/// Dazu je Art eine freie Stammdatenzeile mit der Kennung eines Demo-Datensatzes: der Import
/// benutzt sie mit („mitbenutzt“), ohne sie zu markieren — die wahrscheinlichste Stelle, an der
/// ein Import Spuren hinterließe (Disposition, FMS-Status an der Stammdatenzeile).
async fn nachbar_mit_stammdaten(app: &axum::Router, admin: &str) {
    let e = common::einsatz_anlegen(app, admin).await;
    let post = |pfad: String, body: String| async move {
        let (status, v) = common::anfrage(app, "POST", &pfad, admin, Some(&body)).await;
        assert!(status.is_success(), "POST {pfad}: {status} {v}");
        v
    };
    let fz = post(
        "/api/vehicles".into(),
        r#"{"funkrufname":"Nachbar 44-1","kennzeichen":"XX-NB 1"}"#.into(),
    )
    .await;
    post(
        format!("/api/incidents/{e}/vehicles"),
        format!(r#"{{"fahrzeug_id":{}}}"#, fz["id"]),
    )
    .await;
    let pers = post(
        "/api/personnel".into(),
        r#"{"name":"Nachbar Person"}"#.into(),
    )
    .await;
    post(
        format!("/api/incidents/{e}/personnel"),
        format!(r#"{{"personal_id":{}}}"#, pers["id"]),
    )
    .await;
    let mat = post(
        "/api/material".into(),
        r#"{"bezeichnung":"Nachbar-Decke","kategorie":"Betreuung","art":"verbrauchsgut"}"#.into(),
    )
    .await;
    post(
        format!("/api/incidents/{e}/material"),
        format!(r#"{{"material_id":{},"menge":5}}"#, mat["id"]),
    )
    .await;
    post(
        format!("/api/incidents/{e}/etb"),
        r#"{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Lage im Nachbar-Einsatz"}"#.into(),
    )
    .await;
    post(
        format!("/api/incidents/{e}/persons"),
        r#"{"name":"Muster","vorname":"Max"}"#.into(),
    )
    .await;

    // Freie Zeilen mit Demo-Kennung: mitbenutzt statt angelegt.
    post(
        "/api/vehicles".into(),
        r#"{"funkrufname":"Musterstadt 11-1","kennzeichen":"XX-MS 11"}"#.into(),
    )
    .await;
    post(
        "/api/personnel".into(),
        r#"{"name":"Vorhandene Person","personalnummer":"DEMO-P-001"}"#.into(),
    )
    .await;
    post(
        "/api/material".into(),
        r#"{"bezeichnung":"Vorhandenes Material","kategorie":"Betreuung","bestandsnummer":"DEMO-M-001"}"#
            .into(),
    )
    .await;
    let (status, typen) = common::anfrage(app, "GET", "/api/unit-types", admin, None).await;
    assert!(status.is_success(), "GET /api/unit-types: {status} {typen}");
    let zug = typen
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["label"] == "Zug")
        .expect("Einheitstyp Zug der Startliste")["id"]
        .clone();
    post(
        "/api/unit-templates".into(),
        format!(r#"{{"name":"Sanitätszug Musterstadt","typ_id":{zug}}}"#),
    )
    .await;
    // LLH-1122: das Szenario-Schichtmodell gibt es schon, der Import benutzt es mit.
    post(
        "/api/shift-models".into(),
        r#"{"bezeichnung":"12-h-Schicht Hochwasser","typ":"rhythmus","rhythmus_minuten":720}"#
            .into(),
    )
    .await;
    // ADR-0174: eine Qualifikation und einen Einheitenstatus, die die Übungslage mitbringt,
    // gibt es schon; der Import benutzt sie mit und lässt sie beim Entfernen stehen.
    post(
        "/api/qualifications".into(),
        r#"{"label":"Rettungshundeführer","sortier":500}"#.into(),
    )
    .await;
    post(
        "/api/vehicle-statuses".into(),
        r#"{"label":"Suche","kategorie":"gebunden"}"#.into(),
    )
    .await;
    // LLH-2579: den Zeichenbegriff „GW-San“ der Übungslage gibt es schon; der Import benutzt
    // ihn unverändert mit und lässt ihn beim Entfernen stehen.
    post(
        "/api/symbol-terms".into(),
        serde_json::json!({
            "kuerzel": "GW-San",
            "name": "Gerätewagen Sanität",
            "suchwoerter": [],
            "zeichen_spec": r#"{"v":1,"spec":{"bodyMarks":["medical-service"],"bodyVariant":"plain-wheel-pair","kind":"vehicle-land","organization":"hilfsorganisation"}}"#,
        })
        .to_string(),
    )
    .await;
    // LLH-2716: das Beispiel-Drehbuch der Übungslage gibt es schon (gleicher Titel); der Import
    // benutzt es unverändert mit und lässt es beim Entfernen stehen.
    post(
        "/api/exercise-scripts".into(),
        serde_json::json!({
            "format": "lifeline-hub/drehbuch",
            "version": 1,
            "title": "Starkregen Musterstadt – Abend der Pegelspitze",
            "cast": [{ "role": "Leitstelle", "kind": "leitstelle" }],
            "injects": [],
        })
        .to_string(),
    )
    .await;
}

/// Stand vor dem Import: nach Import und Entfernen tragen alle Nutzdatentabellen dieselben
/// Zeilen wie vorher. Der Stand „vorher“ entsteht nach Anmeldung und Aufbau; zwischen den
/// Bildern laufen nur die zwei Demo-Aufrufe.
#[tokio::test]
async fn import_entfernen_stellt_den_stand_wieder_her() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    nachbar_mit_stammdaten(&app, &admin).await;

    let vorher = db_bild(&pool).await;
    assert!(
        vorher.iter().any(|(t, _)| t == "einsatz") && vorher.len() > 50,
        "Tabellen entdeckt: {}",
        vorher.len()
    );

    let (status, importiert) = demo(&app, &admin, "POST", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::CREATED, "{importiert}");
    for zeile in importiert["bericht"]["je_art"].as_array().unwrap() {
        if zeile["art"] == "planung" || zeile["art"] == "konto" {
            continue; // Die Lage „Starkregen“ plant nichts vor; Übungskonten nur mit Häkchen.
        }
        assert_eq!(
            zeile["mitbenutzt"], 1,
            "je Art genau die eine freie Zeile: {zeile}"
        );
    }
    let (status, entfernt) = demo(&app, &admin, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::OK, "{entfernt}");
    for zeile in entfernt["bericht"]["je_art"].as_array().unwrap() {
        assert_eq!(zeile["behalten"], 0, "{zeile}");
    }

    let nachher = db_bild(&pool).await;
    let namen = |b: &[(String, Vec<String>)]| b.iter().map(|(t, _)| t.clone()).collect::<Vec<_>>();
    assert_eq!(namen(&nachher), namen(&vorher), "dieselben Tabellen");
    let abweichend: Vec<String> = vorher
        .iter()
        .zip(&nachher)
        .filter(|((_, v), (_, n))| v != n)
        .map(|((t, v), (_, n))| {
            let nur_vorher: Vec<&String> = v.iter().filter(|z| !n.contains(z)).take(3).collect();
            let nur_nachher: Vec<&String> = n.iter().filter(|z| !v.contains(z)).take(3).collect();
            format!("{t}: vorher {} / nachher {} Zeilen; nur vorher {nur_vorher:?}; nur nachher {nur_nachher:?}", v.len(), n.len())
        })
        .collect();
    assert!(
        abweichend.is_empty(),
        "abweichende Tabellen:\n{}",
        abweichend.join("\n")
    );
}

// ---------------------------------------------------------------------------------------------
// Dauer von Import und Neu-Import
// ---------------------------------------------------------------------------------------------

const MESSLAEUFE: usize = 9;

fn median_ms(mut werte: Vec<std::time::Duration>) -> f64 {
    werte.sort();
    werte[werte.len() / 2].as_secs_f64() * 1000.0
}

/// Misst je [`MESSLAEUFE`] Läufe `POST /api/demo-data` (auf leerem Stand) und
/// `POST /api/demo-data/{lage}/reimport` (auf aktivem Import) über HTTP, samt Routing und Auth. Die Dauer
/// von `/reimport` ist die obere Schranke dafür, wie lange der Vorgang die Schreibsperre hält.
async fn messen(app: &axum::Router, admin: &str) -> (f64, f64) {
    let mut import = Vec::new();
    for _ in 0..MESSLAEUFE {
        let t = std::time::Instant::now();
        let (status, v) = demo(app, admin, "POST", "/api/demo-data/starkregen").await;
        import.push(t.elapsed());
        assert_eq!(status, StatusCode::CREATED, "{v}");
        let (status, v) = demo(app, admin, "DELETE", "/api/demo-data/starkregen").await;
        assert_eq!(status, StatusCode::OK, "{v}");
    }
    let (status, v) = demo(app, admin, "POST", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::CREATED, "{v}");
    let mut neu = Vec::new();
    for _ in 0..MESSLAEUFE {
        let t = std::time::Instant::now();
        let (status, v) = demo(app, admin, "POST", "/api/demo-data/starkregen/reimport").await;
        neu.push(t.elapsed());
        assert_eq!(status, StatusCode::OK, "{v}");
    }
    (median_ms(import), median_ms(neu))
}

/// Messung, kein Gate: eine Millisekunden-Schranke wäre auf geteilter CI-Hardware ein Würfel.
/// Aufruf: `cargo test --test demo_daten dauer_import_und_neu_import -- --ignored --nocapture`
/// (`--release` für Produktionsnähe). Gemessen gegen den In-Memory-Test-Pool (eine Verbindung,
/// kein WAL) und gegen `db::test_pool_datei()` (Datei, WAL, fünf Verbindungen).
#[tokio::test]
#[ignore = "Messung für design.md D11(c), kein Gate"]
async fn dauer_import_und_neu_import() {
    let (app, _pool, _live) = common::setup_mit_optionen_und_live(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let (import, neu) = messen(&app, &admin).await;
    eprintln!(
        "Demo-Dauer In-Memory (Median aus {MESSLAEUFE}): Import {import:.1} ms, Neu-Import {neu:.1} ms"
    );

    let (_dir, pool) = lifeline_hub::db::test_pool_datei().await;
    let (app, _pool, _live) = common::setup_mit_optionen_auf(pool, AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let (import, neu) = messen(&app, &admin).await;
    eprintln!(
        "Demo-Dauer Datei/WAL (Median aus {MESSLAEUFE}): Import {import:.1} ms, Neu-Import {neu:.1} ms"
    );
}

// ---------------------------------------------------------------------------------------------
// Übungskonten per Häkchen (LLH-2316, ADR-0164)
// ---------------------------------------------------------------------------------------------

/// Schreibanfrage mit JSON-Body; liefert Status, `cache-control` und Body.
async fn mit_body(
    app: &axum::Router,
    cookie: &str,
    methode: &str,
    pfad: &str,
    body: &str,
) -> (StatusCode, Option<String>, Value) {
    let req = Request::builder()
        .method(methode)
        .uri(pfad)
        .header(header::COOKIE, cookie.to_string())
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let cache = resp
        .headers()
        .get(header::CACHE_CONTROL)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    (
        status,
        cache,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

const MIT_KONTEN: &str = r#"{"uebungskonten":true}"#;

async fn passwort_anmeldung_aus(pool: &sqlx::SqlitePool) {
    sqlx::query(
        "INSERT INTO auth_provider (id, aktiviert) VALUES ('passwort', 0) \
         ON CONFLICT(id) DO UPDATE SET aktiviert = 0",
    )
    .execute(pool)
    .await
    .unwrap();
}

async fn mitglieder_anzahl(app: &axum::Router, cookie: &str, einsatz: i64) -> usize {
    let (status, v) = common::anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/members"),
        cookie,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{v}");
    v.as_array()
        .unwrap_or_else(|| panic!("keine Liste: {v}"))
        .len()
}

async fn uebungskonten_aktiv(pool: &sqlx::SqlitePool) -> Vec<(String, i64)> {
    sqlx::query_as(
        "SELECT benutzername, aktiv FROM benutzer WHERE benutzername LIKE 'uebung-%' ORDER BY id",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

/// Die Einmalpasswörter stehen nur in der Antwort (no-store): nicht im Status, nicht im
/// gespeicherten Bericht, nicht in der Admin-Spur. Beide Konten sind Mitglied, und die erste
/// Anmeldung verlangt ein neues Passwort.
#[tokio::test]
async fn import_mit_uebungskonten_nennt_passwoerter_nur_in_der_antwort() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let org = org_von(&pool, "admin").await;

    let (status, cache, v) = mit_body(
        &app,
        &admin,
        "POST",
        "/api/demo-data/starkregen",
        MIT_KONTEN,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{v}");
    assert_eq!(cache.as_deref(), Some("no-store"));
    let zugaenge = v["uebungskonten"].as_array().expect("uebungskonten");
    assert_eq!(zugaenge.len(), 2, "{v}");
    let namen: Vec<&str> = zugaenge
        .iter()
        .map(|z| z["benutzername"].as_str().unwrap())
        .collect();
    assert_eq!(
        namen,
        vec![
            format!("uebung-fuehrung-starkregen-{org}"),
            format!("uebung-mitarbeit-starkregen-{org}")
        ]
    );
    assert_eq!(zugaenge[0]["rolle"], "fuehrung");
    assert_eq!(zugaenge[0]["anzeigename"], "Übung Führung (Starkregen)");
    let passwoerter: Vec<String> = zugaenge
        .iter()
        .map(|z| z["einmalpasswort"].as_str().unwrap().to_string())
        .collect();
    assert!(passwoerter.iter().all(|p| p.len() >= 12), "{passwoerter:?}");
    assert_ne!(passwoerter[0], passwoerter[1]);
    // Der Rest der Antwort ist der Status wie bisher.
    assert_eq!(lage(&v, "starkregen")["importiert"], true);

    let status_json = status_lesen_roh(&app, &admin).await.to_string();
    let berichte: Vec<String> = sqlx::query_scalar("SELECT bericht FROM demo_import")
        .fetch_all(&pool)
        .await
        .unwrap();
    let spur: Vec<String> =
        sqlx::query_scalar("SELECT COALESCE(detail, '') || ziel FROM admin_audit")
            .fetch_all(&pool)
            .await
            .unwrap();
    for p in &passwoerter {
        assert!(!status_json.contains(p.as_str()), "Passwort im Status");
        assert!(
            berichte.iter().all(|b| !b.contains(p.as_str())),
            "im Bericht"
        );
        assert!(spur.iter().all(|s| !s.contains(p.as_str())), "in der Spur");
    }
    let konto = lage(&v, "starkregen")["bericht"]["je_art"]
        .as_array()
        .unwrap()
        .iter()
        .find(|z| z["art"] == "konto")
        .cloned()
        .expect("Zeile konto");
    assert_eq!(konto["angelegt"], 2, "{konto}");

    let einsatz = einsatz_id(lage(&v, "starkregen"));
    assert_eq!(mitglieder_anzahl(&app, &admin, einsatz).await, 3);

    let (status, anmeldung) = common::anfrage(
        &app,
        "POST",
        "/api/auth/login",
        "",
        Some(
            &serde_json::json!({"benutzername": namen[0], "passwort": passwoerter[0]}).to_string(),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{anmeldung}");
    assert_eq!(
        anmeldung,
        serde_json::json!({"passwort_wechsel_erforderlich": true})
    );
}

/// Ohne Body bleibt alles wie bisher: keine Konten, nur der Admin ist Mitglied.
#[tokio::test]
async fn import_ohne_body_bleibt_wie_bisher() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;

    let (status, v) =
        common::anfrage(&app, "POST", "/api/demo-data/starkregen", &admin, None).await;
    assert_eq!(status, StatusCode::CREATED, "{v}");
    assert_eq!(v["uebungskonten"], serde_json::json!([]), "{v}");
    let einsatz = einsatz_id(lage(&v, "starkregen"));
    assert_eq!(mitglieder_anzahl(&app, &admin, einsatz).await, 1);
    assert!(uebungskonten_aktiv(&pool).await.is_empty());
}

/// Ohne Anmeldung mit Passwort gibt es keine Übungskonten: 403, und die Lage bleibt
/// unimportiert.
#[tokio::test]
async fn uebungskonten_ohne_passwort_anmeldung_abgelehnt() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    passwort_anmeldung_aus(&pool).await;

    let (status, _, v) = mit_body(
        &app,
        &admin,
        "POST",
        "/api/demo-data/starkregen",
        MIT_KONTEN,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(aktive_koepfe(&pool, org_von(&pool, "admin").await).await, 0);
    assert!(uebungskonten_aktiv(&pool).await.is_empty());
}

/// Scheitert der Import nach dem Hashen (hier beim Markieren eines Kontos), bleibt nichts
/// zurück: kein Konto, keine Spur, kein Kopf.
#[tokio::test]
async fn import_scheitert_nach_dem_hashen_ohne_spuren() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    sqlx::query(
        "CREATE TRIGGER test_konto_nicht_markieren BEFORE INSERT ON demo_herkunft \
         WHEN NEW.tabelle = 'konto' \
         BEGIN SELECT RAISE(ABORT, 'Testfehler: Konto markieren'); END",
    )
    .execute(&pool)
    .await
    .unwrap();
    let vorher = db_bild(&pool).await;

    let (status, _, v) = mit_body(
        &app,
        &admin,
        "POST",
        "/api/demo-data/starkregen",
        MIT_KONTEN,
    )
    .await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "{v}");
    assert_eq!(db_bild(&pool).await, vorher, "keine Spuren");
    assert_eq!(aktive_koepfe(&pool, org_von(&pool, "admin").await).await, 0);
}

/// Entfernen braucht keine Anmeldung mit Passwort: die Konten werden deaktiviert, auch wenn
/// der Provider inzwischen aus ist.
#[tokio::test]
async fn entfernen_geht_auch_ohne_passwort_anmeldung() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let (status, _, v) = mit_body(
        &app,
        &admin,
        "POST",
        "/api/demo-data/starkregen",
        MIT_KONTEN,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{v}");
    passwort_anmeldung_aus(&pool).await;

    let (status, v) = demo(&app, &admin, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert!(uebungskonten_aktiv(&pool)
        .await
        .iter()
        .all(|(_, aktiv)| *aktiv == 0));
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM admin_audit WHERE aktion = 'benutzer_deaktiviert'"
        )
        .fetch_one(&pool)
        .await
        .unwrap(),
        2
    );
}

/// Import mit Konten und Entfernen: der Stand ist der alte bis auf die zwei deaktivierten
/// Konten, ihre Marken und die Admin-Spur (D12).
#[tokio::test]
async fn import_mit_konten_entfernen_laesst_nur_deaktivierte_konten() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    nachbar_mit_stammdaten(&app, &admin).await;
    let vorher = db_bild(&pool).await;

    let (status, _, v) = mit_body(
        &app,
        &admin,
        "POST",
        "/api/demo-data/starkregen",
        MIT_KONTEN,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{v}");
    let (status, v) = demo(&app, &admin, "DELETE", "/api/demo-data/starkregen").await;
    assert_eq!(status, StatusCode::OK, "{v}");
    let konto = v["bericht"]["je_art"]
        .as_array()
        .unwrap()
        .iter()
        .find(|z| z["art"] == "konto")
        .cloned()
        .expect("Zeile konto");
    assert_eq!(konto["entfernt"], 2, "{konto}");

    let nachher = db_bild(&pool).await;
    let abweichend: Vec<&str> = vorher
        .iter()
        .zip(&nachher)
        .filter(|((_, v), (_, n))| v != n)
        .map(|((t, _), _)| t.as_str())
        .collect();
    assert_eq!(abweichend, vec!["admin_audit", "benutzer", "demo_herkunft"]);
    for (tabelle, zeilen) in &nachher {
        let alt = &vorher.iter().find(|(t, _)| t == tabelle).unwrap().1;
        let neu: Vec<&String> = zeilen.iter().filter(|z| !alt.contains(z)).collect();
        let weg: Vec<&String> = alt.iter().filter(|z| !zeilen.contains(z)).collect();
        match tabelle.as_str() {
            "benutzer" | "demo_herkunft" => {
                assert_eq!(neu.len(), 2, "{tabelle}: {neu:?}");
                assert!(weg.is_empty(), "{tabelle}: {weg:?}");
            }
            "admin_audit" => assert!(weg.is_empty()),
            _ => {}
        }
    }
    assert_eq!(
        uebungskonten_aktiv(&pool)
            .await
            .iter()
            .map(|(_, a)| *a)
            .collect::<Vec<_>>(),
        vec![0, 0]
    );
}

/// Die Benutzerliste markiert Übungskonten als Demo; echte Konten nicht (LLH-2316).
#[tokio::test]
async fn liste_zeigt_uebungskonten_als_demo() {
    let (app, _pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let (status, _, v) = mit_body(
        &app,
        &admin,
        "POST",
        "/api/demo-data/starkregen",
        MIT_KONTEN,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{v}");

    let (status, liste) = common::anfrage(&app, "GET", "/api/users", &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{liste}");
    let marken: Vec<(String, bool)> = liste
        .as_array()
        .unwrap_or_else(|| panic!("keine Liste: {liste}"))
        .iter()
        .map(|b| {
            (
                b["benutzername"].as_str().unwrap().to_string(),
                b["ist_demo"]
                    .as_bool()
                    .unwrap_or_else(|| panic!("ist_demo fehlt: {b}")),
            )
        })
        .collect();
    for (name, demo) in &marken {
        assert_eq!(*demo, name.starts_with("uebung-"), "{name}");
    }
    assert_eq!(marken.iter().filter(|(_, d)| *d).count(), 2, "{marken:?}");
}

/// Neu importieren mit Häkchen über HTTP (Final-Review LLH-2497, Review Focus 1): no-store,
/// neue Passwörter, die Sitzung des vorigen Übenden endet, sein Passwort und sein Passkey taugen
/// nicht mehr, das neue Passwort verlangt den Wechsel, der Schalter für die neue Oberfläche ist aus.
#[tokio::test]
async fn neu_import_mit_uebungskonten_gibt_die_konten_frisch_heraus() {
    let (app, pool) = common::setup_mit_optionen(AN).await;
    let admin = common::login_cookie(&app, "admin", "startpw12").await;
    let (status, _, erst) = mit_body(
        &app,
        &admin,
        "POST",
        "/api/demo-data/starkregen",
        MIT_KONTEN,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{erst}");
    let name = erst["uebungskonten"][1]["benutzername"]
        .as_str()
        .unwrap()
        .to_string();
    let altes_passwort = erst["uebungskonten"][1]["einmalpasswort"]
        .as_str()
        .unwrap()
        .to_string();
    // Der vorige Übende hat sein Passwort gewechselt, ist angemeldet und hat einen Passkey.
    sqlx::query("UPDATE benutzer SET passwort_wechsel_pflicht = 0 WHERE benutzername = ?")
        .bind(&name)
        .execute(&pool)
        .await
        .unwrap();
    let uebender = common::login_cookie(&app, &name, &altes_passwort).await;
    sqlx::query(
        "INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key) \
         SELECT id, x'0102', x'0304' FROM benutzer WHERE benutzername = ?",
    )
    .bind(&name)
    .execute(&pool)
    .await
    .unwrap();
    // Für den vorigen Übenden war die neue Oberfläche vorgemerkt.
    sqlx::query("UPDATE benutzer SET neue_oberflaeche = 1 WHERE benutzername = ?")
        .bind(&name)
        .execute(&pool)
        .await
        .unwrap();

    let (status, cache, neu) = mit_body(
        &app,
        &admin,
        "POST",
        "/api/demo-data/starkregen/reimport",
        MIT_KONTEN,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{neu}");
    assert_eq!(cache.as_deref(), Some("no-store"));
    assert_eq!(neu["uebungskonten"][1]["benutzername"], name.as_str());
    let neues_passwort = neu["uebungskonten"][1]["einmalpasswort"].as_str().unwrap();
    assert_ne!(neues_passwort, altes_passwort);

    let (status, _) = common::anfrage(&app, "GET", "/api/auth/me", &uebender, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "alte Sitzung beendet");
    let anmelden = |passwort: String| {
        let app = app.clone();
        let name = name.clone();
        async move {
            common::anfrage(
                &app,
                "POST",
                "/api/auth/login",
                "",
                Some(&serde_json::json!({"benutzername": name, "passwort": passwort}).to_string()),
            )
            .await
        }
    };
    let (status, _) = anmelden(altes_passwort.clone()).await;
    assert_eq!(
        status,
        StatusCode::UNAUTHORIZED,
        "altes Passwort taugt nicht mehr"
    );
    let (status, v) = anmelden(neues_passwort.to_string()).await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(
        v,
        serde_json::json!({"passwort_wechsel_erforderlich": true})
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM webauthn_credential w JOIN benutzer b ON b.id = w.benutzer_id \
             WHERE b.benutzername = ?"
        )
        .bind(&name)
        .fetch_one(&pool)
        .await
        .unwrap(),
        0,
        "der Passkey des vorigen Übenden ist weg"
    );
    assert!(
        !sqlx::query_scalar::<_, bool>(
            "SELECT neue_oberflaeche FROM benutzer WHERE benutzername = ?"
        )
        .bind(&name)
        .fetch_one(&pool)
        .await
        .unwrap(),
        "die nächste Person beginnt mit der gewohnten Oberfläche"
    );
    for aktion in ["benutzer_deaktiviert", "benutzer_reaktiviert"] {
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM admin_audit WHERE aktion = ?")
                .bind(aktion)
                .fetch_one(&pool)
                .await
                .unwrap(),
            2,
            "{aktion}"
        );
    }
}
