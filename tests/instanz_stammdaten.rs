//! Stammdaten-Verteilung (LLH-1493, Spec `stammdaten-verteilung`): zwei echte Instanzen im selben
//! Testprozess wie in `tests/instanz_kopplung.rs`. „Hub“ stellt den Code aus und liefert, „ELW“
//! löst ein, meldet sich und übernimmt.

mod common;
mod instanz_hilfen;

use axum::http::StatusCode;
use instanz_hilfen::*;
use serde_json::{json, Value};

// ── Liefern und übernehmen ───────────────────────────────────────────────────────────────────

#[tokio::test]
async fn grundstock_mit_der_ersten_meldung_und_aenderung_mit_der_naechsten() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Rotkreuz Nord 1/83-1')",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO qualifikation (org_id, label) VALUES (1, 'Notfallsanitäter (Test)')",
    )
    .await;
    melden(&elw).await;
    let id = lokale_id(&elw, "fahrzeug", "funkrufname", "Rotkreuz Nord 1/83-1").await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM qualifikation WHERE label = 'Notfallsanitäter (Test)'"
        )
        .await,
        1
    );
    exec(&hub.pool, "UPDATE fahrzeug SET funkrufname = 'Rotkreuz Nord 1/83-2' WHERE funkrufname = 'Rotkreuz Nord 1/83-1'").await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT funkrufname FROM fahrzeug WHERE id = {id}")
        )
        .await,
        "Rotkreuz Nord 1/83-2"
    );
    assert!(
        kopplung_elw(&elw).await["org"]["stammdaten"]["stand"]
            .as_i64()
            .unwrap()
            > 0
    );
}

#[tokio::test]
async fn uebernommene_zeile_ist_nur_lesbar_lokale_ergaenzung_nicht() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Hub 1')",
    )
    .await;
    melden(&elw).await;
    let id = lokale_id(&elw, "fahrzeug", "funkrufname", "Hub 1").await;
    let (s, v) = common::anfrage_json(
        &elw.app,
        "PATCH",
        &format!("/api/vehicles/{id}"),
        &elw.admin,
        Some(&json!({"bemerkung": "geändert"})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["error"], "Wird am Hub gepflegt.");
    let (s, _) = common::anfrage(
        &elw.app,
        "POST",
        &format!("/api/vehicles/{id}/out-of-service"),
        &elw.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);

    // Geliehenes Fahrzeug: gilt sofort, bearbeitbar, geht nicht an den Hub.
    let (s, v) = common::anfrage_json(
        &elw.app,
        "POST",
        "/api/vehicles",
        &elw.admin,
        Some(&json!({"funkrufname": "Geliehen 1"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let lokal = v["id"].as_i64().unwrap();
    let (s, v) = common::anfrage_json(
        &elw.app,
        "PATCH",
        &format!("/api/vehicles/{lokal}"),
        &elw.admin,
        Some(&json!({"bemerkung": "von KV Süd"})),
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    melden(&elw).await;
    assert_eq!(
        eine::<i64>(
            &hub.pool,
            "SELECT COUNT(*) FROM fahrzeug WHERE funkrufname = 'Geliehen 1'"
        )
        .await,
        0
    );
    let (s, v) = common::anfrage(
        &elw.app,
        "GET",
        "/api/instance/master-data/origin",
        &elw.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v["quelle"], "Lifeline Hub");
    assert!(v["vom_hub"]["fahrzeug"]
        .as_array()
        .unwrap()
        .contains(&json!(id.to_string())));
    assert!(!v["vom_hub"]["fahrzeug"]
        .as_array()
        .unwrap()
        .contains(&json!(lokal.to_string())));
}

#[tokio::test]
async fn gleiches_fahrzeug_wird_zusammengefuehrt_und_behaelt_seine_id() {
    let hub = instanz().await;
    let elw = instanz().await;
    schluessel(&hub).await;
    exec(
        &elw.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname, bemerkung) VALUES (1, 'RK 1', 'alt')",
    )
    .await;
    let vorher = lokale_id(&elw, "fahrzeug", "funkrufname", "RK 1").await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname, bemerkung) VALUES (1, 'RK 1', 'vom Hub')",
    )
    .await;
    koppeln(&hub, &elw).await;
    melden(&elw).await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM fahrzeug WHERE funkrufname = 'RK 1'"
        )
        .await,
        1
    );
    assert_eq!(
        lokale_id(&elw, "fahrzeug", "funkrufname", "RK 1").await,
        vorher
    );
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT bemerkung FROM fahrzeug WHERE id = {vorher}")
        )
        .await,
        "vom Hub"
    );
    // Die Standard-Kataloge beider Instanzen (Status, Qualifikationen) sind ebenso zusammengeführt.
    let doppelt: i64 = eine(
        &elw.pool,
        "SELECT COUNT(*) FROM (SELECT label FROM fahrzeug_status GROUP BY org_id, label HAVING COUNT(*) > 1)",
    )
    .await;
    assert_eq!(doppelt, 0);
}

#[tokio::test]
async fn geloeschte_zeilen_verschwinden_oder_werden_stillgelegt() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO material (org_id, bezeichnung) VALUES (1, 'Decke')",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO material (org_id, bezeichnung) VALUES (1, 'Trage')",
    )
    .await;
    melden(&elw).await;
    let decke = lokale_id(&elw, "material", "bezeichnung", "Decke").await;
    let einsatz = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let (s, v) = common::anfrage_json(
        &elw.app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &elw.admin,
        Some(&json!({"material_id": decke})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    exec(&hub.pool, "DELETE FROM material").await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT dienststatus FROM material WHERE id = {decke}")
        )
        .await,
        "ausser_dienst"
    );
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM material WHERE bezeichnung = 'Trage'"
        )
        .await,
        0
    );
}

#[tokio::test]
async fn vorlage_kommt_mit_typ_fahrzeug_personal_und_qualifikationssoll() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO einheit_typ (id, org_id, label) VALUES (900, 1, 'San-Trupp')",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO qualifikation (id, org_id, label) VALUES (900, 1, 'RettSan')",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (id, org_id, funkrufname) VALUES (900, 1, 'KTW 1')",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO personal (id, org_id, name, personalnummer) VALUES (900, 1, 'Max', 'P1')",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO personal_qualifikation VALUES (900, 900)",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO einheit_vorlage (id, org_id, name, typ_id, quali_soll) \
         VALUES (900, 1, 'San 1', 900, '[{\"q\":900,\"n\":2}]')",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO einheit_vorlage_fahrzeug (vorlage_id, fahrzeug_id) VALUES (900, 900)",
    )
    .await;
    exec(&hub.pool, "INSERT INTO einheit_vorlage_personal (vorlage_id, personal_id, fahrzeug_id) VALUES (900, 900, 900)").await;
    melden(&elw).await;
    let typ = lokale_id(&elw, "einheit_typ", "label", "San-Trupp").await;
    let q = lokale_id(&elw, "qualifikation", "label", "RettSan").await;
    let f = lokale_id(&elw, "fahrzeug", "funkrufname", "KTW 1").await;
    let p = lokale_id(&elw, "personal", "name", "Max").await;
    let v = lokale_id(&elw, "einheit_vorlage", "name", "San 1").await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!("SELECT typ_id FROM einheit_vorlage WHERE id = {v}")
        )
        .await,
        typ
    );
    let soll: Value = serde_json::from_str(
        &eine::<String>(
            &elw.pool,
            &format!("SELECT quali_soll FROM einheit_vorlage WHERE id = {v}"),
        )
        .await,
    )
    .unwrap();
    assert_eq!(soll, json!([{"q": q, "n": 2}]));
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!("SELECT fahrzeug_id FROM einheit_vorlage_fahrzeug WHERE vorlage_id = {v}")
        )
        .await,
        f
    );
    assert_eq!(
        eine::<i64>(&elw.pool, &format!("SELECT fahrzeug_id FROM einheit_vorlage_personal WHERE vorlage_id = {v} AND personal_id = {p}")).await,
        f
    );
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!("SELECT qualifikation_id FROM personal_qualifikation WHERE personal_id = {p}")
        )
        .await,
        q
    );
}

// ── Konten ───────────────────────────────────────────────────────────────────────────────────

/// Die Konflikte gleichnamiger Konten an der Kopplung des ELW (LLH-2489).
fn konflikte(kopplung: &Value) -> Vec<Value> {
    kopplung["org"]["stammdaten"]["konto_konflikte"]
        .as_array()
        .cloned()
        .unwrap_or_default()
}

fn konflikt(kopplung: &Value, name: &str) -> Option<Value> {
    konflikte(kopplung)
        .into_iter()
        .find(|k| k["benutzername"] == name)
}

/// Löst einen Konflikt per Route aus und liefert Status und Antwort.
async fn ausweg(elw: &Instanz, wie: &str, body: Value) -> (StatusCode, Value) {
    let id = kopplung_elw(elw).await["id"].as_i64().unwrap();
    common::anfrage_json(
        &elw.app,
        "POST",
        &format!("/api/admin/instance/pairings/{id}/account-conflicts/{wie}"),
        &elw.admin,
        Some(&body),
    )
    .await
}

#[tokio::test]
async fn gleicher_kontoname_steht_als_konflikt_an_der_kopplung() {
    let (hub, elw) = gekoppelt().await;
    konto(&hub, "annameier").await;
    konto(&hub, "maxmuster").await;
    let anna = konto(&elw, "annameier").await;
    melden(&elw).await;
    let k = kopplung_elw(&elw).await;
    let hinweise: Vec<String> =
        serde_json::from_value(k["org"]["stammdaten"]["hinweise"].clone()).unwrap();
    assert!(
        !hinweise.iter().any(|h| h.contains("schon vergeben")),
        "Der Konflikt steht strukturiert, nicht als Hinweis: {hinweise:?}"
    );
    // Beide Instanzen haben „admin“: auch er steht da, gelöst wird er von einem anderen Admin.
    assert!(konflikt(&k, "admin").is_some(), "{k}");
    let a = konflikt(&k, "annameier").expect("annameier");
    assert_eq!(a["anzeigename"], "annameier");
    assert_eq!(a["lokal"]["id"], anna);
    assert!(a.get("sperre").is_none(), "{a}");
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM benutzer WHERE benutzername IN ('maxmuster', 'annameier')"
        )
        .await,
        2
    );
    // „Erneut abgleichen“ leert die Konflikte und findet die bestehenden neu.
    let id = k["id"].as_i64().unwrap();
    let (s, v) = common::anfrage(
        &elw.app,
        "POST",
        &format!("/api/admin/instance/pairings/{id}/resync"),
        &elw.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(konflikt(&v, "annameier").is_some(), "{v}");
}

#[tokio::test]
async fn am_hub_umbenannt_raeumt_den_konflikt_und_verknuepfen_greift_nicht_mehr() {
    let (hub, elw) = gekoppelt().await;
    konto(&hub, "annameier").await;
    konto(&elw, "annameier").await;
    melden(&elw).await;
    let k = kopplung_elw(&elw).await;
    let schluessel = konflikt(&k, "annameier").expect("annameier")["schluessel"].clone();
    exec(
        &hub.pool,
        "UPDATE benutzer SET benutzername = 'anna.m' WHERE benutzername = 'annameier'",
    )
    .await;
    melden(&elw).await;
    let k = kopplung_elw(&elw).await;
    assert!(konflikt(&k, "annameier").is_none(), "{k}");
    let (s, v) = ausweg(&elw, "link", json!({ "schluessel": schluessel })).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "{v}");
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM benutzer WHERE benutzername IN ('anna.m', 'annameier')"
        )
        .await,
        2
    );
}

#[tokio::test]
async fn umbenennen_laesst_das_konto_vom_hub_als_eigenes_ankommen() {
    let (hub, elw) = gekoppelt().await;
    konto(&hub, "annameier").await;
    let lokal = konto(&elw, "annameier").await;
    melden(&elw).await;
    let schluessel =
        konflikt(&kopplung_elw(&elw).await, "annameier").unwrap()["schluessel"].clone();
    let (s, v) = ausweg(
        &elw,
        "rename",
        json!({"schluessel": schluessel, "benutzername": "Admin"}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    let (s, v) = ausweg(
        &elw,
        "rename",
        json!({"schluessel": schluessel, "benutzername": "  anna.elw "}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(konflikt(&v, "annameier").is_none(), "{v}");
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT benutzername FROM benutzer WHERE id = {lokal}")
        )
        .await,
        "anna.elw"
    );
    let vom_hub = lokale_id(&elw, "benutzer", "benutzername", "annameier").await;
    assert_ne!(vom_hub, lokal);
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!(
                "SELECT COUNT(*) FROM stammdaten_herkunft WHERE art = 'konto' \
                 AND lokaler_schluessel = '{vom_hub}'"
            )
        )
        .await,
        1
    );
    let detail: String = eine(
        &elw.pool,
        &format!(
            "SELECT detail FROM admin_audit WHERE aktion = 'konto_umbenannt' \
             AND ziel_benutzer_id = {lokal}"
        ),
    )
    .await;
    assert!(
        detail.contains("\"name_vorher\":\"annameier\"") && detail.contains("anna.elw"),
        "{detail}"
    );
    // Ein zweites Mal gibt es den Konflikt nicht mehr.
    let (s, _) = ausweg(
        &elw,
        "rename",
        json!({"schluessel": schluessel, "benutzername": "anna.zwei"}),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn verknuepfen_macht_das_lokale_konto_zum_konto_vom_hub() {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    konto_bereit(&hub, "annameier").await;
    let lokal = konto(&elw, "annameier").await;
    // Hier ein anderes Passwort als am Hub, und eine laufende Sitzung.
    exec(
        &elw.pool,
        &format!(
            "UPDATE benutzer SET passwort_hash = (SELECT passwort_hash FROM benutzer \
             WHERE benutzername = 'admin'), passwort_wechsel_pflicht = 0 WHERE id = {lokal}"
        ),
    )
    .await;
    exec(
        &elw.pool,
        &format!(
            "INSERT INTO session (token_hash, benutzer_id, expires_at, kennung) \
             VALUES ('t-anna', {lokal}, '2999-01-01 00:00:00', 'k-anna')"
        ),
    )
    .await;
    melden(&elw).await;
    let schluessel =
        konflikt(&kopplung_elw(&elw).await, "annameier").unwrap()["schluessel"].clone();
    let (s, v) = ausweg(&elw, "link", json!({"schluessel": schluessel})).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(konflikt(&v, "annameier").is_none(), "{v}");
    // Dasselbe Konto, jetzt vom Hub: Herkunft, Passwort vom Hub, Sitzung beendet.
    assert_eq!(
        lokale_id(&elw, "benutzer", "benutzername", "annameier").await,
        lokal
    );
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!(
                "SELECT COUNT(*) FROM stammdaten_herkunft WHERE art = 'konto' \
                 AND lokaler_schluessel = '{lokal}'"
            )
        )
        .await,
        1
    );
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!("SELECT COUNT(*) FROM session WHERE benutzer_id = {lokal}")
        )
        .await,
        0
    );
    let (s, _) = login(&elw, "annameier", "startpw12").await;
    assert_eq!(
        s,
        StatusCode::UNAUTHORIZED,
        "das lokale Passwort gilt nicht mehr"
    );
    let (s, v) = login(&elw, "annameier", "annameier-pw-123").await;
    assert_eq!(s, StatusCode::OK, "{v}");
    // Am ELW nur lesbar.
    let (s, v) = common::anfrage_json(
        &elw.app,
        "PATCH",
        &format!("/api/users/{lokal}"),
        &elw.admin,
        Some(&json!({"anzeigename": "Anna"})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    let detail: String = eine(
        &elw.pool,
        &format!(
            "SELECT detail FROM admin_audit WHERE aktion = 'konto_verknuepft' \
             AND ziel_benutzer_id = {lokal}"
        ),
    )
    .await;
    assert!(detail.contains("\"sitzungen_beendet\":1"), "{detail}");
    let _ = &hub;
}

#[tokio::test]
async fn eigenes_konto_und_konto_einer_anderen_org_bleiben_ohne_ausweg() {
    let (hub, elw) = gekoppelt().await;
    konto(&hub, "maxmuster").await;
    exec(
        &elw.pool,
        "INSERT INTO organisation (id, name) VALUES (2, 'Zweite Org')",
    )
    .await;
    exec(
        &elw.pool,
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
         VALUES (2, 'Max', 'maxmuster', 'x')",
    )
    .await;
    melden(&elw).await;
    let k = kopplung_elw(&elw).await;
    // Das eigene Konto: der Admin verlöre Sitzung und womöglich den Zugang.
    let admin = konflikt(&k, "admin").unwrap();
    let (s, v) = ausweg(&elw, "link", json!({"schluessel": admin["schluessel"]})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Das eigene Konto verknüpft ein anderer Admin.");
    // Ein Konto einer anderen Org sieht und ändert der Admin nicht (LFH-1123).
    let max = konflikt(&k, "maxmuster").unwrap();
    assert_eq!(
        max["sperre"], "Gehört zu einer anderen Organisation",
        "{max}"
    );
    assert!(max.get("lokal").is_none(), "{max}");
    let (s, _) = ausweg(&elw, "link", json!({"schluessel": max["schluessel"]})).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let (s, _) = ausweg(
        &elw,
        "rename",
        json!({"schluessel": max["schluessel"], "benutzername": "max.zwei"}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM benutzer WHERE benutzername = 'maxmuster' AND org_id = 2"
        )
        .await,
        1
    );
}

#[tokio::test]
async fn deaktivierung_am_hub_beendet_die_sitzung_am_elw() {
    let (hub, elw) = gekoppelt().await;
    let max = konto(&hub, "maxmuster").await;
    melden(&elw).await;
    let lokal = lokale_id(&elw, "benutzer", "benutzername", "maxmuster").await;
    exec(
        &elw.pool,
        &format!(
            "INSERT INTO session (token_hash, benutzer_id, expires_at, kennung) \
             VALUES ('t', {lokal}, '2999-01-01 00:00:00', 'k')"
        ),
    )
    .await;
    // Review M1: auch die iOS-Anmeldungen des Kontos gehen mit, mit und ohne Sitzung.
    exec(
        &elw.pool,
        &format!(
            "INSERT INTO ios_push_anmeldung \
                 (kennung, benutzer_id, session_token_hash, token, umgebung, schluessel) \
             VALUES ('k1', {lokal}, 't', 'ab01', 'sandbox', 's'), \
                    ('k2', {lokal}, NULL, 'ab02', 'sandbox', 's')"
        ),
    )
    .await;
    let (s, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/users/{max}/deactivate"),
        &hub.admin,
        None,
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    melden(&elw).await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!("SELECT aktiv FROM benutzer WHERE id = {lokal}")
        )
        .await,
        0
    );
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!("SELECT COUNT(*) FROM session WHERE benutzer_id = {lokal}")
        )
        .await,
        0
    );
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!("SELECT COUNT(*) FROM ios_push_anmeldung WHERE benutzer_id = {lokal}")
        )
        .await,
        0
    );
}

#[tokio::test]
async fn nach_dem_widerruf_gehoeren_die_zeilen_dem_elw() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Hub 1')",
    )
    .await;
    melden(&elw).await;
    let id = lokale_id(&elw, "fahrzeug", "funkrufname", "Hub 1").await;
    let k = kopplung_elw(&elw).await["id"].as_i64().unwrap();
    let (s, v) = common::anfrage(
        &elw.app,
        "POST",
        &format!("/api/admin/instance/pairings/{k}/revoke"),
        &elw.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = common::anfrage_json(
        &elw.app,
        "PATCH",
        &format!("/api/vehicles/{id}"),
        &elw.admin,
        Some(&json!({"bemerkung": "jetzt unseres"})),
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
}

#[tokio::test]
async fn zweite_quelle_fuer_dieselbe_org_liefert_nichts() {
    let (hub, elw) = gekoppelt().await;
    let hub2 = instanz().await;
    lifeline_hub::auth::unterschrift::set_rp(RP.into(), ORIGIN.into());
    schluessel(&hub2).await;
    exec(
        &hub2.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Von Hub 2')",
    )
    .await;
    koppeln(&hub2, &elw).await;
    melden(&elw).await;
    let _ = &hub;
    let hinweise: i64 = eine(
        &elw.pool,
        "SELECT COUNT(*) FROM instanz_kopplung_org WHERE stammdaten_hinweis LIKE '%anderen Kopplung%'",
    )
    .await;
    assert_eq!(hinweise, 1);
}

// ── Geheimnisse, Passkey-Pflicht, ELW verloren ───────────────────────────────────────────────

async fn login(i: &Instanz, name: &str, passwort: &str) -> (StatusCode, Value) {
    common::anfrage_json(
        &i.app,
        "POST",
        "/api/auth/login",
        "",
        Some(&json!({"benutzername": name, "passwort": passwort})),
    )
    .await
}

/// Hub und ELW gekoppelt; der ELW bestätigt seine Plattenverschlüsselung, wenn `platte`.
async fn gekoppelt_mit_platte(platte: bool) -> (Instanz, Instanz) {
    // Die Passkey-Pflicht wirkt nur, solange der Passkey-Weg gebaut ist (AUTH-06). Prozessweit;
    // alle Tests dieses Binaries setzen denselben Wert.
    lifeline_hub::auth::provider::registry::set_webauthn_konfiguriert(true);
    let hub = instanz().await;
    let elw = instanz().await;
    schluessel(&hub).await;
    lifeline_hub::instanz::stammdaten::geheimnis::save_datentraeger_bestaetigt(&elw.pool, platte)
        .await
        .unwrap();
    koppeln(&hub, &elw).await;
    (hub, elw)
}

/// Ein Konto am Hub ohne Wechselpflicht, damit die Anmeldung gleich eine Sitzung ergibt.
async fn konto_bereit(hub: &Instanz, name: &str) -> i64 {
    let id = konto(hub, name).await;
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET passwort_wechsel_pflicht = 0 WHERE id = {id}"),
    )
    .await;
    id
}

#[tokio::test]
async fn anmeldung_am_elw_ohne_netz_mit_passwort_und_totp_vom_hub() {
    let (mut hub, elw) = gekoppelt_mit_platte(true).await;
    let max = konto_bereit(&hub, "maxmuster").await;
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET totp_secret = 'JBSWY3DPEHPK3PXP', totp_aktiviert = 1 WHERE id = {max}"),
    )
    .await;
    melden(&elw).await;
    // LLH-2638: der Hub verschlüsselt an den quantensicheren Schlüssel des ELW.
    assert!(eine::<String>(
        &hub.pool,
        "SELECT gegenueber_age_empfaenger FROM instanz_kopplung"
    )
    .await
    .starts_with("age1pq1"));
    hub._server.abort();
    let (s, v) = login(&elw, "maxmuster", "maxmuster-pw-123").await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["mfa_erforderlich"], "totp", "{v}");
    assert_eq!(
        eine::<String>(
            &elw.pool,
            "SELECT totp_secret FROM benutzer WHERE benutzername = 'maxmuster'"
        )
        .await,
        "JBSWY3DPEHPK3PXP"
    );
    let (s, _) = login(&elw, "maxmuster", "falsch-falsch").await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let _ = &mut hub;
}

#[tokio::test]
async fn ohne_plattenbestaetigung_kommt_das_konto_ohne_geheimnis() {
    let (hub, elw) = gekoppelt_mit_platte(false).await;
    konto_bereit(&hub, "maxmuster").await;
    melden(&elw).await;
    let (s, _) = login(&elw, "maxmuster", "maxmuster-pw-123").await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    assert_eq!(
        eine::<String>(
            &elw.pool,
            "SELECT passwort_hash FROM benutzer WHERE benutzername = 'maxmuster'"
        )
        .await,
        lifeline_hub::auth::PASSWORT_HASH_KEIN_LOKALES
    );
    let (_, v) = common::anfrage(&hub.app, "GET", "/api/admin/instance", &hub.admin, None).await;
    assert_eq!(
        v["kopplungen"][0]["org"]["stammdaten"]["geheimnisse_verteilt"],
        false
    );
    assert_eq!(
        v["kopplungen"][0]["org"]["stammdaten"]["konten_mit_geheimnis"],
        0
    );
}

#[tokio::test]
async fn einmalpasswort_am_elw_bleibt_bis_der_hub_das_passwort_aendert() {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    let max = konto_bereit(&hub, "maxmuster").await;
    melden(&elw).await;
    let lokal = lokale_id(&elw, "benutzer", "benutzername", "maxmuster").await;
    let (s, v) = common::anfrage(
        &elw.app,
        "POST",
        &format!("/api/users/{lokal}/one-time-password"),
        &elw.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let einmal = eine::<String>(
        &elw.pool,
        &format!("SELECT passwort_hash FROM benutzer WHERE id = {lokal}"),
    )
    .await;
    // Eine andere Änderung am Konto überschreibt das Einmalpasswort nicht.
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET anzeigename = 'Max M.' WHERE id = {max}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT passwort_hash FROM benutzer WHERE id = {lokal}")
        )
        .await,
        einmal
    );
    // Ein neues Passwort am Hub gilt danach auch am ELW.
    let neu = lifeline_hub::auth::password::hash("ganz-neues-pw-1").unwrap();
    sqlx::query("UPDATE benutzer SET passwort_hash = ? WHERE id = ?")
        .bind(&neu)
        .bind(max)
        .execute(&hub.pool)
        .await
        .unwrap();
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT passwort_hash FROM benutzer WHERE id = {lokal}")
        )
        .await,
        neu
    );
}

#[tokio::test]
async fn admin_mit_passkey_meldet_sich_am_verteilenden_hub_nicht_per_passwort_an() {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    // Vor der Kopplung ging es, und ohne Passkey geht es weiter.
    let (s, v) = login(&hub, "admin", "startpw12").await;
    assert_eq!(s, StatusCode::OK, "{v}");
    exec(
        &hub.pool,
        "INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key) VALUES (1, x'0102', x'0304')",
    )
    .await;
    let (s, v) = login(&hub, "admin", "startpw12").await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["error"], "Admins melden sich hier per Passkey an.");
    let (s, _) = login(&hub, "admin", "falsches-pw").await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    // Am ELW, der nichts verteilt, gilt die Regel nicht.
    exec(
        &elw.pool,
        "INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key) VALUES (1, x'0506', x'0708')",
    )
    .await;
    let (s, v) = login(&elw, "admin", "startpw12").await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

#[tokio::test]
async fn admin_unter_pflicht_bestaetigt_nicht_per_passwort() {
    let (hub, _elw) = gekoppelt_mit_platte(true).await;
    // Der Admin hat eine laufende Sitzung (`hub.admin`) und legt dann einen Passkey an: ab jetzt
    // liegt sein Passwort-Hash auf einem ELW und taugt hier nicht mehr als Nachweis.
    exec(
        &hub.pool,
        "INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key) VALUES (1, x'0102', x'0304')",
    )
    .await;
    exec(&hub.pool, "UPDATE session SET bestaetigt_at = NULL").await;
    let body = json!({"password": "startpw12", "code": null});
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/auth/confirm",
        &hub.admin,
        Some(&body),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["error"], "Admins melden sich hier per Passkey an.");
    let (s, v) = common::anfrage(&hub.app, "GET", "/api/auth/confirm", &hub.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["confirmed_until"], Value::Null, "nichts bestätigt");
    assert!(
        !v["methods"]
            .as_array()
            .unwrap()
            .iter()
            .any(|m| m == "password"),
        "{v}"
    );
}

#[tokio::test]
async fn elw_verloren_macht_die_verteilten_geheimnisse_wertlos() {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    let max = konto_bereit(&hub, "maxmuster").await;
    let elw2 = instanz().await;
    lifeline_hub::instanz::stammdaten::geheimnis::save_datentraeger_bestaetigt(&elw2.pool, true)
        .await
        .unwrap();
    koppeln(&hub, &elw2).await;
    melden(&elw).await;
    melden(&elw2).await;
    let (s, _) = login(&hub, "maxmuster", "maxmuster-pw-123").await;
    assert_eq!(s, StatusCode::OK);
    let (_, v) = common::anfrage(&hub.app, "GET", "/api/admin/instance", &hub.admin, None).await;
    let k = v["kopplungen"]
        .as_array()
        .unwrap()
        .iter()
        .find(|k| k["org"]["stammdaten"]["konten_mit_geheimnis"].as_i64() > Some(0))
        .unwrap()
        .clone();
    let (s, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/admin/instance/pairings/{}/lost", k["id"]),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["konten"].as_i64().unwrap() >= 1);
    assert_eq!(v["kopplung"]["zustand"], "widerrufen");
    assert_eq!(
        eine::<i64>(
            &hub.pool,
            &format!("SELECT COUNT(*) FROM session WHERE benutzer_id = {max}")
        )
        .await,
        0
    );
    let (s, _) = login(&hub, "maxmuster", "maxmuster-pw-123").await;
    assert_eq!(
        s,
        StatusCode::UNAUTHORIZED,
        "das alte Passwort führt zu nichts"
    );
    assert_eq!(
        eine::<String>(
            &hub.pool,
            "SELECT aktion FROM admin_audit ORDER BY id DESC LIMIT 1"
        )
        .await,
        "instanz_elw_verloren"
    );
    // Der andere ELW bekommt das Konto mit ungültigem Passwort.
    melden(&elw2).await;
    let (s, _) = login(&elw2, "maxmuster", "maxmuster-pw-123").await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    // Zurück per Einmalpasswort.
    let (s, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/users/{max}/one-time-password"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = login(&hub, "maxmuster", v["einmalpasswort"].as_str().unwrap()).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["passwort_wechsel_erforderlich"], true);
}

#[tokio::test]
async fn elw_verloren_entfernt_passkeys_ausser_dem_des_handelnden_admins() {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    let max = konto_bereit(&hub, "maxmuster").await;
    exec(
        &hub.pool,
        &format!(
            "INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key) \
             VALUES (1, x'0102', x'0304'), ({max}, x'0506', x'0708')"
        ),
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<i64>(
            &hub.pool,
            "SELECT COUNT(*) FROM instanz_geheimnis_lieferung WHERE benutzer_id = 1"
        )
        .await,
        1,
        "auch das Konto des Admins ist betroffen"
    );
    let (_, v) = common::anfrage(&hub.app, "GET", "/api/admin/instance", &hub.admin, None).await;
    let k = v["kopplungen"][0]["id"].as_i64().unwrap();
    let (s, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/admin/instance/pairings/{k}/lost"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        eine::<i64>(
            &hub.pool,
            &format!("SELECT COUNT(*) FROM webauthn_credential WHERE benutzer_id = {max}")
        )
        .await,
        0
    );
    assert_eq!(
        eine::<i64>(
            &hub.pool,
            "SELECT COUNT(*) FROM webauthn_credential WHERE benutzer_id = 1"
        )
        .await,
        1,
        "der Passkey des handelnden Admins bleibt"
    );
    let detail = eine::<String>(
        &hub.pool,
        "SELECT detail FROM admin_audit WHERE aktion = 'instanz_elw_verloren' \
         ORDER BY id DESC LIMIT 1",
    )
    .await;
    assert!(detail.contains(r#""passkeys_entfernt":1"#), "{detail}");
}

#[tokio::test]
async fn sso_konto_bekommt_am_elw_ein_einmalpasswort() {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    let sina = konto_bereit(&hub, "sinasso").await;
    sqlx::query("UPDATE benutzer SET passwort_hash = ? WHERE id = ?")
        .bind(lifeline_hub::auth::PASSWORT_HASH_SSO_ONLY)
        .bind(sina)
        .execute(&hub.pool)
        .await
        .unwrap();
    melden(&elw).await;
    let lokal = lokale_id(&elw, "benutzer", "benutzername", "sinasso").await;
    let (s, v) = common::anfrage(
        &elw.app,
        "POST",
        &format!("/api/users/{lokal}/one-time-password"),
        &elw.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = login(&elw, "sinasso", v["einmalpasswort"].as_str().unwrap()).await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

// ── Nachträge aus dem Review ─────────────────────────────────────────────────────────────────

#[tokio::test]
async fn stillgelegte_zeile_verliert_ihre_herkunft_und_eine_wiederverwendete_id_trifft_sie_nicht() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO material (org_id, bezeichnung) VALUES (1, 'Decke')",
    )
    .await;
    let hub_id: i64 = eine(
        &hub.pool,
        "SELECT id FROM material WHERE bezeichnung = 'Decke'",
    )
    .await;
    melden(&elw).await;
    let decke = lokale_id(&elw, "material", "bezeichnung", "Decke").await;
    let einsatz = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let (s, v) = common::anfrage_json(
        &elw.app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &elw.admin,
        Some(&json!({"material_id": decke})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    exec(&hub.pool, "DELETE FROM material").await;
    melden(&elw).await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!(
                "SELECT COUNT(*) FROM stammdaten_herkunft \
                 WHERE art = 'material' AND lokaler_schluessel = '{decke}'"
            )
        )
        .await,
        0,
        "die stillgelegte Zeile gehört jetzt dem ELW"
    );
    // Eine neue Zeile am Hub mit derselben id wird eine neue Zeile, nicht die stillgelegte.
    exec(
        &hub.pool,
        &format!("INSERT INTO material (id, org_id, bezeichnung) VALUES ({hub_id}, 1, 'Schaufel')"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT bezeichnung FROM material WHERE id = {decke}")
        )
        .await,
        "Decke"
    );
    assert_ne!(
        lokale_id(&elw, "material", "bezeichnung", "Schaufel").await,
        decke
    );
}

#[tokio::test]
async fn geraetekonto_bleibt_am_hub() {
    let (hub, elw) = gekoppelt().await;
    let geraet = konto(&hub, "lagemonitor1").await;
    let einsatz = common::einsatz_anlegen(&hub.app, &hub.admin).await;
    exec(
        &hub.pool,
        &format!(
            "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
             erstellt_von, laeuft_ab_at) VALUES ({einsatz}, {geraet}, 'lagemonitor', 'Monitor', 1, \
             '2099-01-01T00:00:00Z')"
        ),
    )
    .await;
    konto(&hub, "maxmuster").await;
    melden(&elw).await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM benutzer WHERE benutzername = 'maxmuster'"
        )
        .await,
        1
    );
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM benutzer WHERE benutzername = 'lagemonitor1'"
        )
        .await,
        0
    );
}

/// Ein Übungskonto aus dem Demo-Import (LLH-2316, ADR-0164) bleibt wie ein Gerätekonto am Hub:
/// weder Bestand noch Lieferung tragen es zum ELW.
#[tokio::test]
async fn uebungskonto_bleibt_am_hub() {
    let (hub, elw) = gekoppelt().await;
    let uebung = konto(&hub, "uebung-fuehrung-starkregen-1").await;
    exec(
        &hub.pool,
        "INSERT INTO demo_import (id, org_id, einsatz_id, szenario, bericht) \
         VALUES (77, 1, 0, 'starkregen', '{}')",
    )
    .await;
    exec(
        &hub.pool,
        &format!(
            "INSERT INTO demo_herkunft (import_id, tabelle, datensatz_id) \
             VALUES (77, 'konto', {uebung})"
        ),
    )
    .await;
    konto(&hub, "maxmuster").await;
    melden(&elw).await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM benutzer WHERE benutzername = 'maxmuster'"
        )
        .await,
        1
    );
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM benutzer WHERE benutzername LIKE 'uebung-%'"
        )
        .await,
        0
    );
}

#[tokio::test]
async fn erneut_abgleichen_waehrend_einer_meldung_wird_nicht_ueberschrieben() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Hub 1')",
    )
    .await;
    melden(&elw).await;
    let (id, gemeldet): (i64, i64) =
        sqlx::query_as("SELECT id, stammdaten_stand FROM instanz_kopplung_org")
            .fetch_one(&elw.pool)
            .await
            .unwrap();
    assert!(gemeldet > 0);
    // „Erneut abgleichen“ setzt den Stand auf 0, während eine Meldung mit dem alten Stand läuft.
    exec(
        &elw.pool,
        "UPDATE instanz_kopplung_org SET stammdaten_stand = 0",
    )
    .await;
    let mut conn = elw.pool.acquire().await.unwrap();
    lifeline_hub::instanz::repo::save_stammdaten_stand(&mut conn, id, gemeldet, gemeldet + 5)
        .await
        .unwrap();
    drop(conn);
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT stammdaten_stand FROM instanz_kopplung_org"
        )
        .await,
        0
    );
    // Die passende Meldung schreibt fort, nur vorwärts.
    let mut conn = elw.pool.acquire().await.unwrap();
    lifeline_hub::instanz::repo::save_stammdaten_stand(&mut conn, id, 0, 7)
        .await
        .unwrap();
    lifeline_hub::instanz::repo::save_stammdaten_stand(&mut conn, id, 7, 3)
        .await
        .unwrap();
    drop(conn);
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT stammdaten_stand FROM instanz_kopplung_org"
        )
        .await,
        7
    );
}

#[tokio::test]
async fn passkey_pflicht_bleibt_nach_dem_widerruf_wenn_der_hash_geliefert_wurde() {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    exec(
        &hub.pool,
        "INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key) VALUES (1, x'0102', x'0304')",
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<i64>(
            &hub.pool,
            "SELECT COUNT(*) FROM instanz_geheimnis_lieferung WHERE benutzer_id = 1"
        )
        .await,
        1
    );
    let (_, v) = common::anfrage(&hub.app, "GET", "/api/admin/instance", &hub.admin, None).await;
    let k = v["kopplungen"][0]["id"].as_i64().unwrap();
    let (s, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/admin/instance/pairings/{k}/revoke"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = login(&hub, "admin", "startpw12").await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
}

/// Hub mit gekoppeltem ELW, an den der Hash des Admins (Benutzer 1, mit Anmelde-Passkey)
/// geliefert wurde: der Admin steht unter der Passkey-Pflicht.
async fn hub_mit_pflichtigem_admin() -> (Instanz, Instanz) {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    exec(
        &hub.pool,
        "INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key) VALUES (1, x'0102', x'0304')",
    )
    .await;
    melden(&elw).await;
    (hub, elw)
}

/// AUTH-06: Ist der Passkey-Weg abgeschaltet, gibt es für den Admin keinen Passkey-Login; die
/// Pflicht darf ihn dann nicht auch noch vom Passwort aussperren. Mutationsprobe: ohne die
/// Prüfung des Providers in `check_passkey_pflicht` antwortet der Login mit 403.
#[tokio::test]
async fn passkey_pflicht_greift_nicht_bei_abgeschaltetem_webauthn() {
    let (hub, _elw) = hub_mit_pflichtigem_admin().await;
    let (s, v) = login(&hub, "admin", "startpw12").await;
    assert_eq!(
        s,
        StatusCode::FORBIDDEN,
        "Pflicht gilt, solange Passkeys an sind: {v}"
    );
    exec(
        &hub.pool,
        "INSERT INTO auth_provider (id, aktiviert) VALUES ('webauthn', 0)",
    )
    .await;
    let (s, v) = login(&hub, "admin", "startpw12").await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

/// AUTH-06, Review: Bei abgeschaltetem Passkey-Weg darf kein Admin-Hash hinausgehen; am Hub ruht
/// dann die Pflicht, ein gelieferter Hash gälte dort stillschweigend. Mutationsprobe: ohne die
/// Prüfung des Passkey-Wegs in `load_geheimnis` steht eine Lieferung für den Admin im Hub.
#[tokio::test]
async fn bei_abgeschaltetem_webauthn_geht_kein_admin_hash_hinaus() {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    exec(
        &hub.pool,
        "INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key) VALUES (1, x'0102', x'0304')",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO auth_provider (id, aktiviert) VALUES ('webauthn', 0)",
    )
    .await;
    let max = konto_bereit(&hub, "maxmuster").await;
    melden(&elw).await;
    let geliefert = |id: i64| {
        format!("SELECT COUNT(*) FROM instanz_geheimnis_lieferung WHERE benutzer_id = {id}")
    };
    assert!(
        eine::<i64>(&hub.pool, &geliefert(max)).await > 0,
        "Gegenprobe: Konten ohne Admin-Rolle gehen hinaus"
    );
    assert_eq!(eine::<i64>(&hub.pool, &geliefert(1)).await, 0);
}

/// AUTH-06: Die Oberfläche darf den Passkey-Weg nicht abschalten, solange ein Admin sich hier nur
/// per Passkey anmelden darf; sonst gälte sein ausgelieferter Hash am Hub stillschweigend wieder.
/// Mutationsprobe: ohne die Sperre in `registry::schalten` antwortet die Route mit 200.
#[tokio::test]
async fn webauthn_laesst_sich_unter_passkey_pflicht_nicht_abschalten() {
    let (hub, _elw) = hub_mit_pflichtigem_admin().await;
    let (s, v) = common::anfrage_json(
        &hub.app,
        "PUT",
        "/api/auth/providers/webauthn",
        &hub.admin,
        Some(&json!({"aktiviert": false})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    let (s, v) = login(&hub, "admin", "startpw12").await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Pflicht gilt weiter: {v}");
}

/// Gegenprobe: ohne einen Admin unter der Pflicht bleibt der Passkey-Weg abschaltbar.
#[tokio::test]
async fn webauthn_laesst_sich_ohne_pflichtigen_admin_abschalten() {
    let (hub, _elw) = gekoppelt_mit_platte(true).await;
    let (s, v) = common::anfrage_json(
        &hub.app,
        "PUT",
        "/api/auth/providers/webauthn",
        &hub.admin,
        Some(&json!({"aktiviert": false})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

#[tokio::test]
async fn demo_entfernen_laesst_eine_zeile_vom_hub_stehen() {
    let (hub, elw) = gekoppelt().await;
    let mut tx = elw.pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
    lifeline_hub::demo::import::importieren_tx(
        &mut tx,
        1,
        1,
        lifeline_hub::demo::DemoLage::Starkregen,
        chrono::Utc::now().naive_utc(),
    )
    .await
    .unwrap();
    tx.commit().await.unwrap();
    // Ein Demo-Fahrzeug des ELW, das der Hub mit gleichem Funkrufnamen pflegt: der Abgleich
    // führt beide zusammen, die Zeile ist danach vom Hub.
    let funkrufname: String = eine(
        &elw.pool,
        "SELECT f.funkrufname FROM fahrzeug f JOIN demo_herkunft m \
         ON m.tabelle = 'fahrzeug' AND m.datensatz_id = f.id LIMIT 1",
    )
    .await;
    sqlx::query("INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, ?)")
        .bind(&funkrufname)
        .execute(&hub.pool)
        .await
        .unwrap();
    melden(&elw).await;
    let id = lokale_id(&elw, "fahrzeug", "funkrufname", &funkrufname).await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!(
                "SELECT COUNT(*) FROM stammdaten_herkunft \
                 WHERE art = 'fahrzeug' AND lokaler_schluessel = '{id}'"
            )
        )
        .await,
        1
    );
    let mut tx = elw.pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
    lifeline_hub::demo::entfernen::entfernen_tx(
        &mut tx,
        1,
        lifeline_hub::demo::DemoLage::Starkregen,
    )
    .await
    .expect("Entfernen scheitert nicht an der Zeile vom Hub");
    tx.commit().await.unwrap();
    assert_eq!(
        lokale_id(&elw, "fahrzeug", "funkrufname", &funkrufname).await,
        id
    );
}

#[tokio::test]
async fn elw_verloren_zaehlt_auch_frueher_gelieferte_geheimnisse() {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    let max = konto_bereit(&hub, "maxmuster").await;
    melden(&elw).await;
    // Die Lieferung hängt an einer früheren, widerrufenen Zuordnung; die Org ist seitdem neu
    // zugeordnet.
    exec(
        &hub.pool,
        "UPDATE instanz_kopplung_org SET widerrufen_at = datetime('now')",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
         fremde_org_name) SELECT kopplung_id, org_id, fremde_org_kennung, fremde_org_name \
         FROM instanz_kopplung_org LIMIT 1",
    )
    .await;
    let (_, v) = common::anfrage(&hub.app, "GET", "/api/admin/instance", &hub.admin, None).await;
    let k = v["kopplungen"][0]["id"].as_i64().unwrap();
    let (s, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/admin/instance/pairings/{k}/lost"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["konten"], 1, "{v}");
    let (s, _) = login(&hub, "maxmuster", "maxmuster-pw-123").await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let _ = max;
}

// ── Rettungsweg und Admin-Rolle (Entscheidungen 09.11.2026) ──────────────────────────────────

/// Ein zweiter System-Admin am Hub mit Anmelde-Passkey.
async fn admin_mit_passkey(hub: &Instanz, name: &str) -> i64 {
    let id = konto_bereit(hub, name).await;
    exec(
        &hub.pool,
        &format!(
            "UPDATE benutzer SET system_rolle = 'admin' WHERE id = {id};
             INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key)
             VALUES ({id}, x'0a{id:02x}', x'0b')"
        ),
    )
    .await;
    id
}

#[tokio::test]
async fn einmalpasswort_fuer_einen_admin_unter_passkey_pflicht_entfernt_seine_passkeys() {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    let anna = admin_mit_passkey(&hub, "annaadmin").await;
    let (s, _) = login(&hub, "annaadmin", "annaadmin-pw-123").await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Pflicht gilt");
    let (s, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/users/{anna}/one-time-password"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        eine::<i64>(
            &hub.pool,
            &format!("SELECT COUNT(*) FROM webauthn_credential WHERE benutzer_id = {anna}")
        )
        .await,
        0
    );
    let (s, w) = login(&hub, "annaadmin", v["einmalpasswort"].as_str().unwrap()).await;
    assert_eq!(s, StatusCode::OK, "{w}");
    assert_eq!(w["passwort_wechsel_erforderlich"], true);
    assert_eq!(
        eine::<String>(
            &hub.pool,
            "SELECT detail FROM admin_audit WHERE aktion = 'einmalpasswort_vergeben' \
             ORDER BY id DESC LIMIT 1"
        )
        .await,
        r#"{"passkeys_entfernt":1}"#
    );
    // Am ELW, der nichts verteilt, bleibt der Passkey eines Admins beim Einmalpasswort.
    let berta = admin_mit_passkey(&elw, "bertaadmin").await;
    let (s, v) = common::anfrage(
        &elw.app,
        "POST",
        &format!("/api/users/{berta}/one-time-password"),
        &elw.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!("SELECT COUNT(*) FROM webauthn_credential WHERE benutzer_id = {berta}")
        )
        .await,
        1
    );
}

#[tokio::test]
async fn notfallbefehl_gibt_dem_letzten_admin_wieder_zugang() {
    let (hub, _elw) = gekoppelt_mit_platte(true).await;
    exec(
        &hub.pool,
        "INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key) VALUES (1, x'0102', x'0304')",
    )
    .await;
    konto(&hub, "maxmuster").await;
    let (s, _) = login(&hub, "admin", "startpw12").await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let z = lifeline_hub::auth::notfall::admin_zugang_zuruecksetzen(&hub.pool, "admin")
        .await
        .unwrap();
    assert_eq!(z.passkeys_entfernt, 1);
    let (s, v) = login(&hub, "admin", &z.einmalpasswort).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["passwort_wechsel_erforderlich"], true);
    let (akteur, akteur_id, ziel_id): (String, Option<i64>, Option<i64>) = sqlx::query_as(
        "SELECT akteur_name, akteur_id, ziel_benutzer_id FROM admin_audit \
         WHERE aktion = 'einmalpasswort_vergeben' ORDER BY id DESC LIMIT 1",
    )
    .fetch_one(&hub.pool)
    .await
    .unwrap();
    assert_eq!(akteur, lifeline_hub::auth::notfall::AKTEUR);
    assert_eq!(akteur_id, None);
    assert_eq!(
        ziel_id,
        Some(1),
        "der Kontofilter der Admin-Spur findet den Eintrag"
    );
    // Nur für System-Admins.
    assert!(
        lifeline_hub::auth::notfall::admin_zugang_zuruecksetzen(&hub.pool, "maxmuster")
            .await
            .is_err()
    );
    assert!(
        lifeline_hub::auth::notfall::admin_zugang_zuruecksetzen(&hub.pool, "niemand")
            .await
            .is_err()
    );
}

#[tokio::test]
async fn admin_vom_hub_ist_am_elw_admin_nur_wenn_er_eine_org_traegt() {
    let (hub, elw) = gekoppelt().await;
    let anna = konto(&hub, "annaadmin").await;
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET system_rolle = 'admin' WHERE id = {anna}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            "SELECT system_rolle FROM benutzer WHERE benutzername = 'annaadmin'"
        )
        .await,
        "admin"
    );
    // Eine zweite Org am ELW: mit der nächsten Lieferung kommt sie als `keiner`.
    exec(
        &elw.pool,
        "INSERT INTO organisation (name) VALUES ('Zweite Org')",
    )
    .await;
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET anzeigename = 'Anna A.' WHERE id = {anna}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            "SELECT system_rolle FROM benutzer WHERE benutzername = 'annaadmin'"
        )
        .await,
        "keiner"
    );
    assert!(eine::<String>(
        &elw.pool,
        "SELECT stammdaten_hinweis FROM instanz_kopplung_org"
    )
    .await
    .contains("„annaadmin“ ist am Hub Admin, hier nicht"));
}

// ── Letzter aktiver Admin einer Org (LLH-2357, ADR-0137) ─────────────────────────────────────

/// Am ELW ist `annaadmin` (vom Hub) Admin und `ohne_lokale_admins` nimmt die übrigen Admins der
/// gekoppelten Org heraus: danach ist sie dort der einzige aktive Admin.
async fn hub_admin_am_elw(hub: &Instanz, elw: &Instanz) -> (i64, i64) {
    let anna = konto(hub, "annaadmin").await;
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET system_rolle = 'admin' WHERE id = {anna}"),
    )
    .await;
    melden(elw).await;
    let lokal = lokale_id(elw, "benutzer", "benutzername", "annaadmin").await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT system_rolle FROM benutzer WHERE id = {lokal}")
        )
        .await,
        "admin"
    );
    (anna, lokal)
}

/// Deaktiviert am ELW alle anderen Admins der Org des Kontos `lokal`.
async fn ohne_lokale_admins(elw: &Instanz, lokal: i64) {
    exec(
        &elw.pool,
        &format!(
            "UPDATE benutzer SET aktiv = 0 WHERE system_rolle = 'admin' AND id <> {lokal} \
             AND org_id = (SELECT org_id FROM benutzer WHERE id = {lokal})"
        ),
    )
    .await;
}

/// Hinweise der Kopplung aus der Datenbank: Der Admin des ELW, über den `kopplung_elw` liest,
/// ist in diesen Tests deaktiviert oder in einer anderen Org.
async fn hinweise_in_db(elw: &Instanz) -> Vec<String> {
    eine::<Option<String>>(
        &elw.pool,
        "SELECT stammdaten_hinweis FROM instanz_kopplung_org",
    )
    .await
    .unwrap_or_default()
    .lines()
    .map(str::to_string)
    .collect()
}

async fn rolle_und_aktiv(elw: &Instanz, lokal: i64) -> (String, i64) {
    sqlx::query_as("SELECT system_rolle, aktiv FROM benutzer WHERE id = ?")
        .bind(lokal)
        .fetch_one(&elw.pool)
        .await
        .unwrap()
}

/// Der Fall aus dem Ticket: Der einzige Admin der Org kam vom Hub, dann kommt eine zweite Org
/// hinzu. Die nächste Lieferung schreibt ihn nicht auf `keiner` um, die übrigen Felder kommen an.
#[tokio::test]
async fn letzter_admin_vom_hub_bleibt_admin_wenn_eine_zweite_org_kommt() {
    let (hub, elw) = gekoppelt().await;
    let (anna, lokal) = hub_admin_am_elw(&hub, &elw).await;
    // Die Admins des ELW verwalten ab jetzt die zweite Org; die gekoppelte hat nur noch Anna.
    exec(
        &elw.pool,
        "INSERT INTO organisation (name) VALUES ('Zweite Org')",
    )
    .await;
    exec(
        &elw.pool,
        &format!(
            "UPDATE benutzer SET org_id = (SELECT id FROM organisation WHERE name = 'Zweite Org') \
             WHERE system_rolle = 'admin' AND id <> {lokal}"
        ),
    )
    .await;
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET anzeigename = 'Anna A.' WHERE id = {anna}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("admin".into(), 1));
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT anzeigename FROM benutzer WHERE id = {lokal}")
        )
        .await,
        "Anna A."
    );
    let hinweise = hinweise_in_db(&elw).await;
    assert!(
        hinweise
            .iter()
            .any(|h| h.contains("„annaadmin“ bleibt hier Admin")),
        "{hinweise:?}"
    );
}

#[tokio::test]
async fn herabstufung_am_hub_laesst_den_letzten_admin_am_elw_stehen() {
    let (hub, elw) = gekoppelt().await;
    let (anna, lokal) = hub_admin_am_elw(&hub, &elw).await;
    ohne_lokale_admins(&elw, lokal).await;
    exec(
        &hub.pool,
        &format!(
            "UPDATE benutzer SET system_rolle = 'keiner', anzeigename = 'Anna B.' WHERE id = {anna}"
        ),
    )
    .await;
    melden(&elw).await;
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("admin".into(), 1));
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT anzeigename FROM benutzer WHERE id = {lokal}")
        )
        .await,
        "Anna B."
    );
    assert!(hinweise_in_db(&elw)
        .await
        .iter()
        .any(|h| h.contains("„annaadmin“ bleibt hier Admin")));
}

#[tokio::test]
async fn deaktivierung_am_hub_laesst_den_letzten_admin_am_elw_aktiv() {
    let (hub, elw) = gekoppelt().await;
    let (anna, lokal) = hub_admin_am_elw(&hub, &elw).await;
    ohne_lokale_admins(&elw, lokal).await;
    exec(
        &elw.pool,
        &format!(
            "INSERT INTO session (token_hash, benutzer_id, expires_at, kennung) \
             VALUES ('t-anna', {lokal}, '2999-01-01 00:00:00', 'k')"
        ),
    )
    .await;
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET aktiv = 0 WHERE id = {anna}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("admin".into(), 1));
    assert_eq!(
        anzahl(
            &elw.pool,
            &format!("SELECT COUNT(*) FROM session WHERE benutzer_id = {lokal}")
        )
        .await,
        1,
        "die Sitzung des letzten Admins bleibt"
    );
}

/// Mit einem zweiten aktiven Admin in der Org wirkt die Deaktivierung vom Hub wie bisher.
#[tokio::test]
async fn deaktivierung_am_hub_wirkt_wenn_ein_anderer_admin_bleibt() {
    let (hub, elw) = gekoppelt().await;
    let (anna, lokal) = hub_admin_am_elw(&hub, &elw).await;
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET aktiv = 0 WHERE id = {anna}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("admin".into(), 0));
    assert!(!hinweise_in_db(&elw)
        .await
        .iter()
        .any(|h| h.contains("bleibt hier Admin")));
}

/// Löscht der Hub das Konto, bleibt der letzte Admin aktiv und gehört ab dann dem ELW.
#[tokio::test]
async fn loeschung_am_hub_laesst_den_letzten_admin_am_elw_aktiv() {
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    let sicherung = sicherung_log(&hub).await;
    let (_, lokal) = hub_admin_am_elw(&hub, &elw).await;
    ohne_lokale_admins(&elw, lokal).await;
    hub_verliert(
        &hub,
        sicherung,
        &["DELETE FROM benutzer WHERE benutzername = 'annaadmin'"],
    )
    .await;
    melden(&elw).await;
    melden(&elw).await;
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("admin".into(), 1));
    assert_eq!(
        anzahl(
            &elw.pool,
            &format!(
                "SELECT COUNT(*) FROM stammdaten_herkunft \
                 WHERE art = 'konto' AND lokaler_schluessel = '{lokal}'"
            )
        )
        .await,
        0,
        "das Konto gehört jetzt dem ELW"
    );
    let hinweise = hinweise_in_db(&elw).await;
    assert!(
        hinweise
            .iter()
            .any(|h| h.contains("„annaadmin“ ist am Hub gelöscht und bleibt hier Admin")),
        "{hinweise:?}"
    );
}

// ── Admin per Befehl am Server (LLH-2358, ADR-0140) ──────────────────────────────────────────

async fn am_server_markiert(elw: &Instanz, lokal: i64) -> i64 {
    eine::<i64>(
        &elw.pool,
        &format!("SELECT system_rolle_am_server FROM benutzer WHERE id = {lokal}"),
    )
    .await
}

/// Der Fall aus dem Ticket: An einem ELW mit zwei Orgs kommt ein Konto vom Hub als `keiner`. Der
/// Befehl macht es zum Admin, und keine Lieferung danach nimmt ihm die Rolle wieder, auch nicht,
/// wenn der Hub es selbst zum Admin macht (Umschreibung ab zwei Orgs). Die übrigen Felder kommen an.
#[tokio::test]
async fn befehl_am_server_ernennt_einen_admin_den_die_lieferung_stehen_laesst() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &elw.pool,
        "INSERT INTO organisation (name) VALUES ('Zweite Org')",
    )
    .await;
    let berta = konto(&hub, "berta").await;
    melden(&elw).await;
    let lokal = lokale_id(&elw, "benutzer", "benutzername", "berta").await;
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("keiner".into(), 1));

    let v = lifeline_hub::auth::admin_rolle::admin_rolle_vergeben(&elw.pool, "berta")
        .await
        .unwrap();
    assert!(!v.unveraendert);
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("admin".into(), 1));
    assert_eq!(am_server_markiert(&elw, lokal).await, 1);
    let (akteur, akteur_id, ziel_id, detail): (String, Option<i64>, Option<i64>, String) =
        sqlx::query_as(
            "SELECT akteur_name, akteur_id, ziel_benutzer_id, detail FROM admin_audit \
             WHERE aktion = 'rolle_geaendert' ORDER BY id DESC LIMIT 1",
        )
        .fetch_one(&elw.pool)
        .await
        .unwrap();
    assert_eq!(akteur, lifeline_hub::auth::admin_rolle::AKTEUR);
    assert_eq!(akteur_id, None);
    assert_eq!(ziel_id, Some(lokal));
    let detail: Value = serde_json::from_str(&detail).unwrap();
    assert_eq!(detail["system_rolle_vorher"], "keiner", "{detail}");
    assert_eq!(detail["system_rolle"], "admin", "{detail}");

    // Nächste Lieferung: neuer Anzeigename, Rolle am Hub weiter `keiner`.
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET anzeigename = 'Berta B.' WHERE id = {berta}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("admin".into(), 1));
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT anzeigename FROM benutzer WHERE id = {lokal}")
        )
        .await,
        "Berta B."
    );

    // Der Hub macht sie zum Admin: ohne Markierung schriebe die Übernahme sie auf `keiner` um.
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET system_rolle = 'admin' WHERE id = {berta}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("admin".into(), 1));
    let hinweise = hinweise_in_db(&elw).await;
    assert!(
        !hinweise.iter().any(|h| h.contains("„berta“")),
        "{hinweise:?}"
    );
}

/// Sperrt der Hub das Konto, wirkt das wie bisher; nur die Rolle bleibt am Server.
#[tokio::test]
async fn deaktivierung_am_hub_wirkt_auch_fuer_einen_am_server_ernannten_admin() {
    let (hub, elw) = gekoppelt().await;
    let berta = konto(&hub, "berta").await;
    melden(&elw).await;
    let lokal = lokale_id(&elw, "benutzer", "benutzername", "berta").await;
    lifeline_hub::auth::admin_rolle::admin_rolle_vergeben(&elw.pool, "berta")
        .await
        .unwrap();
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET aktiv = 0 WHERE id = {berta}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("admin".into(), 0));
}

/// Deaktivierte und unbekannte Konten lehnt der Befehl ab; ein Admin bleibt Admin und ist danach
/// markiert, ohne neuen Eintrag in der Admin-Spur.
#[tokio::test]
async fn befehl_am_server_lehnt_deaktivierte_und_unbekannte_konten_ab() {
    let (hub, elw) = gekoppelt().await;
    let (anna, lokal) = hub_admin_am_elw(&hub, &elw).await;
    let eintraege = || async {
        anzahl(
            &elw.pool,
            "SELECT COUNT(*) FROM admin_audit WHERE aktion = 'rolle_geaendert'",
        )
        .await
    };
    let vorher = eintraege().await;
    let v = lifeline_hub::auth::admin_rolle::admin_rolle_vergeben(&elw.pool, "annaadmin")
        .await
        .unwrap();
    assert!(v.unveraendert);
    assert_eq!(am_server_markiert(&elw, lokal).await, 1);
    assert_eq!(eintraege().await, vorher);

    // Am Hub deaktiviert, mit anderen Admins am ELW: kommt als deaktivierter Admin an.
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET aktiv = 0 WHERE id = {anna}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("admin".into(), 0));
    assert!(
        lifeline_hub::auth::admin_rolle::admin_rolle_vergeben(&elw.pool, "annaadmin")
            .await
            .is_err()
    );
    assert!(
        lifeline_hub::auth::admin_rolle::admin_rolle_vergeben(&elw.pool, "niemand")
            .await
            .is_err()
    );
}

/// Der Gegenbefehl nimmt die Rolle an einem Konto vom Hub zurück, den letzten aktiven Admin der Org
/// aber nicht; danach entscheidet wieder der Hub.
#[tokio::test]
async fn entzug_am_server_gibt_die_rolle_an_den_hub_zurueck() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &elw.pool,
        "INSERT INTO organisation (name) VALUES ('Zweite Org')",
    )
    .await;
    let berta = konto(&hub, "berta").await;
    melden(&elw).await;
    let lokal = lokale_id(&elw, "benutzer", "benutzername", "berta").await;
    lifeline_hub::auth::admin_rolle::admin_rolle_vergeben(&elw.pool, "berta")
        .await
        .unwrap();

    // Als einzige aktive Admin der Org bleibt sie.
    ohne_lokale_admins(&elw, lokal).await;
    assert!(
        lifeline_hub::auth::admin_rolle::admin_rolle_entziehen(&elw.pool, "berta")
            .await
            .is_err()
    );
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("admin".into(), 1));
    assert_eq!(am_server_markiert(&elw, lokal).await, 1);

    exec(
        &elw.pool,
        "UPDATE benutzer SET aktiv = 1 WHERE benutzername = 'admin'",
    )
    .await;
    let v = lifeline_hub::auth::admin_rolle::admin_rolle_entziehen(&elw.pool, "berta")
        .await
        .unwrap();
    assert!(!v.unveraendert);
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("keiner".into(), 1));
    assert_eq!(am_server_markiert(&elw, lokal).await, 0);
    assert_eq!(
        eine::<String>(
            &elw.pool,
            "SELECT akteur_name FROM admin_audit WHERE aktion = 'rolle_geaendert' \
             ORDER BY id DESC LIMIT 1"
        )
        .await,
        lifeline_hub::auth::admin_rolle::AKTEUR
    );

    // Der Hub macht sie zum Admin: an zwei Orgs schreibt die Übernahme das wieder um.
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET system_rolle = 'admin' WHERE id = {berta}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(rolle_und_aktiv(&elw, lokal).await, ("keiner".into(), 1));
}

/// LLH-1702, Spec `eingabegrenzen` („Anzeigename von außen wird gekürzt übernommen“): ein
/// Bestandsname am Hub über der Grenze kommt am ELW mit seinen ersten 200 Zeichen an, das Konto
/// entsteht trotzdem, und die Kopplung bekommt dafür keinen Hinweis.
#[tokio::test]
async fn konto_mit_zu_langem_anzeigenamen_kommt_gekuerzt_und_ohne_hinweis() {
    let (hub, elw) = gekoppelt().await;
    let id = konto(&hub, "langername").await;
    let max = lifeline_hub::auth::ANZEIGENAME_MAX;
    let lang = format!("{}{}", "ä".repeat(max), "x".repeat(100));
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET anzeigename = '{lang}' WHERE id = {id}"),
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            "SELECT anzeigename FROM benutzer WHERE benutzername = 'langername'"
        )
        .await,
        "ä".repeat(max)
    );
    // Der Grundstock bringt eigene Hinweise mit („admin“ ist hier schon vergeben); zum
    // gekürzten Konto steht keiner da.
    let hinweis = eine::<Option<String>>(
        &elw.pool,
        "SELECT stammdaten_hinweis FROM instanz_kopplung_org",
    )
    .await
    .unwrap_or_default();
    assert!(!hinweis.contains("langername"), "{hinweis}");
}

#[tokio::test]
async fn elw_verloren_geht_auch_nach_dem_widerruf_aber_nur_einmal() {
    let (hub, elw) = gekoppelt_mit_platte(true).await;
    konto_bereit(&hub, "maxmuster").await;
    melden(&elw).await;
    let (_, v) = common::anfrage(&hub.app, "GET", "/api/admin/instance", &hub.admin, None).await;
    let k = v["kopplungen"][0]["id"].as_i64().unwrap();
    let (s, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/admin/instance/pairings/{k}/revoke"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    // Der Widerruf lässt die Passwörter dort gelten, also zählt die Kopplung sie weiter.
    let (_, v) = common::anfrage(&hub.app, "GET", "/api/admin/instance", &hub.admin, None).await;
    assert_eq!(
        v["kopplungen"][0]["org"]["stammdaten"]["konten_mit_geheimnis"],
        1
    );
    let pfad = format!("/api/admin/instance/pairings/{k}/lost");
    let (s, v) = common::anfrage(&hub.app, "POST", &pfad, &hub.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["konten"], 1, "{v}");
    assert_eq!(
        v["kopplung"]["org"]["stammdaten"]["konten_mit_geheimnis"],
        0
    );
    let (s, _) = login(&hub, "maxmuster", "maxmuster-pw-123").await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    // Ein zweites Mal setzte es wiederhergestellte Zugänge erneut zurück.
    let (s, v) = common::anfrage(&hub.app, "POST", &pfad, &hub.admin, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
}

// ── Zurückgespielter Hub (LLH-1853) ──────────────────────────────────────────────────────────

async fn log_stand(hub: &Instanz) -> i64 {
    eine(
        &hub.pool,
        "SELECT seq FROM sqlite_sequence WHERE name = 'stammdaten_aenderung'",
    )
    .await
}

/// Der Hub spielt eine Sicherung vom Log-Stand `stand` zurück: die Fahrzeuge `verloren` und ihre
/// Änderungen sind weg, das Log zählt wieder ab dort.
async fn zurueckspielen_hub(hub: &Instanz, stand: i64, verloren: &[&str]) {
    for f in verloren {
        exec(
            &hub.pool,
            &format!("DELETE FROM fahrzeug WHERE funkrufname = '{f}'"),
        )
        .await;
    }
    exec(
        &hub.pool,
        &format!("DELETE FROM stammdaten_aenderung WHERE stand > {stand}"),
    )
    .await;
    exec(
        &hub.pool,
        &format!("UPDATE sqlite_sequence SET seq = {stand} WHERE name = 'stammdaten_aenderung'"),
    )
    .await;
}

/// Was der Start nach dem Zurückspielen tut (`run_server`): den Zähler des Logs auf die Uhr heben.
async fn neustart(hub: &Instanz) {
    let jetzt = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;
    lifeline_hub::instanz::stammdaten::liefern::raise_log_stand(&hub.pool, jetzt)
        .await
        .unwrap();
}

#[tokio::test]
async fn zurueckgespielt_hub_aenderungen_erreichen_den_elw() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Vorher 1')",
    )
    .await;
    melden(&elw).await;
    let sicherung = log_stand(&hub).await;
    for f in ["Verloren 1", "Verloren 2", "Verloren 3"] {
        exec(
            &hub.pool,
            &format!("INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, '{f}')"),
        )
        .await;
    }
    melden(&elw).await;
    lokale_id(&elw, "fahrzeug", "funkrufname", "Verloren 3").await;
    zurueckspielen_hub(&hub, sicherung, &["Verloren 1", "Verloren 2", "Verloren 3"]).await;
    // Zurückspielen verlangt den Neustart, und der hebt den Zähler des Logs auf die Uhr (D3).
    neustart(&hub).await;
    exec(
        &hub.pool,
        "UPDATE fahrzeug SET funkrufname = 'Vorher 1 geändert' WHERE funkrufname = 'Vorher 1'",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Nachher 1')",
    )
    .await;
    melden(&elw).await;
    for f in ["Vorher 1 geändert", "Nachher 1"] {
        assert_eq!(
            eine::<i64>(
                &elw.pool,
                &format!("SELECT COUNT(*) FROM fahrzeug WHERE funkrufname = '{f}'")
            )
            .await,
            1,
            "{f} erreicht den ELW nach dem Zurückspielen"
        );
    }
}

#[tokio::test]
async fn zurueckgespielt_hub_mit_nachgehender_uhr_liefert_die_org_erneut() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Vorher 1')",
    )
    .await;
    melden(&elw).await;
    let sicherung = log_stand(&hub).await;
    for f in ["Verloren 1", "Verloren 2", "Verloren 3"] {
        exec(
            &hub.pool,
            &format!("INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, '{f}')"),
        )
        .await;
    }
    melden(&elw).await;
    // Ohne Startsprung (die Uhr des Hubs geht nach): nur das Netz (D4) hilft.
    zurueckspielen_hub(&hub, sicherung, &["Verloren 1", "Verloren 2", "Verloren 3"]).await;
    exec(
        &hub.pool,
        "UPDATE fahrzeug SET funkrufname = 'Vorher 1 geändert' WHERE funkrufname = 'Vorher 1'",
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM fahrzeug WHERE funkrufname = 'Vorher 1 geändert'"
        )
        .await,
        1
    );
    let (_, v) = common::anfrage(&hub.app, "GET", "/api/admin/instance", &hub.admin, None).await;
    let h = v["kopplungen"][0]["hinweis"].as_str().unwrap_or_default();
    assert!(h.contains("Erneut an") && h.contains("Stammdaten"), "{h:?}");
}

#[tokio::test]
async fn unplausibler_stammdaten_stand_stempelt_nicht_neu() {
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    let vorher = log_stand(&hub).await;
    exec(
        &elw.pool,
        &format!(
            "UPDATE instanz_kopplung_org SET stammdaten_stand = {}",
            1_i64 << 40
        ),
    )
    .await;
    melden(&elw).await;
    assert_eq!(log_stand(&hub).await, vorher);
}

#[tokio::test]
async fn zurueckgespielt_elw_bekommt_das_fahrzeug_erneut() {
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    // Sicherung des ELW: bis hier.
    let sicherung: i64 = eine(
        &elw.pool,
        "SELECT stammdaten_stand FROM instanz_kopplung_org",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Nach der Sicherung')",
    )
    .await;
    melden(&elw).await;
    let id = lokale_id(&elw, "fahrzeug", "funkrufname", "Nach der Sicherung").await;
    // Der ELW spielt die Sicherung zurück: Fahrzeug, Herkunft und Stand sind wieder die alten.
    exec(
        &elw.pool,
        "INSERT INTO stammdaten_uebernahme (id) VALUES (1)",
    )
    .await;
    exec(&elw.pool, &format!("DELETE FROM fahrzeug WHERE id = {id}")).await;
    exec(
        &elw.pool,
        &format!(
            "DELETE FROM stammdaten_herkunft WHERE art = 'fahrzeug' AND lokaler_schluessel = '{id}'"
        ),
    )
    .await;
    exec(&elw.pool, "DELETE FROM stammdaten_uebernahme").await;
    exec(
        &elw.pool,
        &format!("UPDATE instanz_kopplung_org SET stammdaten_stand = {sicherung}"),
    )
    .await;
    melden(&elw).await;
    lokale_id(&elw, "fahrzeug", "funkrufname", "Nach der Sicherung").await;
}

#[tokio::test]
async fn rueckschritt_bei_schluesseln_und_stammdaten_nennt_beide_stroeme() {
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    // Der ELW kennt höhere Stände beider Ströme, als der Hub je vergeben hat (Hub zurückgespielt,
    // Uhr geht nach).
    exec(
        &elw.pool,
        "UPDATE instanz_kopplung_org SET unterschrift_stand = unterschrift_stand + 10000, \
         stammdaten_stand = stammdaten_stand + 10000",
    )
    .await;
    melden(&elw).await;
    let (_, v) = common::anfrage(&hub.app, "GET", "/api/admin/instance", &hub.admin, None).await;
    let h = v["kopplungen"][0]["hinweis"].as_str().unwrap_or_default();
    assert!(
        h.contains("Erneut an") && h.contains("Unterschriftsschlüssel, Stammdaten."),
        "{h:?}"
    );
    // Ohne Org-Namen: Eine Kopplung mit mehreren Orgs zeigt ihren Hinweis jeder davon.
    let org: String = eine(&hub.pool, "SELECT name FROM organisation WHERE id = 1").await;
    assert!(!h.contains(&org), "{h:?}");
}

// ── Zurückgespielter Hub: Reste am ELW abräumen (LLH-1871) ───────────────────────────────────

use lifeline_hub::instanz::stammdaten::bestand;

/// Stand des Änderungslogs am Hub: der Stand einer Sicherung.
async fn sicherung_log(hub: &Instanz) -> i64 {
    eine(
        &hub.pool,
        "SELECT seq FROM sqlite_sequence WHERE name = 'stammdaten_aenderung'",
    )
    .await
}

/// Der Hub spielt die Sicherung vom Log-Stand `stand` zurück: `loeschen` entfernt, was danach
/// angelegt wurde, ohne Spur im Log, und das Log zählt wieder ab dort.
async fn hub_verliert(hub: &Instanz, stand: i64, loeschen: &[&str]) {
    let mut conn = hub.pool.acquire().await.unwrap();
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&mut *conn)
        .await
        .unwrap();
    for sql in loeschen {
        sqlx::query(sqlx::AssertSqlSafe(sql.to_string()))
            .execute(&mut *conn)
            .await
            .unwrap();
    }
    sqlx::query("DELETE FROM stammdaten_aenderung WHERE stand > ?")
        .bind(stand)
        .execute(&mut *conn)
        .await
        .unwrap();
    sqlx::query("UPDATE sqlite_sequence SET seq = ? WHERE name = 'stammdaten_aenderung'")
        .bind(stand)
        .execute(&mut *conn)
        .await
        .unwrap();
    sqlx::query("PRAGMA foreign_keys = ON")
        .execute(&mut *conn)
        .await
        .unwrap();
}

/// Die letzte Liste des Bestands, die der Hub an den ELW schickte (Sendebremse).
async fn letzte_liste(hub: &Instanz) -> Option<(String, std::time::Instant)> {
    let kennung = lifeline_hub::instanz::identitaet::load_or_create(&hub.pool)
        .await
        .unwrap()
        .kennung;
    let ko: i64 = eine(&hub.pool, "SELECT id FROM instanz_kopplung_org").await;
    bestand::last_sent(&kennung, ko)
}

async fn anzahl(pool: &sqlx::SqlitePool, sql: &str) -> i64 {
    eine(pool, sql).await
}

async fn stammdaten_hinweise(elw: &Instanz) -> Vec<String> {
    serde_json::from_value(kopplung_elw(elw).await["org"]["stammdaten"]["hinweise"].clone())
        .unwrap_or_default()
}

#[tokio::test]
async fn zurueckgespielt_hub_verlorenes_fahrzeug_verschwindet_am_elw() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Vorher 1')",
    )
    .await;
    melden(&elw).await;
    melden(&elw).await;
    let sicherung = sicherung_log(&hub).await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Verloren 1')",
    )
    .await;
    melden(&elw).await;
    lokale_id(&elw, "fahrzeug", "funkrufname", "Verloren 1").await;

    hub_verliert(
        &hub,
        sicherung,
        &["DELETE FROM fahrzeug WHERE funkrufname = 'Verloren 1'"],
    )
    .await;
    // Das Netz aus LLH-1853 liefert die Org erst neu, die Liste folgt mit der nächsten Meldung.
    melden(&elw).await;
    melden(&elw).await;
    assert_eq!(
        anzahl(
            &elw.pool,
            "SELECT COUNT(*) FROM fahrzeug WHERE funkrufname = 'Verloren 1'"
        )
        .await,
        0,
        "die verlorene Zeile ist am ELW weg"
    );
    lokale_id(&elw, "fahrzeug", "funkrufname", "Vorher 1").await;
    let hinweise = stammdaten_hinweise(&elw).await;
    assert!(
        hinweise.iter().any(|h| h.contains("nicht mehr führt")),
        "{hinweise:?}"
    );
}

#[tokio::test]
async fn zurueckgespielt_hub_verlorenes_material_im_einsatz_wird_stillgelegt() {
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    let sicherung = sicherung_log(&hub).await;
    exec(
        &hub.pool,
        "INSERT INTO material (org_id, bezeichnung) VALUES (1, 'Decke')",
    )
    .await;
    melden(&elw).await;
    let decke = lokale_id(&elw, "material", "bezeichnung", "Decke").await;
    let einsatz = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let (s, v) = common::anfrage_json(
        &elw.app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        &elw.admin,
        Some(&json!({"material_id": decke})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    hub_verliert(&hub, sicherung, &["DELETE FROM material"]).await;
    melden(&elw).await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            &format!("SELECT dienststatus FROM material WHERE id = {decke}")
        )
        .await,
        "ausser_dienst"
    );
    assert_eq!(
        anzahl(
            &elw.pool,
            &format!(
                "SELECT COUNT(*) FROM stammdaten_herkunft WHERE lokaler_schluessel = '{decke}' \
                 AND art = 'material'"
            )
        )
        .await,
        0,
        "die stillgelegte Zeile gehört jetzt dem ELW"
    );
}

#[tokio::test]
async fn zurueckgespielt_hub_verlorenes_konto_wird_deaktiviert_und_seine_sitzung_endet() {
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    let sicherung = sicherung_log(&hub).await;
    konto(&hub, "verlust").await;
    melden(&elw).await;
    let lokal = lokale_id(&elw, "benutzer", "benutzername", "verlust").await;
    exec(
        &elw.pool,
        &format!(
            "INSERT INTO session (token_hash, benutzer_id, expires_at, kennung) \
             VALUES ('t-verlust', {lokal}, '2999-01-01 00:00:00', 'k')"
        ),
    )
    .await;

    hub_verliert(
        &hub,
        sicherung,
        &["DELETE FROM benutzer WHERE benutzername = 'verlust'"],
    )
    .await;
    melden(&elw).await;
    melden(&elw).await;
    assert_eq!(
        anzahl(
            &elw.pool,
            &format!("SELECT aktiv FROM benutzer WHERE id = {lokal}")
        )
        .await,
        0
    );
    assert_eq!(
        anzahl(
            &elw.pool,
            &format!("SELECT COUNT(*) FROM session WHERE benutzer_id = {lokal}")
        )
        .await,
        0
    );
}

#[tokio::test]
async fn zurueckgespielt_hub_aendert_vor_der_meldung_und_raeumt_trotzdem_ab() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Vorher 1')",
    )
    .await;
    melden(&elw).await;
    let sicherung = sicherung_log(&hub).await;
    for f in ["Verloren 1", "Verloren 2"] {
        exec(
            &hub.pool,
            &format!("INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, '{f}')"),
        )
        .await;
    }
    melden(&elw).await;
    hub_verliert(
        &hub,
        sicherung,
        &["DELETE FROM fahrzeug WHERE funkrufname LIKE 'Verloren %'"],
    )
    .await;
    // Vor der Meldung legt der Hub ein Fahrzeug an. Es bekommt die id von „Verloren 1“: Diese
    // Zeile führt der Hub also wieder, ihren neuen Inhalt liefert LLH-1853.
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Nachher 1')",
    )
    .await;
    melden(&elw).await;
    melden(&elw).await;
    assert_eq!(
        anzahl(
            &elw.pool,
            "SELECT COUNT(*) FROM fahrzeug WHERE funkrufname = 'Verloren 2'"
        )
        .await,
        0,
        "die verlorene Zeile ist abgeräumt"
    );
    // Keine Zeile, die der Hub führt, fehlt am ELW.
    let gefuehrt: Vec<i64> = sqlx::query_scalar("SELECT id FROM fahrzeug WHERE org_id = 1")
        .fetch_all(&hub.pool)
        .await
        .unwrap();
    for id in gefuehrt {
        assert_eq!(
            anzahl(
                &elw.pool,
                &format!(
                    "SELECT COUNT(*) FROM stammdaten_herkunft WHERE art = 'fahrzeug' \
                     AND fremder_schluessel = '{id}'"
                )
            )
            .await,
            1,
            "Fahrzeug {id} des Hubs"
        );
    }
}

#[tokio::test]
async fn gleicher_bestand_schickt_keine_liste() {
    let (hub, elw) = gekoppelt().await;
    // Das Konto „admin“ des Hubs traf beim Koppeln auf das eigene des ELW und blieb draußen.
    // Umbenannt geht es erneut hinaus und kommt an.
    exec(
        &hub.pool,
        "UPDATE benutzer SET benutzername = 'hub-admin' WHERE benutzername = 'admin'",
    )
    .await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Gleich 1')",
    )
    .await;
    melden(&elw).await;
    melden(&elw).await;
    melden(&elw).await;
    lokale_id(&elw, "benutzer", "benutzername", "hub-admin").await;
    assert_eq!(letzte_liste(&hub).await, None);
    assert!(
        !stammdaten_hinweise(&elw)
            .await
            .iter()
            .any(|h| h.contains("nicht mehr führt")),
        "nichts abgeräumt"
    );
}

#[tokio::test]
async fn waehrend_der_nachlieferung_geht_keine_liste() {
    let (hub, elw) = gekoppelt().await;
    let werte: Vec<String> = (0..450).map(|i| format!("(1, 'Viele {i}')")).collect();
    exec(
        &hub.pool,
        &format!(
            "INSERT INTO fahrzeug (org_id, funkrufname) VALUES {}",
            werte.join(", ")
        ),
    )
    .await;
    melden(&elw).await;
    let erst = anzahl(
        &elw.pool,
        "SELECT COUNT(*) FROM fahrzeug WHERE funkrufname LIKE 'Viele %'",
    )
    .await;
    assert!(erst < 450, "die Nachlieferung braucht mehrere Meldungen");
    assert_eq!(letzte_liste(&hub).await, None);
    let mut n = 0;
    while anzahl(
        &elw.pool,
        "SELECT COUNT(*) FROM fahrzeug WHERE funkrufname LIKE 'Viele %'",
    )
    .await
        < 450
    {
        assert_eq!(letzte_liste(&hub).await, None, "nach {n} Meldungen");
        melden(&elw).await;
        n += 1;
        assert!(n < 10);
    }
}

#[tokio::test]
async fn bleibende_abweichung_schickt_die_liste_hoechstens_einmal_je_zehn_minuten() {
    let (hub, elw) = gekoppelt().await;
    // Das Konto „admin“ des Hubs bleibt am ELW draußen: eine bleibende Abweichung.
    melden(&elw).await;
    melden(&elw).await;
    let erste = letzte_liste(&hub).await.expect("die Liste ging einmal");
    melden(&elw).await;
    melden(&elw).await;
    assert_eq!(letzte_liste(&hub).await, Some(erste), "keine zweite Liste");
    assert_eq!(
        anzahl(
            &elw.pool,
            "SELECT COUNT(*) FROM benutzer WHERE benutzername = 'admin'"
        )
        .await,
        1,
        "das eigene Konto bleibt"
    );
}

// ── Fremdebenen im eigenen Netz je Instanz (LLH-2131) ───────────────────────────────────────

/// Der LAN-Schalter der Fremdebenen gilt nur am ELW: dort setzbar, obwohl der Hub die übrigen
/// Org-Einstellungen liefert, nie übertragen und von einer erneuten Übernahme nicht berührt.
#[tokio::test]
async fn lan_schalter_fuer_fremdebenen_gilt_nur_am_elw() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO org_einstellungen (org_id, zeitzone) VALUES (1, 'UTC')",
    )
    .await;
    melden(&elw).await;

    // Eine verteilte Einstellung bleibt am ELW gesperrt.
    let (s, v) = common::anfrage_json(
        &elw.app,
        "PUT",
        "/api/org-settings",
        &elw.admin,
        Some(&json!({"zeitzone": "Europe/Berlin"})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    // Auch mit unveränderten Hub-Werten bleibt der allgemeine Weg gesperrt: er schriebe sonst
    // Kategorie-Vorgaben und Audit-Felder der Instanz.
    let (s, v) = common::anfrage_json(
        &elw.app,
        "PUT",
        "/api/org-settings",
        &elw.admin,
        Some(&json!({"zeitzone": "UTC", "aufbewahrung_kategorien": []})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["error"], "Wird am Hub gepflegt.");

    // Der LAN-Schalter nicht, und sein Wechsel steht in der Admin-Spur des ELW.
    let (s, v) = common::anfrage_json(
        &elw.app,
        "PUT",
        "/api/org-settings/foreign-layers/lan",
        &elw.admin,
        Some(&json!({"allowed": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["fremdebenen_lan_erlaubt"], true);
    assert_eq!(v["zeitzone"], "UTC");
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM admin_audit WHERE aktion = 'fremdebenen_lan_erlaubt'"
        )
        .await,
        1
    );

    // Der Hub ändert seine Einstellungen: der ELW übernimmt sie, der Schalter bleibt.
    exec(
        &hub.pool,
        "UPDATE org_einstellungen SET zeitzone = 'Europe/Berlin' WHERE org_id = 1",
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            "SELECT zeitzone FROM org_einstellungen WHERE org_id = 1"
        )
        .await,
        "Europe/Berlin"
    );
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT fremdebenen_lan_erlaubt FROM org_einstellungen WHERE org_id = 1"
        )
        .await,
        1
    );
    // Am Hub kommt nichts an.
    assert_eq!(
        eine::<i64>(
            &hub.pool,
            "SELECT fremdebenen_lan_erlaubt FROM org_einstellungen WHERE org_id = 1"
        )
        .await,
        0
    );
}

/// Setzt der ELW den Schalter, bevor der Hub überhaupt Org-Einstellungen liefert, überschreibt
/// die erste Lieferung ihn nicht.
#[tokio::test]
async fn lan_schalter_am_elw_ueberlebt_die_erste_lieferung_der_org_einstellungen() {
    let (hub, elw) = gekoppelt().await;
    let (s, v) = common::anfrage_json(
        &elw.app,
        "PUT",
        "/api/org-settings/foreign-layers/lan",
        &elw.admin,
        Some(&json!({"allowed": true})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    exec(
        &hub.pool,
        "INSERT INTO org_einstellungen (org_id, zeitzone) VALUES (1, 'UTC')",
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            "SELECT zeitzone FROM org_einstellungen WHERE org_id = 1"
        )
        .await,
        "UTC"
    );
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT fremdebenen_lan_erlaubt FROM org_einstellungen WHERE org_id = 1"
        )
        .await,
        1
    );
}

// ── Admin-Spur der übernommenen Org-Einstellungen (LLH-2161) ─────────────────────────────────

/// Zugangsänderungen an der Org-Einstellung `ziel` am ELW: Aktion, Akteur-id, Akteur, Angaben.
async fn spur_org(elw: &Instanz, ziel: &str) -> Vec<(String, Option<i64>, String, Value)> {
    let zeilen: Vec<(String, Option<i64>, String, Option<String>)> = sqlx::query_as(
        "SELECT aktion, akteur_id, akteur_name, detail FROM admin_audit WHERE ziel = ? ORDER BY id",
    )
    .bind(ziel)
    .fetch_all(&elw.pool)
    .await
    .unwrap();
    zeilen
        .into_iter()
        .map(|(a, id, name, d)| {
            let d = d
                .map(|d| serde_json::from_str(&d).unwrap())
                .unwrap_or(Value::Null);
            (a, id, name, d)
        })
        .collect()
}

async fn hub_org_einstellungen(hub: &Instanz, set: &str) {
    exec(
        &hub.pool,
        "INSERT OR IGNORE INTO org_einstellungen (org_id) VALUES (1)",
    )
    .await;
    exec(
        &hub.pool,
        &format!("UPDATE org_einstellungen SET {set} WHERE org_id = 1"),
    )
    .await;
}

#[tokio::test]
async fn uebernommene_frist_steht_am_elw_mit_dem_hub_als_urheber() {
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    let hub_name: String = eine(&elw.pool, "SELECT gegenueber_name FROM instanz_kopplung").await;

    hub_org_einstellungen(&hub, "skelett_dauer_tage = 3650, retention_dauer_tage = 90").await;
    melden(&elw).await;
    hub_org_einstellungen(&hub, "skelett_dauer_tage = 365").await;
    melden(&elw).await;

    let skelett = spur_org(&elw, "skelett_frist").await;
    assert_eq!(skelett.len(), 2, "{skelett:?}");
    for (aktion, akteur_id, akteur, _) in &skelett {
        assert_eq!(aktion, "skelett_frist_geaendert");
        assert_eq!(*akteur_id, None);
        assert_eq!(akteur, &hub_name);
    }
    assert!(
        skelett[0].3.get("tage_vorher").is_none(),
        "{:?}",
        skelett[0].3
    );
    assert_eq!(skelett[0].3["tage"], 3650);
    assert_eq!(skelett[1].3["tage_vorher"], 3650);
    assert_eq!(skelett[1].3["tage"], 365);
    // Herkunft: Kennung und Org der Gegenstelle.
    assert!(
        skelett[1].3["instanz_kennung"].is_string(),
        "{:?}",
        skelett[1].3
    );
    assert!(skelett[1].3["fremde_org"].is_string(), "{:?}", skelett[1].3);
    // Die Aufbewahrung wechselte nur beim ersten Mal.
    let aufbewahrung = spur_org(&elw, "aufbewahrung_frist").await;
    assert_eq!(aufbewahrung.len(), 1, "{aufbewahrung:?}");
    assert_eq!(aufbewahrung[0].3["tage"], 90);

    // Ein Abgleich ohne Wechsel schreibt nichts, auch wenn der Hub die Zeile erneut liefert.
    hub_org_einstellungen(&hub, "zeitzone = 'Europe/Berlin'").await;
    melden(&elw).await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM admin_audit WHERE ziel IN \
             ('skelett_frist', 'aufbewahrung_frist', 'nachbereitung_frist', 'ortung', 'ortung_personen')"
        )
        .await,
        3
    );
}

#[tokio::test]
async fn uebernommene_ortungsschalter_stehen_am_elw_in_der_spur() {
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;

    hub_org_einstellungen(&hub, "ortung_im_einsatz = 1, ortung_personen = 1").await;
    melden(&elw).await;
    let ortung = spur_org(&elw, "ortung").await;
    let personen = spur_org(&elw, "ortung_personen").await;
    assert_eq!(ortung.len(), 1, "{ortung:?}");
    assert_eq!(ortung[0].0, "ortung_eingeschaltet");
    assert_eq!(ortung[0].1, None);
    assert!(ortung[0].3["fremde_org"].is_string(), "{:?}", ortung[0].3);
    assert_eq!(personen.len(), 1, "{personen:?}");
    assert_eq!(personen[0].0, "ortung_personen_eingeschaltet");

    // Aus am Hub: beide Schalter wechseln, zwei Zeilen.
    hub_org_einstellungen(&hub, "ortung_im_einsatz = 0, ortung_personen = 0").await;
    melden(&elw).await;
    assert_eq!(spur_org(&elw, "ortung").await[1].0, "ortung_ausgeschaltet");
    assert_eq!(
        spur_org(&elw, "ortung_personen").await[1].0,
        "ortung_personen_ausgeschaltet"
    );
}

#[tokio::test]
async fn abgeschaltete_personenortung_am_hub_loescht_die_personen_am_elw() {
    let (hub, elw) = gekoppelt().await;
    hub_org_einstellungen(&hub, "ortung_im_einsatz = 1, ortung_personen = 1").await;
    melden(&elw).await;
    let person = elw_helfer_mit_position(&elw).await;

    // Ein Abgleich ohne Wechsel der Ortung löscht nichts.
    hub_org_einstellungen(&hub, "zeitzone = 'Europe/Berlin'").await;
    melden(&elw).await;
    assert_eq!(personen_lat(&elw, person).await, Some(50.1));

    // „Auch Personen orten“ aus am Hub: nach dem nächsten Abgleich ist die Person weg, die
    // Kopplung bleibt (Einheit und Fahrzeug werden weiter geortet).
    hub_org_einstellungen(&hub, "ortung_personen = 0").await;
    melden(&elw).await;
    assert_eq!(personen_lat(&elw, person).await, None);
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT COUNT(*) FROM geraet_kopplung WHERE widerrufen_at IS NULL"
        )
        .await,
        1
    );
}

#[tokio::test]
async fn abgeschaltete_ortung_am_hub_loescht_die_personen_am_elw_auch() {
    let (hub, elw) = gekoppelt().await;
    hub_org_einstellungen(&hub, "ortung_im_einsatz = 1, ortung_personen = 1").await;
    melden(&elw).await;
    let person = elw_helfer_mit_position(&elw).await;

    // „Ortung im Einsatz“ aus, „Auch Personen orten“ bleibt in der Spalte stehen: Personen
    // gelten nur mit der Ortung, also endet auch die Personenortung.
    hub_org_einstellungen(&hub, "ortung_im_einsatz = 0").await;
    melden(&elw).await;
    assert_eq!(personen_lat(&elw, person).await, None);
}

#[tokio::test]
async fn ohne_vorherige_personenortung_loescht_der_abgleich_nichts() {
    let (hub, elw) = gekoppelt().await;
    hub_org_einstellungen(&hub, "ortung_im_einsatz = 1, ortung_personen = 0").await;
    melden(&elw).await;
    // Eine Position ohne Freigabe kann es regulär nicht geben; sie macht sichtbar, dass nur der
    // Wechsel löscht, nicht schon ein ausgeschalteter Schalter.
    let person = elw_helfer_mit_position(&elw).await;
    hub_org_einstellungen(&hub, "ortung_im_einsatz = 0").await;
    melden(&elw).await;
    assert_eq!(personen_lat(&elw, person).await, Some(50.1));
}

#[tokio::test]
async fn vom_hub_entfernte_einstellungen_leeren_die_frist_am_elw_mit_spur() {
    let (hub, elw) = gekoppelt().await;
    hub_org_einstellungen(&hub, "nachbereitung_tage = 30").await;
    melden(&elw).await;
    exec(&hub.pool, "DELETE FROM org_einstellungen WHERE org_id = 1").await;
    melden(&elw).await;

    let nachbereitung = spur_org(&elw, "nachbereitung_frist").await;
    assert_eq!(nachbereitung.len(), 2, "{nachbereitung:?}");
    assert_eq!(nachbereitung[1].3["tage_vorher"], 30);
    assert!(
        nachbereitung[1].3.get("tage").is_none(),
        "{:?}",
        nachbereitung[1].3
    );
}

/// Passkeys eines Kontos, hier am Hub.
async fn passkeys_von(hub: &Instanz, id: i64) -> i64 {
    eine::<i64>(
        &hub.pool,
        &format!("SELECT COUNT(*) FROM webauthn_credential WHERE benutzer_id = {id}"),
    )
    .await
}

#[tokio::test]
async fn letzter_passkey_unter_pflicht_bleibt() {
    let (hub, _elw) = gekoppelt_mit_platte(true).await;
    let anna = admin_mit_passkey(&hub, "annaadmin").await;
    let passkey: i64 = eine(
        &hub.pool,
        &format!("SELECT id FROM webauthn_credential WHERE benutzer_id = {anna}"),
    )
    .await;
    let (s, _) = login(&hub, "annaadmin", "annaadmin-pw-123").await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Pflicht gilt");
    // Anna ist Admin, ihre Sitzung entsteht über den Datenbankeintrag der Hilfe nicht; das
    // Profil prüft sie deshalb mit einer eigenen Sitzung.
    let cookie = {
        let token = "annas-sitzung-token";
        let hash = lifeline_hub::auth::session::hash_token(token);
        exec(
            &hub.pool,
            &format!(
                "INSERT INTO session (token_hash, benutzer_id, kennung, expires_at) \
                 VALUES ('{hash}', {anna}, 'k1', datetime('now', '+1 day'))"
            ),
        )
        .await;
        format!("lifeline_sid={token}")
    };
    let grund = "letzter_passkey_unter_pflicht";
    // Profil, einzeln.
    let (s, v) = common::anfrage(
        &hub.app,
        "DELETE",
        &format!("/api/auth/passkeys/{passkey}"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["grund"], grund);
    assert!(v["error"]
        .as_str()
        .unwrap()
        .contains("Zuerst einen neuen Passkey anlegen"));
    // Admin, einzeln und alle.
    for (uri, nach) in [
        (format!("/api/users/{anna}/passkeys/{passkey}"), "einzeln"),
        (
            format!("/api/users/{anna}/passkeys?end_sessions=true"),
            "alle",
        ),
    ] {
        let (s, v) = common::anfrage(&hub.app, "DELETE", &uri, &hub.admin, None).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{nach}: {v}");
        assert_eq!(v["grund"], grund);
        assert!(v["error"]
            .as_str()
            .unwrap()
            .contains("ein Einmalpasswort vergeben"));
    }
    assert_eq!(passkeys_von(&hub, anna).await, 1, "Zeile bleibt");
    assert_eq!(
        eine::<i64>(
            &hub.pool,
            &format!("SELECT COUNT(*) FROM session WHERE benutzer_id = {anna}")
        )
        .await,
        1,
        "Sitzungen bleiben"
    );
    assert_eq!(
        eine::<i64>(
            &hub.pool,
            "SELECT COUNT(*) FROM admin_audit WHERE aktion = 'passkeys_entfernt'"
        )
        .await,
        0,
        "keine Spur"
    );
}

#[tokio::test]
async fn ohne_nutzbares_passwort_geht_auch_der_letzte_passkey_unter_pflicht() {
    // Die Pflicht schützt davor, dass sich mit dem gelieferten Hash der Passwort-Login öffnet.
    // Ein Konto ohne nutzbares lokales Passwort (SSO oder nach „ELW verloren“) hat keinen solchen
    // Hash; der Admin entfernt den letzten Passkey, das Profil ebenso.
    let (hub, _elw) = gekoppelt_mit_platte(true).await;
    for (name, hash) in [
        ("annaadmin", lifeline_hub::auth::PASSWORT_HASH_SSO_ONLY),
        ("bertaadmin", lifeline_hub::auth::PASSWORT_HASH_KEIN_LOKALES),
    ] {
        let id = admin_mit_passkey(&hub, name).await;
        exec(
            &hub.pool,
            &format!("UPDATE benutzer SET passwort_hash = '{hash}' WHERE id = {id}"),
        )
        .await;
        let (s, v) = common::anfrage(
            &hub.app,
            "DELETE",
            &format!("/api/users/{id}/passkeys"),
            &hub.admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{name}: {v}");
        assert_eq!(v["passkeys_removed"], 1, "{name}: {v}");
        assert_eq!(passkeys_von(&hub, id).await, 0, "{name}");
    }
    // Profilweg: Carla ohne lokales Passwort entfernt ihren letzten Passkey selbst.
    let carla = admin_mit_passkey(&hub, "carlaadmin").await;
    let passkey: i64 = eine(
        &hub.pool,
        &format!("SELECT id FROM webauthn_credential WHERE benutzer_id = {carla}"),
    )
    .await;
    let token = "carlas-sitzung-token";
    let hash = lifeline_hub::auth::session::hash_token(token);
    exec(
        &hub.pool,
        &format!(
            "UPDATE benutzer SET passwort_hash = '{}' WHERE id = {carla};
             INSERT INTO session (token_hash, benutzer_id, kennung, expires_at) \
             VALUES ('{hash}', {carla}, 'k-carla', datetime('now', '+1 day'))",
            lifeline_hub::auth::PASSWORT_HASH_SSO_ONLY
        ),
    )
    .await;
    let (s, v) = common::anfrage(
        &hub.app,
        "DELETE",
        &format!("/api/auth/passkeys/{passkey}"),
        &format!("lifeline_sid={token}"),
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(passkeys_von(&hub, carla).await, 0);
}

#[tokio::test]
async fn unter_pflicht_geht_der_erste_von_zweien() {
    let (hub, _elw) = gekoppelt_mit_platte(true).await;
    let anna = admin_mit_passkey(&hub, "annaadmin").await;
    exec(
        &hub.pool,
        &format!(
            "INSERT INTO webauthn_credential (benutzer_id, credential_id, public_key) \
             VALUES ({anna}, x'0c01', x'0d')"
        ),
    )
    .await;
    let erster: i64 = eine(
        &hub.pool,
        &format!("SELECT MIN(id) FROM webauthn_credential WHERE benutzer_id = {anna}"),
    )
    .await;
    let (s, v) = common::anfrage(
        &hub.app,
        "DELETE",
        &format!("/api/users/{anna}/passkeys/{erster}"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(passkeys_von(&hub, anna).await, 1);
    // Alle würden den letzten nehmen: 422, der eine bleibt.
    let (s, v) = common::anfrage(
        &hub.app,
        "DELETE",
        &format!("/api/users/{anna}/passkeys"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(passkeys_von(&hub, anna).await, 1);
}

// ── Geocoder je Instanz (LLH-2183, AUSG-02) ──────────────────────────────────────────────────

/// Gibt der Übernahme am ELW eine Lieferung der Org-Einstellungen, wie ein (auch älterer) Hub sie
/// schickt, und liefert ihre Hinweise.
async fn org_einstellungen_liefern(elw: &Instanz, daten: Value) -> Vec<String> {
    let kopplung: i64 = eine(&elw.pool, "SELECT id FROM instanz_kopplung").await;
    let mut conn = elw.pool.acquire().await.unwrap();
    let orgs = lifeline_hub::instanz::repo::list_orgs_aktiv(&mut conn, kopplung)
        .await
        .unwrap();
    let l = lifeline_hub::instanz::stammdaten::StammdatenLieferung {
        art: "org_einstellungen".into(),
        schluessel: String::new(),
        stand: 1_000_000,
        geloescht: false,
        daten: Some(daten),
        geheimnis: None,
        ursprung: None,
    };
    let erg = lifeline_hub::instanz::stammdaten::uebernehmen::uebernehmen(
        &mut conn,
        &orgs[0],
        &[l],
        None,
    )
    .await
    .unwrap();
    erg.hinweise
}

async fn put_geocoder(i: &Instanz, url: Value) -> (StatusCode, Value) {
    common::anfrage_json(
        &i.app,
        "PUT",
        "/api/org-settings/geocoder",
        &i.admin,
        Some(&json!({ "url": url })),
    )
    .await
}

async fn geocoder_von(i: &Instanz) -> Option<String> {
    eine(
        &i.pool,
        "SELECT geocoder_url FROM org_einstellungen WHERE org_id = 1",
    )
    .await
}

#[tokio::test]
async fn geocoder_url_vom_hub_aendert_den_elw_nicht() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO org_einstellungen (org_id, zeitzone, geocoder_url) \
         VALUES (1, 'UTC', 'http://10.0.0.5:8080')",
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            "SELECT zeitzone FROM org_einstellungen WHERE org_id = 1"
        )
        .await,
        "UTC"
    );
    assert_eq!(
        geocoder_von(&elw).await,
        None,
        "die Adresse des Hubs kommt nicht an"
    );

    // Der Admin des ELW trägt seinen eigenen Geocoder ein, auch unter Hub-Einstellungen.
    let (s, v) = put_geocoder(&elw, json!("http://192.168.1.2:8080")).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["geocoder_url"], "http://192.168.1.2:8080");

    // Der Hub ändert Zeitzone und Geocoder: die Zeitzone kommt an, der Geocoder bleibt.
    exec(
        &hub.pool,
        "UPDATE org_einstellungen SET zeitzone = 'Europe/Berlin', \
         geocoder_url = 'http://10.9.9.9' WHERE org_id = 1",
    )
    .await;
    melden(&elw).await;
    assert_eq!(
        eine::<String>(
            &elw.pool,
            "SELECT zeitzone FROM org_einstellungen WHERE org_id = 1"
        )
        .await,
        "Europe/Berlin"
    );
    assert_eq!(
        geocoder_von(&elw).await.as_deref(),
        Some("http://192.168.1.2:8080")
    );
}

#[tokio::test]
async fn aelterer_hub_mit_geocoder_url_wird_ignoriert() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO org_einstellungen (org_id, zeitzone) VALUES (1, 'UTC')",
    )
    .await;
    melden(&elw).await;
    let (s, v) = put_geocoder(&elw, json!("http://192.168.1.2:8080")).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    org_einstellungen_liefern(
        &elw,
        json!({ "zeitzone": "UTC", "geocoder_url": "http://10.0.0.5:8080/x?x=" }),
    )
    .await;
    assert_eq!(
        geocoder_von(&elw).await.as_deref(),
        Some("http://192.168.1.2:8080")
    );
}

// ── Feldweise Prüfung der Org-Einstellungen (LLH-2183) ──────────────────────────────────────────

#[tokio::test]
async fn ungueltiges_feld_behaelt_den_lokalen_wert() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO org_einstellungen (org_id, zeitzone, retention_dauer_tage) \
         VALUES (1, 'Europe/Berlin', 30)",
    )
    .await;
    melden(&elw).await;
    let hinweise = org_einstellungen_liefern(
        &elw,
        json!({ "zeitzone": "UTC", "retention_dauer_tage": 0, "ortung_im_einsatz": 0,
                "ortung_personen": 0 }),
    )
    .await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT retention_dauer_tage FROM org_einstellungen WHERE org_id = 1"
        )
        .await,
        30
    );
    assert_eq!(
        eine::<String>(
            &elw.pool,
            "SELECT zeitzone FROM org_einstellungen WHERE org_id = 1"
        )
        .await,
        "UTC"
    );
    assert!(
        hinweise.contains(
            &"Org-Einstellung „retention_dauer_tage“ vom Hub nicht übernommen: ungültiger Wert."
                .to_string()
        ),
        "{hinweise:?}"
    );
}

/// LLH-2220: Ein Tageswert weit über dem Bereich (10^9 Tage) ließe die Aufbewahrung später in
/// Panik rechnen; er wird wie jeder ungültige Wert nicht übernommen.
#[tokio::test]
async fn riesiger_tageswert_vom_hub_bleibt_draussen() {
    let (hub, elw) = gekoppelt().await;
    exec(
        &hub.pool,
        "INSERT INTO org_einstellungen (org_id, zeitzone, retention_dauer_tage, \
         skelett_dauer_tage, nachbereitung_tage) VALUES (1, 'Europe/Berlin', 30, 3650, 7)",
    )
    .await;
    melden(&elw).await;
    let hinweise = org_einstellungen_liefern(
        &elw,
        json!({ "zeitzone": "UTC", "retention_dauer_tage": 1_000_000_000_i64,
                "skelett_dauer_tage": 1_000_000_000_i64, "nachbereitung_tage": 1_000_000_000_i64,
                "ortung_im_einsatz": 0, "ortung_personen": 0 }),
    )
    .await;
    let werte: (i64, i64, i64) = sqlx::query_as(
        "SELECT retention_dauer_tage, skelett_dauer_tage, nachbereitung_tage \
         FROM org_einstellungen WHERE org_id = 1",
    )
    .fetch_one(&elw.pool)
    .await
    .unwrap();
    assert_eq!(werte, (30, 3650, 7));
    for spalte in [
        "retention_dauer_tage",
        "skelett_dauer_tage",
        "nachbereitung_tage",
    ] {
        let hinweis =
            format!("Org-Einstellung „{spalte}“ vom Hub nicht übernommen: ungültiger Wert.");
        assert!(hinweise.contains(&hinweis), "{hinweise:?}");
    }
}

#[tokio::test]
async fn fehlende_ortungs_schalter_ohne_lokale_zeile() {
    let (_hub, elw) = gekoppelt().await;
    let hinweise = org_einstellungen_liefern(&elw, json!({ "zeitzone": "UTC" })).await;
    assert!(hinweise.is_empty(), "{hinweise:?}");
    let (zone, im, personen): (String, i64, i64) = sqlx::query_as(
        "SELECT zeitzone, ortung_im_einsatz, ortung_personen FROM org_einstellungen \
         WHERE org_id = 1",
    )
    .fetch_one(&elw.pool)
    .await
    .unwrap();
    assert_eq!((zone.as_str(), im, personen), ("UTC", 0, 0));
}

#[tokio::test]
async fn personen_orten_ohne_ortung_im_einsatz_wird_nicht_uebernommen() {
    let (_hub, elw) = gekoppelt().await;
    let hinweise = org_einstellungen_liefern(
        &elw,
        json!({ "zeitzone": "UTC", "ortung_im_einsatz": 0, "ortung_personen": 1 }),
    )
    .await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT ortung_personen FROM org_einstellungen WHERE org_id = 1"
        )
        .await,
        0
    );
    assert_eq!(hinweise.len(), 1, "{hinweise:?}");
}
