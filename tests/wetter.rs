//! Integrationstests des Wetters am Einsatzort (LFH-633), `GET /api/incidents/{id}/weather`,
//! samt aktuellen Bedingungen (LFH-864).
//!
//! Spec: `openspec/changes/archive/2026-09-29-lfh-633-fachmodul-wetter-pegel/specs/lage-wetter-pegel/spec.md`,
//! `openspec/changes/archive/2026-10-01-lfh-864-aktuelle-bedingungen/specs/lage-wetter-pegel/spec.md`.
//!
//! **Kein Test geht ins Netz.** Jeder Router bekommt eine Bright-Sky-Attrappe auf
//! `127.0.0.1` (oder eine tote Adresse) und ein EIGENES `karten_dir` (Tempdir): der
//! Nachschlage-Cache ist je Pfad prozessweit memoisiert, und die Schlüssel hängen nur an der
//! gerundeten Koordinate — mit einem geteilten Verzeichnis sickerten Stände von Test zu Test.
//! Alle Zeitpunkte der Attrappe sind relativ zu `Utc::now()`, damit die Suite nicht altert.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use axum::http::StatusCode;
use chrono::{SecondsFormat, Utc};
use serde_json::{json, Value};

use crate::common;
use common::*;

struct Umgebung {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    _dir: tempfile::TempDir,
}

async fn setup_mit_basis(basis: &str) -> Umgebung {
    let dir = tempfile::tempdir().unwrap();
    let (app, pool) = setup_mit_state(|s| {
        s.karten_dir = dir.path().to_path_buf();
        s.fachebenen = lifeline_hub::karte::FachebenenState::neu()
            .mit_pegel_basis_url("http://127.0.0.1:1")
            .mit_wetter_basis_url(basis);
    })
    .await;
    Umgebung {
        app,
        pool,
        _dir: dir,
    }
}

/// Bright-Sky-Attrappe: `/alerts`, `/weather` und `/current_weather` mit festen Körpern, jede
/// Anfrage gezählt und ihre Anfragezeile mitgeschrieben.
struct Attrappe {
    basis: String,
    anfragen: Arc<Mutex<Vec<String>>>,
    zaehler: Arc<AtomicUsize>,
}

async fn attrappe(alerts: Value, weather: Value) -> Attrappe {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let basis = format!("http://{}", listener.local_addr().unwrap());
    let anfragen = Arc::new(Mutex::new(Vec::new()));
    let zaehler = Arc::new(AtomicUsize::new(0));
    let (a2, z2) = (anfragen.clone(), zaehler.clone());
    tokio::spawn(async move {
        while let Ok((mut sock, _)) = listener.accept().await {
            let (a2, z2) = (a2.clone(), z2.clone());
            let (alerts, weather) = (alerts.clone(), weather.clone());
            tokio::spawn(async move {
                z2.fetch_add(1, Ordering::SeqCst);
                let mut puffer = vec![0u8; 4096];
                let n = sock.read(&mut puffer).await.unwrap_or(0);
                let zeile = String::from_utf8_lossy(&puffer[..n])
                    .lines()
                    .next()
                    .unwrap_or_default()
                    .to_string();
                let body = if zeile.contains("/alerts") {
                    alerts.to_string()
                } else if zeile.contains("/current_weather") {
                    current_weather().to_string()
                } else {
                    weather.to_string()
                };
                a2.lock().unwrap().push(zeile);
                let antwort = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                     Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = sock.write_all(antwort.as_bytes()).await;
            });
        }
    });
    Attrappe {
        basis,
        anfragen,
        zaehler,
    }
}

fn zeit(h: i64) -> String {
    (Utc::now() + chrono::Duration::hours(h)).to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn volle_stunde(h: i64) -> String {
    let jetzt = Utc::now();
    let beginn = jetzt - chrono::Duration::seconds(jetzt.timestamp().rem_euclid(3600));
    (beginn + chrono::Duration::hours(h)).to_rfc3339_opts(SecondsFormat::Secs, true)
}

/// Warnungen wie Bright Sky sie liefert: eine gilt jetzt (mäßig), eine ist angekündigt
/// (schwer), eine ist abgelaufen, eine ist `health`.
fn alerts() -> Value {
    json!({
        "alerts": [
            { "id": 1, "category": "met", "severity": "moderate", "event_de": "STURMBÖEN",
              "headline_de": "Amtliche WARNUNG vor STURMBÖEN",
              "description_de": "Es treten Sturmböen auf.",
              "instruction_de": "Gegenstände sichern.",
              "effective": zeit(-2), "onset": zeit(-1), "expires": zeit(2) },
            { "id": 2, "category": "met", "severity": "severe", "event_de": "ORKANARTIGE BÖEN",
              "headline_de": "Amtliche UNWETTERWARNUNG vor ORKANARTIGEN BÖEN",
              "description_de": null, "instruction_de": null,
              "effective": zeit(-1), "onset": zeit(3), "expires": zeit(6) },
            { "id": 3, "category": "met", "severity": "minor", "event_de": "WINDBÖEN",
              "headline_de": "Amtliche WARNUNG vor WINDBÖEN",
              "effective": zeit(-6), "onset": zeit(-5), "expires": zeit(-1) },
            { "id": 4, "category": "health", "severity": "moderate", "event_de": "HITZE",
              "headline_de": "Amtliche WARNUNG vor HITZE",
              "effective": zeit(-1), "onset": zeit(-1), "expires": zeit(5) }
        ],
        "location": { "warn_cell_id": 704011001, "name": "Stadt Bremen",
                      "name_short": "Bremen", "district": "Bremen", "state": "Bremen",
                      "state_short": "HB" }
    })
}

/// 25 Stunden ab der NÄCHSTEN vollen Stunde: so fällt auch dann keine als vergangen weg,
/// wenn der Test über eine Stundengrenze läuft.
fn weather() -> Value {
    let stunden: Vec<Value> = (1..26)
        .map(|h| {
            json!({ "timestamp": volle_stunde(h), "source_id": 2977,
                    "temperature": 18.6, "precipitation": 0.0,
                    "precipitation_probability": if h == 2 { Value::Null } else { json!(20) },
                    "wind_speed": 11.1, "wind_gust_speed": 18.5, "wind_direction": 192 })
        })
        .collect();
    json!({
        "weather": stunden,
        "sources": [{ "id": 2977, "station_name": "BREMEN", "distance": 4200.0,
                      "observation_type": "forecast" }]
    })
}

/// Messung der Station Bremen vor zehn Minuten; Wind und Böen aus Bremen-Flughafen ergänzt.
fn current_weather() -> Value {
    let gemessen =
        (Utc::now() - chrono::Duration::minutes(10)).to_rfc3339_opts(SecondsFormat::Secs, true);
    json!({
        "weather": {
            "source_id": 1, "timestamp": gemessen, "icon": "rain", "condition": "rain",
            "temperature": 15.3, "relative_humidity": null, "wind_speed_10": 10.8,
            "wind_direction_10": 140, "wind_gust_speed_10": 12.0, "wind_gust_speed_60": 16.6,
            "precipitation_60": 0.4,
            "fallback_source_ids": { "wind_speed_10": 2, "wind_gust_speed_60": 2 }
        },
        "sources": [
            { "id": 1, "station_name": "Bremen", "distance": 3887.0, "lat": 53.0451,
              "lon": 8.79808, "observation_type": "synop" },
            { "id": 2, "station_name": "Bremen-Flughafen", "distance": 5120.0, "lat": 53.047,
              "lon": 8.787, "observation_type": "synop" }
        ]
    })
}

fn pfad(einsatz: i64) -> String {
    format!("/api/incidents/{einsatz}/weather")
}

/// Einsatzort per Kopfdaten-PATCH setzen. Bremen-Mitte, nicht auf einer Rundungsgrenze.
async fn ort_setzen(app: &axum::Router, cookie: &str, einsatz: i64) {
    let (status, json) = anfrage(
        app,
        "PATCH",
        &format!("/api/incidents/{einsatz}"),
        cookie,
        Some(r#"{"einsatzort_lat":53.0793,"einsatzort_lon":8.8017}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
}

/// `ort_seit` steht auch bei Ausfall und ohne Ort: Nur daran sieht das Gerät dann, dass sein Stand
/// für einen anderen Ort galt. Es ist der Zeitpunkt der letzten Verlegung, der Ort steckt nicht darin.
#[tokio::test]
async fn ort_seit_wechselt_mit_dem_einsatzort_und_nur_mit_ihm() {
    let u = setup_mit_basis("http://127.0.0.1:1").await;
    let admin = login_cookie(&u.app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&u.app, &admin).await;
    let kopf = format!("/api/incidents/{einsatz}");
    sqlx::query("UPDATE einsatz SET angelegt_at = '2026-01-01 00:00:00' WHERE id = ?")
        .bind(einsatz)
        .execute(&u.pool)
        .await
        .unwrap();
    let ort = |lat: Value, lon: Value| json!({ "einsatzort_lat": lat, "einsatzort_lon": lon });
    let bremen = ort(json!(53.0793), json!(8.8017));
    let hannover = ort(json!(52.3759), json!(9.732));
    for (patch, zustand, is_verlegt) in [
        (json!({ "stichwort": "Sturm" }), "kein_ort", false),
        (bremen.clone(), "ausfall", true),
        (bremen, "ausfall", false),
        (json!({ "stichwort": "Orkan" }), "ausfall", false),
        (hannover, "ausfall", true),
        (ort(Value::Null, Value::Null), "kein_ort", true),
    ] {
        let vorher =
            anfrage(&u.app, "GET", &pfad(einsatz), &admin, None).await.1["ort_seit"].clone();
        assert!(
            vorher.as_str().unwrap().starts_with("2026-01-01"),
            "{vorher}"
        );
        let (status, k) = anfrage(&u.app, "PATCH", &kopf, &admin, Some(&patch.to_string())).await;
        assert_eq!(status, StatusCode::OK, "{k}");
        let (_, v) = anfrage(&u.app, "GET", &pfad(einsatz), &admin, None).await;
        assert_eq!(v["warnungen"]["zustand"], zustand, "{v}");
        if is_verlegt {
            assert_ne!(v["ort_seit"], vorher, "{patch}");
            assert_eq!(v["ort_seit"], k["vermerke"]["einsatzort_koordinate"]["at"]);
        } else {
            assert_eq!(v["ort_seit"], vorher, "{patch}");
        }
        // Der Vermerk zählt Sekunden: Die nächste Verlegung soll nicht in dieselbe fallen.
        sqlx::query("UPDATE einsatz_feld_vermerk SET geaendert_at = '2026-01-01 12:00:00'")
            .execute(&u.pool)
            .await
            .unwrap();
    }
}

#[tokio::test]
async fn ohne_ort_kein_ort_und_keine_anfrage() {
    let a = attrappe(alerts(), weather()).await;
    let u = setup_mit_basis(&a.basis).await;
    let admin = login_cookie(&u.app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&u.app, &admin).await;

    let (status, json) = anfrage(&u.app, "GET", &pfad(einsatz), &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    assert_eq!(
        json,
        json!({
            "ort_seit": json["ort_seit"],
            "warnungen": { "zustand": "kein_ort" },
            "vorhersage": { "zustand": "kein_ort" },
            "aktuell": { "zustand": "kein_ort" }
        })
    );
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    assert_eq!(a.zaehler.load(Ordering::SeqCst), 0, "kein Abruf ohne Ort");
}

#[tokio::test]
async fn mit_ort_warnungen_samt_gemeinde_und_vorhersage() {
    let roh = alerts();
    let wetter_roh = weather();
    let a = attrappe(roh.clone(), wetter_roh.clone()).await;
    let u = setup_mit_basis(&a.basis).await;
    let admin = login_cookie(&u.app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&u.app, &admin).await;
    ort_setzen(&u.app, &admin, einsatz).await;

    let (status, json) = anfrage(&u.app, "GET", &pfad(einsatz), &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    assert_eq!(
        json["ort"],
        json!({ "name": "Stadt Bremen", "kreis": "Bremen", "land": "Bremen" })
    );

    let w = &json["warnungen"];
    assert_eq!(w["zustand"], "ok");
    assert!(w["abgerufen_at"].as_str().unwrap().ends_with('Z'));
    let daten = w["daten"].as_array().unwrap();
    assert_eq!(daten.len(), 2, "abgelaufene und `health` fehlen: {daten:?}");
    // Stufe absteigend: die angekündigte Unwetterwarnung steht vorn.
    assert_eq!(daten[0]["stufe"], "schwer");
    assert_eq!(daten[0]["ereignis"], "ORKANARTIGE BÖEN");
    assert!(!daten[0].as_object().unwrap().contains_key("beschreibung"));
    assert_eq!(daten[1]["stufe"], "maessig");
    assert_eq!(daten[1]["ueberschrift"], "Amtliche WARNUNG vor STURMBÖEN");
    assert_eq!(daten[1]["beschreibung"], "Es treten Sturmböen auf.");
    assert_eq!(daten[1]["handlungsempfehlung"], "Gegenstände sichern.");
    assert_eq!(daten[1]["beginn"], roh["alerts"][0]["onset"]);
    assert_eq!(daten[1]["ende"], roh["alerts"][0]["expires"]);

    let v = &json["vorhersage"];
    assert_eq!(v["zustand"], "ok");
    assert_eq!(v["daten"]["station"], "BREMEN");
    assert_eq!(v["daten"]["entfernung_m"], 4200.0);
    let stunden = v["daten"]["stunden"].as_array().unwrap();
    assert_eq!(stunden.len(), 25);
    assert_eq!(
        stunden[0]["zeitpunkt"],
        wetter_roh["weather"][0]["timestamp"]
    );
    assert_eq!(stunden[0]["niederschlag_wahrscheinlichkeit"], 20.0);
    assert!(
        !stunden[1]
            .as_object()
            .unwrap()
            .contains_key("niederschlag_wahrscheinlichkeit"),
        "ein fehlender Wert fehlt, er wird nicht 0"
    );

    // LFH-864: die Messung der Station, ergänzte Werte mit ihrer Station.
    let k = &json["aktuell"];
    assert_eq!(k["zustand"], "ok");
    assert!(k["abgerufen_at"].as_str().unwrap().ends_with('Z'));
    assert_eq!(
        k["daten"]["station"],
        json!({ "name": "Bremen", "entfernung_m": 3887.0 })
    );
    assert_eq!(k["daten"]["symbol"], "regen");
    assert_eq!(k["daten"]["temperatur_c"], 15.3);
    assert_eq!(
        k["daten"]["boeen_kmh"], 16.6,
        "stärkste Böe der letzten Stunde"
    );
    assert!(
        !k["daten"]
            .as_object()
            .unwrap()
            .contains_key("luftfeuchte_prozent"),
        "`null` fehlt, er wird nicht 0"
    );
    assert_eq!(
        k["daten"]["ergaenzt"],
        json!([{ "station": { "name": "Bremen-Flughafen", "entfernung_m": 5120.0 },
                 "groessen": ["wind", "boeen"] }])
    );

    // Nur die gerundete Koordinate geht an die Quelle, und ein zweiter Aufruf kommt aus dem
    // Cache.
    let anfragen = a.anfragen.lock().unwrap().clone();
    assert_eq!(anfragen.len(), 3, "{anfragen:?}");
    assert!(
        anfragen
            .iter()
            .all(|z| z.contains("lat=53.08&lon=8.80") && !z.contains("53.079")),
        "{anfragen:?}"
    );
    anfrage(&u.app, "GET", &pfad(einsatz), &admin, None).await;
    assert_eq!(a.zaehler.load(Ordering::SeqCst), 3, "frisch aus dem Cache");
}

#[tokio::test]
async fn tote_quelle_ist_ausfall_fuer_alle_teile_und_trotzdem_200() {
    let u = setup_mit_basis("http://127.0.0.1:1").await;
    let admin = login_cookie(&u.app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&u.app, &admin).await;
    ort_setzen(&u.app, &admin, einsatz).await;

    let (status, json) = anfrage(&u.app, "GET", &pfad(einsatz), &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    assert_eq!(
        json,
        json!({
            "ort_seit": json["ort_seit"],
            "warnungen": { "zustand": "ausfall" },
            "vorhersage": { "zustand": "ausfall" },
            "aktuell": { "zustand": "ausfall" }
        })
    );
    // Die Pegel bleiben davon unberührt.
    let (status, _) = anfrage(
        &u.app,
        "GET",
        &format!("/api/incidents/{einsatz}/gauges"),
        &admin,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn beobachter_liest() {
    let u = setup_mit_basis("http://127.0.0.1:1").await;
    let admin = login_cookie(&u.app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&u.app, &admin).await;
    let beob = benutzer_anlegen(&u.app, &admin, "beobachter", "keine").await;
    rolle_setzen(&u.app, &admin, einsatz, beob, "beobachter").await;
    let beob_cookie = login_cookie(&u.app, "beobachter", "beobachterpw1").await;

    let (status, json) = anfrage(&u.app, "GET", &pfad(einsatz), &beob_cookie, None).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    assert_eq!(json["warnungen"]["zustand"], "kein_ort");
}

/// Modul ausgeblendet → 403 fürs Mitglied; die Pegel-Liste antwortet weiter mit 200.
#[tokio::test]
async fn modul_ausgeblendet_ist_403_pegel_bleiben_200() {
    let u = setup_mit_basis("http://127.0.0.1:1").await;
    let admin = login_cookie(&u.app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&u.app, &admin).await;
    let fid = benutzer_anlegen(&u.app, &admin, "frieda", "keine").await;
    rolle_setzen(&u.app, &admin, einsatz, fid, "fuehrungspersonal").await;
    let frieda = login_cookie(&u.app, "frieda", "friedapw1").await;

    let (status, json) = anfrage(
        &u.app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/wetter-pegel"),
        &admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{json:?}");

    let (status, _) = anfrage(&u.app, "GET", &pfad(einsatz), &frieda, None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    for suffix in ["gauges", "gauges/history"] {
        let (status, _) = anfrage(
            &u.app,
            "GET",
            &format!("/api/incidents/{einsatz}/{suffix}"),
            &frieda,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{suffix} bleibt modul-los");
    }
}

#[tokio::test]
async fn fremde_org_wird_abgewiesen() {
    let a = attrappe(alerts(), weather()).await;
    let u = setup_mit_basis(&a.basis).await;
    let admin = login_cookie(&u.app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&u.app, &admin).await;
    ort_setzen(&u.app, &admin, einsatz).await;
    fremde_org_anlegen(&u.pool, "Fremd-Orga", "fremd", "fremdpw1", "fuehrungskraft").await;
    let fremd = login_cookie(&u.app, "fremd", "fremdpw1").await;

    // Der Org-Floor des Einsatz-Kontexts antwortet plattformweit mit 403 (wie bei den
    // Pegel-Routen); ein unbekannter Einsatz ist 404. Beides ohne Abruf bei der Quelle.
    let (status, json) = anfrage(&u.app, "GET", &pfad(einsatz), &fremd, None).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{json:?}");
    assert!(json.get("warnungen").is_none());
    let (status, _) = anfrage(&u.app, "GET", &pfad(999_999), &admin, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    assert_eq!(a.zaehler.load(Ordering::SeqCst), 0);
}

/// LLH-2509: Die Route hält gesehene Warnungen am Einsatz fest; was inzwischen beendet ist, steht
/// für jedes Mitglied gleich unter `warnungen.abgelaufen`, auch wenn die Quelle ausgefallen ist.
#[tokio::test]
async fn verlauf_haelt_fest_und_liefert_abgelaufene_fuer_jedes_geraet() {
    let a = attrappe(alerts(), weather()).await;
    let u = setup_mit_basis(&a.basis).await;
    let admin = login_cookie(&u.app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&u.app, &admin).await;
    ort_setzen(&u.app, &admin, einsatz).await;

    let (status, json) = anfrage(&u.app, "GET", &pfad(einsatz), &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    assert!(
        !json["warnungen"]
            .as_object()
            .unwrap()
            .contains_key("abgelaufen"),
        "ohne Verlauf fehlt die Liste: {json:?}"
    );
    // Festgehalten: die geltende und die angekündigte, nicht die schon abgelaufene und nicht
    // `health`; die Warnzelle der Quelle dabei.
    let zeilen: Vec<(String, Option<String>)> = sqlx::query_as(
        "SELECT ereignis, warnzelle FROM einsatz_wetterwarnung WHERE einsatz_id = ? \
         ORDER BY ereignis",
    )
    .bind(einsatz)
    .fetch_all(&u.pool)
    .await
    .unwrap();
    assert_eq!(
        zeilen,
        vec![
            ("ORKANARTIGE BÖEN".into(), Some("Stadt Bremen".into())),
            ("STURMBÖEN".into(), Some("Stadt Bremen".into())),
        ]
    );

    // Eine früher gesehene Warnung, deren Ende verstrichen ist.
    sqlx::query(
        "INSERT INTO einsatz_wetterwarnung (einsatz_id, kennung, stufe, ereignis, ueberschrift, \
         beginn_at, ende_at, warnzelle, gesehen_at) VALUES (?, 'k-frost', 'gering', 'FROST', \
         'Amtliche WARNUNG vor FROST', datetime('now', '-5 hours'), datetime('now', '-1 hours'), \
         'Stadt Bremen', datetime('now', '-4 hours'))",
    )
    .bind(einsatz)
    .execute(&u.pool)
    .await
    .unwrap();

    let beob = benutzer_anlegen(&u.app, &admin, "beobachter", "keine").await;
    rolle_setzen(&u.app, &admin, einsatz, beob, "beobachter").await;
    let beob_cookie = login_cookie(&u.app, "beobachter", "beobachterpw1").await;
    for cookie in [&admin, &beob_cookie] {
        let (status, json) = anfrage(&u.app, "GET", &pfad(einsatz), cookie, None).await;
        assert_eq!(status, StatusCode::OK, "{json:?}");
        let liste = json["warnungen"]["abgelaufen"].as_array().unwrap();
        assert_eq!(liste.len(), 1, "{liste:?}");
        assert_eq!(liste[0]["ereignis"], "FROST");
        assert_eq!(liste[0]["kennung"], "k-frost");
        assert_eq!(liste[0]["warnzelle"], "Stadt Bremen");
        assert!(liste[0]["ende"].as_str().unwrap().ends_with('Z'));
        assert!(!liste[0].as_object().unwrap().contains_key("aufgehoben_at"));
        // Gezählt wird weiter nur, was gilt oder angekündigt ist.
        assert_eq!(json["warnungen"]["daten"].as_array().unwrap().len(), 2);
    }
}

/// LLH-2509: Fällt die Quelle aus, steht der Verlauf trotzdem da.
#[tokio::test]
async fn verlauf_steht_auch_bei_ausfall() {
    let u = setup_mit_basis("http://127.0.0.1:1").await;
    let admin = login_cookie(&u.app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&u.app, &admin).await;
    ort_setzen(&u.app, &admin, einsatz).await;
    sqlx::query(
        "INSERT INTO einsatz_wetterwarnung (einsatz_id, kennung, stufe, ereignis, ueberschrift, \
         ende_at, gesehen_at, aufgehoben_at) VALUES (?, 'k1', 'schwer', 'GEWITTER', \
         'Amtliche UNWETTERWARNUNG vor GEWITTER', datetime('now', '+3 hours'), \
         datetime('now', '-2 hours'), datetime('now', '-1 hours'))",
    )
    .bind(einsatz)
    .execute(&u.pool)
    .await
    .unwrap();

    let (status, json) = anfrage(&u.app, "GET", &pfad(einsatz), &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    assert_eq!(json["warnungen"]["zustand"], "ausfall");
    let liste = json["warnungen"]["abgelaufen"].as_array().unwrap();
    assert_eq!(liste.len(), 1);
    assert_eq!(liste[0]["ereignis"], "GEWITTER");
    assert!(liste[0]["aufgehoben_at"].as_str().unwrap().ends_with('Z'));
}

/// LLH-2621: Der Verlauf für die Einsatzakte nennt alle Fassungen samt Ende-Art und ruft die
/// Quelle nie ab; am abgeschlossenen Einsatz gilt der Abschluss als Bezug.
#[tokio::test]
async fn warnungsverlauf_fuer_die_akte_ohne_abruf() {
    let a = attrappe(alerts(), weather()).await;
    let u = setup_mit_basis(&a.basis).await;
    let admin = login_cookie(&u.app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&u.app, &admin).await;
    ort_setzen(&u.app, &admin, einsatz).await;
    let vorher = a.zaehler.load(Ordering::SeqCst);
    sqlx::query(
        "INSERT INTO einsatz_wetterwarnung (einsatz_id, kennung, stufe, ereignis, ueberschrift, \
         beginn_at, ende_at, warnzelle, gesehen_at, aufgehoben_at) VALUES \
         (?1, 'k1', 'schwer', 'GEWITTER', 'Amtliche UNWETTERWARNUNG vor GEWITTER', \
          datetime('now', '-3 hours'), datetime('now', '+3 hours'), 'Stadt Bremen', \
          datetime('now', '-3 hours'), datetime('now', '-1 hours')), \
         (?1, 'k2', 'gering', 'FROST', 'Amtliche WARNUNG vor FROST', \
          datetime('now', '-2 hours'), datetime('now', '+5 hours'), 'Stadt Bremen', \
          datetime('now', '-2 hours'), NULL)",
    )
    .bind(einsatz)
    .execute(&u.pool)
    .await
    .unwrap();

    let warnungen = format!("/api/incidents/{einsatz}/weather/warnings");
    let (status, json) = anfrage(&u.app, "GET", &warnungen, &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    assert_eq!(json["warnzelle_einsatzort"], "Stadt Bremen");
    let e = json["eintraege"].as_array().unwrap();
    assert_eq!(e.len(), 2, "{json:?}");
    assert_eq!(e[0]["warnung"]["kennung"], "k1");
    assert_eq!(e[0]["ende_art"], "aufgehoben");
    assert!(e[0]["beendet_at"].as_str().unwrap().ends_with('Z'));
    assert_eq!(e[1]["ende_art"], "gilt_noch");
    assert!(!e[1].as_object().unwrap().contains_key("beendet_at"));

    // Abgeschlossen: was beim Abschluss noch lief, galt bei Abschluss noch.
    sqlx::query(
        "UPDATE einsatz SET status = 'abgeschlossen', abgeschlossen_at = datetime('now', '-30 minutes') \
         WHERE id = ?",
    )
    .bind(einsatz)
    .execute(&u.pool)
    .await
    .unwrap();
    let (status, json) = anfrage(&u.app, "GET", &warnungen, &admin, None).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    assert_eq!(json["eintraege"][1]["ende_art"], "galt_bei_abschluss");

    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    assert_eq!(
        a.zaehler.load(Ordering::SeqCst),
        vorher,
        "kein Abruf bei der Quelle"
    );
}

/// LLH-2621: Der Verlauf ist am Modul gegatet wie die Wetter-Route.
#[tokio::test]
async fn warnungsverlauf_modul_ausgeblendet_ist_403() {
    let u = setup_mit_basis("http://127.0.0.1:1").await;
    let admin = login_cookie(&u.app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&u.app, &admin).await;
    let fid = benutzer_anlegen(&u.app, &admin, "frieda", "keine").await;
    rolle_setzen(&u.app, &admin, einsatz, fid, "fuehrungspersonal").await;
    let frieda = login_cookie(&u.app, "frieda", "friedapw1").await;
    let warnungen = format!("/api/incidents/{einsatz}/weather/warnings");
    let (status, json) = anfrage(&u.app, "GET", &warnungen, &frieda, None).await;
    assert_eq!(status, StatusCode::OK, "{json:?}");
    assert_eq!(json["eintraege"], json!([]));

    let (status, _) = anfrage(
        &u.app,
        "PUT",
        &format!("/api/incidents/{einsatz}/module-overrides/wetter-pegel"),
        &admin,
        Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = anfrage(&u.app, "GET", &warnungen, &frieda, None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}
