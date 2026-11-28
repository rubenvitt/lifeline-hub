//! Fahrzeugortung über eine Direktkopplung zweier ELW (LLH-2144, ADR-0115, Entwurf
//! `docs/superpowers/specs/2026-11-28-u2nn8yzi-ortung-direktkopplung-elw-design.md`): Wer den
//! Einwurf-Zugang hält, liefert; wer führt, fragt. Beide Paketrichtungen tragen Anfragen und
//! Antworten. ELW 1 stellt den Code aus (gerufene Seite), ELW 2 löst ein und ruft den Abgleich.

mod common;
mod instanz_hilfen;

use axum::http::StatusCode;
use instanz_hilfen::*;
use lifeline_hub::instanz::identitaet;
use lifeline_hub::instanz::repo::KopplungZeile;
use lifeline_hub::instanz::spiegel::paket::{RemoteTrackingRequest, SpiegelPaket, SPIEGEL_MAX};
use lifeline_hub::ortung::fern;
use serde_json::{json, Value};
use std::time::Duration;

async fn kennung_von(i: &Instanz) -> String {
    eine(&i.pool, "SELECT kennung FROM instanz_identitaet").await
}

/// Die Instanzkopplung an `i` zum Gegenüber mit der Kennung `zu`.
async fn kopplung_an(i: &Instanz, zu: &str) -> KopplungZeile {
    let mut conn = i.pool.acquire().await.unwrap();
    lifeline_hub::instanz::repo::find_kopplung(&mut conn, zu)
        .await
        .unwrap()
        .expect("Kopplung")
}

async fn schalter_setzen(pool: &sqlx::SqlitePool, an: bool) {
    sqlx::query(
        "INSERT INTO org_einstellungen (org_id, ortung_im_einsatz) VALUES (1, ?1) \
         ON CONFLICT(org_id) DO UPDATE SET ortung_im_einsatz = ?1",
    )
    .bind(i64::from(an))
    .execute(pool)
    .await
    .unwrap();
}

/// Ein Einwurf-Zugang mit `positionen:write` und eine Position für `kennung` in der Ablage, wie
/// nach einem Einwurf. Liefert die ID des Zugangs.
async fn einwurf(i: &Instanz, kennung: &str, lat: f64, lon: f64) -> String {
    let (s, v) = common::anfrage(
        &i.app,
        "POST",
        "/api/admin/intake-credentials",
        &i.admin,
        Some(r#"{"name":"Tracker","scope":"positionen:write"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let zugang = v["zugang"]["id"].as_str().unwrap().to_string();
    position_dazu(i, &zugang, kennung, lat, lon).await;
    zugang
}

async fn position_dazu(i: &Instanz, zugang: &str, kennung: &str, lat: f64, lon: f64) {
    let jetzt = lifeline_hub::zeit::jetzt();
    sqlx::query(
        "INSERT INTO position_letzte (org_id, zugang_id, kennung, lat, lon, gemessen_at, \
         empfangen_at, rohdaten) VALUES (1, ?, ?, ?, ?, ?, ?, '{}')",
    )
    .bind(zugang)
    .bind(kennung)
    .bind(lat)
    .bind(lon)
    .bind(&jetzt)
    .bind(&jetzt)
    .execute(&i.pool)
    .await
    .unwrap();
}

/// Ein Einsatz mit einem Fahrzeug am Führer `i`: (Einsatz, Einsatzfahrzeug).
async fn einsatz_mit_fahrzeug(i: &Instanz, name: &str) -> (i64, i64) {
    schalter_setzen(&i.pool, true).await;
    let einsatz = common::einsatz_anlegen(&i.app, &i.admin).await;
    let (s, v) = common::anfrage(
        &i.app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles"),
        &i.admin,
        Some(&format!(
            r#"{{"adhoc":{{"funkrufname":"{name}","traegerorganisation":"Feuerwehr"}}}}"#
        )),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    (einsatz, v["id"].as_i64().unwrap())
}

/// Koppelt das Fahrzeug per SQL an eine Kennung des Gegenübers (Fern-Zeile).
async fn fern_koppeln(i: &Instanz, einsatz: i64, ef: i64, kopplung: i64, zugang: &str) {
    sqlx::query(
        "INSERT INTO ortung_kopplung (einsatz_fahrzeug_id, einsatz_id, org_id, instanz_kopplung_id, \
         fremder_zugang_id, zugang_name, kennung, gekoppelt_at, gekoppelt_von) \
         VALUES (?, ?, 1, ?, ?, 'Tracker', 'fkw1', ?, 1)",
    )
    .bind(ef)
    .bind(einsatz)
    .bind(kopplung)
    .bind(zugang)
    .bind(lifeline_hub::zeit::jetzt())
    .execute(&i.pool)
    .await
    .unwrap();
}

async fn position(i: &Instanz, ef: i64) -> (Option<f64>, Option<f64>, Option<String>) {
    sqlx::query_as("SELECT lat, lon, position_quelle FROM einsatz_fahrzeug WHERE id = ?")
        .bind(ef)
        .fetch_one(&i.pool)
        .await
        .unwrap()
}

/// Ein Abgleich von ELW 2 (der rufenden Seite) mit ELW 1.
async fn abgleich(elw2: &Instanz, k2: &KopplungZeile) {
    lifeline_hub::instanz::spiegel::abgleich::abgleich_einmal(&elw2.pool, Some(&elw2.app), k2)
        .await
        .unwrap();
}

/// Zwei ELW vor Ort, beide Schalter an, ELW 2 hat sich gemeldet: (ELW 1, ELW 2, Kopplung an
/// ELW 1, Kopplung an ELW 2).
async fn aufbau() -> (Instanz, Instanz, KopplungZeile, KopplungZeile) {
    let (elw1, elw2) = vor_ort().await;
    schalter_setzen(&elw1.pool, true).await;
    schalter_setzen(&elw2.pool, true).await;
    melden(&elw2).await;
    let k1 = kopplung_an(&elw1, &kennung_von(&elw2).await).await;
    let k2 = kopplung_an(&elw2, &kennung_von(&elw1).await).await;
    assert_eq!(k1.art, "vor_ort");
    // Frischer Puffer je Test (er ist prozessweit).
    fern::clear_candidates(&elw1.pool, k1.id, 1);
    fern::clear_candidates(&elw2.pool, k2.id, 1);
    (elw1, elw2, k1, k2)
}

fn tracking_pfad(einsatz: i64, ef: i64) -> String {
    format!("/api/incidents/{einsatz}/vehicles/{ef}/tracking")
}

async fn kandidaten(i: &Instanz, einsatz: i64, ef: i64) -> Value {
    let pfad = format!("{}/candidates", tracking_pfad(einsatz, ef));
    let (s, v) = common::anfrage(&i.app, "GET", &pfad, &i.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

fn eintrag<'a>(v: &'a Value, kennung: &str) -> Option<&'a Value> {
    v["candidates"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["device_id"] == kennung)
}

// ── Positionen in beiden Führungslagen ──────────────────────────────────────────────────────

#[tokio::test]
async fn ruft_der_fuehrer_kommt_die_position_mit_einem_abgleich() {
    let (elw1, elw2, _k1, k2) = aufbau().await;
    let zugang = einwurf(&elw1, "fkw1", 48.1, 11.5).await;
    let (einsatz, ef) = einsatz_mit_fahrzeug(&elw2, "FW Vor Ort 1").await;
    fern_koppeln(&elw2, einsatz, ef, k2.id, &zugang).await;
    abgleich(&elw2, &k2).await;
    assert_eq!(
        position(&elw2, ef).await,
        (Some(48.1), Some(11.5), Some("einwurf".into()))
    );
}

#[tokio::test]
async fn wird_der_fuehrer_gerufen_kommt_die_position_mit_dem_zweiten_abgleich() {
    let (elw1, elw2, k1, k2) = aufbau().await;
    let zugang = einwurf(&elw2, "fkw1", 49.2, 12.6).await;
    let (einsatz, ef) = einsatz_mit_fahrzeug(&elw1, "FW Vor Ort 1").await;
    fern_koppeln(&elw1, einsatz, ef, k1.id, &zugang).await;
    // Erster Abgleich: ELW 1 fragt in seiner Antwort, ELW 2 merkt sich die Anfrage.
    abgleich(&elw2, &k2).await;
    assert_eq!(position(&elw1, ef).await.0, None);
    // Zweiter Abgleich: ELW 2 antwortet in Runde 0, ELW 1 übernimmt.
    abgleich(&elw2, &k2).await;
    assert_eq!(
        position(&elw1, ef).await,
        (Some(49.2), Some(12.6), Some("einwurf".into()))
    );
}

#[tokio::test]
async fn ueber_standard_bleibt_es_bei_llh_2119() {
    // Zwei Instanzen über eine Standardkopplung: der Hub legt keine Anfragen in die Antwort.
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    schalter_setzen(&hub.pool, true).await;
    let k_hub = kopplung_an(&hub, &kennung_von(&elw).await).await;
    let (einsatz, ef) = einsatz_mit_fahrzeug(&hub, "FW Hub 1").await;
    fern_koppeln(&hub, einsatz, ef, k_hub.id, "fremd").await;
    let eigen = identitaet::load_or_create(&hub.pool).await.unwrap();
    let mut conn = hub.pool.acquire().await.unwrap();
    let (r, w) = fern::build_requests(&hub.pool, &mut conn, &eigen, &k_hub).await;
    assert!(r.is_empty() && w.is_empty());
    assert!(!fern::fragt_an(&k_hub) && fern::beantwortet(&k_hub));
}

// ── Was nicht geliefert wird ────────────────────────────────────────────────────────────────

fn anfrage(org: &str, zugang: &str, geraet: &str) -> SpiegelPaket {
    SpiegelPaket {
        tracking_requests: vec![RemoteTrackingRequest {
            org: org.into(),
            access_id: zugang.into(),
            device_id: geraet.into(),
        }],
        ..Default::default()
    }
}

/// Die Org-Kennung im Draht über diese Direktkopplung (Kennung der erreichten Seite, ELW 1).
async fn org_wire(elw1: &Instanz) -> String {
    lifeline_hub::instanz::org_kennung(&kennung_von(elw1).await, 1)
}

#[tokio::test]
async fn keine_kette_uebernommene_positionen_gehen_nicht_weiter() {
    let (elw1, elw2, _k1, k2) = aufbau().await;
    let org = org_wire(&elw1).await;
    // ELW 2 hat am eigenen Fahrzeug eine Position aus einer Kopplung, aber keinen Einwurf dafür.
    let (einsatz, ef) = einsatz_mit_fahrzeug(&elw2, "FW Vor Ort 1").await;
    fern_koppeln(&elw2, einsatz, ef, k2.id, "z-hub").await;
    sqlx::query(
        "UPDATE einsatz_fahrzeug SET lat = 50.0, lon = 8.0, position_quelle = 'einwurf' WHERE id = ?",
    )
    .bind(ef)
    .execute(&elw2.pool)
    .await
    .unwrap();
    let eigen = identitaet::load_or_create(&elw2.pool).await.unwrap();
    let (p, _) = fern::answer_requests(
        &elw2.pool,
        &eigen,
        &k2,
        &anfrage(&org, "z-hub", "fkw1"),
        SPIEGEL_MAX,
    )
    .await;
    assert!(p.is_empty(), "{p:?}");
}

#[tokio::test]
async fn ausgeschalteter_schalter_am_lieferanten_liefert_nichts() {
    let (elw1, elw2, _k1, k2) = aufbau().await;
    let org = org_wire(&elw1).await;
    let zugang = einwurf(&elw2, "fkw1", 49.2, 12.6).await;
    let eigen = identitaet::load_or_create(&elw2.pool).await.unwrap();
    let paket = anfrage(&org, &zugang, "fkw1");
    let (p, _) = fern::answer_requests(&elw2.pool, &eigen, &k2, &paket, SPIEGEL_MAX).await;
    assert_eq!(p.len(), 1, "Gegenprobe");
    // Nicht angefragte Kennung, fremde Org: nichts.
    let (p, _) = fern::answer_requests(
        &elw2.pool,
        &eigen,
        &k2,
        &anfrage(&org, &zugang, "fkw9"),
        SPIEGEL_MAX,
    )
    .await;
    assert!(p.is_empty());
    let (p, _) = fern::answer_requests(
        &elw2.pool,
        &eigen,
        &k2,
        &anfrage("fremde-org", &zugang, "fkw1"),
        SPIEGEL_MAX,
    )
    .await;
    assert!(p.is_empty());
    schalter_setzen(&elw2.pool, false).await;
    let (p, _) = fern::answer_requests(&elw2.pool, &eigen, &k2, &paket, SPIEGEL_MAX).await;
    assert!(p.is_empty(), "{p:?}");
}

#[tokio::test]
async fn ausgeschalteter_schalter_am_fuehrer_fragt_nicht() {
    let (_elw1, elw2, _k1, k2) = aufbau().await;
    let (einsatz, ef) = einsatz_mit_fahrzeug(&elw2, "FW Vor Ort 1").await;
    fern_koppeln(&elw2, einsatz, ef, k2.id, "z").await;
    let eigen = identitaet::load_or_create(&elw2.pool).await.unwrap();
    let mut conn = elw2.pool.acquire().await.unwrap();
    let (r, _) = fern::build_requests(&elw2.pool, &mut conn, &eigen, &k2).await;
    assert_eq!(r.len(), 1, "Gegenprobe");
    drop(conn);
    schalter_setzen(&elw2.pool, false).await;
    let mut conn = elw2.pool.acquire().await.unwrap();
    let (r, _) = fern::build_requests(&elw2.pool, &mut conn, &eigen, &k2).await;
    assert!(r.is_empty());
}

#[tokio::test]
async fn verfallene_anfragen_werden_nicht_beantwortet() {
    let (elw1, elw2, k1, k2) = aufbau().await;
    let zugang = einwurf(&elw2, "fkw1", 49.2, 12.6).await;
    let (einsatz, ef) = einsatz_mit_fahrzeug(&elw1, "FW Vor Ort 1").await;
    fern_koppeln(&elw1, einsatz, ef, k1.id, &zugang).await;
    abgleich(&elw2, &k2).await;
    assert!(fern::pending_requests(&elw2.pool, k2.id).is_some());
    fern::age_requests(&elw2.pool, k2.id, Duration::from_secs(31));
    assert!(fern::pending_requests(&elw2.pool, k2.id).is_none());
    abgleich(&elw2, &k2).await;
    assert_eq!(position(&elw1, ef).await.0, None);
}

#[test]
fn anfragen_werden_auf_den_restplatz_gekuerzt() {
    let anfragen: Vec<RemoteTrackingRequest> = (0..50)
        .map(|i| RemoteTrackingRequest {
            org: "org".into(),
            access_id: "zugang".into(),
            device_id: format!("geraet-{i:02}"),
        })
        .collect();
    let gewuenscht = vec!["org".to_string()];
    let (r, w) = fern::trim_requests(SPIEGEL_MAX, anfragen.clone(), gewuenscht.clone());
    assert_eq!((r.len(), w.len()), (50, 1));
    for platz in [0usize, 10, 200, 1000] {
        let (r, w) = fern::trim_requests(platz, anfragen.clone(), gewuenscht.clone());
        let mit = SpiegelPaket {
            tracking_requests: r,
            tracking_candidates_wanted: w,
            ..Default::default()
        };
        let leer = serde_json::to_vec(&SpiegelPaket::default()).unwrap().len();
        let zuwachs = serde_json::to_vec(&mit).unwrap().len() - leer;
        assert!(zuwachs <= platz, "Platz {platz}, Zuwachs {zuwachs}");
    }
}

// ── Kandidaten und Koppeln am Führer ────────────────────────────────────────────────────────

#[tokio::test]
async fn gerufener_fuehrer_sieht_kandidaten_des_partners_und_koppelt() {
    let (elw1, elw2, k1, k2) = aufbau().await;
    let zugang = einwurf(&elw2, "fkw1", 49.2, 12.6).await;
    let eigen_zugang = einwurf(&elw1, "lok1", 47.0, 10.0).await;
    let (einsatz, ef) = einsatz_mit_fahrzeug(&elw1, "FW Vor Ort 1").await;
    let v = kandidaten(&elw1, einsatz, ef).await;
    assert_eq!(v["pending"], true, "{v}");
    assert_eq!(v["pending_sources"][0]["via_coupling_id"], k1.id, "{v}");
    assert_eq!(
        v["pending_sources"][0]["via"],
        k1.gegenueber_name.as_str(),
        "{v}"
    );
    // Die eigene Ablage ist schon wählbar.
    let lok = eintrag(&v, "lok1").unwrap_or_else(|| panic!("lok1 fehlt: {v}"));
    assert_eq!(lok["access_id"], eigen_zugang.as_str());
    assert_eq!(lok["via"], Value::Null);
    assert_eq!(lok["via_coupling_id"], Value::Null);
    // Der Wunsch geht mit der nächsten Antwort hinaus, die Liste kommt mit dem Abgleich danach.
    abgleich(&elw2, &k2).await;
    abgleich(&elw2, &k2).await;
    let v = kandidaten(&elw1, einsatz, ef).await;
    assert_eq!(v["pending"], false, "{v}");
    assert_eq!(v["pending_sources"], json!([]), "{v}");
    let fkw1 = eintrag(&v, "fkw1").unwrap_or_else(|| panic!("fkw1 fehlt: {v}"));
    assert_eq!(fkw1["via"], k1.gegenueber_name.as_str());
    assert_eq!(fkw1["via_coupling_id"], k1.id);
    assert_eq!(fkw1["via_hub"], false);
    assert_eq!(fkw1["coupled"], false);
    assert!(fkw1.get("lat").is_none());

    // Koppeln über die Direktkopplung; Kennung nicht im Puffer, fremde Kopplung: 422.
    let put = |body: Value| {
        let app = elw1.app.clone();
        let admin = elw1.admin.clone();
        async move {
            common::anfrage_json(
                &app,
                "PUT",
                &tracking_pfad(einsatz, ef),
                &admin,
                Some(&body),
            )
            .await
        }
    };
    let (s, r) =
        put(json!({"access_id": zugang, "device_id": "fkw9", "via_coupling_id": k1.id})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{r}");
    let (s, r) =
        put(json!({"access_id": zugang, "device_id": "fkw1", "via_coupling_id": 9999})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{r}");
    let (s, r) =
        put(json!({"access_id": zugang, "device_id": "fkw1", "via_coupling_id": k1.id})).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let etb = common::system_etb_inhalte(&elw1.app, &elw1.admin, einsatz).await;
    assert!(
        etb.iter()
            .any(|t| t == "Ortung gekoppelt: FW Vor Ort 1 (Tracker / fkw1)"),
        "{etb:?}"
    );
    // Zweites Fahrzeug an dieselbe Kennung: 409.
    let (s, v2) = common::anfrage(
        &elw1.app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles"),
        &elw1.admin,
        Some(r#"{"adhoc":{"funkrufname":"FW Vor Ort 2","traegerorganisation":"Feuerwehr"}}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v2}");
    let ef2 = v2["id"].as_i64().unwrap();
    let (s, r) = common::anfrage_json(
        &elw1.app,
        "PUT",
        &tracking_pfad(einsatz, ef2),
        &elw1.admin,
        Some(&json!({"access_id": zugang, "device_id": "fkw1", "via_coupling_id": k1.id})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{r}");
    // Die Position kommt über die Abgleiche (Anfrage in der Antwort, Lieferung danach).
    abgleich(&elw2, &k2).await;
    abgleich(&elw2, &k2).await;
    assert_eq!(
        position(&elw1, ef).await,
        (Some(49.2), Some(12.6), Some("einwurf".into()))
    );
    let v = kandidaten(&elw1, einsatz, ef).await;
    assert_eq!(eintrag(&v, "fkw1").unwrap()["coupled"], true, "{v}");
}

#[tokio::test]
async fn rufender_fuehrer_sieht_kandidaten_mit_einem_abgleich() {
    let (elw1, elw2, _k1, k2) = aufbau().await;
    einwurf(&elw1, "fkw1", 48.1, 11.5).await;
    let (einsatz, ef) = einsatz_mit_fahrzeug(&elw2, "FW Vor Ort 1").await;
    let v = kandidaten(&elw2, einsatz, ef).await;
    assert_eq!(v["pending_sources"][0]["via_coupling_id"], k2.id, "{v}");
    abgleich(&elw2, &k2).await;
    let v = kandidaten(&elw2, einsatz, ef).await;
    let fkw1 = eintrag(&v, "fkw1").unwrap_or_else(|| panic!("fkw1 fehlt: {v}"));
    assert_eq!(fkw1["via"], k2.gegenueber_name.as_str());
    assert_eq!(fkw1["via_coupling_id"], k2.id);
}

#[tokio::test]
async fn ausgeschalteter_partner_blendet_nur_seine_kennungen_aus() {
    let (elw1, elw2, _k1, k2) = aufbau().await;
    einwurf(&elw1, "fkw1", 48.1, 11.5).await;
    einwurf(&elw2, "lok1", 47.0, 10.0).await;
    schalter_setzen(&elw1.pool, false).await;
    let (einsatz, ef) = einsatz_mit_fahrzeug(&elw2, "FW Vor Ort 1").await;
    kandidaten(&elw2, einsatz, ef).await;
    abgleich(&elw2, &k2).await;
    let v = kandidaten(&elw2, einsatz, ef).await;
    assert_eq!(v["tracking_enabled"], true, "{v}");
    assert_eq!(
        v["pending_sources"],
        json!([]),
        "Partner hat geantwortet: {v}"
    );
    assert!(eintrag(&v, "fkw1").is_none(), "{v}");
    assert!(eintrag(&v, "lok1").is_some(), "{v}");
}

#[tokio::test]
async fn stummer_partner_steht_in_pending_sources_und_sperrt_nichts() {
    let (elw1, _elw2, k1, _k2) = aufbau().await;
    einwurf(&elw1, "lok1", 47.0, 10.0).await;
    let (einsatz, ef) = einsatz_mit_fahrzeug(&elw1, "FW Vor Ort 1").await;
    // Ohne Abgleich antwortet der Partner nie (wie ein Partner mit älterem Stand).
    for _ in 0..2 {
        let v = kandidaten(&elw1, einsatz, ef).await;
        assert_eq!(v["pending_sources"][0]["via_coupling_id"], k1.id, "{v}");
        assert_eq!(
            v["pending_sources"][0]["via"],
            k1.gegenueber_name.as_str(),
            "{v}"
        );
        assert!(eintrag(&v, "lok1").is_some(), "{v}");
    }
}

#[tokio::test]
async fn ruecknahme_nach_entlassen_stellt_die_fern_kopplung_her() {
    let (elw1, elw2, _k1, k2) = aufbau().await;
    let zugang = einwurf(&elw1, "fkw1", 48.1, 11.5).await;
    let (einsatz, ef) = einsatz_mit_fahrzeug(&elw2, "FW Vor Ort 1").await;
    kandidaten(&elw2, einsatz, ef).await;
    abgleich(&elw2, &k2).await;
    let (s, r) = common::anfrage_json(
        &elw2.app,
        "PUT",
        &tracking_pfad(einsatz, ef),
        &elw2.admin,
        Some(&json!({"access_id": zugang, "device_id": "fkw1", "via_coupling_id": k2.id})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let (s, v) = common::anfrage(
        &elw2.app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles/{ef}/stand-down"),
        &elw2.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let vorzustand = v["vorzustand"].clone();
    assert_eq!(vorzustand["ortung"]["instanz_kopplung_id"], k2.id);
    fern::clear_candidates(&elw2.pool, k2.id, 1);
    let (s, v) = common::anfrage(
        &elw2.app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles/{ef}/stand-down/undo"),
        &elw2.admin,
        Some(&vorzustand.to_string()),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["ausgelassen"], json!([]), "{v}");
    let (s, v) = common::anfrage(
        &elw2.app,
        "GET",
        &tracking_pfad(einsatz, ef),
        &elw2.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["device_id"], "fkw1");
}

#[test]
fn ueberlange_ortungslisten_machen_das_paket_ungueltig() {
    let viele = |n: usize| -> Vec<RemoteTrackingRequest> {
        (0..n)
            .map(|i| RemoteTrackingRequest {
                org: "org".into(),
                access_id: "z".into(),
                device_id: format!("g{i}"),
            })
            .collect()
    };
    let grenze = lifeline_hub::instanz::spiegel::paket::TRACKING_ANFRAGEN_MAX;
    let ok = SpiegelPaket {
        tracking_requests: viele(grenze),
        ..Default::default()
    };
    assert!(ok.check().is_ok());
    let zu_viel = SpiegelPaket {
        tracking_requests: viele(grenze + 1),
        ..Default::default()
    };
    assert!(zu_viel.check().is_err());
}

#[tokio::test]
async fn koppeln_ueber_widerrufene_abbildung_422() {
    let (elw1, elw2, k1, k2) = aufbau().await;
    let zugang = einwurf(&elw2, "fkw1", 49.2, 12.6).await;
    let (einsatz, ef) = einsatz_mit_fahrzeug(&elw1, "FW Vor Ort 1").await;
    kandidaten(&elw1, einsatz, ef).await;
    abgleich(&elw2, &k2).await;
    abgleich(&elw2, &k2).await;
    assert!(eintrag(&kandidaten(&elw1, einsatz, ef).await, "fkw1").is_some());
    exec(
        &elw1.pool,
        &format!(
            "UPDATE instanz_kopplung_org SET widerrufen_at = '2026-11-28 10:00:00' \
             WHERE kopplung_id = {}",
            k1.id
        ),
    )
    .await;
    let (s, r) = common::anfrage_json(
        &elw1.app,
        "PUT",
        &tracking_pfad(einsatz, ef),
        &elw1.admin,
        Some(&json!({"access_id": zugang, "device_id": "fkw1", "via_coupling_id": k1.id})),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{r}");
}
