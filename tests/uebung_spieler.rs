//! Gespielte Stellen (LLH-2718, ADR-0205): Eine gespielte Stelle schreibt als interne
//! Gerätekopplung durch den echten Router, mit genau den Rechten ihrer Geräteansicht. Gleiches
//! Drehbuch, gleicher Startwert und gleiche Eingaben ergeben denselben Ablauf; was sie erzeugt,
//! trägt die Marke `played_by`.

use axum::http::{Method, StatusCode};
use chrono::{DateTime, Duration, TimeZone, Utc};
use serde_json::{json, Value};
use sqlx::SqlitePool;

use crate::common::{anfrage, anfrage_json, einheit_bilden, login_cookie, setup_mit_pool_und_live};
use lifeline_hub::uebung::drehbuch::Rollenart;
use lifeline_hub::uebung::spieler::modell::{
    Ablaufmodell, Ergebnis, Handlung, Modelle, Schritt, Stelle,
};
use lifeline_hub::uebung::spieler::zufall::Zufall;
use lifeline_hub::uebung::spieler::{namen, takt_mit, text, TaktBericht};

fn t0() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 28, 12, 0, 0).unwrap()
}

fn bei(ms: i64) -> DateTime<Utc> {
    t0() + Duration::milliseconds(ms)
}

/// Probemodell: Die UHS meldet jeden dritten Schritt, mit einem Wurf des Zufalls im Wortlaut, und
/// nimmt im zweiten Schritt eine erfundene Person auf. Die Einheit versucht im ersten Schritt
/// etwas, das ihr Gerät nicht darf.
struct Probe;

impl Ablaufmodell for Probe {
    fn schritt(
        &self,
        stelle: &Stelle,
        zustand: &mut Value,
        zufall: &mut Zufall,
        schritt: Schritt,
    ) -> Vec<Handlung> {
        let e = stelle.einsatz_id;
        let mut h = Vec::new();
        match stelle.art {
            Rollenart::Uhs => {
                if schritt.nr % 3 == 0 {
                    let wurf = zufall.bis(1000).to_string();
                    let inhalt =
                        text::formuliere("lage_ruhig", &[("stelle", stelle.rolle.as_str())])
                            .unwrap();
                    h.push(Handlung::senden(
                        Method::POST,
                        format!("/api/incidents/{e}/reports"),
                        json!({
                            "absender": stelle.rolle,
                            "meldeweg": "funk",
                            "inhalt": format!("{inhalt} ({wurf})"),
                            "ereigniszeit": schritt.jetzt,
                        }),
                        "meldung",
                    ));
                }
                if schritt.nr == 1 {
                    let p = namen::person(zufall, 20..=80);
                    h.push(Handlung::senden(
                        Method::POST,
                        format!("/api/incidents/{e}/persons"),
                        json!({ "vorname": p.vorname, "name": p.name, "geschlecht": p.geschlecht }),
                        "patient",
                    ));
                }
            }
            Rollenart::Einheit if schritt.nr == 0 => h.push(Handlung::senden(
                Method::POST,
                format!("/api/incidents/{e}/exercise/pause"),
                json!({}),
                "verboten",
            )),
            _ => {}
        }
        if !h.is_empty() {
            zustand["n"] = json!(zustand["n"].as_i64().unwrap_or(0) + h.len() as i64);
        }
        h
    }

    fn antwort(&self, _: &Stelle, zustand: &mut Value, h: &Handlung, e: &Ergebnis) {
        if h.anlass == "meldung" && e.status == StatusCode::CREATED {
            zustand["gemeldet"] = json!(zustand["gemeldet"].as_i64().unwrap_or(0) + 1);
        }
    }

    fn lage(&self, _: &Stelle, zustand: &Value) -> Option<String> {
        Some(format!(
            "{} Meldungen",
            zustand["gemeldet"].as_i64().unwrap_or(0)
        ))
    }
}

struct MitProbe;

impl Modelle for MitProbe {
    fn fuer(&self, art: Rollenart) -> Option<&dyn Ablaufmodell> {
        matches!(art, Rollenart::Uhs | Rollenart::Einheit).then_some(&Probe as &dyn Ablaufmodell)
    }
}

/// Was ein Lauf getan hat, ohne Kennungen und Uhrzeiten der Aufrufe.
fn ablauf(berichte: &[TaktBericht]) -> Vec<(String, i64, String, Value, u16)> {
    berichte
        .iter()
        .flat_map(|b| b.handlungen.iter())
        .map(|a| {
            let mut rumpf = a.handlung.rumpf.clone().unwrap_or(Value::Null);
            if let Some(o) = rumpf.as_object_mut() {
                o.remove("ereigniszeit");
            }
            (
                a.rolle.clone(),
                a.uebungszeit_ms,
                a.handlung.anlass.clone(),
                rumpf,
                a.status,
            )
        })
        .collect()
}

fn drehbuch(seed: u64) -> Value {
    json!({
        "version": 1,
        "format": "lifeline-hub/drehbuch",
        "title": format!("Probe {seed}"),
        "seed": seed,
        "injects": [],
        "cast": [
            { "role": "UHS 1", "kind": "uhs" },
            { "role": "Streife 1", "kind": "einheit" },
            { "role": "Leitstelle", "kind": "leitstelle" }
        ]
    })
}

/// Übungseinsatz mit Drehbuch, UHS und Streife; die Übung läuft seit [`t0`]. Liefert
/// (Einsatz, Übung).
async fn laufende_uebung(
    app: &axum::Router,
    pool: &SqlitePool,
    cookie: &str,
    seed: u64,
) -> (i64, i64) {
    let (s, v) = anfrage(
        app,
        "POST",
        "/api/exercise-scripts",
        cookie,
        Some(&drehbuch(seed).to_string()),
    )
    .await;
    assert!(s == StatusCode::CREATED || s == StatusCode::CONFLICT, "{v}");
    let script: i64 = sqlx::query_scalar(
        "SELECT id FROM uebung_drehbuch WHERE bezeichnung = ? ORDER BY id DESC LIMIT 1",
    )
    .bind(format!("Probe {seed}"))
    .fetch_one(pool)
    .await
    .unwrap();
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
    let (s, v) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}/status"),
        cookie,
        Some(r#"{"status":"aktiv"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let streife = einheit_bilden(app, cookie, einsatz, "Streife 1").await;
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/exercise"),
        cookie,
        Some(&json!({
            "script_id": script,
            "cast": [{"role": "UHS 1", "uhs_id": uhs}, {"role": "Streife 1", "unit_id": streife}]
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
        "UPDATE uebung SET laeuft_seit = '2026-12-28 12:00:00.000', uebungszeit_ms = 0 \
         WHERE einsatz_id = ? RETURNING id",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    (einsatz, uebung)
}

async fn takte(
    app: &axum::Router,
    pool: &SqlitePool,
    uebung: i64,
    zeiten: &[i64],
) -> Vec<TaktBericht> {
    let mut berichte = Vec::new();
    for &ms in zeiten {
        berichte.push(
            takt_mit(pool, app, uebung, bei(ms), &MitProbe)
                .await
                .unwrap(),
        );
    }
    berichte
}

/// Abnahme: Gleiches Drehbuch, Startwert und Eingaben ergeben denselben Ablauf, gleich, wann und
/// wie oft der Takt aufgerufen wird; der Lauf geht aus der Datenbank weiter (Neustart). Ein
/// anderer Startwert ergibt einen anderen.
#[tokio::test]
async fn gleicher_startwert_gleicher_ablauf() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;

    let (_, a) = laufende_uebung(&app, &pool, &admin, 4711).await;
    let einmal = ablauf(&takte(&app, &pool, a, &[90_000]).await);
    let (_, b) = laufende_uebung(&app, &pool, &admin, 4711).await;
    let gestaffelt = ablauf(&takte(&app, &pool, b, &[3_000, 12_500, 12_900, 41_000, 90_000]).await);
    assert!(einmal.len() >= 5, "{einmal:?}");
    assert_eq!(einmal, gestaffelt);

    let (_, c) = laufende_uebung(&app, &pool, &admin, 4712).await;
    let anders = ablauf(&takte(&app, &pool, c, &[90_000]).await);
    assert_eq!(anders.len(), einmal.len(), "gleiche Handlungen …");
    assert_ne!(anders, einmal, "… mit anderem Zufall");

    // Was die Stellen taten, ging durch: Meldungen 201, die Person 201, das Verbotene 403.
    let status: Vec<(&str, u16)> = einmal
        .iter()
        .map(|(_, _, anlass, _, s)| (anlass.as_str(), *s))
        .collect();
    assert!(
        status.iter().all(|(a, s)| match *a {
            "meldung" | "patient" => *s == 201,
            "verboten" => *s == 403,
            _ => false,
        }),
        "{status:?}"
    );
}

/// Eine abgewiesene Handlung bricht den Takt nicht ab; sie steht im Lauf der Stelle. Die Übung
/// hält das Verbotene nicht an.
#[tokio::test]
async fn abgewiesenes_bleibt_im_lauf_und_bricht_nichts_ab() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung) = laufende_uebung(&app, &pool, &admin, 4711).await;
    takte(&app, &pool, uebung, &[30_000]).await;
    let zustand: String = sqlx::query_scalar("SELECT zustand FROM uebung WHERE id = ?")
        .bind(uebung)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(zustand, "laeuft");
    let lauf: String = sqlx::query_scalar(
        "SELECT lauf FROM uebung_rolle WHERE uebung_id = ? AND rolle = 'Streife 1'",
    )
    .bind(uebung)
    .fetch_one(&pool)
    .await
    .unwrap();
    let lauf: Value = serde_json::from_str(&lauf).unwrap();
    assert_eq!(lauf["abgewiesen"][0]["status"], 403, "{lauf}");
    assert_eq!(
        lauf["abgewiesen"][0]["pfad"],
        format!("/api/incidents/{einsatz}/exercise/pause")
    );

    // Die Besetzung zeigt je Rolle gespielt und den Zustand des Modells.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/exercise/cast"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["cast"][0]["role"], "UHS 1");
    assert_eq!(v["cast"][0]["played"], true);
    assert_eq!(v["cast"][0]["state"], "2 Meldungen", "{v}");
}

/// Pause hält alles an; ein Sprung holt höchstens 60 Schritte je Takt nach, der nächste Takt den
/// Rest.
#[tokio::test]
async fn pause_steht_sprung_holt_nach() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung) = laufende_uebung(&app, &pool, &admin, 4711).await;
    sqlx::query(
        "UPDATE uebung SET zustand = 'pausiert', laeuft_seit = NULL, uebungszeit_ms = 0 WHERE id = ?",
    )
    .bind(uebung)
    .execute(&pool)
    .await
    .unwrap();
    let b = takte(&app, &pool, uebung, &[600_000]).await;
    assert!(b[0].schritte.is_empty() && b[0].handlungen.is_empty());

    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/exercise/resume"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    // Sprung auf 20 Minuten: 121 Schritte je Rolle, also drei Takte.
    sqlx::query(
        "UPDATE uebung SET laeuft_seit = '2026-12-28 12:00:00.000', uebungszeit_ms = 1200000 \
         WHERE id = ?",
    )
    .bind(uebung)
    .execute(&pool)
    .await
    .unwrap();
    let b = takte(&app, &pool, uebung, &[0, 0, 0, 0]).await;
    let je_takt: Vec<usize> = b
        .iter()
        .map(|t| t.schritte.iter().filter(|(r, _)| r == "UHS 1").count())
        .collect();
    assert_eq!(je_takt, vec![60, 60, 1, 0]);
}

/// Besetzt schweigt die Stelle; zurück auf gespielt setzt sie bei der Übungszeit jetzt fort. Der
/// Wechsel steht im ETB. Schalter nur mit „Übung leiten“, nur für bekannte Rollen.
#[tokio::test]
async fn besetzt_schweigt_und_der_wechsel_steht_im_etb() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung) = laufende_uebung(&app, &pool, &admin, 4711).await;
    let pfad = |nr: i64| format!("/api/incidents/{einsatz}/exercise/cast/{nr}/played");

    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &pfad(1),
        &admin,
        Some(&json!({"played": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["cast"][0]["played"], false);
    let (s, _) = anfrage_json(
        &app,
        "PUT",
        &pfad(9),
        &admin,
        Some(&json!({"played": false})),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = anfrage_json(
        &app,
        "PUT",
        &pfad(1),
        &admin,
        Some(&json!({"gespielt": true})),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let b = takte(&app, &pool, uebung, &[60_000]).await;
    assert!(
        b[0].handlungen.iter().all(|h| h.rolle != "UHS 1"),
        "besetzt: die UHS schweigt"
    );
    let etb: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ? \
         AND inhalt = 'Übung: UHS 1 wird ab jetzt besetzt.'",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(etb, 1);

    // Zurück auf gespielt bei echter Uhr: Der Lauf setzt bei der aktuellen Übungszeit fort.
    let (s, _) = anfrage_json(
        &app,
        "PUT",
        &pfad(1),
        &admin,
        Some(&json!({"played": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let lauf_ms: Option<i64> =
        sqlx::query_scalar("SELECT lauf_ms FROM uebung_rolle WHERE uebung_id = ? AND nr = 1")
            .bind(uebung)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(
        lauf_ms.unwrap() > 60_000,
        "keine besetzte Zeit nachholen: {lauf_ms:?}"
    );
}

/// Marke: Meldung, ihr automatischer ETB-Eintrag und die Person tragen `played_by`; Echtes nicht.
/// Die Konten der Stellen stehen in keiner Personenliste, die Kopplungen in keiner Geräteliste.
#[tokio::test]
async fn gespieltes_traegt_die_marke_echtes_nicht() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung) = laufende_uebung(&app, &pool, &admin, 4711).await;
    takte(&app, &pool, uebung, &[10_000]).await;
    let (s, _) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/reports"),
        &admin,
        Some(&json!({
            "absender": "Einsatzleitung",
            "meldeweg": "funk",
            "inhalt": "Echte Meldung",
            "ereigniszeit": "2026-12-28 12:01:00"
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);

    let (_, meldungen) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/reports"),
        &admin,
        None,
    )
    .await;
    let liste = meldungen
        .as_array()
        .or_else(|| meldungen["items"].as_array())
        .cloned()
        .unwrap_or_default();
    let marke = |inhalt_beginnt: &str| {
        liste
            .iter()
            .find(|m| {
                m["inhalt"]
                    .as_str()
                    .unwrap_or("")
                    .starts_with(inhalt_beginnt)
            })
            .unwrap_or_else(|| panic!("{inhalt_beginnt}: {meldungen}"))
            .get("played_by")
            .cloned()
    };
    assert_eq!(marke("UHS 1:"), Some(json!("UHS 1")));
    assert_eq!(marke("Echte"), None);

    let gespielte_etb: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM etb_eintrag e JOIN uebung_rolle ur ON ur.konto_id = e.erfasser_id \
         WHERE e.einsatz_id = ?",
    )
    .bind(einsatz)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(
        gespielte_etb >= 1,
        "der ETB-Eintrag der Meldung hat das Konto der Stelle"
    );
    let (_, etb) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        &admin,
        None,
    )
    .await;
    let text = etb.to_string();
    assert!(text.contains("\"played_by\":\"UHS 1\""), "{text}");

    let (_, personen) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons"),
        &admin,
        None,
    )
    .await;
    let p = personen.to_string();
    assert!(p.contains("\"played_by\":\"UHS 1\""), "{p}");

    // Konten der Stellen: nicht unter den Benutzern, Kopplungen nicht unter den Geräten.
    let (_, benutzer) = anfrage(&app, "GET", "/api/users", &admin, None).await;
    assert!(!benutzer.to_string().contains("· gespielt"), "{benutzer}");
    let (_, geraete) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/devices"),
        &admin,
        None,
    )
    .await;
    assert!(
        !geraete.to_string().contains("Gespielte Stelle"),
        "{geraete}"
    );
}

/// Im Realeinsatz schreibt keine Stelle: Wird die Übung zum Realeinsatz, tut der Takt nichts.
#[tokio::test]
async fn realeinsatz_spielt_nicht() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung) = laufende_uebung(&app, &pool, &admin, 4711).await;
    sqlx::query("UPDATE einsatz SET einsatzart = 'realeinsatz' WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let b = takte(&app, &pool, uebung, &[60_000]).await;
    assert!(b[0].handlungen.is_empty());
    let konten: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM uebung_rolle WHERE uebung_id = ? AND konto_id IS NOT NULL",
    )
    .bind(uebung)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(konten, 0);
}
