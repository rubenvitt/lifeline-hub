//! LLH-2695: Der zweite Druck nach verlorener Antwort legt nicht doppelt an. Person, Fahrzeug und
//! Material im Einsatz anlegen und einen Posten teilen nehmen eine `client_id`; dieselbe Anfrage
//! mit derselben Kennung ergibt genau einen Datensatz und einen ETB-Eintrag, ohne Kennung bleibt
//! alles wie bisher.

use axum::http::StatusCode;
use serde_json::Value;

use crate::common;
use common::{anfrage, einsatz_anlegen, login_cookie, setup, system_etb_anzahl};

async fn post(app: &axum::Router, cookie: &str, uri: &str, body: &str) -> (StatusCode, Value) {
    anfrage(app, "POST", uri, cookie, Some(body)).await
}

async fn liste(app: &axum::Router, cookie: &str, einsatz: i64, was: &str) -> Vec<Value> {
    let (s, json) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/{was}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{json}");
    json.as_array().unwrap().clone()
}

/// Zählt die Zeilen der Liste `was`, deren Feld `feld` den Wert `wert` trägt.
async fn anzahl(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    was: &str,
    feld: &str,
    wert: &str,
) -> usize {
    liste(app, cookie, einsatz, was)
        .await
        .iter()
        .filter(|z| z[feld] == wert)
        .count()
}

/// Schickt `body` zweimal an `uri` und prüft: beide 201 mit derselben Zeile, ein ETB-Eintrag.
async fn zweimal(app: &axum::Router, cookie: &str, einsatz: i64, uri: &str, body: &str) -> Value {
    let etb = system_etb_anzahl(app, cookie, einsatz).await;
    let (s, erste) = post(app, cookie, uri, body).await;
    assert_eq!(s, StatusCode::CREATED, "{erste}");
    let (s, zweite) = post(app, cookie, uri, body).await;
    assert_eq!(s, StatusCode::CREATED, "{zweite}");
    assert_eq!(zweite, erste, "die Wiederholung liefert das erste Ergebnis");
    assert_eq!(
        system_etb_anzahl(app, cookie, einsatz).await,
        etb + 1,
        "ein ETB-Eintrag"
    );
    erste
}

#[tokio::test]
async fn person_mit_gleicher_kennung_entsteht_einmal() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uri = format!("/api/incidents/{einsatz}/personnel");

    let body = r#"{"adhoc":{"name":"Anna"},"client_id":"p-1"}"#;
    let erste = zweimal(&app, &admin, einsatz, &uri, body).await;
    assert_eq!(erste["name"], "Anna");
    assert_eq!(
        anzahl(&app, &admin, einsatz, "personnel", "name", "Anna").await,
        1
    );

    // Ohne Kennung bleibt es, wie es war: Zweimal gedrückt, zweimal angelegt.
    for _ in 0..2 {
        let (s, json) = post(&app, &admin, &uri, r#"{"adhoc":{"name":"Bert"}}"#).await;
        assert_eq!(s, StatusCode::CREATED, "{json}");
    }
    assert_eq!(
        anzahl(&app, &admin, einsatz, "personnel", "name", "Bert").await,
        2
    );

    // Eine neue Kennung ist eine neue Anlage, auch mit gleichem Namen.
    let (s, json) = post(
        &app,
        &admin,
        &uri,
        r#"{"adhoc":{"name":"Anna"},"client_id":"p-2"}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    assert_ne!(json["id"], erste["id"]);
    assert_eq!(
        anzahl(&app, &admin, einsatz, "personnel", "name", "Anna").await,
        2
    );

    // Dieselbe Kennung in einem anderen Einsatz ist eine eigene Anlage.
    let anderer = einsatz_anlegen(&app, &admin).await;
    let (s, json) = post(
        &app,
        &admin,
        &format!("/api/incidents/{anderer}/personnel"),
        body,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{json}");
    assert_ne!(json["id"], erste["id"]);
}

/// Zwei gleichzeitige Versuche mit derselben Kennung ergeben genau eine Person.
#[tokio::test]
async fn gleichzeitige_versuche_ergeben_eine_person() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uri = format!("/api/incidents/{einsatz}/personnel");
    let body = r#"{"adhoc":{"name":"Carla"},"client_id":"gleichzeitig"}"#;
    let (a, b) = tokio::join!(
        post(&app, &admin, &uri, body),
        post(&app, &admin, &uri, body)
    );
    assert_eq!((a.0, b.0), (StatusCode::CREATED, StatusCode::CREATED));
    assert_eq!(a.1["id"], b.1["id"]);
    assert_eq!(
        anzahl(&app, &admin, einsatz, "personnel", "name", "Carla").await,
        1
    );
}

#[tokio::test]
async fn fahrzeug_mit_gleicher_kennung_entsteht_einmal() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uri = format!("/api/incidents/{einsatz}/vehicles");

    let body = r#"{"adhoc":{"funkrufname":"Florian 83-1"},"client_id":"f-1"}"#;
    zweimal(&app, &admin, einsatz, &uri, body).await;
    let feld = "funkrufname";
    assert_eq!(
        anzahl(&app, &admin, einsatz, "vehicles", feld, "Florian 83-1").await,
        1
    );

    for _ in 0..2 {
        let (s, json) = post(
            &app,
            &admin,
            &uri,
            r#"{"adhoc":{"funkrufname":"Rotkreuz 1"}}"#,
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{json}");
    }
    assert_eq!(
        anzahl(&app, &admin, einsatz, "vehicles", feld, "Rotkreuz 1").await,
        2
    );
}

#[tokio::test]
async fn material_mit_gleicher_kennung_entsteht_einmal() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let uri = format!("/api/incidents/{einsatz}/material");

    let body = r#"{"adhoc":{"bezeichnung":"Wolldecke"},"menge":20,"client_id":"m-1"}"#;
    let erste = zweimal(&app, &admin, einsatz, &uri, body).await;
    assert_eq!(erste["menge"], 20);
    let feld = "bezeichnung";
    assert_eq!(
        anzahl(&app, &admin, einsatz, "material", feld, "Wolldecke").await,
        1
    );

    for _ in 0..2 {
        let (s, json) = post(
            &app,
            &admin,
            &uri,
            r#"{"adhoc":{"bezeichnung":"Feldbett"}}"#,
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{json}");
    }
    assert_eq!(
        anzahl(&app, &admin, einsatz, "material", feld, "Feldbett").await,
        2
    );
}

#[tokio::test]
async fn teilen_mit_gleicher_kennung_teilt_einmal() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, posten) = post(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/material"),
        r#"{"adhoc":{"bezeichnung":"Wolldecke"},"menge":50}"#,
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{posten}");
    let em = posten["id"].as_i64().unwrap();
    let uri = format!("/api/incidents/{einsatz}/material/{em}/split");

    let zeilen = zweimal(
        &app,
        &admin,
        einsatz,
        &uri,
        r#"{"menge":10,"client_id":"t-1"}"#,
    )
    .await;
    assert_eq!(zeilen[0]["id"], em);
    assert_eq!(
        (zeilen[0]["menge"].as_i64(), zeilen[1]["menge"].as_i64()),
        (Some(40), Some(10))
    );
    let mengen = |zeilen: &[Value]| {
        let mut m: Vec<i64> = zeilen
            .iter()
            .filter(|z| z["bezeichnung"] == "Wolldecke")
            .map(|z| z["menge"].as_i64().unwrap())
            .collect();
        m.sort();
        m
    };
    assert_eq!(
        mengen(&liste(&app, &admin, einsatz, "material").await),
        vec![10, 40]
    );

    // Ohne Kennung teilt jeder Druck.
    for _ in 0..2 {
        let (s, json) = post(&app, &admin, &uri, r#"{"menge":5}"#).await;
        assert_eq!(s, StatusCode::CREATED, "{json}");
    }
    assert_eq!(
        mengen(&liste(&app, &admin, einsatz, "material").await),
        vec![5, 5, 10, 30]
    );
}

/// Eine zu lange Kennung ist für sich unbrauchbar (400) und legt nichts an.
#[tokio::test]
async fn zu_lange_kennung_ist_400() {
    let app = setup().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let lang = "x".repeat(65);
    let (s, json) = post(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/personnel"),
        &format!(r#"{{"adhoc":{{"name":"Dora"}},"client_id":"{lang}"}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{json}");
    assert_eq!(
        anzahl(&app, &admin, einsatz, "personnel", "name", "Dora").await,
        0
    );
}
