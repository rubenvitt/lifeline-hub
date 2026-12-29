//! Rückfragen an gespielte Stellen (LLH-2722, Trainingsmodus 8/11): Eine Meldung der Übenden an
//! die Stelle (Art Anfrage oder „?“) beantwortet die Stelle nach 30 bis 90 Sekunden Übungszeit
//! mit einer eigenen Meldung aus ihrem Faktenblatt, über die Route ihrer Ansicht. Die Antwort
//! ändert nie, was die Stelle tut.

use axum::http::StatusCode;
use chrono::{DateTime, Duration, TimeZone, Utc};
use serde_json::{json, Value};
use sqlx::SqlitePool;

use crate::common::{anfrage, anfrage_json, login_cookie, setup_mit_pool_und_live};
use lifeline_hub::uebung::spieler::modell::Standardmodelle;
use lifeline_hub::uebung::spieler::rueckfrage::ANTWORT_PRAEFIX;
use lifeline_hub::uebung::spieler::{takt_mit, TaktBericht};

const MIN: i64 = 60_000;

fn bei(ms: i64) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 28, 12, 0, 0).unwrap() + Duration::milliseconds(ms)
}

fn uhs_modell() -> Value {
    json!({
        "zulauf_je_stunde": 30,
        "plaetze": 3,
        "aufbau_min": 2,
        "lagemeldung_min": 20,
        "transport": {"sk1": 0, "sk2": 0, "sk3": 0},
        "behandlung_min": {"sk1": [5, 8], "sk2": [5, 8], "sk3": [5, 8]}
    })
}

/// Übungseinsatz mit der aktiven „UHS Festplatz“ als Rolle „UHS 1“ und einer gespielten
/// Leitstelle (Rolle 2); die Übung läuft seit T+0. Liefert (Einsatz, Übung).
async fn uebung(app: &axum::Router, pool: &SqlitePool, cookie: &str, titel: &str) -> (i64, i64) {
    let drehbuch = json!({
        "version": 1,
        "format": "lifeline-hub/drehbuch",
        "title": titel,
        "seed": 2026,
        "injects": [],
        "cast": [
            { "role": "UHS 1", "kind": "uhs", "model": uhs_modell() },
            { "role": "Leitstelle", "kind": "leitstelle" }
        ]
    });
    let (s, v) = anfrage_json(
        app,
        "POST",
        "/api/exercise-scripts",
        cookie,
        Some(&drehbuch),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let script = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        app,
        "POST",
        "/api/incidents",
        cookie,
        Some(&json!({"bezeichnung": "ÜBUNG – Sanitätsdienst Stadtfest", "einsatzart": "uebung"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let einsatz = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs"),
        cookie,
        Some(&json!({"typ": "behandlungsplatz", "bezeichnung": "UHS Festplatz"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let uhs = v["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/status"),
        cookie,
        Some(&json!({"status": "aktiv"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/exercise"),
        cookie,
        Some(&json!({"script_id": script, "cast": [{"role": "UHS 1", "uhs_id": uhs}]})),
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
        "UPDATE uebung SET laeuft_seit = '2026-12-28 12:00:00.000', uebungszeit_ms = 0 \
         WHERE einsatz_id = ? RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    (einsatz, uebung)
}

/// Takte bis `bis_ms`, jede Minute Übungszeit einer.
async fn spielen(
    app: &axum::Router,
    pool: &SqlitePool,
    uebung: i64,
    von_ms: i64,
    bis_ms: i64,
) -> Vec<TaktBericht> {
    let mut berichte = Vec::new();
    let mut ms = von_ms;
    while ms < bis_ms {
        ms = (ms + MIN).min(bis_ms);
        berichte.push(
            takt_mit(pool, app, uebung, bei(ms), &Standardmodelle)
                .await
                .unwrap(),
        );
    }
    berichte
}

/// Die Übenden melden an `empfaenger`; liefert die laufende Nummer.
async fn melde(
    app: &axum::Router,
    cookie: &str,
    einsatz: i64,
    empfaenger: &str,
    art: &str,
    inhalt: &str,
) -> i64 {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/reports"),
        cookie,
        Some(&json!({
            "absender": "Einsatzleitung",
            "empfaenger": empfaenger,
            "meldeweg": "funk",
            "meldungsart": art,
            "inhalt": inhalt,
            "ereigniszeit": "2026-12-28 12:10:00",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["lfd_nr"].as_i64().unwrap()
}

/// Die Antworten der gespielten Stellen: (Inhalt, Empfänger, Art, Richtung, Meldeweg).
async fn antworten(
    pool: &SqlitePool,
    einsatz: i64,
) -> Vec<(String, String, String, String, String)> {
    sqlx::query_as(
        "SELECT m.inhalt, m.empfaenger, m.meldungsart, m.richtung, m.meldeweg FROM meldung m \
         JOIN uebung_rolle ur ON ur.konto_id = m.erfasst_von_id \
         WHERE m.einsatz_id = ? AND m.inhalt LIKE '%' || ? || '%' ORDER BY m.id",
    )
    .bind(einsatz)
    .bind(ANTWORT_PRAEFIX)
    .fetch_all(pool)
    .await
    .unwrap()
}

fn handlungen(berichte: &[TaktBericht]) -> Vec<(i64, String, u16)> {
    berichte
        .iter()
        .flat_map(|b| b.handlungen.iter())
        .map(|a| (a.uebungszeit_ms, a.handlung.anlass.clone(), a.status))
        .collect()
}

/// Abnahme: Die UHS beantwortet die Anfrage nach freien Plätzen aus ihrem Faktenblatt an den
/// Absender, mit der Marke „gespielt“; was keine Rückfrage an sie ist, bleibt ohne Antwort. Die
/// Regie sieht das Faktenblatt unter den Stellen.
#[tokio::test]
async fn uhs_beantwortet_die_anfrage_aus_dem_faktenblatt() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung) = uebung(&app, &pool, &admin, "Rückfrage A").await;
    spielen(&app, &pool, uebung, 0, 10 * MIN).await;

    let nr = melde(
        &app,
        &admin,
        einsatz,
        "UHS Festplatz",
        "anfrage",
        "Wie viele Behandlungsplätze sind frei",
    )
    .await;
    melde(&app, &admin, einsatz, "UHS 1", "sonstige", "Zur Kenntnis.").await;
    melde(
        &app,
        &admin,
        einsatz,
        "Streife 9",
        "sonstige",
        "Wo sind Sie?",
    )
    .await;
    // Erst nach 30 Sekunden Übungszeit.
    takt_mit(
        &pool,
        &app,
        uebung,
        bei(10 * MIN + 20_000),
        &Standardmodelle,
    )
    .await
    .unwrap();
    assert!(antworten(&pool, einsatz).await.is_empty());
    let b = spielen(&app, &pool, uebung, 10 * MIN + 20_000, 12 * MIN).await;

    let a = antworten(&pool, einsatz).await;
    assert_eq!(a.len(), 1, "{a:?}");
    let (inhalt, an, art, richtung, weg) = &a[0];
    assert!(
        inhalt.starts_with(&format!("UHS Festplatz: {ANTWORT_PRAEFIX}{nr}: ")),
        "{inhalt}"
    );
    assert!(inhalt.contains("Behandlungsplätzen frei"), "{inhalt}");
    // Nur das Gefragte.
    assert!(!inhalt.contains("in Betrieb"), "{inhalt}");
    assert!(!inhalt.contains("Patienten"), "{inhalt}");
    assert_eq!(
        (an.as_str(), art.as_str(), richtung.as_str(), weg.as_str()),
        ("Einsatzleitung", "lagemeldung", "intern", "funk")
    );
    let antwort: Vec<_> = handlungen(&b)
        .into_iter()
        .filter(|(_, x, _)| x == "rueckfrage_antwort")
        .collect();
    assert_eq!(antwort.len(), 1, "{antwort:?}");
    assert_eq!(antwort[0].2, 201);

    // Mit der Marke der Stelle.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/reports"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let zeile = v
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["inhalt"].as_str() == Some(inhalt.as_str()))
        .cloned()
        .unwrap();
    assert_eq!(zeile["played_by"], "UHS 1", "{zeile}");

    // Faktenblatt unter Regie › Stellen.
    let (s, cast) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/exercise/cast"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let fakten = cast["cast"][0]["facts"].as_array().unwrap();
    assert_eq!(fakten[0], "in Betrieb", "{cast}");
    assert!(
        fakten
            .iter()
            .any(|f| f.as_str().unwrap().contains("Behandlungsplätzen frei")),
        "{cast}"
    );

    // Ein zweiter Takt beantwortet dieselbe Frage nicht noch einmal.
    spielen(&app, &pool, uebung, 12 * MIN, 14 * MIN).await;
    assert_eq!(antworten(&pool, einsatz).await.len(), 1);
}

/// Die Antwort ändert nie, was die Stelle tut: Mit und ohne Rückfragen handeln beide Übungen
/// gleich, bis auf die Antworten. Eine Frage ohne erkanntes Thema bekommt das ganze Blatt.
#[tokio::test]
async fn rueckfragen_aendern_den_ablauf_nicht() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (_, still) = uebung(&app, &pool, &admin, "Rückfrage still").await;
    let (einsatz, gefragt) = uebung(&app, &pool, &admin, "Rückfrage gefragt").await;

    let mut ohne = handlungen(&spielen(&app, &pool, still, 0, 5 * MIN).await);
    let mut mit = handlungen(&spielen(&app, &pool, gefragt, 0, 5 * MIN).await);
    for frage in ["Sachstand?", "Wie viele Patienten haben Sie?"] {
        melde(&app, &admin, einsatz, "UHS 1", "sonstige", frage).await;
    }
    ohne.extend(handlungen(
        &spielen(&app, &pool, still, 5 * MIN, 20 * MIN).await,
    ));
    mit.extend(handlungen(
        &spielen(&app, &pool, gefragt, 5 * MIN, 20 * MIN).await,
    ));

    let (antwort, rest): (Vec<_>, Vec<_>) = mit
        .into_iter()
        .partition(|(_, x, _)| x == "rueckfrage_antwort");
    assert_eq!(antwort.len(), 2, "{antwort:?}");
    assert_eq!(rest, ohne);

    let a = antworten(&pool, einsatz).await;
    assert_eq!(a.len(), 2, "{a:?}");
    let ganz = a.iter().find(|(i, ..)| i.contains("in Betrieb")).unwrap();
    assert!(ganz.0.contains("Patienten"), "{}", ganz.0);
    assert!(ganz.0.contains("Behandlungsplätzen frei"), "{}", ganz.0);
}

/// Eine besetzte Stelle antwortet nicht; schaltet die Regie zurück auf gespielt, beantwortet sie
/// nur, was danach kommt.
#[tokio::test]
async fn besetzte_stelle_antwortet_nicht() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung) = uebung(&app, &pool, &admin, "Rückfrage besetzt").await;
    spielen(&app, &pool, uebung, 0, 5 * MIN).await;
    let gespielt = |played: bool| {
        let app = app.clone();
        let admin = admin.clone();
        async move {
            let (s, v) = anfrage_json(
                &app,
                "PUT",
                &format!("/api/incidents/{einsatz}/exercise/cast/1/played"),
                &admin,
                Some(&json!({ "played": played })),
            )
            .await;
            assert_eq!(s, StatusCode::OK, "{v}");
        }
    };
    gespielt(false).await;
    melde(&app, &admin, einsatz, "UHS 1", "anfrage", "Lage?").await;
    spielen(&app, &pool, uebung, 5 * MIN, 8 * MIN).await;
    assert!(antworten(&pool, einsatz).await.is_empty());

    // Zurück auf gespielt: Der Schalter setzt die Stelle auf die Übungszeit nach der echten Uhr;
    // der Test spielt mit gestellter Uhr weiter.
    gespielt(true).await;
    sqlx::query(
        "UPDATE uebung_rolle SET gespielt_seit = datetime('now', '+1 second'), lauf_ms = ? \
         WHERE uebung_id = ? AND nr = 1",
    )
    .bind(8 * MIN)
    .bind(uebung)
    .execute(&pool)
    .await
    .unwrap();
    spielen(&app, &pool, uebung, 8 * MIN, 9 * MIN).await;
    let nr = melde(&app, &admin, einsatz, "UHS 1", "anfrage", "Material?").await;
    spielen(&app, &pool, uebung, 9 * MIN, 12 * MIN).await;
    let a = antworten(&pool, einsatz).await;
    assert_eq!(a.len(), 1, "{a:?}");
    assert!(
        a[0].0.contains(&format!("{ANTWORT_PRAEFIX}{nr}: ")),
        "{}",
        a[0].0
    );
}

/// Die gespielte Leitstelle antwortet über ihre eigene Ansicht: von außen, Art sonstige, aus
/// ihren Nachforderungen.
#[tokio::test]
async fn leitstelle_antwortet_ueber_ihre_ansicht() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung) = uebung(&app, &pool, &admin, "Rückfrage Leitstelle").await;
    spielen(&app, &pool, uebung, 0, 2 * MIN).await;
    let nr = melde(
        &app,
        &admin,
        einsatz,
        "Leitstelle",
        "anfrage",
        "Wann kommt der angeforderte RTW?",
    )
    .await;
    let b = spielen(&app, &pool, uebung, 2 * MIN, 4 * MIN).await;
    let abgewiesen: Vec<_> = handlungen(&b)
        .into_iter()
        .filter(|(_, _, s)| *s >= 300)
        .collect();
    assert!(abgewiesen.is_empty(), "{abgewiesen:?}");
    let a = antworten(&pool, einsatz).await;
    assert_eq!(a.len(), 1, "{a:?}");
    let (inhalt, an, art, richtung, _) = &a[0];
    assert_eq!(
        inhalt,
        &format!("Leitstelle: {ANTWORT_PRAEFIX}{nr}: keine offenen Nachforderungen.")
    );
    assert_eq!(
        (an.as_str(), art.as_str(), richtung.as_str()),
        ("Einsatzleitung", "sonstige", "extern")
    );
}
