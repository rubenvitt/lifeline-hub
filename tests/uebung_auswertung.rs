//! Auswertung der Übung (LLH-2724, ADR-0205): je Einlage Eingang, Erfassen, Sichten, Erledigen
//! und erwartete Reaktionen; Zuordnung und Handsetzung durch die Regie; Rechte, Spiegel und
//! Abschluss; keine Namen der Übenden in der Antwort.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use serde_json::{json, Value};
use tower::ServiceExt;

use crate::common::{
    anfrage, anfrage_json, benutzer_anlegen, einheit_bilden, login_cookie, rolle_setzen,
    setup_mit_pool_und_live,
};

/// Drei Einlagen: digital von der UHS, Funk vom Sanitätszug (Sprechzettel), Telefon von der
/// Polizei; jede mit erwarteten Reaktionen.
fn drehbuch() -> Value {
    json!({
        "format": "lifeline-hub/drehbuch",
        "version": 1,
        "title": "Starkregen Musterstadt – Auswertung",
        "cast": [
            { "role": "UHS 1", "kind": "uhs" },
            { "role": "Sanitätszug", "kind": "einheit" }
        ],
        "injects": [
            { "at_ms": 0, "channel": "digital", "from": { "role": "UHS 1" },
              "text": "UHS 1: Betrieb aufgenommen.", "expect": ["etb", "meldung"] },
            { "at_ms": 60000, "channel": "funk", "from": { "role": "Sanitätszug" },
              "text": "Sanitätszug: Kellerweg erreicht.", "expect": ["meldung", "auftrag"] },
            { "at_ms": 120000, "channel": "telefon", "from": { "name": "Polizei" },
              "text": "Polizei: Brücke Bahnhofstraße gesperrt.", "expect": ["nachforderung"] }
        ]
    })
}

/// Anzeigename der übenden Kraft; er darf nirgends in der Auswertung stehen.
const UEBENDE: &str = "kraft_ohne_regie";

struct Lage {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    admin: String,
    kraft: String,
    einsatz: i64,
}

impl Lage {
    async fn regie(&self, rest: &str) -> StatusCode {
        let pfad = format!("/api/incidents/{}/exercise{rest}", self.einsatz);
        anfrage_json(&self.app, "POST", &pfad, &self.admin, None)
            .await
            .0
    }

    fn pfad(&self, uid: i64, rest: &str) -> String {
        format!(
            "/api/incidents/{}/exercises/{uid}/evaluation{rest}",
            self.einsatz
        )
    }

    async fn auswertung(&self, uid: i64) -> Value {
        let (s, v) = anfrage(&self.app, "GET", &self.pfad(uid, ""), &self.admin, None).await;
        assert_eq!(s, StatusCode::OK, "{v}");
        v
    }

    async fn put(&self, uid: i64, rest: &str, body: Value) -> (StatusCode, Value) {
        anfrage_json(
            &self.app,
            "PUT",
            &self.pfad(uid, rest),
            &self.admin,
            Some(&body),
        )
        .await
    }

    /// Eine Meldung der übenden Kraft.
    async fn meldung(&self, absender: &str, inhalt: &str) -> i64 {
        let (s, v) = anfrage_json(
            &self.app,
            "POST",
            &format!("/api/incidents/{}/reports", self.einsatz),
            &self.kraft,
            Some(
                &json!({"absender": absender, "meldeweg": "funk", "inhalt": inhalt,
                         "ereigniszeit": "2026-12-29 18:00:00"}),
            ),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v["id"].as_i64().unwrap()
    }

    async fn status(&self, meldung: i64, status: &str) {
        let (s, v) = anfrage_json(
            &self.app,
            "POST",
            &format!("/api/incidents/{}/reports/{meldung}/status", self.einsatz),
            &self.kraft,
            Some(&json!({ "status": status })),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
    }
}

async fn lage() -> Lage {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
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
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/exercise"),
        &admin,
        Some(&json!({"script_id": script, "cast": [
            {"role": "UHS 1", "uhs_id": uhs}, {"role": "Sanitätszug", "unit_id": zug}]})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let kraft_id = benutzer_anlegen(&app, &admin, UEBENDE, "keine").await;
    rolle_setzen(&app, &admin, einsatz, kraft_id, "fuehrungspersonal").await;
    let kraft = login_cookie(&app, UEBENDE, &format!("{UEBENDE}pw1")).await;
    Lage {
        app,
        pool,
        admin,
        kraft,
        einsatz,
    }
}

fn reaktion<'a>(einlage: &'a Value, art: &str) -> &'a Value {
    einlage["reactions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["kind"] == art)
        .unwrap_or_else(|| panic!("Reaktion {art} fehlt: {einlage}"))
}

#[tokio::test]
async fn auswertung_einlagen_vorschlag_regie_und_zusammenfassung() {
    let l = lage().await;
    assert_eq!(l.regie("/start").await, StatusCode::OK);
    assert_eq!(l.regie("/injects/1/play").await, StatusCode::OK);
    assert_eq!(l.regie("/injects/2/play").await, StatusCode::OK);

    // Die digitale Meldung der Einlage 1 sichten und erledigen die Übenden.
    let digital: i64 = sqlx::query_scalar(
        "SELECT meldung_id FROM uebung_einlage WHERE nr = 1 AND meldung_id IS NOT NULL",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    l.status(digital, "gesichtet").await;
    l.status(digital, "erledigt").await;
    // Den Funkspruch der Einlage 2 erfassen sie selbst (Absender passt, Groß/klein egal).
    let erfasst = l.meldung("sanitätszug", "Kellerweg erreicht").await;
    // Eine Meldung mit anderem Absender ist kein Vorschlag.
    l.meldung("Abschnitt Süd", "Lage ruhig").await;

    let (s, v) = anfrage(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/exercises", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v[0]["state"], "laeuft", "{v}");
    assert_eq!(v[0]["title"], "Starkregen Musterstadt – Auswertung");
    assert_eq!(v[0]["injects"], 3);
    let uid = v[0]["id"].as_i64().unwrap();

    let v = l.auswertung(uid).await;
    assert_eq!(v["editable"], true);
    assert_eq!(v["clock_exact"], true, "neue Übung mit Verlauf der Uhr");
    // Solange die Übung läuft, steht die offene Einlage nur in der Zahl.
    let einlagen = v["injects"].as_array().unwrap();
    assert_eq!(einlagen.len(), 2, "{v}");
    assert_eq!(v["summary"]["not_run"], 1);
    assert_eq!(v["summary"]["digital"], 1);
    assert_eq!(v["summary"]["read_out"], 1);

    let e1 = &einlagen[0];
    assert_eq!(e1["output"], "digital");
    assert_eq!(e1["from"], "UHS Festplatz");
    assert_eq!(e1["captured"]["source"], "digital");
    assert_eq!(e1["report"]["id"], digital);
    assert!(e1["seen"]["after_ms"].is_i64(), "{e1}");
    assert!(e1["done"]["after_ms"].is_i64(), "{e1}");
    assert_eq!(reaktion(e1, "meldung")["state"], "entfaellt");
    // Den ETB-Eintrag der digitalen Meldung hat höchstens der Trainingsmodus angelegt.
    assert_eq!(reaktion(e1, "etb")["state"], "offen");

    let e2 = &einlagen[1];
    assert_eq!(e2["output"], "sprechzettel");
    assert_eq!(e2["captured"]["source"], "regel");
    assert_eq!(e2["captured"]["record"]["id"], erfasst, "{e2}");
    assert_eq!(reaktion(e2, "meldung")["state"], "erfuellt");
    assert_eq!(reaktion(e2, "meldung")["proof"]["kind"], "meldung");
    assert_eq!(reaktion(e2, "auftrag")["state"], "offen");
    assert!(e2.get("seen").is_none(), "noch nicht gesichtet: {e2}");
    assert_eq!(
        v["summary"]["reactions_expected"], 3,
        "ohne „entfällt“: {v}"
    );
    assert_eq!(v["summary"]["reactions_met"], 1);
    assert_eq!(
        v["summary"]["open_items"], 1,
        "Einlage 2 ist nicht erledigt"
    );
    assert_eq!(v["summary"]["to_seen"]["count"], 1);
    assert_eq!(v["summary"]["to_seen"]["longest"][0]["inject_nr"], 1);
    let kandidaten = v["candidates"].as_array().unwrap();
    assert_eq!(kandidaten.len(), 2, "nur Meldungen der Übenden: {v}");
    assert_eq!(kandidaten[0]["inject_nr"], 2);
    // Kein Name der Übenden, an keiner Stelle.
    assert!(!v.to_string().contains(UEBENDE), "{v}");

    // Die Regie setzt „nicht erfasst“, dann wieder den Vorschlag.
    let (s, v) = l
        .put(uid, "/injects/2/captured", json!({"none": true}))
        .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let e2 = &v["injects"][1];
    assert_eq!(e2["captured"]["source"], "regie");
    assert!(e2["captured"].get("record").is_none(), "{e2}");
    assert_eq!(reaktion(e2, "meldung")["state"], "offen");
    let (s, v) = l.put(uid, "/injects/2/captured", json!({})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["injects"][1]["captured"]["source"], "regel");
    let (s, v) = l
        .put(uid, "/injects/2/captured", json!({"report_id": erfasst}))
        .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["injects"][1]["captured"]["source"], "regie");
    for (body, status) in [
        (
            json!({"report_id": erfasst, "none": true}),
            StatusCode::BAD_REQUEST,
        ),
        (
            json!({"report_id": digital}),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (
            json!({"report_id": 999_999}),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
    ] {
        let (s, v) = l.put(uid, "/injects/2/captured", body.clone()).await;
        assert_eq!(s, status, "{body}: {v}");
    }
    let (s, v) = l
        .put(uid, "/injects/1/captured", json!({"none": true}))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "digital: {v}");

    // Handsetzung mit Notiz; zurück zur Regel ohne `met`.
    let (s, v) = l
        .put(
            uid,
            "/injects/2/reactions/auftrag",
            json!({"met": true, "note": "mündlich erteilt"}),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let r = reaktion(&v["injects"][1], "auftrag");
    assert_eq!(
        (&r["state"], &r["source"]),
        (&json!("erfuellt"), &json!("regie"))
    );
    assert_eq!(r["note"], "mündlich erteilt");
    assert_eq!(v["summary"]["reactions_met"], 2);
    let (s, v) = l.put(uid, "/injects/2/reactions/auftrag", json!({})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(reaktion(&v["injects"][1], "auftrag")["source"], "regel");
    for (rest, status) in [
        (
            "/injects/2/reactions/nachforderung",
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (
            "/injects/3/reactions/nachforderung",
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        ("/injects/2/reactions/brieftaube", StatusCode::NOT_FOUND),
        ("/injects/9/reactions/auftrag", StatusCode::NOT_FOUND),
    ] {
        let (s, v) = l.put(uid, rest, json!({"met": true})).await;
        assert_eq!(s, status, "{rest}: {v}");
    }

    // Nach dem Ende steht auch die nie gelaufene Einlage da, ihre Reaktion entfällt.
    let pfad = format!("/api/incidents/{}/exercise/end", l.einsatz);
    let (s, _) = anfrage_json(&l.app, "POST", &pfad, &l.admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let v = l.auswertung(uid).await;
    assert_eq!(v["exercise"]["state"], "beendet");
    assert_eq!(v["injects"].as_array().unwrap().len(), 3);
    assert_eq!(v["injects"][2]["state"], "offen");
    assert_eq!(
        reaktion(&v["injects"][2], "nachforderung")["state"],
        "entfaellt"
    );
    assert!(!v.to_string().contains(UEBENDE), "{v}");
}

#[tokio::test]
async fn rechte_spiegel_und_abschluss() {
    let l = lage().await;
    assert_eq!(l.regie("/start").await, StatusCode::OK);
    assert_eq!(l.regie("/injects/2/play").await, StatusCode::OK);
    let uid: i64 = sqlx::query_scalar("SELECT id FROM uebung WHERE einsatz_id = ?")
        .bind(l.einsatz)
        .fetch_one(&l.pool)
        .await
        .unwrap();

    // Ohne „Übung leiten“ 403, lesend wie schreibend.
    for (methode, pfad, body) in [
        (
            "GET",
            format!("/api/incidents/{}/exercises", l.einsatz),
            None,
        ),
        ("GET", l.pfad(uid, ""), None),
        (
            "PUT",
            l.pfad(uid, "/injects/2/captured"),
            Some(json!({"none": true})),
        ),
        (
            "PUT",
            l.pfad(uid, "/injects/2/reactions/auftrag"),
            Some(json!({"met": true})),
        ),
    ] {
        let (s, v) = anfrage_json(&l.app, methode, &pfad, &l.kraft, body.as_ref()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{methode} {pfad}: {v}");
    }
    // Ein gekoppeltes Gerät liest die Auswertung nie.
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/devices", l.einsatz),
        &l.admin,
        Some(&json!({"ansicht": "lagemonitor", "bezeichnung": "Monitor Stab"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let code = v["code"]["code"].as_str().unwrap().to_string();
    let resp = l
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/devices/pair")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(json!({ "code": code }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let geraet = resp
        .headers()
        .get(header::SET_COOKIE)
        .map(|v| v.to_str().unwrap().split(';').next().unwrap().to_string())
        .unwrap();
    let (s, v) = anfrage(&l.app, "GET", &l.pfad(uid, ""), &geraet, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Gerät: {v}");

    // Fremde Übung 404.
    let (s, _) = anfrage(&l.app, "GET", &l.pfad(uid + 100, ""), &l.admin, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);

    // Realeinsatz: Schreiben 422.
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
        &format!("/api/incidents/{real}/exercises/{uid}/evaluation/injects/2/captured"),
        &l.admin,
        Some(&json!({"none": true})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");

    // Am Spiegel lesbar, Schreiben 409.
    sqlx::query("UPDATE einsatz SET spiegel = 1 WHERE id = ?")
        .bind(l.einsatz)
        .execute(&l.pool)
        .await
        .unwrap();
    assert_eq!(l.auswertung(uid).await["editable"], false);
    let (s, v) = l
        .put(uid, "/injects/2/captured", json!({"none": true}))
        .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    sqlx::query("UPDATE einsatz SET spiegel = 0 WHERE id = ?")
        .bind(l.einsatz)
        .execute(&l.pool)
        .await
        .unwrap();

    // Nach dem Abschluss des Einsatzes lesbar, Schreiben 409.
    let (s, v) = anfrage(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/close", l.einsatz),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let v = l.auswertung(uid).await;
    assert_eq!(v["editable"], false);
    assert_eq!(v["exercise"]["state"], "beendet");
    let (s, v) = l
        .put(uid, "/injects/2/captured", json!({"none": true}))
        .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
}
