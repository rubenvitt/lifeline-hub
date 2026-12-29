//! Gespielte Einheit (LLH-2720, Trainingsmodus 6/11): Sie arbeitet durch den echten Router mit
//! den Rechten des Einheitengeräts. Ein Auftrag der Übenden wird quittiert, bearbeitet und als
//! vollzogen gemeldet, der Handstatus folgt; Rückmeldungen und Lagemeldungen sind Meldungen der
//! Einheit. Alles trägt die Marke `played_by`, und zwei gleiche Läufe laufen gleich.

use axum::http::StatusCode;
use chrono::{DateTime, Duration, TimeZone, Utc};
use serde_json::{json, Value};
use sqlx::SqlitePool;

use crate::common::{anfrage, anfrage_json, einheit_bilden, login_cookie, setup_mit_pool_und_live};
use lifeline_hub::uebung::spieler::modell::Standardmodelle;
use lifeline_hub::uebung::spieler::{takt_mit, TaktBericht};

fn bei(ms: i64) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 29, 12, 0, 0).unwrap() + Duration::milliseconds(ms)
}

const MIN: i64 = 60_000;

/// Übungseinsatz mit einer Einheit „Sanitätszug Musterstadt“ in der Rolle „Sanitätszug“ und den
/// Werten `modell`; die Übung läuft seit T+0. Liefert (Einsatz, Übung, Einheit).
async fn laufende_uebung(
    app: &axum::Router,
    pool: &SqlitePool,
    cookie: &str,
    titel: &str,
    modell: Value,
) -> (i64, i64, i64) {
    let drehbuch = json!({
        "version": 1,
        "format": "lifeline-hub/drehbuch",
        "title": titel,
        "seed": 4711,
        "injects": [],
        "cast": [{ "role": "Sanitätszug", "kind": "einheit", "model": modell }]
    });
    let (s, v) = anfrage(
        app,
        "POST",
        "/api/exercise-scripts",
        cookie,
        Some(&drehbuch.to_string()),
    )
    .await;
    assert!(s == StatusCode::CREATED || s == StatusCode::CONFLICT, "{v}");
    let script: i64 = sqlx::query_scalar(
        "SELECT id FROM uebung_drehbuch WHERE bezeichnung = ? ORDER BY id DESC LIMIT 1",
    )
    .bind(titel)
    .fetch_one(pool)
    .await
    .unwrap();
    let (s, v) = anfrage_json(
        app,
        "POST",
        "/api/incidents",
        cookie,
        Some(&json!({"bezeichnung": "ÜBUNG – Starkregen Musterstadt", "einsatzart": "uebung"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let einsatz = v["id"].as_i64().unwrap();
    let einheit = einheit_bilden(app, cookie, einsatz, "Sanitätszug Musterstadt").await;
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/exercise"),
        cookie,
        Some(&json!({
            "script_id": script,
            "cast": [{"role": "Sanitätszug", "unit_id": einheit}]
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/exercise/start"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let uebung: i64 = sqlx::query_scalar(
        "UPDATE uebung SET laeuft_seit = '2026-12-29 12:00:00.000', uebungszeit_ms = 0 \
         WHERE einsatz_id = ? RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    (einsatz, uebung, einheit)
}

async fn auftrag(app: &axum::Router, cookie: &str, einsatz: i64, einheit: i64, text: &str) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/tasks"),
        cookie,
        Some(&json!({
            "auftrag_text": text,
            "empfaenger": [{ "empfaenger_typ": "einheit", "einheit_id": einheit }]
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

/// Takte bis `bis_ms`, alle zehn Minuten Übungszeit (60 Schritte je Takt).
async fn takte_bis(
    app: &axum::Router,
    pool: &SqlitePool,
    uebung: i64,
    bis_ms: i64,
) -> Vec<TaktBericht> {
    let mut berichte = Vec::new();
    let mut t = 0;
    while t < bis_ms {
        t = (t + 10 * MIN).min(bis_ms);
        berichte.push(
            takt_mit(pool, app, uebung, bei(t), &Standardmodelle)
                .await
                .unwrap(),
        );
    }
    berichte
}

/// Was die Einheit geschrieben hat: (Übungszeit, Anlass, Status der Antwort), ohne die Sicht.
fn geschrieben(berichte: &[TaktBericht]) -> Vec<(i64, String, u16)> {
    berichte
        .iter()
        .flat_map(|b| b.handlungen.iter())
        .filter(|a| !a.handlung.anlass.starts_with("sicht_"))
        .map(|a| (a.uebungszeit_ms, a.handlung.anlass.clone(), a.status))
        .collect()
}

async fn meldungen(app: &axum::Router, cookie: &str, einsatz: i64) -> Vec<Value> {
    let (s, v) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/reports"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v.as_array().cloned().unwrap_or_default()
}

/// Abnahme: Ein Auftrag der Übenden an die gespielte Einheit wird quittiert, bearbeitet und
/// vollzogen; Empfängerzeile, Auftrag und Handstatus tragen die Marke, der Statuswechsel steht mit
/// Marke im ETB. Ein zweiter Lauf auf gleichem Stand läuft gleich.
#[tokio::test]
async fn auftrag_wird_gespielt_abgearbeitet() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let werte = json!({"ueberfaellig": 0, "rueckmeldung_min": 600, "auftrag_min": [10, 10]});

    let mut laeufe = Vec::new();
    for titel in ["Einheit A", "Einheit B"] {
        let (einsatz, uebung, einheit) =
            laufende_uebung(&app, &pool, &admin, titel, werte.clone()).await;
        let aid = auftrag(
            &app,
            &admin,
            einsatz,
            einheit,
            "Keller im Kellerweg auspumpen",
        )
        .await;

        // Nach vier Minuten: quittiert, in Bearbeitung und nach einem Viertel der Dauer vor Ort.
        let mut berichte = takte_bis(&app, &pool, uebung, 4 * MIN).await;
        let (s, d) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/tasks/{aid}"),
            &admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{d}");
        assert_eq!(d["vollzug_status"], "in_arbeit", "{d}");
        assert!(d["empfaenger"][0]["quittiert_at"].is_string(), "{d}");
        assert_eq!(d["empfaenger"][0]["played_by"], "Sanitätszug", "{d}");
        assert!(d.get("played_by").is_none(), "noch nicht vollzogen: {d}");

        let (_, einheiten) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/units"),
            &admin,
            None,
        )
        .await;
        let u = &einheiten.as_array().unwrap()[0];
        assert_eq!(u["status"]["quelle"], "hand", "{u}");
        assert_eq!(u["status"]["status"]["fms_anker"], 4, "{u}");
        assert_eq!(u["status_played_by"], "Sanitätszug", "{u}");

        // Nach dreißig Minuten: vollzogen mit Vermerk und Marke, Status wieder 1.
        berichte.extend(takte_bis(&app, &pool, uebung, 30 * MIN).await);
        let (_, d) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/tasks/{aid}"),
            &admin,
            None,
        )
        .await;
        assert_eq!(d["vollzug_status"], "vollzogen", "{d}");
        assert_eq!(
            d["vollzugsmeldung"],
            "Sanitätszug Musterstadt: Auftrag erledigt, wieder einsatzbereit."
        );
        assert_eq!(d["played_by"], "Sanitätszug", "{d}");
        let (_, einheiten) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/units"),
            &admin,
            None,
        )
        .await;
        assert_eq!(
            einheiten[0]["status"]["status"]["fms_anker"], 1,
            "{einheiten}"
        );

        // Der Statuswechsel steht im ETB, mit Marke.
        let (_, etb) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/etb"),
            &admin,
            None,
        )
        .await;
        let gespielt: Vec<&Value> = etb
            .as_array()
            .unwrap()
            .iter()
            .filter(|e| e["played_by"] == "Sanitätszug")
            .collect();
        assert!(gespielt.len() >= 3, "{etb}");

        let schreiben = geschrieben(&berichte);
        assert!(
            schreiben.iter().all(|(_, _, s)| (200..300).contains(s)),
            "{schreiben:?}"
        );
        laeufe.push(schreiben);
    }
    assert_eq!(laeufe[0], laeufe[1], "gleicher Stand, gleicher Ablauf");
    let anlaesse: Vec<&str> = laeufe[0].iter().map(|(_, a, _)| a.as_str()).collect();
    assert_eq!(
        anlaesse,
        [
            "auftrag_quittiert",
            "auftrag_in_arbeit",
            "status_anfahrt",
            "status_vorort",
            "auftrag_vollzogen",
            "status_frei"
        ]
    );
}

/// Rückmeldung und Lagemeldung auf Anfrage sind Meldungen der Einheit (an sie gebunden, also
/// Rückmeldung im Sinn der Frist), mit Marke.
#[tokio::test]
async fn rueckmeldung_und_lagemeldung_sind_meldungen_der_einheit() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung, einheit) = laufende_uebung(
        &app,
        &pool,
        &admin,
        "Einheit Rückmeldung",
        json!({"ueberfaellig": 0, "rueckmeldung_min": 10}),
    )
    .await;
    auftrag(&app, &admin, einsatz, einheit, "Bitte Lage melden").await;
    let berichte = takte_bis(&app, &pool, uebung, 20 * MIN).await;
    let schreiben = geschrieben(&berichte);
    assert!(
        schreiben.iter().all(|(_, _, s)| (200..300).contains(s)),
        "{schreiben:?}"
    );

    let alle = meldungen(&app, &admin, einsatz).await;
    let art = |a: &str| -> Vec<&Value> { alle.iter().filter(|m| m["meldungsart"] == a).collect() };
    let rueck = art("rueckmeldung");
    assert!(!rueck.is_empty(), "{alle:?}");
    let lage = art("lagemeldung");
    assert_eq!(lage.len(), 1, "{alle:?}");
    for m in rueck.iter().chain(lage.iter()) {
        assert_eq!(m["einheit_id"], einheit, "{m}");
        assert_eq!(m["played_by"], "Sanitätszug", "{m}");
    }
    assert_eq!(
        lage[0]["inhalt"],
        "Sanitätszug Musterstadt: keine besonderen Vorkommnisse."
    );

    // Die Regie sieht den Zustand der Stelle.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/exercise/cast"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let zustand = v["cast"][0]["state"].as_str().unwrap_or_default();
    assert!(zustand.starts_with("bereit · Rückmeldung T+"), "{v}");
}
