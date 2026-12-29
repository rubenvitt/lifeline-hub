//! Regie des Trainingsmodus (LLH-2717, ADR-0205): Einlagen einspielen, überspringen, wieder
//! aufnehmen, Ausgabeweg, Selbstlauf und der Takt, der fällige digitale Einlagen zur Zeit einspielt.

use axum::http::StatusCode;
use chrono::{Duration, Utc};
use serde_json::{json, Value};

use crate::common::{
    anfrage, anfrage_json, benutzer_anlegen, einheit_bilden, login_cookie, rolle_setzen,
    setup_mit_pool_und_live, test_state,
};

/// Drei Einlagen: digital von der UHS sofort, Funk vom Sanitätszug nach einer Minute, Telefon von
/// der Polizei (freier Absender) nach zwei Minuten.
fn drehbuch() -> Value {
    json!({
        "format": "lifeline-hub/drehbuch",
        "version": 1,
        "title": "Starkregen Musterstadt – Probe",
        "cast": [
            { "role": "UHS 1", "kind": "uhs" },
            { "role": "Sanitätszug", "kind": "einheit" },
            { "role": "Leitstelle", "kind": "leitstelle" }
        ],
        "injects": [
            { "at_ms": 0, "channel": "digital", "from": { "role": "UHS 1" },
              "text": "UHS 1: Betrieb aufgenommen.", "expect": ["etb"] },
            { "at_ms": 60000, "channel": "funk", "from": { "role": "Sanitätszug" },
              "to": "Abschnitt Nord", "text": "Sanitätszug: Kellerweg erreicht.",
              "note": "Nur vorlesen" },
            { "at_ms": 120000, "channel": "telefon", "from": { "name": "Polizei" },
              "text": "Polizei: Brücke Bahnhofstraße gesperrt." }
        ]
    })
}

struct Lage {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    live: lifeline_hub::live::LiveHub,
    admin: String,
    einsatz: i64,
    zug: i64,
}

impl Lage {
    fn pfad(&self, rest: &str) -> String {
        format!("/api/incidents/{}/exercise{rest}", self.einsatz)
    }

    async fn post(&self, rest: &str, body: Option<&Value>) -> (StatusCode, Value) {
        anfrage_json(&self.app, "POST", &self.pfad(rest), &self.admin, body).await
    }

    async fn put(&self, rest: &str, body: &Value) -> (StatusCode, Value) {
        anfrage_json(&self.app, "PUT", &self.pfad(rest), &self.admin, Some(body)).await
    }

    async fn einlagen(&self) -> Value {
        let (s, v) = anfrage(&self.app, "GET", &self.pfad("/injects"), &self.admin, None).await;
        assert_eq!(s, StatusCode::OK, "{v}");
        v
    }

    async fn takt(&self, jetzt: chrono::DateTime<Utc>) -> usize {
        let state = test_state(&self.pool, &self.live);
        lifeline_hub::uebung::takt::tick_einmal(&state, &self.app, jetzt).await
    }

    async fn meldungen(&self) -> Vec<(String, String, String, String, String, String)> {
        sqlx::query_as(
            "SELECT m.absender, COALESCE(m.empfaenger, ''), m.meldeweg, m.inhalt, m.meldungsart, \
                    b.anzeigename \
             FROM meldung m JOIN benutzer b ON b.id = m.erfasst_von_id \
             WHERE m.einsatz_id = ? ORDER BY m.id",
        )
        .bind(self.einsatz)
        .fetch_all(&self.pool)
        .await
        .unwrap()
    }
}

/// Übungseinsatz mit UHS und Einheit, Übung mit dem Drehbuch vorbereitet.
async fn lage() -> Lage {
    let (app, pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, v) = anfrage(
        &app,
        "POST",
        "/api/exercise-scripts",
        &admin,
        Some(&drehbuch().to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let script = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/incidents",
        &admin,
        Some(&json!({"bezeichnung": "ÜBUNG – Starkregen Musterstadt", "einsatzart": "uebung"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let einsatz = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        &admin,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "UHS Festplatz"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let uhs = v["id"].as_i64().unwrap();
    let zug = einheit_bilden(&app, &admin, einsatz, "Sanitätszug Musterstadt").await;
    let lage = Lage {
        app,
        pool,
        live,
        admin,
        einsatz,
        zug,
    };
    let cast = json!({"script_id": script, "cast": [
        {"role": "UHS 1", "uhs_id": uhs}, {"role": "Sanitätszug", "unit_id": zug}]});
    let (s, v) = lage.post("", Some(&cast)).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    lage
}

fn zustaende(v: &Value) -> Vec<&str> {
    v["injects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["state"].as_str().unwrap())
        .collect()
}

#[tokio::test]
async fn einlagen_mit_vorgabe_der_ausgabe() {
    let l = lage().await;
    let v = l.einlagen().await;
    assert_eq!(v["self_run"], false);
    assert_eq!(zustaende(&v), ["offen", "offen", "offen"]);
    let ausgabe: Vec<&str> = v["injects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["output"].as_str().unwrap())
        .collect();
    assert_eq!(ausgabe, ["digital", "sprechzettel", "sprechzettel"]);
    assert_eq!(v["injects"][1]["note"], "Nur vorlesen");
    assert_eq!(v["injects"][2]["from"]["name"], "Polizei");
    // Vor dem Start spielt der Takt nichts und „Einspielen“ geht nicht.
    assert_eq!(l.takt(Utc::now()).await, 0);
    let (s, v) = l.post("/injects/1/play", None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    // Überspringen geht schon vorher.
    let (s, v) = l.post("/injects/3/skip", None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(zustaende(&v), ["offen", "offen", "uebersprungen"]);
}

#[tokio::test]
async fn takt_spielt_faellige_digitale_einlagen_genau_einmal() {
    let l = lage().await;
    assert_eq!(l.post("/start", None).await.0, StatusCode::OK);
    let jetzt = Utc::now();
    assert_eq!(l.takt(jetzt).await, 1);
    assert_eq!(l.takt(jetzt).await, 0, "zweiter Takt spielt nichts mehr");
    let m = l.meldungen().await;
    assert_eq!(m.len(), 1);
    let (absender, empfaenger, weg, inhalt, art, erfasser) = &m[0];
    assert_eq!(absender, "UHS Festplatz");
    assert_eq!(empfaenger, "Einsatzleitung");
    assert_eq!(weg, "sonstige");
    assert_eq!(inhalt, "UHS 1: Betrieb aufgenommen.");
    assert_eq!(art, "lagemeldung");
    assert_eq!(erfasser, "Übungsregie · gespielt");
    let v = l.einlagen().await;
    assert_eq!(v["injects"][0]["state"], "eingespielt");
    assert!(v["injects"][0]["report_id"].as_i64().is_some(), "{v}");
    assert_eq!(v["injects"][0]["report_no"], 1);

    // Der fällige Sprechzettel wartet auf die Regie, auch zwei Minuten später.
    assert_eq!(l.takt(jetzt + Duration::minutes(3)).await, 0);
    let v = l.einlagen().await;
    assert_eq!(zustaende(&v), ["eingespielt", "offen", "offen"]);

    // Auf digital gestellt, geht der Funkspruch beim nächsten Takt ein, mit Einheit als Absender.
    let (s, v) = l
        .put("/injects/2/output", &json!({"output": "digital"}))
        .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["injects"][1]["output"], "digital");
    assert_eq!(v["injects"][1]["output_choice"], "digital");
    assert_eq!(l.takt(jetzt + Duration::minutes(3)).await, 1);
    let einheit: Option<i64> = sqlx::query_scalar(
        "SELECT einheit_id FROM meldung WHERE einsatz_id = ? AND meldeweg = 'funk'",
    )
    .bind(l.einsatz)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(einheit, Some(l.zug));
    let m = l.meldungen().await;
    assert_eq!(m[1].1, "Abschnitt Nord");

    // Eingespielt lässt sich weder wieder aufnehmen noch umstellen noch erneut einspielen.
    for (pfad, body) in [
        ("/injects/2/reopen", None),
        ("/injects/2/play", None),
        ("/injects/2/skip", None),
    ] {
        let (s, v) = l.post(pfad, body).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{pfad}: {v}");
    }
    let (s, v) = l.put("/injects/2/output", &json!({"output": null})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");

    // Das Konto der Regie steht in keiner Personenliste.
    let sichtbar: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT COUNT(*) FROM benutzer b WHERE b.anzeigename = 'Übungsregie · gespielt' AND {}",
        lifeline_hub::geraet::repo::OHNE_GERAETEKONTEN
    )))
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(sichtbar, 0);
}

#[tokio::test]
async fn angehaltene_uhr_spielt_nichts_neustart_holt_nach() {
    let l = lage().await;
    assert_eq!(l.post("/start", None).await.0, StatusCode::OK);
    assert_eq!(l.post("/pause", None).await.0, StatusCode::OK);
    assert_eq!(l.takt(Utc::now() + Duration::minutes(5)).await, 0);
    assert!(l.meldungen().await.is_empty());
    assert_eq!(l.post("/resume", None).await.0, StatusCode::OK);
    // Ein neuer Router auf derselben Datenbank (Neustart) spielt nach, was fällig ist.
    let neu = lifeline_hub::app::build_router(test_state(&l.pool, &l.live));
    let state = test_state(&l.pool, &l.live);
    assert_eq!(
        lifeline_hub::uebung::takt::tick_einmal(&state, &neu, Utc::now()).await,
        1
    );
}

#[tokio::test]
async fn selbstlauf_spielt_alle_digital_in_reihenfolge() {
    let l = lage().await;
    let (s, v) = l.put("/self-run", &json!({"self_run": true})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["self_run"], true);
    assert!(v["injects"]
        .as_array()
        .unwrap()
        .iter()
        .all(|e| e["output"] == "digital"));
    assert_eq!(l.post("/start", None).await.0, StatusCode::OK);
    // Ein Sprung über alle drei Einlagen spielt sie beim nächsten Takt in Reihenfolge ein.
    let (s, v) = l
        .post("/jump", Some(&json!({"exercise_time_ms": 180000})))
        .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(l.takt(Utc::now()).await, 3);
    let m = l.meldungen().await;
    let absender: Vec<&str> = m.iter().map(|z| z.0.as_str()).collect();
    assert_eq!(
        absender,
        ["UHS Festplatz", "Sanitätszug Musterstadt", "Polizei"]
    );
    let richtung: Vec<String> =
        sqlx::query_scalar("SELECT richtung FROM meldung WHERE einsatz_id = ? ORDER BY id")
            .bind(l.einsatz)
            .fetch_all(&l.pool)
            .await
            .unwrap();
    assert_eq!(richtung, ["intern", "intern", "extern"]);
}

#[tokio::test]
async fn vorgelesen_ueberspringen_und_wieder_aufnehmen() {
    let l = lage().await;
    assert_eq!(l.post("/start", None).await.0, StatusCode::OK);
    // Sprechzettel: „Vorgelesen“ hält nur den Zeitpunkt fest, die App legt nichts an.
    let (s, v) = l.post("/injects/2/play", None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["injects"][1]["state"], "eingespielt");
    assert!(v["injects"][1]["done_at"].is_string(), "{v}");
    assert!(v["injects"][1]["done_exercise_time_ms"].is_i64(), "{v}");
    assert!(v["injects"][1].get("report_id").is_none(), "{v}");
    assert!(l.meldungen().await.is_empty());

    let (s, v) = l.post("/injects/3/skip", None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["injects"][2]["state"], "uebersprungen");
    let (s, v) = l.post("/injects/3/reopen", None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["injects"][2]["state"], "offen");
    assert!(v["injects"][2].get("done_at").is_none(), "{v}");
    let (s, v) = l.post("/injects/3/reopen", None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let (s, v) = l.post("/injects/99/play", None).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
}

#[tokio::test]
async fn zwei_klicks_zugleich_eine_meldung() {
    let l = lage().await;
    assert_eq!(l.post("/start", None).await.0, StatusCode::OK);
    let (a, b) = tokio::join!(
        l.post("/injects/1/play", None),
        l.post("/injects/1/play", None)
    );
    let mut status = [a.0, b.0];
    status.sort();
    assert_eq!(
        status,
        [StatusCode::OK, StatusCode::UNPROCESSABLE_ENTITY],
        "{a:?} {b:?}"
    );
    assert_eq!(l.takt(Utc::now()).await, 0);
    assert_eq!(l.meldungen().await.len(), 1);
}

#[tokio::test]
async fn sprung_zur_naechsten_einlage() {
    let l = lage().await;
    let (s, v) = l.post("/jump", Some(&json!({"to": "next_inject"}))).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "vorbereitet: {v}");
    assert_eq!(l.post("/start", None).await.0, StatusCode::OK);
    let (s, v) = l.post("/jump", Some(&json!({"to": "next_inject"}))).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["exercise_time_ms"], 60000);
    let (s, v) = l.post("/jump", Some(&json!({"to": "next_inject"}))).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["exercise_time_ms"], 120000);
    let (s, v) = l.post("/jump", Some(&json!({"to": "next_inject"}))).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    for body in [
        json!({}),
        json!({"to": "next_inject", "exercise_time_ms": 0}),
        json!({"to": "irgendwo"}),
    ] {
        let (s, v) = l.post("/jump", Some(&body)).await;
        assert!(s.is_client_error(), "{body}: {s} {v}");
    }
}

#[tokio::test]
async fn ohne_recht_403_realeinsatz_422() {
    let l = lage().await;
    let fp = benutzer_anlegen(&l.app, &l.admin, "fuehrung", "keine").await;
    rolle_setzen(&l.app, &l.admin, l.einsatz, fp, "fuehrungspersonal").await;
    let fuehrung = login_cookie(&l.app, "fuehrung", "fuehrungpw1").await;
    for (methode, rest, body) in [
        ("GET", "/injects", None),
        ("POST", "/injects/1/play", None),
        ("POST", "/injects/1/skip", None),
        ("POST", "/injects/1/reopen", None),
        (
            "PUT",
            "/injects/1/output",
            Some(json!({"output": "digital"})),
        ),
        ("PUT", "/self-run", Some(json!({"self_run": true}))),
    ] {
        let (s, v) = anfrage_json(&l.app, methode, &l.pfad(rest), &fuehrung, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{methode} {rest}: {v}");
    }

    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        "/api/incidents",
        &l.admin,
        Some(&json!({"bezeichnung": "Realeinsatz", "einsatzart": "realeinsatz"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let real = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &l.app,
        "PUT",
        &format!("/api/incidents/{real}/exercise/self-run"),
        &l.admin,
        Some(&json!({"self_run": true})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let (s, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{real}/exercise/injects"),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
}
