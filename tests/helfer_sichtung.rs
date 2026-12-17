//! Sichtungen aus der Helfer-App am Hub (Zunder LLH-2444, ADR-0156, Entwurf LLH-2443).

use axum::http::StatusCode;
use serde_json::{json, Value};

use crate::common;
use crate::helfer_geraet::{
    admin_aktion, als_spiegel, einsatz_mit_kopf, freigeschaltet, mit_schluessel,
};
use common::{login_cookie, setup_mit_pool};

fn pfad(einsatz: i64) -> String {
    format!("/api/helper-devices/me/incidents/{einsatz}/triage")
}

fn iso(t: chrono::DateTime<chrono::Utc>) -> String {
    t.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

fn vor_min(min: i64) -> String {
    iso(chrono::Utc::now() - chrono::Duration::minutes(min))
}

fn sichtung(cid: &str, kat: Option<&str>, at: &str) -> Value {
    json!({"client_id": cid, "category": kat, "at": at})
}

fn patient(cid: &str, nummer: &str, art: &str, triages: Vec<Value>) -> Value {
    json!({"client_id": cid, "number": nummer, "number_kind": art, "triages": triages})
}

fn sendung(patienten: Vec<Value>) -> Value {
    json!({
        "sent_at": iso(chrono::Utc::now()),
        "triaged_by": "J. Muster",
        "patients": patienten,
    })
}

async fn senden(app: &axum::Router, key: &str, einsatz: i64, body: Value) -> (StatusCode, Value) {
    mit_schluessel(app, "POST", &pfad(einsatz), key, Some(body)).await
}

/// Die ETB-Einträge der Helfer-App im Einsatz.
async fn etb_helfer_app(app: &axum::Router, admin: &str, einsatz: i64) -> Vec<String> {
    common::system_etb_inhalte(app, admin, einsatz)
        .await
        .into_iter()
        .filter(|t| t.starts_with("Helfer-App"))
        .collect()
}

async fn zahl(pool: &sqlx::SqlitePool, sql: &'static str, einsatz: i64) -> i64 {
    sqlx::query_scalar(sql)
        .bind(einsatz)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn personen(pool: &sqlx::SqlitePool, einsatz: i64) -> i64 {
    zahl(
        pool,
        "SELECT COUNT(*) FROM einsatz_person WHERE einsatz_id = ?",
        einsatz,
    )
    .await
}

async fn sichtungen(pool: &sqlx::SqlitePool, einsatz: i64) -> i64 {
    zahl(
        pool,
        "SELECT COUNT(*) FROM person_sichtung WHERE einsatz_id = ?",
        einsatz,
    )
    .await
}

async fn alarme_sk1(pool: &sqlx::SqlitePool, einsatz: i64) -> i64 {
    zahl(
        pool,
        "SELECT COUNT(*) FROM benachrichtigung WHERE einsatz_id = ? AND art = 'sichtung_eins'",
        einsatz,
    )
    .await
}

async fn person(app: &axum::Router, admin: &str, einsatz: i64, id: i64) -> Value {
    let (s, v) = common::anfrage_json(
        app,
        "GET",
        &format!("/api/incidents/{einsatz}/persons/{id}"),
        admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

/// Ein Gerät, ein Einsatz, der Admin-Cookie.
async fn aufbau() -> (axum::Router, sqlx::SqlitePool, String, String, i64) {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (key, _) = freigeschaltet(&app, &pool, &admin).await;
    let einsatz = einsatz_mit_kopf(&app, &admin, "Sichtung").await;
    (app, pool, admin, key, einsatz)
}

#[tokio::test]
async fn sendung_legt_neue_betroffene_an() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    let mut a = patient(
        "pa",
        "12345678",
        "pat",
        vec![sichtung("pa-1", Some("sk1"), &vor_min(20))],
    );
    a["lat"] = json!(52.1);
    a["lon"] = json!(9.9);
    a["note"] = json!("Bein");
    let b = patient(
        "pb",
        "S7-001",
        "provisional",
        vec![
            sichtung("pb-1", Some("sk3"), &vor_min(15)),
            sichtung("pb-2", Some("sk2"), &vor_min(5)),
        ],
    );
    let (s, v) = senden(&app, &key, einsatz, sendung(vec![a, b])).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let q = v["patients"].as_array().unwrap();
    assert_eq!(q[0]["result"], "new", "{v}");
    assert_eq!(q[1]["result"], "new", "{v}");
    assert_eq!(q[0]["registration_number"], "R-001", "{v}");
    assert_eq!(q[1]["registration_number"], "R-002", "{v}");
    let pa = person(&app, &admin, einsatz, q[0]["person_id"].as_i64().unwrap()).await;
    assert_eq!(pa["status"], "betroffen", "{pa}");
    assert_eq!(pa["pat_nummer"], "12345678", "{pa}");
    assert_eq!(pa["aktuelle_sichtung"], "sk1", "{pa}");
    assert_eq!(pa["antreff_lat"], 52.1, "{pa}");
    assert_eq!(pa["notiz"], "Bein", "{pa}");
    assert_eq!(pa["sichtungen"][0]["herkunft"], "helfer_app", "{pa}");
    assert_eq!(pa["sichtungen"][0]["herkunft_name"], "J. Muster", "{pa}");
    let pb = person(&app, &admin, einsatz, q[1]["person_id"].as_i64().unwrap()).await;
    assert_eq!(pb["aktuelle_sichtung"], "sk2", "{pb}");
    let erfasser: String = sqlx::query_scalar(
        "SELECT b.anzeigename FROM einsatz_person p JOIN benutzer b ON b.id = p.erfasst_von \
         WHERE p.id = ?",
    )
    .bind(q[0]["person_id"].as_i64().unwrap())
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(erfasser, "Helfer-App · Handy der Bereitschaft");
    assert_eq!(
        etb_helfer_app(&app, &admin, einsatz).await,
        [
            "Helfer-App (J. Muster): 3 Sichtungen übernommen, 2 neu (R-001 bis R-002); \
          1 Person neu in SK I"
        ]
    );
    assert_eq!(alarme_sk1(&pool, einsatz).await, 1);
}

#[tokio::test]
async fn ein_sk1_hinweis_je_sendung() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    let body = sendung(vec![
        patient(
            "p1",
            "1",
            "pat",
            vec![sichtung("s1", Some("sk1"), &vor_min(3))],
        ),
        patient(
            "p2",
            "2",
            "pat",
            vec![sichtung("s2", Some("sk1"), &vor_min(2))],
        ),
    ]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(alarme_sk1(&pool, einsatz).await, 1);
    let etb = etb_helfer_app(&app, &admin, einsatz).await;
    assert!(etb[0].ends_with("; 2 Personen neu in SK I"), "{etb:?}");
}

/// Eine Person, die in derselben Sendung SK I und danach SK II bekommt, ist nicht neu in SK I:
/// kein Hinweis, keine Zählung (Befund der Prüfung, I3).
#[tokio::test]
async fn kein_sk1_hinweis_wenn_die_sendung_wieder_herabstuft() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    let body = sendung(vec![patient(
        "p1",
        "1",
        "pat",
        vec![
            sichtung("s1", Some("sk1"), &vor_min(10)),
            sichtung("s2", Some("sk2"), &vor_min(2)),
        ],
    )]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(alarme_sk1(&pool, einsatz).await, 0);
    assert_eq!(
        etb_helfer_app(&app, &admin, einsatz).await,
        ["Helfer-App (J. Muster): 2 Sichtungen übernommen, 1 neu (R-001)"]
    );
}

#[tokio::test]
async fn wiederholung_legt_nichts_doppelt_an() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    let erst = vor_min(10);
    let body = sendung(vec![patient(
        "p1",
        "12345678",
        "pat",
        vec![sichtung("s1", Some("sk1"), &erst)],
    )]);
    let (s, v1) = senden(&app, &key, einsatz, body.clone()).await;
    assert_eq!(s, StatusCode::OK, "{v1}");
    let stand = (
        personen(&pool, einsatz).await,
        sichtungen(&pool, einsatz).await,
        etb_helfer_app(&app, &admin, einsatz).await.len(),
        alarme_sk1(&pool, einsatz).await,
    );
    let (s, v2) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v2}");
    assert_eq!(
        v2["patients"][0]["person_id"],
        v1["patients"][0]["person_id"]
    );
    assert_eq!(v2["patients"][0]["result"], "matched", "{v2}");
    assert_eq!(
        (
            personen(&pool, einsatz).await,
            sichtungen(&pool, einsatz).await,
            etb_helfer_app(&app, &admin, einsatz).await.len(),
            alarme_sk1(&pool, einsatz).await,
        ),
        stand
    );
    // Danach nur Neues: eine weitere Sichtung.
    let body = sendung(vec![patient(
        "p1",
        "12345678",
        "pat",
        vec![
            sichtung("s1", Some("sk1"), &erst),
            sichtung("s2", Some("sk2"), &vor_min(1)),
        ],
    )]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(sichtungen(&pool, einsatz).await, stand.1 + 1);
    assert_eq!(
        etb_helfer_app(&app, &admin, einsatz).await[0],
        "Helfer-App (J. Muster): 1 Sichtung übernommen, 0 neu, 1 ergänzt"
    );
}

#[tokio::test]
async fn pat_nummer_ergaenzt_trotz_schreibweise() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    let am_hub = common::person_anlegen(
        &app,
        &admin,
        einsatz,
        r#"{"status":"betroffen","pat_nummer":"1234 5678","notiz":"X"}"#,
    )
    .await;
    let mut p = patient(
        "p1",
        "12345678",
        "pat",
        vec![sichtung("s1", Some("sk2"), &vor_min(1))],
    );
    p["note"] = json!("Y");
    let (s, v) = senden(&app, &key, einsatz, sendung(vec![p])).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"][0]["result"], "matched", "{v}");
    assert_eq!(v["patients"][0]["person_id"], am_hub, "{v}");
    assert_eq!(personen(&pool, einsatz).await, 1);
    let pa = person(&app, &admin, einsatz, am_hub).await;
    assert_eq!(pa["aktuelle_sichtung"], "sk2", "{pa}");
    assert_eq!(pa["notiz"], "X", "{pa}");
}

#[tokio::test]
async fn mehrdeutige_pat_nummer_legt_neu_an_und_nennt_sie() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    for _ in 0..2 {
        common::person_anlegen(
            &app,
            &admin,
            einsatz,
            r#"{"status":"betroffen","pat_nummer":"12345678"}"#,
        )
        .await;
    }
    let p = patient(
        "p1",
        "12345678",
        "pat",
        vec![sichtung("s1", Some("sk3"), &vor_min(1))],
    );
    let (s, v) = senden(&app, &key, einsatz, sendung(vec![p])).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"][0]["result"], "ambiguous", "{v}");
    assert_eq!(personen(&pool, einsatz).await, 3);
    let etb = etb_helfer_app(&app, &admin, einsatz).await;
    assert!(
        etb[0].ends_with("; PAT 12345678 mehrfach: R-001, R-002, R-003"),
        "{etb:?}"
    );
}

#[tokio::test]
async fn vorlaeufige_nummer_wird_nie_zusammengelegt() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    common::person_anlegen(
        &app,
        &admin,
        einsatz,
        r#"{"status":"betroffen","pat_nummer":"S7-001"}"#,
    )
    .await;
    let p = patient(
        "p1",
        "S7-001",
        "provisional",
        vec![sichtung("s1", Some("sk3"), &vor_min(1))],
    );
    let (s, v) = senden(&app, &key, einsatz, sendung(vec![p])).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"][0]["result"], "new", "{v}");
    assert_eq!(personen(&pool, einsatz).await, 2);
}

#[tokio::test]
async fn nicht_anwesende_person_ist_kein_treffer() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    let storniert = common::person_anlegen(
        &app,
        &admin,
        einsatz,
        r#"{"status":"betroffen","pat_nummer":"12345678"}"#,
    )
    .await;
    let vermisst = common::person_anlegen(
        &app,
        &admin,
        einsatz,
        r#"{"status":"betroffen","pat_nummer":"12345678"}"#,
    )
    .await;
    sqlx::query("UPDATE einsatz_person SET storniert_at = datetime('now') WHERE id = ?")
        .bind(storniert)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("UPDATE einsatz_person SET status = 'vermisst' WHERE id = ?")
        .bind(vermisst)
        .execute(&pool)
        .await
        .unwrap();
    let p = patient(
        "p1",
        "12345678",
        "pat",
        vec![sichtung("s1", Some("sk2"), &vor_min(1))],
    );
    let (s, v) = senden(&app, &key, einsatz, sendung(vec![p])).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"][0]["result"], "new", "{v}");
}

#[tokio::test]
async fn stornierte_person_gilt_als_quittiert() {
    let (app, pool, _admin, key, einsatz) = aufbau().await;
    let erst = vor_min(5);
    let body = sendung(vec![patient(
        "p1",
        "1",
        "pat",
        vec![sichtung("s1", Some("sk2"), &erst)],
    )]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    sqlx::query("UPDATE einsatz_person SET storniert_at = datetime('now') WHERE einsatz_id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let vorher = sichtungen(&pool, einsatz).await;
    let body = sendung(vec![patient(
        "p1",
        "1",
        "pat",
        vec![
            sichtung("s1", Some("sk2"), &erst),
            sichtung("s2", Some("sk1"), &vor_min(1)),
        ],
    )]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"][0]["result"], "cancelled", "{v}");
    assert_eq!(sichtungen(&pool, einsatz).await, vorher);
}

/// Ein über die PAT-Nummer zugeordneter Patient bleibt bei einer Wiederholung bei seiner
/// Person, auch wenn sie inzwischen storniert ist (Befund der Prüfung, I1).
#[tokio::test]
async fn pat_treffer_bleibt_bei_wiederholung_zugeordnet() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    let am_hub = common::person_anlegen(
        &app,
        &admin,
        einsatz,
        r#"{"status":"betroffen","pat_nummer":"12345678"}"#,
    )
    .await;
    let erst = vor_min(5);
    let body = sendung(vec![patient(
        "p1",
        "12345678",
        "pat",
        vec![sichtung("s1", Some("sk2"), &erst)],
    )]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"][0]["result"], "matched", "{v}");
    sqlx::query("UPDATE einsatz_person SET storniert_at = datetime('now') WHERE id = ?")
        .bind(am_hub)
        .execute(&pool)
        .await
        .unwrap();
    let body = sendung(vec![patient(
        "p1",
        "12345678",
        "pat",
        vec![
            sichtung("s1", Some("sk2"), &erst),
            sichtung("s2", Some("sk1"), &vor_min(1)),
        ],
    )]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"][0]["result"], "cancelled", "{v}");
    assert_eq!(v["patients"][0]["person_id"], am_hub, "{v}");
    assert_eq!(personen(&pool, einsatz).await, 1);
}

/// Eine bekannte, inzwischen abgemeldete Person bekommt keine Sichtung; die Quittung sagt
/// `not_present`, der ETB-Eintrag nennt sie (Befund der Prüfung, I1/I4).
#[tokio::test]
async fn abgemeldete_person_wird_genannt_statt_still_verworfen() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    let erst = vor_min(5);
    let body = sendung(vec![patient(
        "p1",
        "12345678",
        "pat",
        vec![sichtung("s1", Some("sk2"), &erst)],
    )]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    sqlx::query("UPDATE einsatz_person SET status = 'abgemeldet' WHERE einsatz_id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let vorher = sichtungen(&pool, einsatz).await;
    let body = sendung(vec![patient(
        "p1",
        "12345678",
        "pat",
        vec![
            sichtung("s1", Some("sk2"), &erst),
            sichtung("s2", Some("sk1"), &vor_min(1)),
        ],
    )]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"][0]["result"], "not_present", "{v}");
    assert_eq!(personen(&pool, einsatz).await, 1);
    assert_eq!(sichtungen(&pool, einsatz).await, vorher);
    assert_eq!(alarme_sk1(&pool, einsatz).await, 0);
    let etb = etb_helfer_app(&app, &admin, einsatz).await;
    assert_eq!(etb.len(), 2, "{etb:?}");
    // Neuester Eintrag zuerst.
    assert_eq!(
        etb[0],
        "Helfer-App (J. Muster): 0 Sichtungen übernommen, 0 neu; \
         nicht anwesend, Sichtung nicht übernommen: R-001",
        "{etb:?}"
    );
}

/// Das Konto eines Helfergeräts ist ein Gerätekonto: Es steht nicht in der Benutzerverwaltung
/// (Befund der Prüfung, I2).
#[tokio::test]
async fn geraetekonto_steht_nicht_in_der_benutzerliste() {
    let (app, _pool, admin, key, einsatz) = aufbau().await;
    let body = sendung(vec![patient(
        "p1",
        "1",
        "pat",
        vec![sichtung("s1", Some("sk3"), &vor_min(1))],
    )]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, liste) = common::anfrage_json(&app, "GET", "/api/users", &admin, None).await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    let namen: Vec<&str> = liste
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|b| b["anzeigename"].as_str())
        .collect();
    assert!(
        !namen.iter().any(|n| n.starts_with("Helfer-App")),
        "{namen:?}"
    );
}

async fn gesichtet_at(pool: &sqlx::SqlitePool, einsatz: i64) -> chrono::DateTime<chrono::Utc> {
    let t: String = sqlx::query_scalar(
        "SELECT gesichtet_at FROM person_sichtung WHERE einsatz_id = ? ORDER BY id DESC LIMIT 1",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    chrono::NaiveDateTime::parse_from_str(&t, "%Y-%m-%d %H:%M:%S")
        .unwrap()
        .and_utc()
}

#[tokio::test]
async fn uhr_des_handys_wird_korrigiert() {
    let (app, pool, _admin, key, einsatz) = aufbau().await;
    let jetzt = chrono::Utc::now();
    // Uhr des Handys 2 h nach: gesendet „vor 2 h“, gesichtet 5 min davor.
    let body = json!({
        "sent_at": iso(jetzt - chrono::Duration::hours(2)),
        "patients": [patient("p1", "1", "pat", vec![sichtung(
            "s1", Some("sk2"),
            &iso(jetzt - chrono::Duration::hours(2) - chrono::Duration::minutes(5)))])],
    });
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let abstand = (gesichtet_at(&pool, einsatz).await - (jetzt - chrono::Duration::minutes(5)))
        .num_seconds()
        .abs();
    assert!(abstand <= 5, "{abstand}");
    // Uhr des Handys 2 h vor: gesichtet laut Handy in 1 h 50 min, also vor 10 min.
    let body = json!({
        "sent_at": iso(jetzt + chrono::Duration::hours(2)),
        "patients": [patient("p2", "2", "pat", vec![sichtung(
            "s2", Some("sk3"),
            &iso(jetzt + chrono::Duration::hours(2) - chrono::Duration::minutes(10)))])],
    });
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let t = gesichtet_at(&pool, einsatz).await;
    let abstand = (t - (jetzt - chrono::Duration::minutes(10)))
        .num_seconds()
        .abs();
    assert!(abstand <= 5, "{t}");
    // Nie in der Zukunft, auch wenn das Handy eine Sichtung nach dem Senden meldet.
    let body = json!({
        "sent_at": iso(jetzt),
        "patients": [patient("p3", "3", "pat", vec![sichtung(
            "s3", Some("sk3"), &iso(jetzt + chrono::Duration::minutes(30)))])],
    });
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let t = gesichtet_at(&pool, einsatz).await;
    assert!(t <= chrono::Utc::now(), "{t}");
}

#[tokio::test]
async fn sichtung_vor_einsatzbeginn_bleibt_echt() {
    let (app, pool, _admin, key, einsatz) = aufbau().await;
    let beginn = chrono::Utc::now() - chrono::Duration::minutes(1);
    let beginn_text = beginn.format("%Y-%m-%d %H:%M:%S").to_string();
    sqlx::query("UPDATE einsatz SET begonnen_at = ? WHERE id = ?")
        .bind(&beginn_text)
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let p = patient(
        "p1",
        "1",
        "pat",
        vec![sichtung("s1", Some("sk2"), &vor_min(30))],
    );
    let (s, v) = senden(&app, &key, einsatz, sendung(vec![p])).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let abstand = (gesichtet_at(&pool, einsatz).await
        - (chrono::Utc::now() - chrono::Duration::minutes(30)))
    .num_seconds()
    .abs();
    assert!(abstand <= 5, "{abstand}");
    let erfasst: String =
        sqlx::query_scalar("SELECT erfasst_at FROM einsatz_person WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(erfasst, beginn_text);
}

#[tokio::test]
async fn nicht_gesichtet_nur_beim_ersten_erfassen() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    let p = patient("p1", "1", "pat", vec![sichtung("s1", None, &vor_min(1))]);
    let (s, v) = senden(&app, &key, einsatz, sendung(vec![p])).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let pa = person(
        &app,
        &admin,
        einsatz,
        v["patients"][0]["person_id"].as_i64().unwrap(),
    )
    .await;
    assert_eq!(pa["status"], "betroffen", "{pa}");
    assert_eq!(sichtungen(&pool, einsatz).await, 0);
    assert_eq!(
        etb_helfer_app(&app, &admin, einsatz).await,
        ["Helfer-App (J. Muster): 0 Sichtungen übernommen, 1 neu (R-001)"]
    );
}

#[tokio::test]
async fn ungueltige_sendung_speichert_nichts() {
    let (app, pool, _admin, key, einsatz) = aufbau().await;
    let body = sendung(vec![
        patient(
            "p1",
            "1",
            "pat",
            vec![sichtung("s1", Some("sk2"), &vor_min(1))],
        ),
        patient(
            "p2",
            "2",
            "pat",
            vec![sichtung("s2", Some("sk2"), &vor_min(1))],
        ),
        patient(
            "p3",
            &"9".repeat(33),
            "pat",
            vec![sichtung("s3", Some("sk2"), &vor_min(1))],
        ),
    ]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    assert!(v.to_string().contains("p3"), "{v}");
    assert_eq!(personen(&pool, einsatz).await, 0);
}

fn eine() -> Value {
    sendung(vec![patient(
        "p1",
        "1",
        "pat",
        vec![sichtung("s1", Some("sk2"), &vor_min(1))],
    )])
}

#[tokio::test]
async fn ziel_wird_geprueft() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    // Fremde Organisation.
    let (fremde_org, _) =
        common::fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw123", "keine").await;
    let fremd: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (?, 'Fremd') RETURNING id",
    )
    .bind(fremde_org)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        senden(&app, &key, fremd, eine()).await.0,
        StatusCode::NOT_FOUND
    );
    // Beendet.
    let beendet = einsatz_mit_kopf(&app, &admin, "Beendet").await;
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(beendet)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        senden(&app, &key, beendet, eine()).await.0,
        StatusCode::NOT_FOUND
    );
    // Spiegel.
    let spiegel = einsatz_mit_kopf(&app, &admin, "Spiegel").await;
    als_spiegel(&pool, spiegel, 10).await;
    let (s, v) = senden(&app, &key, spiegel, eine()).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "relayed_incident", "{v}");
    // Modul „Personen“ aus.
    let ohne = einsatz_mit_kopf(&app, &admin, "Ohne Personen").await;
    let (s, v) = common::anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{ohne}/module-overrides/personen"),
        &admin,
        Some(&json!({"sichtbar": false, "benoetigte_rolle": null})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = senden(&app, &key, ohne, eine()).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "persons_module_hidden", "{v}");
    // Ohne Schlüssel (Cookie) 401.
    let (s, _) = common::anfrage_json(&app, "POST", &pfad(einsatz), &admin, Some(&eine())).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    // Gesperrtes Gerät 401.
    let geraet: i64 = sqlx::query_scalar("SELECT id FROM helfer_geraet ORDER BY id DESC LIMIT 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        admin_aktion(&app, &admin, geraet, "deactivate").await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        senden(&app, &key, einsatz, eine()).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(personen(&pool, einsatz).await, 0);
}

#[tokio::test]
async fn liste_zum_senden_zeigt_aktive_einsaetze_mit_personen() {
    let (app, pool, admin, key, a) = aufbau().await;
    // A: ohne Selbstanmeldung (Vorgabe aus) → drin.
    let ohne = einsatz_mit_kopf(&app, &admin, "Ohne Personen").await;
    let (s, v) = common::anfrage_json(
        &app,
        "PUT",
        &format!("/api/incidents/{ohne}/module-overrides/personen"),
        &admin,
        Some(&json!({"sichtbar": false, "benoetigte_rolle": null})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let beendet = einsatz_mit_kopf(&app, &admin, "Beendet").await;
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(beendet)
        .execute(&pool)
        .await
        .unwrap();
    let spiegel = einsatz_mit_kopf(&app, &admin, "Spiegel").await;
    als_spiegel(&pool, spiegel, 10).await;
    let (fremde_org, _) =
        common::fremde_org_anlegen(&pool, "Fremd", "fremd", "fremdpw123", "keine").await;
    sqlx::query("INSERT INTO einsatz (org_id, bezeichnung) VALUES (?, 'Fremd')")
        .bind(fremde_org)
        .execute(&pool)
        .await
        .unwrap();

    let (s, v) = mit_schluessel(
        &app,
        "GET",
        "/api/helper-devices/me/triage/incidents",
        &key,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let liste: Vec<(i64, bool)> = v
        .as_array()
        .unwrap()
        .iter()
        .map(|e| (e["id"].as_i64().unwrap(), e["sendable"].as_bool().unwrap()))
        .collect();
    assert!(liste.contains(&(a, true)), "{v}");
    assert!(liste.contains(&(spiegel, false)), "{v}");
    assert_eq!(liste.len(), 2, "{v}");
    let eigen = v.as_array().unwrap().iter().find(|e| e["id"] == a).unwrap();
    assert_eq!(eigen["keyword"], "ÜBUNG – Starkregen", "{v}");
    assert_eq!(eigen["led_by"], lifeline_hub::instanz::name(), "{v}");
}

/// Geführte Vorsichtung (LLH-2449): Verfahren, Grund und gestoppte Blutung gehen mit der Sichtung
/// in den Hub, der Verlauf der Person liefert sie. Ohne Verfahren bleiben die Felder leer.
#[tokio::test]
async fn vorsichtung_geht_mit_der_sichtung_in_den_hub() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    let mut gefuehrt = sichtung("pv-1", Some("sk1"), &vor_min(10));
    gefuehrt["method"] = json!("prior-2018");
    gefuehrt["reason"] = json!("atmung");
    gefuehrt["bleeding_controlled"] = json!(true);
    let mut sonst = sichtung("pw-1", Some("sk2"), &vor_min(9));
    sonst["method"] = json!("mstart-by-2025");
    sonst["reason"] = json!("sonst");
    let (s, v) = senden(
        &app,
        &key,
        einsatz,
        sendung(vec![
            patient("pv", "11111111", "pat", vec![gefuehrt]),
            patient("pw", "22222222", "pat", vec![sonst]),
            patient(
                "px",
                "33333333",
                "pat",
                vec![sichtung("px-1", Some("sk3"), &vor_min(8))],
            ),
        ]),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let q = v["patients"].as_array().unwrap();
    let pv = person(&app, &admin, einsatz, q[0]["person_id"].as_i64().unwrap()).await;
    let sv = &pv["sichtungen"][0];
    assert_eq!(sv["verfahren"], "prior-2018", "{pv}");
    assert_eq!(sv["grund"], "atmung", "{pv}");
    assert_eq!(sv["blutung_gestoppt"], true, "{pv}");
    let pw = person(&app, &admin, einsatz, q[1]["person_id"].as_i64().unwrap()).await;
    assert_eq!(pw["sichtungen"][0]["grund"], "sonst", "{pw}");
    assert!(
        pw["sichtungen"][0].get("blutung_gestoppt").is_none(),
        "{pw}"
    );
    let px = person(&app, &admin, einsatz, q[2]["person_id"].as_i64().unwrap()).await;
    let sx = &px["sichtungen"][0];
    assert!(
        sx.get("verfahren").is_none() && sx.get("grund").is_none(),
        "{px}"
    );
    let gespeichert: (Option<String>, Option<String>, Option<i64>) = sqlx::query_as(
        "SELECT verfahren, grund, blutung_gestoppt FROM person_sichtung WHERE client_id = 'pv-1'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        gespeichert,
        (Some("prior-2018".into()), Some("atmung".into()), Some(1))
    );
}

/// Eine Vorsichtung, die nicht zur Datei passt, weist die ganze Sendung ab (400), nichts wird
/// gespeichert.
#[tokio::test]
async fn unpassende_vorsichtung_weist_die_sendung_ab() {
    let (app, pool, _admin, key, einsatz) = aufbau().await;
    for (kat, method, reason, blutung) in [
        // Kategorie passt nicht zum Grund.
        ("sk2", Some("prior-2018"), Some("atmung"), None),
        // Unbekanntes Verfahren.
        ("sk1", Some("start-1990"), Some("atmung"), None),
        // Grund ohne Verfahren.
        ("sk1", None, Some("atmung"), None),
        // Maßnahmen-Schritt ist kein Grund.
        ("sk1", Some("tacstart-2018"), Some("blutung"), None),
        // Blutung ohne Verfahren.
        ("sk1", None, None, Some(true)),
    ] {
        let mut s = sichtung("pz-1", Some(kat), &vor_min(5));
        if let Some(m) = method {
            s["method"] = json!(m);
        }
        if let Some(r) = reason {
            s["reason"] = json!(r);
        }
        if let Some(b) = blutung {
            s["bleeding_controlled"] = json!(b);
        }
        let (status, v) = senden(
            &app,
            &key,
            einsatz,
            sendung(vec![patient("pz", "44444444", "pat", vec![s])]),
        )
        .await;
        assert_eq!(
            status,
            StatusCode::BAD_REQUEST,
            "{method:?} {reason:?}: {v}"
        );
    }
    assert_eq!(sichtungen(&pool, einsatz).await, 0);
}

/// Die Org-Vorgabe (LLH-2449) erreicht das Helfergerät über `GET /api/helper-devices/me`; ein
/// unbekanntes Verfahren nimmt `PUT /api/org-settings` nicht an.
#[tokio::test]
async fn org_vorgabe_der_vorsichtung_erreicht_das_geraet() {
    let (app, _pool, admin, key, _einsatz) = aufbau().await;
    let (s, v) = mit_schluessel(&app, "GET", "/api/helper-devices/me", &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["triage_method"], Value::Null, "{v}");
    let (s, fehler) = common::anfrage_json(
        &app,
        "PUT",
        "/api/org-settings",
        &admin,
        Some(&json!({"vorsichtung_verfahren": "x-1"})),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{fehler}");
    let (s, v) = common::anfrage_json(
        &app,
        "PUT",
        "/api/org-settings",
        &admin,
        Some(&json!({"vorsichtung_verfahren": "tacstart-2018"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["vorsichtung_verfahren"], "tacstart-2018", "{v}");
    let (s, v) = mit_schluessel(&app, "GET", "/api/helper-devices/me", &key, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["triage_method"], "tacstart-2018", "{v}");
}

// ── Rückkanal: Stand der eigenen Patienten (LLH-2451) ──────────────────────────────────────────

const P1: &str = "aaaaaaaa-0000-4000-8000-000000000001";
const P2: &str = "aaaaaaaa-0000-4000-8000-000000000002";
const S1: &str = "bbbbbbbb-0000-4000-8000-000000000001";
const S2: &str = "bbbbbbbb-0000-4000-8000-000000000002";

fn stand_pfad(einsatz: i64) -> String {
    format!("/api/helper-devices/me/incidents/{einsatz}/triage/state")
}

async fn stand(app: &axum::Router, key: &str, einsatz: i64, body: Value) -> (StatusCode, Value) {
    mit_schluessel(app, "POST", &stand_pfad(einsatz), key, Some(body)).await
}

fn stand_p1() -> Value {
    json!({"patients": [{"client_id": P1, "triage_ids": [S1]}]})
}

#[tokio::test]
async fn stand_zeigt_nachsichtung_verbleib_und_storno_im_hub() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    let body = sendung(vec![patient(
        P1,
        "4711",
        "pat",
        vec![sichtung(S1, Some("sk2"), &vor_min(10))],
    )]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let person = v["patients"][0]["person_id"].as_i64().unwrap();

    // Gleich nach dem Senden: die eigene Sichtung gilt.
    let (s, v) = stand(&app, &key, einsatz, stand_p1()).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["server_time"].as_str().unwrap().ends_with('Z'), "{v}");
    let p = &v["patients"][0];
    assert_eq!(p["client_id"], P1, "{v}");
    assert_eq!(p["registration_number"], "R-001", "{v}");
    assert_eq!(p["category"], "sk2", "{v}");
    assert_eq!(p["own"], true, "{v}");
    assert_eq!(p["cancelled"], false, "{v}");
    assert_eq!(p["whereabouts"], "present", "{v}");
    assert_eq!(p["accepts_triage"], true, "{v}");
    // Nur die genannten Felder, keine Namen, Notizen, Fundorte.
    let mut felder: Vec<&str> = p.as_object().unwrap().keys().map(String::as_str).collect();
    felder.sort_unstable();
    assert_eq!(
        felder,
        [
            "accepts_triage",
            "cancelled",
            "category",
            "client_id",
            "own",
            "registration_number",
            "triaged_at",
            "whereabouts"
        ]
    );

    // Nachsichtung an der Patientenablage (Hub): gilt, nicht eigene.
    let (s, v) = common::anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons/{person}/triage"),
        &admin,
        Some(&json!({"kategorie": "sk1"})),
    )
    .await;
    assert!(s.is_success(), "{v}");
    let (_, v) = stand(&app, &key, einsatz, stand_p1()).await;
    assert_eq!(v["patients"][0]["category"], "sk1", "{v}");
    assert_eq!(v["patients"][0]["own"], false, "{v}");

    // Abtransportiert.
    sqlx::query(
        "UPDATE einsatz_person SET aktuelle_verbleib_art = 'transport', \
         aktueller_verbleib_status = 'abtransportiert' WHERE id = ?",
    )
    .bind(person)
    .execute(&pool)
    .await
    .unwrap();
    let (_, v) = stand(&app, &key, einsatz, stand_p1()).await;
    assert_eq!(v["patients"][0]["whereabouts"], "transported", "{v}");
    assert_eq!(v["patients"][0]["accepts_triage"], true, "{v}");

    // Storniert: nimmt keine Sichtung mehr an.
    sqlx::query("UPDATE einsatz_person SET storniert_at = datetime('now') WHERE id = ?")
        .bind(person)
        .execute(&pool)
        .await
        .unwrap();
    let (_, v) = stand(&app, &key, einsatz, stand_p1()).await;
    assert_eq!(v["patients"][0]["cancelled"], true, "{v}");
    assert_eq!(v["patients"][0]["accepts_triage"], false, "{v}");
}

#[tokio::test]
async fn stand_findet_nur_ueber_die_kennungen_des_handys() {
    let (app, pool, admin, key, einsatz) = aufbau().await;
    // Eine Person, die der Hub schon kennt; das Handy ergänzt sie über die PAT-Nummer.
    let (s, v) = common::anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/persons"),
        &admin,
        Some(&json!({"status": "betroffen", "pat_nummer": "9000"})),
    )
    .await;
    assert!(s.is_success(), "{v}");
    let body = sendung(vec![patient(
        P1,
        "9000",
        "pat",
        vec![sichtung(S1, Some("sk3"), &vor_min(5))],
    )]);
    let (s, v) = senden(&app, &key, einsatz, body).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"][0]["result"], "matched", "{v}");

    // Ohne die Sichtungskennung kennt der Hub den Patienten nicht (die Person trägt eine
    // fremde client_id); mit ihr schon.
    let (s, v) = stand(
        &app,
        &key,
        einsatz,
        json!({"patients": [{"client_id": P1}]}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["patients"].as_array().unwrap().len(), 0, "{v}");
    let (_, v) = stand(&app, &key, einsatz, stand_p1()).await;
    assert_eq!(v["patients"][0]["category"], "sk3", "{v}");
    assert_eq!(v["patients"][0]["own"], true, "{v}");

    // Unbekannte Kennungen fallen still heraus.
    let (_, v) = stand(
        &app,
        &key,
        einsatz,
        json!({"patients": [{"client_id": P2, "triage_ids": [S2]}]}),
    )
    .await;
    assert_eq!(v["patients"].as_array().unwrap().len(), 0, "{v}");

    // Kurze, erratbare Kennungen weist der Hub ab.
    let (s, _) = stand(
        &app,
        &key,
        einsatz,
        json!({"patients": [{"client_id": "p1"}]}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    // Lesen schreibt nichts.
    let vorher = sichtungen(&pool, einsatz).await;
    stand(&app, &key, einsatz, stand_p1()).await;
    assert_eq!(sichtungen(&pool, einsatz).await, vorher);
    assert_eq!(etb_helfer_app(&app, &admin, einsatz).await.len(), 1);
}

#[tokio::test]
async fn stand_prueft_das_ziel_wie_das_senden() {
    let (app, pool, admin, key, _einsatz) = aufbau().await;
    let beendet = einsatz_mit_kopf(&app, &admin, "Beendet").await;
    sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
        .bind(beendet)
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(
        stand(&app, &key, beendet, stand_p1()).await.0,
        StatusCode::NOT_FOUND
    );
    let spiegel = einsatz_mit_kopf(&app, &admin, "Spiegel").await;
    als_spiegel(&pool, spiegel, 10).await;
    let (s, v) = stand(&app, &key, spiegel, stand_p1()).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["reason"], "relayed_incident", "{v}");
    let geraet: i64 = sqlx::query_scalar("SELECT id FROM helfer_geraet ORDER BY id DESC LIMIT 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        admin_aktion(&app, &admin, geraet, "deactivate").await,
        StatusCode::NO_CONTENT
    );
    let ziel = einsatz_mit_kopf(&app, &admin, "Aktiv").await;
    assert_eq!(
        stand(&app, &key, ziel, stand_p1()).await.0,
        StatusCode::UNAUTHORIZED
    );
}
