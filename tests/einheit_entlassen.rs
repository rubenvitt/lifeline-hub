//! Eine ganze Einheit samt Untereinheiten entlassen und zurücknehmen (LLH-2541, Wahl E1):
//! `GET|POST …/units/{eid}/stand-down` und `POST …/units/{eid}/stand-down/undo`. Entwurf:
//! `docs/superpowers/specs/2026-12-09-jcfdl3w5-kraefte-umgliedern-design.md`, „Entlassen einer
//! ganzen Einheit“; Plan `docs/superpowers/plans/2026-12-09-jcfdl3w5-einheit-entlassen.md`.

use axum::http::StatusCode;
use serde_json::{json, Value};
use sqlx::SqlitePool;

use crate::common;
use common::{
    anfrage, anfrage_json, benutzer_anlegen, einheit_bilden, einsatz_anlegen, login_cookie,
    mit_lesen, rolle_setzen, setup_mit_pool_und_live, system_etb_anzahl, system_etb_inhalte,
    EtbLive,
};

/// «Betreuungsgruppe» mit Unter-Einheit «Trupp 2» und Sprechgruppe; in der Gruppe Anna (Führerin,
/// auf «19-1»), Carla und das Fahrzeug «19-1» mit einer Trage darauf, dazu Decken in der Gruppe;
/// Bert in «Trupp 2».
struct Lage {
    app: axum::Router,
    pool: SqlitePool,
    live: lifeline_hub::live::LiveHub,
    admin: String,
    einsatz: i64,
    gruppe: i64,
    trupp: i64,
    sg: i64,
    fz: i64,
    anna: i64,
    bert: i64,
    carla: i64,
    decken: i64,
    trage: i64,
}

async fn lage() -> Lage {
    let (app, pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let gruppe = einheit_bilden(&app, &admin, einsatz, "Betreuungsgruppe").await;
    let trupp = einheit_bilden(&app, &admin, einsatz, "Trupp 2").await;
    senden(
        &app,
        &admin,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{trupp}"),
        Some(json!({"ueber_einheit_id": gruppe})),
    )
    .await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/talk-groups"),
        &admin,
        Some(&json!({"bezeichnung": "412_F_DRK", "betriebsart": "TMO"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let sg = v["id"].as_i64().unwrap();
    zuordnen(
        &app,
        &admin,
        einsatz,
        &format!("units/{gruppe}/talk-groups/{sg}"),
    )
    .await;
    let fz = fahrzeug_anlegen(&app, &admin, einsatz, "19-1").await;
    zuordnen(
        &app,
        &admin,
        einsatz,
        &format!("units/{gruppe}/vehicles/{fz}"),
    )
    .await;
    let anna = kraft_anlegen(&app, &admin, einsatz, "Anna").await;
    let bert = kraft_anlegen(&app, &admin, einsatz, "Bert").await;
    let carla = kraft_anlegen(&app, &admin, einsatz, "Carla").await;
    for (eid, ep) in [(gruppe, anna), (trupp, bert), (gruppe, carla)] {
        zuordnen(
            &app,
            &admin,
            einsatz,
            &format!("units/{eid}/personnel/{ep}"),
        )
        .await;
    }
    zuordnen(&app, &admin, einsatz, &format!("vehicles/{fz}/crew/{anna}")).await;
    senden(
        &app,
        &admin,
        "PATCH",
        &format!("/api/incidents/{einsatz}/units/{gruppe}"),
        Some(json!({"fuehrer_id": anna})),
    )
    .await;
    let decken = material_anlegen(&app, &admin, einsatz, "Decken").await;
    senden(
        &app,
        &admin,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{decken}"),
        Some(json!({"einheit_id": gruppe})),
    )
    .await;
    let trage = material_anlegen(&app, &admin, einsatz, "Trage").await;
    senden(
        &app,
        &admin,
        "PATCH",
        &format!("/api/incidents/{einsatz}/material/{trage}"),
        Some(json!({"einsatz_fahrzeug_id": fz})),
    )
    .await;
    Lage {
        app,
        pool,
        live,
        admin,
        einsatz,
        gruppe,
        trupp,
        sg,
        fz,
        anna,
        bert,
        carla,
        decken,
        trage,
    }
}

async fn senden(app: &axum::Router, cookie: &str, methode: &str, uri: &str, body: Option<Value>) {
    let (s, v) = anfrage_json(app, methode, uri, cookie, body.as_ref()).await;
    assert!(s.is_success(), "{methode} {uri}: {s} {v}");
}

async fn fahrzeug_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, json) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/vehicles"),
        cookie,
        Some(&json!({"adhoc": {"funkrufname": name}})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Fahrzeug {name}: {json}");
    json["id"].as_i64().unwrap()
}

async fn kraft_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, json) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/personnel"),
        cookie,
        Some(&json!({"adhoc": {"name": name, "staerke_position": "mannschaft"}})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Kraft {name}: {json}");
    json["id"].as_i64().unwrap()
}

async fn material_anlegen(app: &axum::Router, cookie: &str, einsatz: i64, name: &str) -> i64 {
    let (s, json) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/material"),
        cookie,
        Some(&json!({"adhoc": {"bezeichnung": name}, "menge": 1})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Material {name}: {json}");
    json["id"].as_i64().unwrap()
}

/// `PUT /api/incidents/{einsatz}/<pfad>` ohne Body, 204 erwartet.
async fn zuordnen(app: &axum::Router, cookie: &str, einsatz: i64, pfad: &str) {
    let (s, json) = anfrage(
        app,
        "PUT",
        &format!("/api/incidents/{einsatz}/{pfad}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{pfad}: {json}");
}

async fn vorschau(l: &Lage, cookie: &str, eid: i64) -> (StatusCode, Value) {
    anfrage_json(
        &l.app,
        "GET",
        &format!("/api/incidents/{}/units/{eid}/stand-down", l.einsatz),
        cookie,
        None,
    )
    .await
}

async fn entlassen(l: &Lage, cookie: &str, eid: i64, body: Option<Value>) -> (StatusCode, Value) {
    anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/units/{eid}/stand-down", l.einsatz),
        cookie,
        body.as_ref(),
    )
    .await
}

async fn zuruecknehmen(l: &Lage, cookie: &str, eid: i64) -> (StatusCode, Value) {
    anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/units/{eid}/stand-down/undo", l.einsatz),
        cookie,
        None,
    )
    .await
}

/// Die Kennungen der Vorschau als `expected` des Entlassens.
fn erwartet(v: &Value) -> Value {
    let ids = |feld: &str| -> Vec<i64> {
        v[feld]
            .as_array()
            .unwrap()
            .iter()
            .map(|x| x.as_i64().or_else(|| x["id"].as_i64()).unwrap())
            .collect()
    };
    json!({"expected": {
        "personal": ids("personal"),
        "vehicles": ids("fahrzeuge"),
        "material": ids("material"),
        "units": ids("einheiten"),
    }})
}

async fn beendet_als(pool: &SqlitePool, tabelle: &str, id: i64) -> Option<String> {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT beendet_als FROM {tabelle} WHERE id = ?"
    )))
    .bind(id)
    .fetch_one(pool)
    .await
    .unwrap()
}

async fn hat_vorzustand(pool: &SqlitePool, tabelle: &str, id: i64) -> bool {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT entlassung_vorzustand IS NOT NULL FROM {tabelle} WHERE id = ?"
    )))
    .bind(id)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// `(aufgeloest_at gesetzt, ueber_einheit_id, fuehrer_id)` der Einheit.
async fn einheit(pool: &SqlitePool, eid: i64) -> (bool, Option<i64>, Option<i64>) {
    sqlx::query_as(
        "SELECT aufgeloest_at IS NOT NULL, ueber_einheit_id, fuehrer_id \
         FROM einsatz_einheit WHERE id = ?",
    )
    .bind(eid)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// `(einheit_id, fahrzeug_id)` einer Person.
async fn person(pool: &SqlitePool, ep: i64) -> (Option<i64>, Option<i64>) {
    sqlx::query_as("SELECT einheit_id, fahrzeug_id FROM einsatz_personal WHERE id = ?")
        .bind(ep)
        .fetch_one(pool)
        .await
        .unwrap()
}

/// `(einheit_id, einsatz_fahrzeug_id)` eines Postens.
async fn posten(pool: &SqlitePool, em: i64) -> (Option<i64>, Option<i64>) {
    sqlx::query_as("SELECT einheit_id, einsatz_fahrzeug_id FROM einsatz_material WHERE id = ?")
        .bind(em)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn sprechgruppen(pool: &SqlitePool, eid: i64) -> Vec<i64> {
    sqlx::query_scalar(
        "SELECT sprechgruppe_id FROM einsatz_einheit_sprechgruppe WHERE einheit_id = ? \
         ORDER BY sprechgruppe_id",
    )
    .bind(eid)
    .fetch_all(pool)
    .await
    .unwrap()
}

/// Ein zweiter Benutzer des Einsatzes mit einer eigenen Rolle aus `rechte` (plus Lesen).
async fn mitglied_mit_rechten(l: &Lage, name: &str, rechte: &[&str]) -> String {
    let (s, rolle) = anfrage_json(
        &l.app,
        "POST",
        "/api/incident-roles",
        &l.admin,
        Some(&json!({"name": format!("Rolle {name}"), "permissions": mit_lesen(rechte)})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{rolle}");
    let id = benutzer_anlegen(&l.app, &l.admin, name, "keine").await;
    let (s, j) = anfrage_json(
        &l.app,
        "PUT",
        &format!("/api/incidents/{}/members/{id}", l.einsatz),
        &l.admin,
        Some(&json!({"rolle_id": rolle["id"]})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    login_cookie(&l.app, name, &format!("{name}pw1")).await
}

// ── Vorschau und Entlassen ─────────────────────────────────────────────────────────────────

#[tokio::test]
async fn vorschau_nennt_den_ganzen_teilbaum() {
    let l = lage().await;
    let (s, v) = vorschau(&l, &l.admin, l.gruppe).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        v["einheiten"],
        json!([
            {"id": l.gruppe, "name": "Betreuungsgruppe"},
            {"id": l.trupp, "name": "Trupp 2"},
        ])
    );
    let mut personal = vec![l.anna, l.bert, l.carla];
    personal.sort_unstable();
    assert_eq!(v["personal"], json!(personal));
    assert_eq!(v["fahrzeuge"], json!([{"id": l.fz, "funkrufname": "19-1"}]));
    let mut material = vec![l.decken, l.trage];
    material.sort_unstable();
    assert_eq!(v["material"], json!(material), "Beladung zählt mit");
    assert!(
        !v.as_object().unwrap().contains_key("gesperrt"),
        "mit allen Rechten nichts gesperrt: {v}"
    );

    // Die Unter-Einheit allein: nur ihr Teil.
    let (s, v) = vorschau(&l, &l.admin, l.trupp).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["einheiten"], json!([{"id": l.trupp, "name": "Trupp 2"}]));
    assert_eq!(v["personal"], json!([l.bert]));
    assert_eq!(v["fahrzeuge"], json!([]));
    assert_eq!(v["material"], json!([]));
}

#[tokio::test]
async fn entlassen_entlaesst_jede_kraft_und_loest_den_teilbaum_weich_auf() {
    let l = lage().await;
    let (_, v) = vorschau(&l, &l.admin, l.gruppe).await;
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    let mut etb = EtbLive::neu(&l.app, &l.admin, l.einsatz, &l.live).await;

    let (s, j) = entlassen(&l, &l.admin, l.gruppe, Some(erwartet(&v))).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert!(j["ruecknahme_bis"].as_str().is_some(), "{j}");

    for ep in [l.anna, l.bert, l.carla] {
        assert_eq!(
            beendet_als(&l.pool, "einsatz_personal", ep)
                .await
                .as_deref(),
            Some("entlassen")
        );
        assert!(hat_vorzustand(&l.pool, "einsatz_personal", ep).await);
    }
    assert_eq!(
        beendet_als(&l.pool, "einsatz_fahrzeug", l.fz)
            .await
            .as_deref(),
        Some("entlassen")
    );
    assert!(hat_vorzustand(&l.pool, "einsatz_fahrzeug", l.fz).await);
    for em in [l.decken, l.trage] {
        assert_eq!(
            beendet_als(&l.pool, "einsatz_material", em)
                .await
                .as_deref(),
            Some("entlassen")
        );
        assert!(hat_vorzustand(&l.pool, "einsatz_material", em).await);
    }
    // Beide Einheiten stehen aufgelöst da, keine ist gelöscht.
    assert!(einheit(&l.pool, l.gruppe).await.0);
    assert!(einheit(&l.pool, l.trupp).await.0);
    assert_eq!(
        einheit(&l.pool, l.trupp).await.1,
        Some(l.gruppe),
        "die Unter-Einheit bleibt unter der Gruppe"
    );
    assert!(hat_vorzustand(&l.pool, "einsatz_einheit", l.gruppe).await);
    // Die letzte Besetzung ist vor dem Entlassen festgehalten (LLH-1266).
    let besetzung: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_einheit_letzte_besetzung WHERE einheit_id = ?",
    )
    .bind(l.gruppe)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(besetzung, 4, "Anna, Carla, 19-1, Decken");

    assert_eq!(
        system_etb_anzahl(&l.app, &l.admin, l.einsatz).await,
        vorher + 1,
        "genau ein ETB-Eintrag"
    );
    let texte = system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    let text = "Einheit «Betreuungsgruppe» entlassen: 3 Personen, 19-1, 2 Materialposten, \
                mit «Trupp 2».";
    assert!(texte.iter().any(|t| t == text), "{texte:?}");
    let verknuepft: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM etb_eintrag_einheit ee JOIN etb_eintrag e ON e.id = ee.eintrag_id \
         WHERE ee.einheit_id = ? AND e.inhalt = ?",
    )
    .bind(l.gruppe)
    .bind(text)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(verknuepft, 1, "der Eintrag nennt die Einheit");
    etb.pruefe(&l.app, &l.admin, l.einsatz, "Einheit entlassen")
        .await;

    // Doppelklick: die Einheit ist aufgelöst.
    let (s, j) = entlassen(&l, &l.admin, l.gruppe, None).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    let (s, j) = vorschau(&l, &l.admin, l.gruppe).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
}

#[tokio::test]
async fn abweichendes_expected_ist_409_veraltet_und_aendert_nichts() {
    let l = lage().await;
    let (_, v) = vorschau(&l, &l.admin, l.gruppe).await;
    // Inzwischen kommt eine weitere Person in die Gruppe.
    let dora = kraft_anlegen(&l.app, &l.admin, l.einsatz, "Dora").await;
    zuordnen(
        &l.app,
        &l.admin,
        l.einsatz,
        &format!("units/{}/personnel/{dora}", l.gruppe),
    )
    .await;
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    let (s, j) = entlassen(&l, &l.admin, l.gruppe, Some(erwartet(&v))).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_eq!(j["grund"], "veraltet", "{j}");
    assert!(!einheit(&l.pool, l.gruppe).await.0);
    assert_eq!(beendet_als(&l.pool, "einsatz_personal", l.anna).await, None);
    assert_eq!(system_etb_anzahl(&l.app, &l.admin, l.einsatz).await, vorher);

    // Ohne `expected` geht es (ein Client ohne Vorschau).
    let (s, j) = entlassen(&l, &l.admin, l.gruppe, Some(json!({}))).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(
        beendet_als(&l.pool, "einsatz_personal", dora)
            .await
            .as_deref(),
        Some("entlassen")
    );
}

#[tokio::test]
async fn ohne_schreibrecht_fahrzeuge_ist_403_und_die_vorschau_nennt_den_grund() {
    let l = lage().await;
    let erika = mitglied_mit_rechten(
        &l,
        "erika",
        &[
            "module:einheiten:write",
            "module:personal:write",
            "module:material:write",
        ],
    )
    .await;
    let (s, v) = vorschau(&l, &erika, l.gruppe).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        v["gesperrt"], "Entlassen braucht das Schreibrecht Fahrzeuge",
        "{v}"
    );
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    let (s, j) = entlassen(&l, &erika, l.gruppe, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{j}");
    assert!(!einheit(&l.pool, l.gruppe).await.0);
    assert_eq!(beendet_als(&l.pool, "einsatz_personal", l.anna).await, None);
    assert_eq!(system_etb_anzahl(&l.app, &l.admin, l.einsatz).await, vorher);

    // «Trupp 2» hat kein Fahrzeug: das geht.
    let (s, j) = entlassen(&l, &erika, l.trupp, None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
}

#[tokio::test]
async fn leere_einheit_wird_weich_aufgeloest_und_laesst_sich_zuruecknehmen() {
    let l = lage().await;
    let leer = einheit_bilden(&l.app, &l.admin, l.einsatz, "Leer").await;
    let (s, v) = vorschau(&l, &l.admin, leer).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["einheiten"], json!([{"id": leer, "name": "Leer"}]));
    assert_eq!(v["personal"], json!([]));
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    let (s, j) = entlassen(&l, &l.admin, leer, Some(erwartet(&v))).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert!(einheit(&l.pool, leer).await.0, "aufgelöst, nicht gelöscht");
    assert_eq!(
        system_etb_anzahl(&l.app, &l.admin, l.einsatz).await,
        vorher + 1
    );
    let texte = system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        texte.iter().any(|t| t == "Einheit «Leer» entlassen."),
        "{texte:?}"
    );

    let (s, j) = zuruecknehmen(&l, &l.admin, leer).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["ausgelassen"], json!([]));
    assert!(!einheit(&l.pool, leer).await.0, "wieder aktiv");
    let texte = system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        texte
            .iter()
            .any(|t| t == "Entlassung der Einheit «Leer» zurückgenommen."),
        "{texte:?}"
    );
}

// ── Rücknahme ──────────────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn ruecknahme_stellt_einheiten_und_kraefte_her() {
    let l = lage().await;
    let (s, j) = entlassen(&l, &l.admin, l.gruppe, None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    let mut etb = EtbLive::neu(&l.app, &l.admin, l.einsatz, &l.live).await;

    let (s, j) = zuruecknehmen(&l, &l.admin, l.gruppe).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["ausgelassen"], json!([]), "{j}");

    assert_eq!(
        einheit(&l.pool, l.gruppe).await,
        (false, None, Some(l.anna))
    );
    assert_eq!(
        einheit(&l.pool, l.trupp).await,
        (false, Some(l.gruppe), None)
    );
    assert_eq!(sprechgruppen(&l.pool, l.gruppe).await, vec![l.sg]);
    assert_eq!(person(&l.pool, l.anna).await, (Some(l.gruppe), Some(l.fz)));
    assert_eq!(person(&l.pool, l.bert).await, (Some(l.trupp), None));
    assert_eq!(person(&l.pool, l.carla).await, (Some(l.gruppe), None));
    assert_eq!(posten(&l.pool, l.decken).await, (Some(l.gruppe), None));
    assert_eq!(posten(&l.pool, l.trage).await, (None, Some(l.fz)));
    let fz_einheit: Option<i64> =
        sqlx::query_scalar("SELECT einheit_id FROM einsatz_fahrzeug WHERE id = ?")
            .bind(l.fz)
            .fetch_one(&l.pool)
            .await
            .unwrap();
    assert_eq!(fz_einheit, Some(l.gruppe));
    for ep in [l.anna, l.bert, l.carla] {
        assert_eq!(beendet_als(&l.pool, "einsatz_personal", ep).await, None);
    }
    assert_eq!(beendet_als(&l.pool, "einsatz_fahrzeug", l.fz).await, None);
    assert!(!hat_vorzustand(&l.pool, "einsatz_einheit", l.gruppe).await);
    let (festgehalten, besetzung): (bool, i64) = sqlx::query_as(
        "SELECT besetzung_festgehalten, \
                (SELECT COUNT(*) FROM einsatz_einheit_letzte_besetzung WHERE einheit_id = e.id) \
         FROM einsatz_einheit e WHERE id = ?",
    )
    .bind(l.gruppe)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!((festgehalten, besetzung), (false, 0));
    // Die Entlassung der Einheit ist in ihrer Zeitachse gestrichen.
    let offen: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_kraft_zeitachse \
         WHERE einheit_id = ? AND art = 'entlassung' AND gestrichen_at IS NULL",
    )
    .bind(l.gruppe)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(offen, 0);

    assert_eq!(
        system_etb_anzahl(&l.app, &l.admin, l.einsatz).await,
        vorher + 1,
        "genau ein ETB-Eintrag"
    );
    let texte = system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        texte
            .iter()
            .any(|t| t == "Entlassung der Einheit «Betreuungsgruppe» zurückgenommen."),
        "{texte:?}"
    );
    etb.pruefe(&l.app, &l.admin, l.einsatz, "Entlassung zurückgenommen")
        .await;

    // Zweite Rücknahme: nichts mehr gemerkt.
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    let (s, j) = zuruecknehmen(&l, &l.admin, l.gruppe).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_eq!(system_etb_anzahl(&l.app, &l.admin, l.einsatz).await, vorher);
}

#[tokio::test]
async fn neu_disponierte_person_steht_in_ausgelassen_der_rest_kommt_zurueck() {
    let l = lage().await;
    let (s, j) = entlassen(&l, &l.admin, l.gruppe, None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let (s, j) = anfrage(
        &l.app,
        "POST",
        &format!(
            "/api/incidents/{}/personnel/{}/reactivate",
            l.einsatz, l.bert
        ),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{j}");

    let (s, j) = zuruecknehmen(&l, &l.admin, l.gruppe).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(
        j["ausgelassen"],
        json!([{"bezeichnung": "Bert", "grund": "inzwischen wieder im Einsatz"}]),
        "{j}"
    );
    assert_eq!(
        person(&l.pool, l.bert).await,
        (None, None),
        "Bert bleibt frei"
    );
    assert_eq!(person(&l.pool, l.anna).await, (Some(l.gruppe), Some(l.fz)));
    assert_eq!(
        einheit(&l.pool, l.gruppe).await,
        (false, None, Some(l.anna))
    );
    assert!(!einheit(&l.pool, l.trupp).await.0);
    let texte = system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        texte.iter().any(|t| t
            == "Entlassung der Einheit «Betreuungsgruppe» zurückgenommen, ohne Bert \
                (inzwischen wieder im Einsatz)."),
        "{texte:?}"
    );
}

#[tokio::test]
async fn ruecknahme_durch_eine_andere_person_ist_409() {
    let l = lage().await;
    let (s, j) = entlassen(&l, &l.admin, l.gruppe, None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let id = benutzer_anlegen(&l.app, &l.admin, "fritz", "keine").await;
    rolle_setzen(&l.app, &l.admin, l.einsatz, id, "fuehrungspersonal").await;
    let fritz = login_cookie(&l.app, "fritz", "fritzpw1").await;
    let (s, j) = zuruecknehmen(&l, &fritz, l.gruppe).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert_ne!(
        j["grund"], "veraltet",
        "Lebenszyklus, kein Sperrkonflikt: {j}"
    );
    assert!(einheit(&l.pool, l.gruppe).await.0);
    assert_eq!(
        beendet_als(&l.pool, "einsatz_personal", l.anna)
            .await
            .as_deref(),
        Some("entlassen")
    );
}

#[tokio::test]
async fn ruecknahme_nach_der_frist_ist_409() {
    let l = lage().await;
    let (s, j) = entlassen(&l, &l.admin, l.gruppe, None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    // Elf Minuten zurückdatieren: Auflösung und gemerkter Zeitpunkt.
    sqlx::query(
        "UPDATE einsatz_einheit \
         SET aufgeloest_at = strftime('%Y-%m-%d %H:%M:%S', 'now', '-11 minutes'), \
             entlassung_vorzustand = json_set(entlassung_vorzustand, '$.entlassen_at', \
                 strftime('%Y-%m-%d %H:%M:%S', 'now', '-11 minutes')) \
         WHERE id IN (?, ?)",
    )
    .bind(l.gruppe)
    .bind(l.trupp)
    .execute(&l.pool)
    .await
    .unwrap();
    let vorher = system_etb_anzahl(&l.app, &l.admin, l.einsatz).await;
    let (s, j) = zuruecknehmen(&l, &l.admin, l.gruppe).await;
    assert_eq!(s, StatusCode::CONFLICT, "{j}");
    assert!(einheit(&l.pool, l.gruppe).await.0);
    assert_eq!(system_etb_anzahl(&l.app, &l.admin, l.einsatz).await, vorher);
}

#[tokio::test]
async fn ruecknahme_nennt_den_verlassenen_bereitstellungsraum() {
    let l = lage().await;
    let br_basis = format!("/api/incidents/{}/staging-areas", l.einsatz);
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &br_basis,
        &l.admin,
        Some(&json!({"bezeichnung": "Sportplatz"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let br = v["id"].as_i64().unwrap();
    senden(
        &l.app,
        &l.admin,
        "POST",
        &format!("{br_basis}/{br}/status"),
        Some(json!({"status": "aktiv"})),
    )
    .await;
    senden(
        &l.app,
        &l.admin,
        "POST",
        &format!("{br_basis}/{br}/occupancy"),
        Some(json!({"objekt_typ": "einheit", "objekt_id": l.gruppe, "art": "eintritt"})),
    )
    .await;
    let (s, j) = entlassen(&l, &l.admin, l.gruppe, None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let (s, j) = zuruecknehmen(&l, &l.admin, l.gruppe).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(
        j["ausgelassen"],
        json!([{"bezeichnung": "Bereitstellungsraum", "grund": "bleibt verlassen"}]),
        "{j}"
    );
    assert!(!einheit(&l.pool, l.gruppe).await.0);
}

// ── Schicht und Rückmeldung ────────────────────────────────────────────────────────────────

/// Beginnt an der Einheit eine Schicht von Hand und liefert ihre ID.
async fn schicht_beginnen(l: &Lage, eid: i64) -> i64 {
    let beginn = chrono::Utc::now() - chrono::Duration::hours(2);
    let (s, v) = anfrage_json(
        &l.app,
        "POST",
        &format!("/api/incidents/{}/reliefs", l.einsatz),
        &l.admin,
        Some(&json!({
            "einheit_id": eid,
            "beginn_at": beginn.format("%Y-%m-%dT%H:%M:%SZ").to_string(),
            "rhythmus_minuten": 480,
        })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["id"].as_i64().unwrap()
}

/// Die ganze Zeile einer Schicht und ihre offenen Fristen, zum Vergleich vorher und nachher.
async fn schicht(pool: &SqlitePool, id: i64) -> (String, Option<String>, String, String, i64) {
    sqlx::query_as(
        "SELECT status, beendet_grund, beginn_at, faellig_at, \
                (SELECT COUNT(*) FROM erinnerung WHERE bezug_id = a.id \
                   AND bezug_typ LIKE 'abloesung%' AND erledigt_at IS NULL) \
         FROM einsatz_abloesung a WHERE id = ?",
    )
    .bind(id)
    .fetch_one(pool)
    .await
    .unwrap()
}

/// Erwartet der Server von der Einheit eine Rückmeldung?
async fn rueckmeldung_erwartet(pool: &SqlitePool, einsatz: i64, eid: i64) -> bool {
    let mut conn = pool.acquire().await.unwrap();
    let lage = lifeline_hub::meldung::rueckmeldung::Periodenlage::load(&mut conn, einsatz)
        .await
        .unwrap();
    !lage.ruhend.contains(&eid)
}

/// Ein Fehlgriff darf die Überwachung nicht still abschalten: Mit der Entlassung geht auch das
/// Schichtende zurück, das sie gesetzt hat, an der Einheit und an jeder Untereinheit. Was davor
/// schon beendet war, bleibt beendet.
#[tokio::test]
async fn ruecknahme_laesst_die_schichten_wieder_laufen() {
    let l = lage().await;
    let gruppe = schicht_beginnen(&l, l.gruppe).await;
    let trupp = schicht_beginnen(&l, l.trupp).await;
    let vorher = [
        schicht(&l.pool, gruppe).await,
        schicht(&l.pool, trupp).await,
    ];
    assert_eq!(vorher[0].0, "laufend");
    assert!(vorher[0].4 > 0, "die Fälligkeit ist offen: {vorher:?}");
    // Eine früher beendete Schicht derselben Einheit.
    let frueher: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, rhythmus_minuten, \
            rhythmus_quelle, faellig_at, status, beendet_at, beendet_von_id, beendet_grund, \
            angelegt_von_id) \
         SELECT einsatz_id, einheit_id, '2026-01-01 08:00:00', rhythmus_minuten, rhythmus_quelle, \
                '2026-01-01 16:00:00', 'beendet', '2026-01-01 12:00:00', angelegt_von_id, 'aufloesung', \
                angelegt_von_id \
         FROM einsatz_abloesung WHERE id = ? RETURNING id",
    )
    .bind(gruppe)
    .fetch_one(&l.pool)
    .await
    .unwrap();

    let (s, j) = entlassen(&l, &l.admin, l.gruppe, None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    for id in [gruppe, trupp] {
        let nachher = schicht(&l.pool, id).await;
        assert_eq!((nachher.0.as_str(), nachher.4), ("beendet", 0));
    }
    assert!(!rueckmeldung_erwartet(&l.pool, l.einsatz, l.gruppe).await);

    let mut rx = l.live.abonniere(l.einsatz);
    let (s, j) = zuruecknehmen(&l, &l.admin, l.gruppe).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["ausgelassen"], json!([]), "{j}");
    assert_eq!(
        [
            schicht(&l.pool, gruppe).await,
            schicht(&l.pool, trupp).await
        ],
        vorher
    );
    assert_eq!(schicht(&l.pool, frueher).await.0, "beendet");
    for eid in [l.gruppe, l.trupp] {
        assert!(rueckmeldung_erwartet(&l.pool, l.einsatz, eid).await);
    }
    let mut gemeldet = false;
    while let Ok(n) = rx.try_recv() {
        gemeldet |= n.event.as_str() == "abloesung";
    }
    assert!(gemeldet, "die Ablösung lädt neu");
}

/// Plante eine andere Einheit die entlassene als Ablöser, kommt die Planung nicht zurück und wird
/// genannt; von einer beendeten Schicht ist dann keine Rede.
#[tokio::test]
async fn ruecknahme_nennt_die_entfallene_planung_als_abloeser() {
    let l = lage().await;
    let andere = einheit_bilden(&l.app, &l.admin, l.einsatz, "Andere").await;
    let id = schicht_beginnen(&l, andere).await;
    senden(
        &l.app,
        &l.admin,
        "PATCH",
        &format!("/api/incidents/{}/reliefs/{id}", l.einsatz),
        Some(json!({"abloeser_ids": [l.trupp]})),
    )
    .await;
    let (s, j) = entlassen(&l, &l.admin, l.gruppe, None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let (s, j) = zuruecknehmen(&l, &l.admin, l.gruppe).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(
        j["ausgelassen"],
        json!([{"bezeichnung": "Eintrag als ablösende Einheit", "grund": "bleibt entfernt"}]),
        "{j}"
    );
}

/// Die Ablöser-Liste einer Schicht (Namen in ihrer Reihenfolge).
async fn abloeser_namen(pool: &SqlitePool, id: i64) -> Vec<String> {
    sqlx::query_scalar(
        "SELECT e.name FROM einsatz_abloesung_abloeser l \
         JOIN einsatz_einheit e ON e.id = l.einheit_id \
         WHERE l.abloesung_id = ? ORDER BY l.rowid",
    )
    .bind(id)
    .fetch_all(pool)
    .await
    .unwrap()
}

/// LLH-2711 Punkt 1: «Folgegruppe» ist als Ablöser der «Wachgruppe» geplant. Beide werden
/// entlassen und in derselben Reihenfolge zurückgenommen. Beim Zurücknehmen der Wachgruppe ist
/// die Folgegruppe noch aufgelöst, ihre Schicht läuft ohne den Ablöser wieder: Die Rücknahme
/// nennt den Wegfall, die spätere der Folgegruppe holt ihn nicht zurück.
#[tokio::test]
async fn ruecknahme_nennt_den_weggefallenen_abloeser_der_wieder_laufenden_schicht() {
    let l = lage().await;
    let wache = einheit_bilden(&l.app, &l.admin, l.einsatz, "Wachgruppe").await;
    let folge = einheit_bilden(&l.app, &l.admin, l.einsatz, "Folgegruppe").await;
    let id = schicht_beginnen(&l, wache).await;
    senden(
        &l.app,
        &l.admin,
        "PATCH",
        &format!("/api/incidents/{}/reliefs/{id}", l.einsatz),
        Some(json!({"abloeser_ids": [folge]})),
    )
    .await;
    for eid in [wache, folge] {
        let (s, j) = entlassen(&l, &l.admin, eid, None).await;
        assert_eq!(s, StatusCode::OK, "{j}");
    }

    let (s, j) = zuruecknehmen(&l, &l.admin, wache).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(schicht(&l.pool, id).await.0, "laufend");
    assert_eq!(abloeser_namen(&l.pool, id).await, Vec::<String>::new());
    assert_eq!(
        j["ausgelassen"],
        json!([{"bezeichnung": "Ablösende Einheit «Folgegruppe»", "grund": "inzwischen aufgelöst"}]),
        "{j}"
    );
    let etb = system_etb_inhalte(&l.app, &l.admin, l.einsatz).await;
    assert!(
        etb.iter().any(|t| t
            == "Entlassung der Einheit «Wachgruppe» zurückgenommen, ohne Ablösende Einheit \
                «Folgegruppe» (inzwischen aufgelöst)."),
        "{etb:?}"
    );

    let (s, j) = zuruecknehmen(&l, &l.admin, folge).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(abloeser_namen(&l.pool, id).await, Vec::<String>::new());
}

/// Gegenprobe zu LLH-2711 Punkt 1: Kommt der Ablöser zuerst zurück, steht er wieder an der
/// Schicht, und keine Rücknahme nennt etwas.
#[tokio::test]
async fn ruecknahme_erst_des_abloesers_behaelt_ihn_an_der_schicht() {
    let l = lage().await;
    let wache = einheit_bilden(&l.app, &l.admin, l.einsatz, "Wachgruppe").await;
    let folge = einheit_bilden(&l.app, &l.admin, l.einsatz, "Folgegruppe").await;
    let id = schicht_beginnen(&l, wache).await;
    senden(
        &l.app,
        &l.admin,
        "PATCH",
        &format!("/api/incidents/{}/reliefs/{id}", l.einsatz),
        Some(json!({"abloeser_ids": [folge]})),
    )
    .await;
    for eid in [wache, folge] {
        let (s, j) = entlassen(&l, &l.admin, eid, None).await;
        assert_eq!(s, StatusCode::OK, "{j}");
    }
    for eid in [folge, wache] {
        let (s, j) = zuruecknehmen(&l, &l.admin, eid).await;
        assert_eq!(s, StatusCode::OK, "{j}");
        assert_eq!(j["ausgelassen"], json!([]), "{j}");
    }
    assert_eq!(schicht(&l.pool, id).await.0, "laufend");
    assert_eq!(
        abloeser_namen(&l.pool, id).await,
        vec!["Folgegruppe".to_string()]
    );
}

/// Wächter zu LLH-2711 Punkt 1 im selben Teilbaum: «Trupp 2» löst «Trupp 3» ab, beide unter der
/// Betreuungsgruppe. Das Entlassen geht von unten nach oben, die Rücknahme von oben nach unten:
/// Der Ablöser ist wieder da, bevor die Schicht läuft, steht danach wieder an ihr, und nichts wird
/// als weggefallen genannt.
#[tokio::test]
async fn ruecknahme_des_teilbaums_behaelt_den_abloeser_aus_demselben_teilbaum() {
    let l = lage().await;
    let trupp3 = einheit_bilden(&l.app, &l.admin, l.einsatz, "Trupp 3").await;
    senden(
        &l.app,
        &l.admin,
        "PATCH",
        &format!("/api/incidents/{}/units/{trupp3}", l.einsatz),
        Some(json!({"ueber_einheit_id": l.gruppe})),
    )
    .await;
    let id = schicht_beginnen(&l, trupp3).await;
    senden(
        &l.app,
        &l.admin,
        "PATCH",
        &format!("/api/incidents/{}/reliefs/{id}", l.einsatz),
        Some(json!({"abloeser_ids": [l.trupp]})),
    )
    .await;
    let (s, j) = entlassen(&l, &l.admin, l.gruppe, None).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    let (s, j) = zuruecknehmen(&l, &l.admin, l.gruppe).await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["ausgelassen"], json!([]), "{j}");
    assert_eq!(schicht(&l.pool, id).await.0, "laufend");
    assert_eq!(
        abloeser_namen(&l.pool, id).await,
        vec!["Trupp 2".to_string()]
    );
}
