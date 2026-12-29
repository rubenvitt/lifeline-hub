//! Gespielte Unfallhilfsstelle (LLH-2719, Trainingsmodus 5/11): Die UHS baut auf, nimmt nach Rate
//! und Sichtungsmix auf, sichtet, legt auf Plätze, behandelt und entlässt oder meldet Transport.
//! Übergeben wird erst, wenn das Rettungsmittel am Patienten eingetroffen ist; bleibt es aus,
//! werden die Meldungen dringlicher. Koppelt jemand ein echtes Gerät an der UHS, hört das Spielen
//! auf.

use axum::http::StatusCode;
use chrono::{DateTime, Duration, TimeZone, Utc};
use serde_json::{json, Value};
use sqlx::SqlitePool;

use crate::common::{anfrage, anfrage_json, login_cookie, setup_mit_pool_und_live};
use lifeline_hub::uebung::spieler::modell::Standardmodelle;
use lifeline_hub::uebung::spieler::{takt_mit, TaktBericht};

const MIN: i64 = 60_000;

fn bei(ms: i64) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 28, 12, 0, 0).unwrap() + Duration::milliseconds(ms)
}

/// Übungseinsatz mit einer aktiven UHS ohne Plätze und einem Drehbuch, dessen Rolle „UHS 1“ die
/// Werte `modell` trägt; die Übung läuft seit T+0. Liefert (Einsatz, Übung, UHS).
async fn uebung_mit_uhs(
    app: &axum::Router,
    pool: &SqlitePool,
    cookie: &str,
    titel: &str,
    seed: u64,
    modell: Value,
) -> (i64, i64, i64) {
    let drehbuch = json!({
        "version": 1,
        "format": "lifeline-hub/drehbuch",
        "title": titel,
        "seed": seed,
        "injects": [],
        "cast": [{ "role": "UHS 1", "kind": "uhs", "model": modell }]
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
    (einsatz, uebung, uhs)
}

/// Takte bis `bis_ms`, alle zehn Minuten Übungszeit einer (so viel holt ein Takt nach).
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
        ms = (ms + 10 * MIN).min(bis_ms);
        berichte.push(
            takt_mit(pool, app, uebung, bei(ms), &Standardmodelle)
                .await
                .unwrap(),
        );
    }
    berichte
}

fn handlungen(berichte: &[TaktBericht]) -> Vec<(i64, String, u16)> {
    berichte
        .iter()
        .flat_map(|b| b.handlungen.iter())
        .map(|a| (a.uebungszeit_ms, a.handlung.anlass.clone(), a.status))
        .collect()
}

/// Inhalte der Meldungen der gespielten UHS, in Reihenfolge.
async fn meldungen(pool: &SqlitePool, einsatz: i64) -> Vec<(String, String, String)> {
    sqlx::query_as(
        "SELECT m.inhalt, m.meldungsart, m.prioritaet FROM meldung m \
         JOIN uebung_rolle ur ON ur.konto_id = m.erfasst_von_id \
         WHERE m.einsatz_id = ? ORDER BY m.id",
    )
    .bind(einsatz)
    .fetch_all(pool)
    .await
    .unwrap()
}

/// Abnahme: Aufbau, Zulauf, Sichtung, Plätze, Behandlung, Entlassung und Lagemeldung, alles durch
/// die Routen des UHS-Laptops und ohne abgewiesene Anfrage; gleicher Startwert, gleicher Ablauf,
/// auch mit anders verteilten Takten.
#[tokio::test]
async fn uhs_spielt_den_ablauf_und_bleibt_bei_gleichem_startwert_gleich() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let modell = json!({
        "zulauf_je_stunde": 30,
        "plaetze": 3,
        "aufbau_min": 2,
        "lagemeldung_min": 20,
        "transport": {"sk1": 0, "sk2": 0, "sk3": 0},
        "behandlung_min": {"sk1": [5, 8], "sk2": [5, 8], "sk3": [5, 8]}
    });
    let (einsatz, uebung, uhs) =
        uebung_mit_uhs(&app, &pool, &admin, "UHS A", 2026, modell.clone()).await;
    let a = handlungen(&spielen(&app, &pool, uebung, 0, 60 * MIN).await);

    let abgewiesen: Vec<_> = a.iter().filter(|(_, _, s)| *s >= 300).collect();
    assert!(abgewiesen.is_empty(), "{abgewiesen:?}");
    let zahl = |anlass: &str| a.iter().filter(|(_, x, _)| x == anlass).count();
    assert_eq!(zahl("uhs_plaetze_anlegen"), 1);
    assert!(zahl("uhs_aufnahme") >= 15, "Zulauf 30/h: {a:?}");
    assert_eq!(zahl("uhs_sichtung"), zahl("uhs_aufnahme"));
    assert!(zahl("uhs_platz") >= 5, "{a:?}");
    assert!(zahl("uhs_entlassen") >= 5, "{a:?}");

    // Plätze angelegt, Patienten mit der Marke, die Meldungen an die Einsatzleitung.
    let (s, v) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/uhs/{uhs}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v["plaetze"].as_array().unwrap().len(), 3, "{v}");
    let (s, personen) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let personen = personen.as_array().unwrap();
    assert_eq!(personen.len(), zahl("uhs_aufnahme"));
    assert!(
        personen.iter().all(|p| p["played_by"] == "UHS 1"),
        "{personen:?}"
    );
    let m = meldungen(&pool, einsatz).await;
    assert_eq!(
        m[0],
        (
            "UHS Festplatz: Aufbau abgeschlossen, einsatzbereit mit 3 Plätzen.".to_string(),
            "lagemeldung".to_string(),
            "normal".to_string()
        )
    );
    assert!(
        m.iter()
            .any(|(i, _, _)| i.starts_with("UHS Festplatz: ") && i.contains("von 3 Plätzen belegt")),
        "{m:?}"
    );

    // Der Zustandstext steht an der Besetzung.
    let (_, cast) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/exercise/cast"),
        &admin,
        None,
    )
    .await;
    let lage = cast["cast"][0]["state"].as_str().unwrap_or_default();
    assert!(
        lage.contains("/3 Plätze") && lage.contains("wartend"),
        "{cast}"
    );

    let (_, zweite, _) = uebung_mit_uhs(&app, &pool, &admin, "UHS B", 2026, modell).await;
    let mut b = Vec::new();
    for ms in [
        3 * MIN,
        9 * MIN,
        19 * MIN,
        25 * MIN,
        35 * MIN,
        45 * MIN,
        52 * MIN,
        60 * MIN,
    ] {
        b.extend(handlungen(&[takt_mit(
            &pool,
            &app,
            zweite,
            bei(ms),
            &Standardmodelle,
        )
        .await
        .unwrap()]));
    }
    // Ein Takt holt höchstens 60 Schritte nach: Der Schritt bei T+60 steht nur im zweiten Lauf.
    let a: Vec<_> = a.into_iter().filter(|h| h.0 < 60 * MIN).collect();
    let b: Vec<_> = b.into_iter().filter(|h| h.0 < 60 * MIN).collect();
    let erste = a.iter().zip(&b).position(|(x, y)| x != y);
    assert_eq!(
        (erste, a.len()),
        (None, b.len()),
        "gleicher Startwert, gleicher Ablauf: ab {:?}",
        erste.map(|i| (
            &a[i.saturating_sub(3)..(i + 3).min(a.len())],
            &b[i.saturating_sub(3)..(i + 3).min(b.len())]
        ))
    );
}

/// Transport: Die UHS fordert keinen RTW an, sie meldet den Bedarf. Bleibt er aus, erinnert sie
/// dringlicher; erst mit dem eingetroffenen Rettungsmittel übergibt sie (Verbleib Transport mit
/// Rufname und Einsatznummer). Einen Patienten, den die Einsatzleitung ihr zuweist, übernimmt sie.
#[tokio::test]
async fn transport_erst_mit_eingetroffenem_rettungsmittel() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let modell = json!({
        "zulauf_je_stunde": 0,
        "plaetze": 2,
        "aufbau_min": 0,
        "lagemeldung_min": 0,
        "transport": {"sk1": 100},
        "behandlung_min": {"sk1": [2, 2]}
    });
    let (einsatz, uebung, uhs) =
        uebung_mit_uhs(&app, &pool, &admin, "UHS Transport", 7, modell).await;
    let (s, p) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &admin,
        Some(&json!({"name": "Mustermann", "uhs_id": uhs, "sichtung": "sk1"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{p}");
    let pid = p["id"].as_i64().unwrap();

    let a = handlungen(&spielen(&app, &pool, uebung, 0, 20 * MIN).await);
    let abgewiesen: Vec<_> = a.iter().filter(|(_, _, s)| *s >= 300).collect();
    assert!(abgewiesen.is_empty(), "{abgewiesen:?}");
    let person = |app: axum::Router, admin: String| async move {
        let (_, v) = anfrage(
            &app,
            "GET",
            &format!("/api/incidents/{einsatz}/persons/{pid}"),
            &admin,
            None,
        )
        .await;
        v
    };
    let v = person(app.clone(), admin.clone()).await;
    assert_eq!(v["transport_prioritaet"], "sofort", "{v}");
    assert_eq!(v["aktuelle_uhs_id"], uhs, "noch in der UHS: {v}");
    let m = meldungen(&pool, einsatz).await;
    let nr = format!("R-{:03}", v["registrier_nr"].as_i64().unwrap());
    assert!(
        m.contains(&(
            format!("UHS Festplatz: Benötigen Transport für {nr}, SK I, sofort, liegend."),
            "sofortmeldung".into(),
            "sofort".into()
        )),
        "{m:?}"
    );
    assert!(
        m.iter()
            .any(|(i, _, _)| i
                .starts_with(&format!("UHS Festplatz: Transport für {nr} weiter offen"))),
        "nach 15 min erinnert: {m:?}"
    );

    // Die Einsatzleitung fordert an, die Leitstelle sagt zu, der RTW trifft ein.
    let rm = format!("/api/incidents/{einsatz}/resource-requests");
    let (s, n) = anfrage_json(
        &app,
        "POST",
        &rm,
        &admin,
        Some(&json!({"art": "RTW", "adressat_kategorie": "leitstelle", "person_id": pid})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{n}");
    let nid = n["id"].as_i64().unwrap();
    let (s, z) = anfrage_json(
        &app,
        "POST",
        &format!("{rm}/{nid}/commitment"),
        &admin,
        Some(&json!({"rufnamen": ["RTW 1/83-1"], "leitstelle_einsatznummer": "2612-0042"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{z}");
    let vorher = meldungen(&pool, einsatz).await.len();
    spielen(&app, &pool, uebung, 20 * MIN, 35 * MIN).await;
    assert_eq!(
        meldungen(&pool, einsatz).await.len(),
        vorher,
        "zugesagt: keine Erinnerung mehr"
    );
    assert_eq!(
        person(app.clone(), admin.clone()).await["aktuelle_uhs_id"],
        uhs
    );

    for stufe in ["unterwegs", "eingetroffen"] {
        let (s, j) = anfrage_json(
            &app,
            "POST",
            &format!("{rm}/{nid}/status"),
            &admin,
            Some(&json!({"status": stufe})),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{stufe}: {j}");
    }
    let b = handlungen(&spielen(&app, &pool, uebung, 35 * MIN, 40 * MIN).await);
    assert!(
        b.iter().any(|(_, x, s)| x == "uhs_uebergabe" && *s < 300),
        "{b:?}"
    );
    let v = person(app.clone(), admin.clone()).await;
    assert_eq!(v["aktuelle_verbleib_art"], "transport", "{v}");
    assert!(v["aktuelle_uhs_id"].is_null(), "{v}");
}

/// Abnahme: Koppelt jemand ein echtes UHS-Tablet an der gespielten UHS, hört das Spielen auf; das
/// ETB hält es unter der Regie fest. Zurück auf gespielt zählt dasselbe Gerät nicht mehr, ein neu
/// eingelöstes wieder.
#[tokio::test]
async fn echtes_tablet_uebernimmt_die_uhs() {
    let (app, pool, _live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (einsatz, uebung, uhs) =
        uebung_mit_uhs(&app, &pool, &admin, "UHS Übernahme", 3, json!({})).await;
    spielen(&app, &pool, uebung, 0, MIN).await;

    // Ein Lagemonitor übernimmt nichts.
    for (ansicht, bezeichnung) in [("lagemonitor", "Monitor 1"), ("uhs-tablet", "Tablet 1")] {
        let mut body = json!({"ansicht": ansicht, "bezeichnung": bezeichnung});
        if ansicht != "lagemonitor" {
            body["uhs_id"] = uhs.into();
        }
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/devices"),
            &admin,
            Some(&body),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        let code = v["code"]["code"].as_str().unwrap().to_string();
        let (s, v) = anfrage_json(
            &app,
            "POST",
            "/api/devices/pair",
            "",
            Some(&json!({ "code": code })),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
        if ansicht == "lagemonitor" {
            let b = spielen(&app, &pool, uebung, MIN, 2 * MIN).await;
            assert!(b[0].uebernommen.is_empty());
        }
    }

    let b = spielen(&app, &pool, uebung, 2 * MIN, 3 * MIN).await;
    assert_eq!(b[0].uebernommen.len(), 1);
    assert!(b[0].handlungen.is_empty(), "besetzt: die UHS schweigt");
    let (inhalt, verfasser): (String, String) = sqlx::query_as(
        "SELECT e.inhalt, b.anzeigename FROM etb_eintrag e JOIN benutzer b ON b.id = e.erfasser_id \
         WHERE e.id = ?",
    )
    .bind(b[0].uebernommen[0])
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        inhalt,
        "Übung: UHS 1 wird ab jetzt besetzt (Gerät „Tablet 1“ gekoppelt)."
    );
    assert_eq!(verfasser, "Übungsregie · gespielt");
    let (_, cast) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/exercise/cast"),
        &admin,
        None,
    )
    .await;
    assert_eq!(cast["cast"][0]["played"], false, "{cast}");

    // Die Regie schaltet zurück: Das Tablet von vorhin zählt nicht mehr.
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/exercise/cast/1/played"),
        &admin,
        Some(&json!({"played": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    sqlx::query(
        "UPDATE uebung_rolle SET gespielt_seit = datetime('now', '+1 second') WHERE uebung_id = ?",
    )
    .bind(uebung)
    .execute(&pool)
    .await
    .unwrap();
    let b = spielen(&app, &pool, uebung, 3 * MIN, 4 * MIN).await;
    assert!(b[0].uebernommen.is_empty());
    let gespielt: bool =
        sqlx::query_scalar("SELECT gespielt = 1 FROM uebung_rolle WHERE uebung_id = ?")
            .bind(uebung)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(gespielt, "bleibt gespielt");

    // Eingelöst nach dem Zurückschalten: übernimmt wieder.
    sqlx::query(
        "UPDATE geraet_kopplung SET gekoppelt_at = datetime('now', '+2 seconds') \
         WHERE einsatz_id = ? AND ansicht = 'uhs-tablet' AND uebung_rolle_id IS NULL",
    )
    .bind(einsatz)
    .execute(&pool)
    .await
    .unwrap();
    let b = spielen(&app, &pool, uebung, 4 * MIN, 5 * MIN).await;
    assert_eq!(b[0].uebernommen.len(), 1);
}
