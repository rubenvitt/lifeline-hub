//! ETB-Einträge je fünf Minuten (`GET …/etb/timeline`): die Zahlen der Zeitlinie, gezählt nach
//! `ereigniszeit` über dieselbe Menge, die die Liste ohne Filter zeigt.

use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einheit_bilden, einsatz_anlegen, login_cookie, rolle_setzen, setup,
    setup_mit_pool,
};

/// Ein Tag in der Vergangenheit: Systemeinträge stehen bei „jetzt" und fallen nicht hinein.
const VON: &str = "2026-05-23T18:00:00Z";

async fn aufbau() -> (axum::Router, String, i64) {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    (app, admin, einsatz)
}

async fn erfassen(app: &axum::Router, cookie: &str, einsatz: i64, zeit: &str) {
    let body = format!(
        r#"{{"von":"ELW 1","an":"ELW 1","typ":"meldung","inhalt":"Lage ruhig","ereigniszeit":"{zeit}"}}"#
    );
    let (status, v) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/etb"),
        cookie,
        Some(&body),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "erfassen: {v:?}");
}

async fn timeline(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    query: &str,
) -> (StatusCode, Value) {
    anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb/timeline{query}"),
        cookie,
        None,
    )
    .await
}

async fn buckets(app: &axum::Router, cookie: &str, einsatz: i64, von: &str, bis: &str) -> Value {
    let (status, v) = timeline(app, cookie, einsatz, &format!("?from={von}&to={bis}")).await;
    assert_eq!(status, StatusCode::OK, "timeline {von}..{bis}: {v:?}");
    v
}

#[tokio::test]
async fn drei_eintraege_stehen_in_zwei_abschnitten() {
    let (app, admin, einsatz) = aufbau().await;
    for zeit in [
        "2026-05-23T18:01:00Z",
        "2026-05-23T18:04:00Z",
        "2026-05-23T18:05:00Z",
    ] {
        erfassen(&app, &admin, einsatz, zeit).await;
    }
    let v = buckets(&app, &admin, einsatz, VON, "2026-05-23T18:10:00Z").await;
    assert_eq!(
        v,
        json!({"from": "2026-05-23 18:00:00", "step_minutes": 5, "counts": [2, 1]})
    );
}

#[tokio::test]
async fn leere_abschnitte_sind_null_und_ein_angebrochener_zaehlt_mit() {
    let (app, admin, einsatz) = aufbau().await;
    erfassen(&app, &admin, einsatz, "2026-05-23T18:16:00Z").await;
    let v = buckets(&app, &admin, einsatz, VON, "2026-05-23T18:17:00Z").await;
    assert_eq!(v["counts"], json!([0, 0, 0, 1]));
}

/// Die Fächer beginnen bei `from`, nicht auf vollen fünf Minuten der Uhr.
#[tokio::test]
async fn faecher_zaehlen_ab_from_auch_mit_sekunden() {
    let (app, admin, einsatz) = aufbau().await;
    for zeit in ["2026-05-23T18:07:29Z", "2026-05-23T18:07:30Z"] {
        erfassen(&app, &admin, einsatz, zeit).await;
    }
    let v = buckets(
        &app,
        &admin,
        einsatz,
        "2026-05-23T18:02:30Z",
        "2026-05-23T18:12:30Z",
    )
    .await;
    assert_eq!(v["from"], "2026-05-23 18:02:30");
    assert_eq!(v["counts"], json!([1, 1]));
}

/// Steht eine Zeit anders als `zeit::FORMAT` in der Spalte, passt der Textvergleich, das
/// gerechnete Fach liegt aber vor dem ersten oder hinter dem letzten. Die Antwort bleibt 200.
#[tokio::test]
async fn ein_fach_ausserhalb_der_spanne_bricht_die_antwort_nicht() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    for (zeit, gespeichert) in [
        ("2026-05-23T18:01:00Z", "2026-05-23 18:01:00"),
        ("2026-05-23T18:02:00Z", "2026-05-23 18:02:00+05:00"),
        ("2026-05-23T18:03:00Z", "2026-05-23 18:03:00-05:00"),
    ] {
        erfassen(&app, &admin, einsatz, zeit).await;
        let geaendert =
            sqlx::query("UPDATE etb_eintrag SET ereigniszeit = ? WHERE ereigniszeit = ?")
                .bind(gespeichert)
                .bind(&gespeichert[..19])
                .execute(&pool)
                .await
                .unwrap()
                .rows_affected();
        assert_eq!(geaendert, 1, "{zeit}");
    }
    let v = buckets(&app, &admin, einsatz, VON, "2026-05-23T18:10:00Z").await;
    assert_eq!(v["counts"], json!([1, 0]));
}

/// Halboffen: `from` zählt mit, `to` nicht. Angaben mit Zonen-Offset und Sekundenbruchteil
/// treffen dieselben Grenzen wie UTC.
#[tokio::test]
async fn grenzen_sind_halboffen_auch_mit_offset_und_bruchteil() {
    let (app, admin, einsatz) = aufbau().await;
    for zeit in [
        "2026-05-23T17:59:59Z",
        "2026-05-23T20:00:00%2B02:00",
        "2026-05-23T18:04:59.999Z",
        "2026-05-23T18:05:00Z",
        "2026-05-23T18:09:59Z",
        "2026-05-23T18:10:00Z",
    ] {
        // Im JSON-Rumpf steht das Plus unkodiert.
        erfassen(&app, &admin, einsatz, &zeit.replace("%2B", "+")).await;
    }
    for (von, bis) in [
        (VON, "2026-05-23T18:10:00Z"),
        (
            "2026-05-23T20:00:00.000%2B02:00",
            "2026-05-23T20:10:00%2B02:00",
        ),
    ] {
        let v = buckets(&app, &admin, einsatz, von, bis).await;
        assert_eq!(v["from"], "2026-05-23 18:00:00", "{von}");
        assert_eq!(v["counts"], json!([2, 2]), "{von}..{bis}");
    }
}

/// Die Summe ist genau die Menge der Liste ohne Filter: auch Systemeinträge und
/// Berichtigungen, und mehr als eine Seite (100).
#[tokio::test]
async fn zaehlt_alles_was_die_liste_ohne_filter_zeigt() {
    let (app, admin, einsatz) = aufbau().await;
    for _ in 0..105 {
        erfassen(&app, &admin, einsatz, "2026-05-23T18:02:00Z").await;
    }
    let v = buckets(&app, &admin, einsatz, VON, "2026-05-23T18:05:00Z").await;
    assert_eq!(v["counts"], json!([105]));

    let (status, neueste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb?limit=1"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{neueste:?}");
    let grund = neueste[0]["id"].as_i64().unwrap();
    let (status, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/etb"),
        &admin,
        Some(&format!(
            r#"{{"von":"ELW 1","an":"ELW 1","typ":"berichtigung","inhalt":"richtig: unruhig","berichtigt_eintrag_id":{grund},"ereigniszeit":"2026-05-23T18:03:00Z"}}"#
        )),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "berichtigen: {v:?}");
    let v = buckets(&app, &admin, einsatz, VON, "2026-05-23T18:05:00Z").await;
    assert_eq!(
        v["counts"],
        json!([106]),
        "Berichtigung und berichtigter Eintrag zählen"
    );

    // Eine neue Einheit schreibt einen Systemeintrag bei „jetzt": ein Fenster um jetzt zählt ihn.
    einheit_bilden(&app, &admin, einsatz, "1. Zug").await;
    let jetzt = chrono::Utc::now();
    let von = (jetzt - chrono::TimeDelta::hours(1)).format("%Y-%m-%dT%H:%M:%SZ");
    let bis = (jetzt + chrono::TimeDelta::hours(1)).format("%Y-%m-%dT%H:%M:%SZ");
    let (status, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb?von={von}&bis={bis}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{liste:?}");
    let erwartet = liste.as_array().unwrap().len() as i64;
    assert!(erwartet > 0, "die Einheit schreibt einen Systemeintrag");
    let v = buckets(&app, &admin, einsatz, &von.to_string(), &bis.to_string()).await;
    let summe: i64 = v["counts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n.as_i64().unwrap())
        .sum();
    assert_eq!(summe, erwartet);

    // Ein fremder Einsatz zählt nicht mit.
    let zweiter = einsatz_anlegen(&app, &admin).await;
    erfassen(&app, &admin, zweiter, "2026-05-23T18:01:00Z").await;
    let v = buckets(&app, &admin, einsatz, VON, "2026-05-23T18:05:00Z").await;
    assert_eq!(v["counts"], json!([106]));
}

#[tokio::test]
async fn hoechstens_24_stunden() {
    let (app, admin, einsatz) = aufbau().await;
    let v = buckets(&app, &admin, einsatz, VON, "2026-05-24T18:00:00Z").await;
    assert_eq!(v["counts"].as_array().unwrap().len(), 288);
    for bis in ["2026-05-24T18:00:01Z", "2026-05-24T19:00:00Z"] {
        let (status, v) = timeline(&app, &admin, einsatz, &format!("?from={VON}&to={bis}")).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{bis}: {v:?}");
        assert_eq!(v["error"], "Die Spanne darf höchstens 24 Stunden betragen");
    }
}

#[tokio::test]
async fn fehlende_und_unlesbare_zeiten_sind_400() {
    let (app, admin, einsatz) = aufbau().await;
    for query in [
        String::new(),
        format!("?from={VON}"),
        format!("?to={VON}"),
        format!("?from=gestern&to={VON}"),
        format!("?from={VON}&to=morgen"),
    ] {
        let (status, v) = timeline(&app, &admin, einsatz, &query).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{query}: {v:?}");
    }
}

/// Jede Zeit ist für sich gültig, erst die Kombination nicht.
#[tokio::test]
async fn to_nicht_nach_from_ist_422() {
    let (app, admin, einsatz) = aufbau().await;
    for bis in [VON, "2026-05-23T17:00:00Z"] {
        let (status, v) = timeline(&app, &admin, einsatz, &format!("?from={VON}&to={bis}")).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{bis}: {v:?}");
        assert_eq!(v["error"], "to muss nach from liegen");
    }
}

#[tokio::test]
async fn ohne_leserecht_403_beobachter_darf() {
    let (app, admin, einsatz) = aufbau().await;
    let query = format!("?from={VON}&to=2026-05-23T19:00:00Z");
    benutzer_anlegen(&app, &admin, "fremd", "keine").await;
    let fremd = login_cookie(&app, "fremd", "fremdpw1").await;
    let (status, _) = timeline(&app, &fremd, einsatz, &query).await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    let erika_id = benutzer_anlegen(&app, &admin, "erika", "keine").await;
    rolle_setzen(&app, &admin, einsatz, erika_id, "beobachter").await;
    let erika = login_cookie(&app, "erika", "erikapw1").await;
    let (status, v) = timeline(&app, &erika, einsatz, &query).await;
    assert_eq!(status, StatusCode::OK, "{v:?}");

    let (status, json) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/etb"),
        &admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert!(status.is_success(), "Override setzen: {status} {json:?}");
    let (status, _) = timeline(&app, &erika, einsatz, &query).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}
