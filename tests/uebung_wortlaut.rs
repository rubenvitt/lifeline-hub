//! Sprachmodell formuliert gespielte Stellen (LLH-2723, Trainingsmodus 9/11, ADR-0207): Das Modell
//! formuliert nur den Wortlaut; was die Stellen tun, bleibt gleich. Ohne Modell, ohne Netz oder
//! mit ausgeschaltetem Schalter laufen die Textbausteine, und die Übung läuft vollständig.

use std::sync::{Arc, Mutex};

use axum::http::StatusCode;
use chrono::{DateTime, Duration, TimeZone, Utc};
use futures::future::BoxFuture;
use serde_json::{json, Value};
use sqlx::SqlitePool;

use crate::common::{
    anfrage, anfrage_json, login_cookie, setup_mit_pool_und_live, setup_mit_state, test_state,
};
use lifeline_hub::adapter::art::{Fehlschlag, Verzeichnis};
use lifeline_hub::adapter::geheimnis::{GeheimnisSchluessel, Geheimnisspeicher};
use lifeline_hub::adapter::live::LiveKontext;
use lifeline_hub::adapter::sprachmodell::{Anfrage, Weg};
use lifeline_hub::adapter::sprachmodell_art::SprachmodellArt;
use lifeline_hub::adapter::zustand::AdapterFehler;
use lifeline_hub::adapter::Rahmen;
use lifeline_hub::uebung::spieler::modell::Standardmodelle;
use lifeline_hub::uebung::spieler::rueckfrage::ANTWORT_PRAEFIX;
use lifeline_hub::uebung::spieler::wortlaut::{Formulierer, Ruffehler, Wahl};
use lifeline_hub::uebung::spieler::{takt_mit_wortlaut, TaktBericht};
use lifeline_hub::uebung::sprachmodell::Pausen;

const MIN: i64 = 60_000;

fn bei(ms: i64) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 28, 12, 0, 0).unwrap() + Duration::milliseconds(ms)
}

/// Ein Modell ohne Netz: setzt „Hier “ vor die Vorlage oder scheitert, und merkt sich, was ankam.
#[derive(Default)]
struct Doppel {
    scheitert: bool,
    gesehen: Mutex<Vec<(String, String)>>,
}

impl Formulierer for Doppel {
    fn formuliere<'a>(
        &'a self,
        stellenart: &'a str,
        vorlage: &'a str,
    ) -> BoxFuture<'a, Result<String, Ruffehler>> {
        Box::pin(async move {
            self.gesehen
                .lock()
                .unwrap()
                .push((stellenart.to_string(), vorlage.to_string()));
            if self.scheitert {
                Err(Ruffehler::Gescheitert("netz".into()))
            } else {
                Ok(format!("Hier {vorlage}"))
            }
        })
    }
}

/// Übungseinsatz mit der aktiven „UHS Festplatz“ als Rolle „UHS 1“, die Transporte anfordert,
/// und einer gespielten Leitstelle; die Übung läuft seit T+0. Liefert (Einsatz, Übung).
async fn uebung(app: &axum::Router, pool: &SqlitePool, cookie: &str, titel: &str) -> (i64, i64) {
    let drehbuch = json!({
        "version": 1,
        "format": "lifeline-hub/drehbuch",
        "title": titel,
        "seed": 2723,
        "injects": [],
        "cast": [
            { "role": "UHS 1", "kind": "uhs", "model": {
                "zulauf_je_stunde": 30,
                "plaetze": 3,
                "aufbau_min": 2,
                "lagemeldung_min": 10,
                "transport": {"sk1": 100, "sk2": 100, "sk3": 0},
                "behandlung_min": {"sk1": [3, 5], "sk2": [3, 5], "sk3": [3, 5]}
            } },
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

/// Die Übenden fragen die UHS nach ihrer Lage.
async fn frage(app: &axum::Router, cookie: &str, einsatz: i64) {
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/reports"),
        cookie,
        Some(&json!({
            "absender": "Einsatzleitung",
            "empfaenger": "UHS 1",
            "meldeweg": "funk",
            "meldungsart": "anfrage",
            "inhalt": "Wie viele Plätze sind frei?",
            "ereigniszeit": "2026-12-28 12:10:00",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
}

/// Spielt die Übung bis T+30 min, mit einer Rückfrage bei T+10 min.
async fn durchlauf(
    app: &axum::Router,
    pool: &SqlitePool,
    cookie: &str,
    einsatz: i64,
    uebung: i64,
    modell: Option<&dyn Formulierer>,
) -> Vec<TaktBericht> {
    let mut berichte = Vec::new();
    let mut ms = 0;
    while ms < 30 * MIN {
        ms += MIN;
        if ms == 10 * MIN {
            frage(app, cookie, einsatz).await;
        }
        let wahl = modell.map(Wahl::neu);
        berichte.push(
            takt_mit_wortlaut(pool, app, uebung, bei(ms), &Standardmodelle, wahl)
                .await
                .unwrap(),
        );
    }
    berichte
}

/// Was die Stellen taten, ohne Kennungen: (Übungszeit, Methode, Anlass, Status).
fn handlungen(berichte: &[TaktBericht]) -> Vec<(i64, String, String, u16)> {
    berichte
        .iter()
        .flat_map(|b| b.handlungen.iter())
        .map(|a| {
            (
                a.uebungszeit_ms,
                a.handlung.methode.to_string(),
                a.handlung.anlass.clone(),
                a.status,
            )
        })
        .collect()
}

/// Der Wortlaut der Meldungen der gespielten Stellen in Reihenfolge.
async fn wortlaute(pool: &SqlitePool, einsatz: i64) -> Vec<String> {
    sqlx::query_scalar(
        "SELECT m.inhalt FROM meldung m JOIN uebung_rolle ur ON ur.konto_id = m.erfasst_von_id \
         WHERE m.einsatz_id = ? ORDER BY m.id",
    )
    .bind(einsatz)
    .fetch_all(pool)
    .await
    .unwrap()
}

async fn besetzung(app: &axum::Router, cookie: &str, einsatz: i64) -> Value {
    let (s, v) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/exercise/cast"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

/// Ein Durchlauf in eigener Datenbank: So tragen die Meldungen beider Vergleichsläufe dieselben
/// Nummern, und die Antwortabstände der Rückfragen (aus der Meldungsnummer) sind gleich.
async fn einzeln(titel: &str, doppel: Option<&Doppel>) -> (Vec<TaktBericht>, Vec<String>, Value) {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung) = uebung(&app, &pool, &admin, titel).await;
    let berichte = durchlauf(
        &app,
        &pool,
        &admin,
        einsatz,
        uebung,
        doppel.map(|d| d as &dyn Formulierer),
    )
    .await;
    let texte = wortlaute(&pool, einsatz).await;
    let b = besetzung(&app, &admin, einsatz).await;
    (berichte, texte, b)
}

/// Abnahme: Mit einem Modell, das umformuliert, tun die Stellen dasselbe wie ohne Modell; nur der
/// Wortlaut ändert sich, Anfang, Namen und Zahlen bleiben. Ins Modell gehen weder Stellennamen
/// noch Namen. Die Regie sieht, wie der Wortlaut entstand.
#[tokio::test]
async fn modell_aendert_nur_den_wortlaut() {
    let doppel = Doppel::default();
    let (mit, texte_mit, b_mit) = einzeln("Wortlaut", Some(&doppel)).await;
    let (ohne, texte_ohne, b_ohne) = einzeln("Wortlaut", None).await;

    assert_eq!(handlungen(&mit), handlungen(&ohne));
    assert!(mit.iter().all(|b| !b.wortlaut_gescheitert));
    assert!(texte_mit.len() >= 4, "{texte_mit:?}");
    assert!(
        texte_mit.iter().any(|t| t.contains(ANTWORT_PRAEFIX)),
        "Rückfrage beantwortet: {texte_mit:?}"
    );
    assert!(
        texte_mit.iter().any(|t| t.contains("Transport für")),
        "Transport mit Patientenname: {texte_mit:?}"
    );
    // Gleich bis auf das „Hier “ des Modells hinter dem Anfang des Rahmens.
    let zurueck: Vec<String> = texte_mit
        .iter()
        .map(|t| t.replacen(": Hier ", ": ", 1))
        .collect();
    assert_eq!(zurueck, texte_ohne);
    assert!(texte_mit
        .iter()
        .all(|t| t.starts_with("UHS Festplatz: ") && t.contains(": Hier ")));

    let gesehen = doppel.gesehen.lock().unwrap().clone();
    assert_eq!(gesehen.len(), texte_mit.len());
    assert!(gesehen.iter().all(|(art, _)| art == "Unfallhilfsstelle"));
    assert!(
        gesehen
            .iter()
            .all(|(_, v)| !v.contains("Festplatz") && !v.contains(ANTWORT_PRAEFIX.trim())),
        "{gesehen:?}"
    );
    // Der Name des Patienten geht nur als Platzhalter hinein.
    assert!(
        gesehen
            .iter()
            .any(|(_, v)| v.starts_with("Benötigen Transport für {") && v.ends_with("}.")),
        "{gesehen:?}"
    );

    let b = b_mit;
    assert_eq!(b["language_model"], true, "{b}");
    assert_eq!(b["language_model_available"], false, "{b}");
    assert_eq!(
        b["cast"][0]["wording"],
        json!({ "model": texte_mit.len(), "template": 0 }),
        "{b}"
    );
    let b = b_ohne;
    assert_eq!(
        b["cast"][0]["wording"],
        json!({ "model": 0, "template": texte_ohne.len() }),
        "{b}"
    );
}

/// Abnahme: Ohne Netz läuft die Übung vollständig mit Textbausteinen, genau wie ohne Modell; der
/// Takt meldet den Fehlschlag, damit der Aufrufer pausiert.
#[tokio::test]
async fn ohne_netz_laeuft_die_uebung_mit_bausteinen() {
    let doppel = Doppel {
        scheitert: true,
        ..Default::default()
    };
    let (netz, texte_netz, _) = einzeln("Übung", Some(&doppel)).await;
    let (ohne, texte_ohne, _) = einzeln("Übung", None).await;

    assert_eq!(handlungen(&netz), handlungen(&ohne));
    assert_eq!(texte_netz, texte_ohne);
    assert!(texte_netz.iter().any(|t| t.contains(ANTWORT_PRAEFIX)));
    assert!(netz.iter().any(|b| b.wortlaut_gescheitert));
    // Je Takt höchstens ein Versuch.
    let versuche = doppel.gesehen.lock().unwrap().len();
    let takte_mit_versuch = netz.iter().filter(|b| b.wortlaut_gescheitert).count();
    assert_eq!(versuche, takte_mit_versuch);
}

/// Mit ausgeschaltetem Schalter fragt der Takt das Modell nie; der Schalter geht auch während der
/// Übung und braucht „Übung leiten“.
#[tokio::test]
async fn schalter_aus_heisst_textbausteine() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung) = uebung(&app, &pool, &admin, "Schalter").await;
    let (s, b) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/exercise/language-model"),
        &admin,
        Some(&json!({ "enabled": false })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{b}");
    assert_eq!(b["language_model"], false, "{b}");

    let doppel = Doppel::default();
    durchlauf(&app, &pool, &admin, einsatz, uebung, Some(&doppel)).await;
    assert!(doppel.gesehen.lock().unwrap().is_empty());
    assert!(!wortlaute(&pool, einsatz).await.is_empty());

    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/exercise/language-model"),
        &admin,
        Some(&json!({ "enabled": true, "extra": 1 })),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
}

/// Das Modell der Org über die Anbindung `sprachmodell` (ADR-0178), als Doppel ohne Netz.
#[derive(Default)]
struct Anbindung {
    fehler: Mutex<Option<AdapterFehler>>,
    rufe: Mutex<Vec<(String, String, String)>>,
}

impl lifeline_hub::adapter::sprachmodell::Formulierer for Anbindung {
    fn formuliere<'a>(
        &'a self,
        _kontext: &'a LiveKontext,
        anfrage: &'a Anfrage<'a>,
        anweisung: &'a str,
    ) -> BoxFuture<'a, Result<String, Fehlschlag>> {
        Box::pin(async move {
            self.rufe.lock().unwrap().push((
                anfrage.abschnitt.to_string(),
                anfrage.facts.to_string(),
                anweisung.to_string(),
            ));
            match *self.fehler.lock().unwrap() {
                Some(f) => Err(Fehlschlag::new(f)),
                None => Ok(format!("Sprachmodell: {}", anfrage.facts)),
            }
        })
    }
}

/// Der Takt der Regie nimmt die Anbindung der Org: Mit Netz formuliert sie, ohne Netz bleibt der
/// Baustein und das Modell der Org pausiert, statt jeden Takt zu warten.
#[tokio::test]
async fn regietakt_nimmt_die_anbindung_der_org_und_pausiert_nach_fehler() {
    let anbindung = Arc::new(Anbindung::default());
    let mut rahmen = Rahmen::new(
        Geheimnisspeicher::new(Some(GeheimnisSchluessel::generate())),
        Verzeichnis::new(vec![Arc::new(SprachmodellArt)]),
    );
    rahmen.sprachmodell = Weg(anbindung.clone());
    let r = rahmen.clone();
    let (app, pool) = setup_mit_state(move |s| s.adapter = r).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        "/api/admin/adapter",
        &admin,
        Some(&json!({
            "art": "sprachmodell",
            "name": "Modell",
            "intervall_s": 3600,
            "einstellungen": { "adresse": "https://llm.example.org/v1", "modell": "llama3" },
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (einsatz, _) = uebung(&app, &pool, &admin, "Regietakt").await;
    let mut state = test_state(&pool, &lifeline_hub::live::LiveHub::new());
    state.adapter = rahmen;
    let pausen = Pausen::default();

    let b = besetzung(&app, &admin, einsatz).await;
    assert_eq!(b["language_model_available"], true, "{b}");

    for ms in (1..=6).map(|m| m * MIN) {
        lifeline_hub::uebung::takt::tick_mit(&state, &app, bei(ms), &pausen).await;
    }
    let texte = wortlaute(&pool, einsatz).await;
    assert!(!texte.is_empty());
    assert!(
        texte
            .iter()
            .all(|t| t.starts_with("UHS Festplatz: Sprachmodell: ")),
        "{texte:?}"
    );
    {
        let rufe = anbindung.rufe.lock().unwrap();
        assert_eq!(rufe.len(), texte.len());
        assert!(rufe
            .iter()
            .all(|(abschnitt, _, anweisung)| abschnitt == "Unfallhilfsstelle"
                && anweisung.contains("{A}")));
    }

    // Ohne Netz: Baustein, ein einziger Versuch, danach pausiert das Modell der Org.
    *anbindung.fehler.lock().unwrap() = Some(AdapterFehler::Zeitueberschreitung);
    let rufe_vorher = anbindung.rufe.lock().unwrap().len();
    let texte_vorher = texte.len();
    for ms in (7..=30).map(|m| m * MIN) {
        lifeline_hub::uebung::takt::tick_mit(&state, &app, bei(ms), &pausen).await;
    }
    let texte = wortlaute(&pool, einsatz).await;
    assert!(texte.len() > texte_vorher + 1, "{texte:?}");
    assert!(texte[texte_vorher..]
        .iter()
        .all(|t| !t.contains("Sprachmodell: ")));
    assert_eq!(anbindung.rufe.lock().unwrap().len(), rufe_vorher + 1);
    let org: i64 = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(pausen.pausiert(org));
}
