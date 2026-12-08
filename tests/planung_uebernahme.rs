//! Integrationstests „Planung übernehmen“ (LLH-1587, Spec `vorplanung`, „Übernahme in einen
//! Einsatz“): die Demo-Planung Stadtfest und eigene Planungen in einen neuen Einsatz, Vorschau
//! ohne Schreiben, Schreibschutz danach (409), Rechte und Ziele. Ein laufender Einsatz ist kein
//! Ziel mehr (LLH-2299). Fehlende Abschnitte der Posten entstehen mit (LLH-1609).
//! Den Abgleich selbst prüft der Übernahme-Kern (`abloesung::schichtplan::uebernahme`).

use axum::http::StatusCode;
use lifeline_hub::app::RouterOptionen;
use serde_json::{json, Value};

use crate::common;
use common::*;

const PFAD: &str = "/api/plans";

const AN: RouterOptionen = RouterOptionen {
    demo_daten: true,
    zulassungs_budget: None,
    heic_decoder_verzeichnis: None,
    tls: false,
    einwurf_allow_http: false,
    dokument_eingang_allow_http: false,
    upload_durchsatz: None,
    hsts: false,
    csp_mode: lifeline_hub::schutzkoepfe::CspMode::Enforce,
};

async fn admin(app: &axum::Router) -> String {
    login_cookie(app, "admin", "startpw12").await
}

async fn post(app: &axum::Router, cookie: &str, pfad: &str, body: Value) -> (StatusCode, Value) {
    anfrage_json(app, "POST", pfad, cookie, Some(&body)).await
}

async fn get(app: &axum::Router, cookie: &str, pfad: &str) -> Value {
    let (s, v) = anfrage(app, "GET", pfad, cookie, None).await;
    assert_eq!(s, StatusCode::OK, "{pfad}: {v}");
    v
}

/// Die Abschnitte eines Einsatzes nach Namen, in ihrer Reihenfolge.
async fn abschnitt_namen(pool: &sqlx::SqlitePool, einsatz: i64) -> Vec<String> {
    sqlx::query_scalar(
        "SELECT name FROM einsatzabschnitt WHERE einsatz_id = ? ORDER BY sortier, id",
    )
    .bind(einsatz)
    .fetch_all(pool)
    .await
    .unwrap()
}

/// Jede Einheit und UHS des Einsatzes mit dem Namen ihres Abschnitts, nach Namen sortiert.
async fn posten_abschnitte(pool: &sqlx::SqlitePool, einsatz: i64) -> Vec<(String, Option<String>)> {
    sqlx::query_as(
        "SELECT e.name, a.name FROM einsatz_einheit e \
         LEFT JOIN einsatzabschnitt a ON a.id = e.abschnitt_id WHERE e.einsatz_id = ?1 \
         UNION ALL \
         SELECT u.bezeichnung, a.name FROM uhs u \
         LEFT JOIN einsatzabschnitt a ON a.id = u.abschnitt_id WHERE u.einsatz_id = ?1 \
         ORDER BY 1",
    )
    .bind(einsatz)
    .fetch_all(pool)
    .await
    .unwrap()
}

/// Übernimmt mit dem Stand einer frischen Vorschau desselben Ziels (LLH-1610); scheitert die
/// Vorschau, mit Stand 0 (der Fehler der Übernahme selbst ist dann gemeint).
async fn uebernehmen(app: &axum::Router, cookie: &str, p: i64, body: Value) -> (StatusCode, Value) {
    let (s, v) = post(
        app,
        cookie,
        &format!("{PFAD}/{p}/transfer/preview"),
        body.clone(),
    )
    .await;
    let stand = if s == StatusCode::OK {
        v["stand"].as_i64().expect("stand")
    } else {
        0
    };
    let mut body = body;
    body["stand"] = json!(stand);
    post(app, cookie, &format!("{PFAD}/{p}/transfer"), body).await
}

async fn einsatz_anzahl(app: &axum::Router, cookie: &str) -> usize {
    get(app, cookie, "/api/incidents")
        .await
        .as_array()
        .unwrap()
        .len()
}

/// Importiert die Lage Stadtfest und liefert die Kennung der Demo-Planung.
async fn stadtfest_planung(app: &axum::Router, admin: &str) -> i64 {
    let (s, v) = anfrage(app, "POST", "/api/demo-data/stadtfest", admin, None).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    get(app, admin, PFAD)
        .await
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["bezeichnung"] == "Stadtfest Musterstadt")
        .expect("Demo-Planung")["id"]
        .as_i64()
        .unwrap()
}

/// Eine kleine Planung mit einem Posten, einem Block, einer Stamm-Person und einem Helfer.
async fn kleine_planung(app: &axum::Router, cookie: &str, name: &str) -> (i64, i64) {
    let mia = stammpersonal_anlegen(app, cookie, "Mia Muster").await;
    let (s, plan) = post(
        app,
        cookie,
        PFAD,
        json!({"bezeichnung": name, "von": "2027-03-13 08:00:00", "bis": "2027-03-13 23:00:00"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    let p = plan["kopf"]["id"].as_i64().unwrap();
    let (s, helfer) = post(
        app,
        cookie,
        &format!("{PFAD}/{p}/helpers"),
        json!({"name": "Nora Exempel", "telefon": "0170 1234567", "organisation": "Helferkreis"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{helfer}");
    let nora = helfer["id"].as_i64().unwrap();
    let (s, plan) = post(
        app,
        cookie,
        &format!("{PFAD}/{p}/posts"),
        json!({"bezeichnung": "Streife 2", "art": "einheit", "soll_anzahl": 2}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    let posten = plan["posten"][0]["id"].as_i64().unwrap();
    let (s, plan) = post(
        app,
        cookie,
        &format!("{PFAD}/{p}/blocks"),
        json!({"posten_id": posten, "von": "2027-03-13 14:00:00", "bis": "2027-03-13 17:00:00",
               "personen": [{"art": "stamm", "personal_id": mia},
                            {"art": "helfer", "helfer_id": nora}]}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    (p, mia)
}

#[tokio::test]
async fn stadtfest_in_neuen_einsatz_danach_schreibgeschuetzt_und_zweiter_aufruf_409() {
    let (app, pool) = setup_mit_optionen(AN).await;
    let admin = admin(&app).await;
    let p = stadtfest_planung(&app, &admin).await;
    let vorher = get(&app, &admin, &format!("{PFAD}/{p}")).await;
    let einsaetze = einsatz_anzahl(&app, &admin).await;
    let abschnitte_gesamt = || async {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM einsatzabschnitt")
            .fetch_one(&pool)
            .await
            .unwrap()
    };
    let abschnitte_vorher = abschnitte_gesamt().await;

    // Die Vorschau legt probehalber an und schreibt nichts.
    let (s, vorschau) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/transfer/preview"),
        json!({"ziel": {"art": "neu"}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{vorschau}");
    assert_eq!(vorschau["uebernehmbar"], true, "{vorschau}");
    let z = &vorschau["zaehlung"];
    assert_eq!(z["einheiten_neu"], 4, "Streifen, Sanitätswache, KTW: {z}");
    assert_eq!(z["uhs_neu"], 1, "{z}");
    assert_eq!(z["helfer_neu"], 2, "{z}");
    // Die Abschnitte der Planung entstehen mit, in der Reihenfolge der Posten (LLH-1609).
    assert_eq!(z["abschnitte_neu"], 3, "{z}");
    assert_eq!(
        vorschau["abschnitte_neu"],
        json!(["Marktplatz", "Festmeile", "Bühne"]),
        "{vorschau}"
    );
    for posten in vorschau["posten"].as_array().unwrap() {
        assert_eq!(
            posten["abschnitt_neu"],
            posten.get("abschnitt").is_some(),
            "nur der KTW hat keinen Abschnitt: {posten}"
        );
    }
    assert!(
        !vorschau["meldungen"].to_string().contains("nicht gefunden"),
        "{vorschau}"
    );
    assert_eq!(
        abschnitte_gesamt().await,
        abschnitte_vorher,
        "Vorschau legt keinen Abschnitt an"
    );
    assert_eq!(
        z["bloecke_neu"].as_i64().unwrap(),
        vorher["bloecke"].as_array().unwrap().len() as i64,
        "{z}"
    );
    assert_eq!(
        einsatz_anzahl(&app, &admin).await,
        einsaetze,
        "Vorschau legt keinen Einsatz an"
    );

    let (s, ergebnis) = uebernehmen(&app, &admin, p, json!({"ziel": {"art": "neu"}})).await;
    assert_eq!(s, StatusCode::OK, "{ergebnis}");
    let einsatz = ergebnis["einsatz_id"].as_i64().unwrap();
    assert_eq!(einsatz_anzahl(&app, &admin).await, einsaetze + 1);
    let e = get(&app, &admin, &format!("/api/incidents/{einsatz}")).await;
    assert_eq!(e["bezeichnung"], "Stadtfest Musterstadt");
    assert_eq!(e["einsatzart"], vorher["kopf"]["einsatzart"]);
    assert_eq!(e["meine_rolle"], "einsatzleitung");
    let plan = get(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/reliefs/shift-plan"),
    )
    .await;
    assert_eq!(
        plan["bloecke"].as_array().unwrap().len(),
        vorher["bloecke"].as_array().unwrap().len(),
        "jeder Block der Planung im Plan des Einsatzes"
    );
    let etb = system_etb_inhalte(&app, &admin, einsatz).await;
    assert!(
        etb.iter().any(
            |t| t.starts_with("Planung „Stadtfest Musterstadt“ übernommen:")
                && t.contains("3 Abschnitte neu")
        ),
        "ETB nennt die Planung und die neuen Abschnitte: {etb:?}"
    );
    assert!(
        etb.iter().any(|t| t == "Abschnitt «Festmeile» angelegt"),
        "{etb:?}"
    );

    // Jede Einheit und UHS steht im Abschnitt ihres Postens; der KTW hat keinen.
    assert_eq!(
        abschnitt_namen(&pool, einsatz).await,
        ["Marktplatz", "Festmeile", "Bühne"]
    );
    let s = |x: &str| Some(x.to_string());
    assert_eq!(
        posten_abschnitte(&pool, einsatz).await,
        [
            ("KTW Musterstadt 87-85".to_string(), None),
            ("Sanitätswache Bühne".to_string(), s("Bühne")),
            ("Streife 1".to_string(), s("Festmeile")),
            ("Streife 2".to_string(), s("Festmeile")),
            ("UHS Marktplatz".to_string(), s("Marktplatz")),
        ]
    );

    // Die Planung trägt die Übernahme und ihre Kennzahlen von dann.
    let nachher = ergebnis["planung"].clone();
    let u = &nachher["kopf"]["uebernahme"];
    assert_eq!(u["einsatz_id"], einsatz, "{u}");
    assert_eq!(u["einsatznummer"], e["einsatznummer_intern"], "{u}");
    assert!(u["at"].is_string(), "{u}");
    assert_eq!(nachher["kennzahlen"], vorher["kennzahlen"]);
    let liste = get(&app, &admin, PFAD).await;
    let eintrag = liste
        .as_array()
        .unwrap()
        .iter()
        .find(|x| x["id"] == p)
        .unwrap();
    assert_eq!(eintrag["uebernahme"]["einsatz_id"], einsatz);
    assert_eq!(eintrag["kennzahlen"], vorher["kennzahlen"]);

    // Danach nur lesen und löschen.
    let posten = vorher["posten"][0]["id"].as_i64().unwrap();
    let block = &vorher["bloecke"][0];
    for (methode, pfad, body) in [
        (
            "PATCH",
            format!("{PFAD}/{p}"),
            json!({"version": vorher["kopf"]["version"], "ort": "Anderswo"}),
        ),
        (
            "POST",
            format!("{PFAD}/{p}/posts"),
            json!({"bezeichnung": "Neu", "art": "einheit"}),
        ),
        (
            "PATCH",
            format!("{PFAD}/{p}/posts/{posten}"),
            json!({"bezeichnung": "Umbenannt"}),
        ),
        (
            "PATCH",
            format!("{PFAD}/{p}/blocks/{}", block["id"]),
            json!({"version": block["version"], "notiz": "x"}),
        ),
        (
            "POST",
            format!("{PFAD}/{p}/helpers"),
            json!({"name": "Spät Dazu"}),
        ),
        (
            "POST",
            format!("{PFAD}/{p}/transfer/preview"),
            json!({"ziel": {"art": "neu"}}),
        ),
        (
            "POST",
            format!("{PFAD}/{p}/transfer"),
            json!({"ziel": {"art": "neu"}, "stand": 0}),
        ),
    ] {
        let (s, v) = anfrage_json(&app, methode, &pfad, &admin, Some(&body)).await;
        assert_eq!(s, StatusCode::CONFLICT, "{methode} {pfad}: {v}");
    }
    assert_eq!(
        einsatz_anzahl(&app, &admin).await,
        einsaetze + 1,
        "zweiter Aufruf legt nichts an"
    );
    let (s, _) = anfrage(&app, "DELETE", &format!("{PFAD}/{p}"), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "Löschen bleibt erlaubt");
}

/// LLH-2299 (Entscheidung Ruben 08.12.2026): Eine Planung geht nie in einen laufenden Einsatz.
/// Das frühere Ziel ist 400, in Vorschau und Übernahme; Planung und Einsatz bleiben unberührt.
#[tokio::test]
async fn laufender_einsatz_ist_kein_ziel_mehr() {
    let app = setup().await;
    let admin = admin(&app).await;
    let (p, _) = kleine_planung(&app, &admin, "Konzert").await;
    let einsatz = einsatz_anlegen_mit(&app, &admin, "Konzert").await;
    let ziel = json!({"ziel": {"art": "einsatz", "einsatz_id": einsatz}});

    let (s, v) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/transfer/preview"),
        ziel.clone(),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    let mut body = ziel;
    body["stand"] = json!(0);
    let (s, v) = post(&app, &admin, &format!("{PFAD}/{p}/transfer"), body).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");

    let plan = get(&app, &admin, &format!("{PFAD}/{p}")).await;
    assert!(plan["kopf"].get("uebernahme").is_none(), "{plan}");
    let schichtplan = get(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/reliefs/shift-plan"),
    )
    .await;
    assert!(
        schichtplan["bloecke"].as_array().unwrap().is_empty(),
        "{schichtplan}"
    );
}

/// Helfer der Planung kommen mit der Herkunft „vorplanung“, Stamm-Personal mit festem Bezug.
#[tokio::test]
async fn helfer_mit_herkunft_und_stamm_mit_bezug() {
    let app = setup().await;
    let admin = admin(&app).await;
    let (p, mia) = kleine_planung(&app, &admin, "Konzert").await;
    let ziel = json!({"ziel": {"art": "neu"}});

    let (s, vorschau) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/transfer/preview"),
        ziel.clone(),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{vorschau}");
    let person = |name: &str| {
        vorschau["personen"]
            .as_array()
            .unwrap()
            .iter()
            .find(|x| x["name"] == name)
            .unwrap()
            .clone()
    };
    let nora = person("Nora Exempel");
    assert_eq!(nora["ziel"]["art"], "neu", "{nora}");
    assert_eq!(nora["herkunft"], "vorplanung");
    let mia_v = person("Mia Muster");
    assert_eq!(mia_v["ziel"]["personal_id"], mia, "{mia_v}");
    assert_eq!(mia_v["grund"], "bezug");

    let (s, ergebnis) = uebernehmen(&app, &admin, p, ziel).await;
    assert_eq!(s, StatusCode::OK, "{ergebnis}");
    assert_eq!(ergebnis["zaehlung"]["einheiten_neu"], 1);
    assert_eq!(ergebnis["zaehlung"]["helfer_neu"], 1);
    let einsatz = ergebnis["einsatz_id"].as_i64().unwrap();
    let plan = get(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/reliefs/shift-plan"),
    )
    .await;
    let bloecke = plan["bloecke"].as_array().unwrap();
    assert_eq!(bloecke.len(), 1, "{plan}");
    assert_eq!(bloecke[0]["personen"].as_array().unwrap().len(), 2);
    let helfer = &plan["helfer"][0];
    assert_eq!(helfer["name"], "Nora Exempel", "{plan}");
    assert_eq!(helfer["herkunft"], "vorplanung", "{plan}");
}

/// LLH-1858: Ein umnummerierter Einsatz wird endgültig gelöscht. Seine alte Nummer kann inzwischen
/// ein anderer tragen (umnummeriert wird nur, wenn sie belegt ist), also nennt die Planung die
/// zuletzt getragene aus dem Löschprotokoll (wie `einsatz::abraeumen` es schreibt), nicht die von
/// der Übernahme.
#[tokio::test]
async fn nach_dem_loeschen_nennt_die_planung_die_nummer_aus_dem_loeschprotokoll() {
    let (app, pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let (p, _) = kleine_planung(&app, &admin, "Konzert").await;
    let (s, ergebnis) = uebernehmen(&app, &admin, p, json!({"ziel": {"art": "neu"}})).await;
    assert_eq!(s, StatusCode::OK, "{ergebnis}");
    let einsatz = ergebnis["einsatz_id"].as_i64().unwrap();
    for sql in [
        "UPDATE einsatz SET einsatznummer_intern = 'E-2099-0042' WHERE id = ?1",
        "INSERT INTO aufbewahrung_loeschprotokoll (org_id, einsatz_id, art, einsatznummer_intern, \
            nummer_jahr, nummer_lfd, abgeschlossen_at, geschwaerzt_at, geloescht_at) \
         SELECT org_id, id, 'verwahrt', einsatznummer_intern, nummer_jahr, nummer_lfd, \
            abgeschlossen_at, geschwaerzt_at, '2027-04-01 00:00:00' FROM einsatz WHERE id = ?1",
        "DELETE FROM einsatz WHERE id = ?1",
    ] {
        sqlx::query(sql).bind(einsatz).execute(&pool).await.unwrap();
    }
    let kopf = get(&app, &admin, &format!("{PFAD}/{p}")).await;
    assert_eq!(
        kopf["kopf"]["uebernahme"]["einsatznummer"], "E-2099-0042",
        "Kopf: zuletzt getragene Nummer"
    );
    let liste = get(&app, &admin, PFAD).await;
    let eintrag = liste
        .as_array()
        .unwrap()
        .iter()
        .find(|x| x["id"] == p)
        .unwrap();
    assert_eq!(
        eintrag["uebernahme"]["einsatznummer"], "E-2099-0042",
        "Liste: zuletzt getragene Nummer"
    );
}

/// LLH-1858: Bekommt der Einsatz nach der Übernahme eine neue Nummer (Führungswechsel, LLH-1703),
/// zeigen Kopf und Liste die neue; ist der Einsatz ohne Nummer im Löschprotokoll gelöscht (als
/// Spiegel abgeräumt, Demo-Daten entfernt), die bei der Übernahme gemerkte.
#[tokio::test]
async fn uebernommene_planung_zeigt_die_aktuelle_einsatznummer() {
    let (app, pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let (p, _) = kleine_planung(&app, &admin, "Konzert").await;
    let (s, ergebnis) = uebernehmen(&app, &admin, p, json!({"ziel": {"art": "neu"}})).await;
    assert_eq!(s, StatusCode::OK, "{ergebnis}");
    let einsatz = ergebnis["einsatz_id"].as_i64().unwrap();
    let gemerkt = ergebnis["planung"]["kopf"]["uebernahme"]["einsatznummer"].clone();
    assert!(gemerkt.is_string(), "{ergebnis}");

    let nummer = |kopf: Value, liste: Value| {
        let eintrag = liste
            .as_array()
            .unwrap()
            .iter()
            .find(|x| x["id"] == p)
            .unwrap()
            .clone();
        (
            kopf["kopf"]["uebernahme"]["einsatznummer"].clone(),
            eintrag["uebernahme"]["einsatznummer"].clone(),
        )
    };

    sqlx::query("UPDATE einsatz SET einsatznummer_intern = 'E-2099-0042' WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let (kopf, liste) = nummer(
        get(&app, &admin, &format!("{PFAD}/{p}")).await,
        get(&app, &admin, PFAD).await,
    );
    assert_eq!(kopf, "E-2099-0042", "Kopf zeigt die neue Nummer");
    assert_eq!(liste, "E-2099-0042", "Liste zeigt die neue Nummer");

    sqlx::query("DELETE FROM einsatz WHERE id = ?")
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
    let (kopf, liste) = nummer(
        get(&app, &admin, &format!("{PFAD}/{p}")).await,
        get(&app, &admin, PFAD).await,
    );
    assert_eq!(kopf, gemerkt, "ohne Einsatz die gemerkte Nummer");
    assert_eq!(liste, gemerkt, "ohne Einsatz die gemerkte Nummer");
}

#[tokio::test]
async fn ziel_und_rechte() {
    let app = setup().await;
    let admin = admin(&app).await;
    let (p, _) = kleine_planung(&app, &admin, "Konzert").await;
    let vorschau = format!("{PFAD}/{p}/transfer/preview");

    // Ohne Recht zu planen 403, vor dem Ziel.
    benutzer_anlegen(&app, &admin, "beobachter", "keine").await;
    let beob = login_cookie(&app, "beobachter", "beobachterpw1").await;
    let (s, _) = post(&app, &beob, &vorschau, json!({"ziel": {"art": "neu"}})).await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    // Eine unbekannte Art des Ziels oder eine fremde Vorlage: 400.
    let (s, _) = post(
        &app,
        &admin,
        &vorschau,
        json!({"ziel": {"art": "irgendwo"}}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, v) = post(
        &app,
        &admin,
        &vorschau,
        json!({"ziel": {"art": "neu", "vorlage_id": 999999}}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");

    // Die Planung bleibt dabei unberührt und übernehmbar.
    let plan = get(&app, &admin, &format!("{PFAD}/{p}")).await;
    assert!(plan["kopf"].get("uebernahme").is_none(), "{plan}");
}

#[tokio::test]
async fn block_ohne_soll_bleibt_ohne_soll_auch_mit_vorlage() {
    let (app, pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let org: i64 = sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&pool)
        .await
        .unwrap();
    let typ: i64 = sqlx::query_scalar("SELECT id FROM einheit_typ WHERE org_id = ? LIMIT 1")
        .bind(org)
        .fetch_one(&pool)
        .await
        .unwrap();
    let vorlage: i64 = sqlx::query_scalar(
        "INSERT INTO einheit_vorlage (org_id, name, typ_id, soll_fuehrer, soll_unterfuehrer, \
         soll_mannschaft) VALUES (?, 'SanTrupp', ?, 0, 1, 2) RETURNING id",
    )
    .bind(org)
    .bind(typ)
    .fetch_one(&pool)
    .await
    .unwrap();
    let (s, plan) = post(
        &app,
        &admin,
        PFAD,
        json!({"bezeichnung": "Konzert", "von": "2027-03-13 08:00:00", "bis": "2027-03-13 23:00:00"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    let p = plan["kopf"]["id"].as_i64().unwrap();
    let (s, plan) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/posts"),
        json!({"bezeichnung": "Trupp", "art": "einheit", "einheit_vorlage_id": vorlage}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    let posten = plan["posten"][0]["id"].as_i64().unwrap();
    for (von, bis, soll) in [
        ("2027-03-13 10:00:00", "2027-03-13 12:00:00", json!(null)),
        ("2027-03-13 12:00:00", "2027-03-13 14:00:00", json!(1)),
    ] {
        let (s, v) = post(
            &app,
            &admin,
            &format!("{PFAD}/{p}/blocks"),
            json!({"posten_id": posten, "von": von, "bis": bis, "soll_anzahl": soll}),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }

    let (s, ergebnis) = uebernehmen(
        &app,
        &admin,
        p,
        json!({"ziel": {"art": "neu"}, "entscheidungen": {"posten": {
            format!("posten-{posten}"): {"art": "neu", "einheit_vorlage_id": vorlage}}}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{ergebnis}");
    let einsatz = ergebnis["einsatz_id"].as_i64().unwrap();
    let plan = get(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/reliefs/shift-plan"),
    )
    .await;
    let bloecke = plan["bloecke"].as_array().unwrap();
    assert_eq!(bloecke.len(), 2, "{plan}");
    assert!(
        bloecke[0].get("soll_anzahl").is_none(),
        "leer bleibt leer, nicht das Soll 3 der Vorlage: {plan}"
    );
    assert_eq!(bloecke[1]["soll_anzahl"], 1, "{plan}");
}

#[tokio::test]
async fn posten_ohne_block_wird_einheit() {
    let app = setup().await;
    let admin = admin(&app).await;
    let (s, plan) = post(
        &app,
        &admin,
        PFAD,
        json!({"bezeichnung": "Konzert", "von": "2027-03-13 08:00:00", "bis": "2027-03-13 23:00:00"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    let p = plan["kopf"]["id"].as_i64().unwrap();
    for body in [
        json!({"bezeichnung": "Reserve", "art": "einheit"}),
        json!({"bezeichnung": "UHS Bühne", "art": "uhs", "uhs_typ": "behandlungsplatz"}),
    ] {
        let (s, v) = post(&app, &admin, &format!("{PFAD}/{p}/posts"), body).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }

    // Beide Posten entstehen, obwohl kein Block sie braucht.
    let (s, ergebnis) = uebernehmen(&app, &admin, p, json!({"ziel": {"art": "neu"}})).await;
    assert_eq!(s, StatusCode::OK, "{ergebnis}");
    assert_eq!(ergebnis["zaehlung"]["einheiten_neu"], 1, "{ergebnis}");
    assert_eq!(ergebnis["zaehlung"]["uhs_neu"], 1, "{ergebnis}");
    let neu = ergebnis["einsatz_id"].as_i64().unwrap();
    let einheiten = get(&app, &admin, &format!("/api/incidents/{neu}/units")).await;
    assert!(einheiten.to_string().contains("\"Reserve\""), "{einheiten}");
    let uhs = get(&app, &admin, &format!("/api/incidents/{neu}/uhs")).await;
    assert!(uhs.to_string().contains("\"UHS Bühne\""), "{uhs}");
}

/// LLH-1611: Eine Qualifikation, die nach dem Planen deaktiviert wird, nennt die Vorschau mit
/// ihrem Namen, nicht mit ihrer Nummer; übernommen wird sie nicht.
#[tokio::test]
async fn deaktivierte_qualifikation_nennt_die_vorschau_mit_namen() {
    let app = setup().await;
    let admin = admin(&app).await;
    let (s, q) = post(
        &app,
        &admin,
        "/api/qualifications",
        json!({"label": "Bootsführer"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{q}");
    let q = q["id"].as_i64().unwrap();
    let (s, plan) = post(
        &app,
        &admin,
        PFAD,
        json!({"bezeichnung": "Regatta", "von": "2027-03-13 08:00:00", "bis": "2027-03-13 23:00:00"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    let p = plan["kopf"]["id"].as_i64().unwrap();
    let (s, plan) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/posts"),
        json!({"bezeichnung": "Boot 1", "art": "einheit"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    let posten = plan["posten"][0]["id"].as_i64().unwrap();
    let (s, v) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/blocks"),
        json!({"posten_id": posten, "von": "2027-03-13 10:00:00", "bis": "2027-03-13 12:00:00",
               "soll_anzahl": 2, "quali_soll": [{"qualifikation_id": q, "anzahl": 1}]}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/qualifications/{q}/deactivate"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");

    let (s, vorschau) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/transfer/preview"),
        json!({"ziel": {"art": "neu"}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{vorschau}");
    let texte: Vec<&str> = vorschau["meldungen"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["text"].as_str().unwrap())
        .collect();
    assert!(
        texte.contains(&"Qualifikation «Bootsführer» deaktiviert, ausgelassen"),
        "{vorschau}"
    );
    assert!(
        !texte.iter().any(|t| t.contains(&format!("#{q}"))),
        "keine Nummer: {vorschau}"
    );
    assert_eq!(vorschau["uebernehmbar"], true, "{vorschau}");
}

/// Der Stand der Planung aus einer Vorschau „neuer Einsatz“ (LLH-1610).
async fn stand(app: &axum::Router, cookie: &str, p: i64) -> i64 {
    let (s, v) = post(
        app,
        cookie,
        &format!("{PFAD}/{p}/transfer/preview"),
        json!({"ziel": {"art": "neu"}}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v["stand"].as_i64().expect("stand in der Vorschau")
}

/// LLH-1610: Ändert jemand die Planung zwischen Vorschau und „Übernehmen“, ist die Übernahme 409
/// und schreibt nichts; die Planung bleibt beschreibbar, mit dem neuen Stand geht es.
#[tokio::test]
async fn geaenderte_planung_seit_der_vorschau_ist_409_und_bleibt_beschreibbar() {
    let app = setup().await;
    let admin = admin(&app).await;
    let (p, _) = kleine_planung(&app, &admin, "Konzert").await;
    let einsaetze = einsatz_anzahl(&app, &admin).await;
    let ziel = json!({"art": "neu"});
    let uebernahme = format!("{PFAD}/{p}/transfer");

    let alt = stand(&app, &admin, p).await;

    // Ohne Stand 400, vor allem anderen.
    let (s, v) = post(&app, &admin, &uebernahme, json!({"ziel": ziel})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");

    // Jemand anderes verlängert den Block nach der Vorschau.
    let plan = get(&app, &admin, &format!("{PFAD}/{p}")).await;
    let block = &plan["bloecke"][0];
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{PFAD}/{p}/blocks/{}", block["id"]),
        &admin,
        Some(&json!({"version": block["version"], "bis": "2027-03-13 19:00:00"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (s, v) = post(
        &app,
        &admin,
        &uebernahme,
        json!({"ziel": ziel, "stand": alt}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(
        einsatz_anzahl(&app, &admin).await,
        einsaetze,
        "kein Einsatz angelegt"
    );
    let plan = get(&app, &admin, &format!("{PFAD}/{p}")).await;
    assert!(plan["kopf"].get("uebernahme").is_none(), "{plan}");

    // Die Planung bleibt beschreibbar.
    let posten = plan["posten"][0]["id"].as_i64().unwrap();
    let (s, v) = anfrage_json(
        &app,
        "PATCH",
        &format!("{PFAD}/{p}/posts/{posten}"),
        &admin,
        Some(&json!({"bezeichnung": "Streife 3"})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    // Mit dem Stand einer neuen Vorschau übernimmt sie, was diese zeigt.
    let neu = stand(&app, &admin, p).await;
    assert!(neu > alt, "{neu} > {alt}");
    let (s, v) = post(
        &app,
        &admin,
        &uebernahme,
        json!({"ziel": ziel, "stand": neu}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let einsatz = v["einsatz_id"].as_i64().unwrap();
    let schichtplan = get(
        &app,
        &admin,
        &format!("/api/incidents/{einsatz}/reliefs/shift-plan"),
    )
    .await;
    assert_eq!(
        schichtplan["bloecke"][0]["bis"], "2027-03-13 19:00:00",
        "{schichtplan}"
    );
}

/// LLH-1610: Jeder Schreibweg der Planung erhöht ihren Stand, die Vorschau selbst nicht.
#[tokio::test]
async fn jeder_schreibweg_erhoeht_den_stand() {
    let app = setup().await;
    let admin = admin(&app).await;
    let (p, _) = kleine_planung(&app, &admin, "Konzert").await;
    let mut zuletzt = stand(&app, &admin, p).await;
    assert_eq!(
        stand(&app, &admin, p).await,
        zuletzt,
        "Vorschau zählt nicht"
    );

    let plan = get(&app, &admin, &format!("{PFAD}/{p}")).await;
    let streife = plan["posten"][0]["id"].as_i64().unwrap();
    let helfer = plan["helfer"][0]["id"].as_i64().unwrap();

    // (Methode, Pfad, Körper) je Schreibweg; Kennungen, die erst entstehen, holt `plan` danach.
    let schritte: Vec<(&str, String, Option<Value>)> = vec![
        (
            "PATCH",
            format!("{PFAD}/{p}"),
            Some(json!({"version": plan["kopf"]["version"], "ort": "Stadtpark"})),
        ),
        (
            "POST",
            format!("{PFAD}/{p}/posts"),
            Some(json!({"bezeichnung": "Reserve", "art": "einheit", "schichtlaenge_minuten": 120})),
        ),
        (
            "PATCH",
            format!("{PFAD}/{p}/posts/{streife}"),
            Some(json!({"abschnitt": "Nord"})),
        ),
        (
            "POST",
            format!("{PFAD}/{p}/helpers"),
            Some(json!({"name": "Spät Dazu"})),
        ),
        (
            "PATCH",
            format!("{PFAD}/{p}/helpers/{helfer}"),
            Some(json!({"telefon": "0170 7654321"})),
        ),
        (
            "POST",
            format!("{PFAD}/{p}/agenda-items"),
            Some(json!({"bezeichnung": "Einlass", "zeitpunkt_at": "2027-03-13 17:00:00"})),
        ),
    ];
    for (methode, pfad, body) in schritte {
        let (s, v) = anfrage_json(&app, methode, &pfad, &admin, body.as_ref()).await;
        assert!(s.is_success(), "{methode} {pfad}: {s} {v}");
        let jetzt = stand(&app, &admin, p).await;
        assert!(jetzt > zuletzt, "{methode} {pfad}: {jetzt} > {zuletzt}");
        zuletzt = jetzt;
    }

    // Wege mit Kennungen, die eben entstanden sind.
    let plan = get(&app, &admin, &format!("{PFAD}/{p}")).await;
    let reserve = plan["posten"]
        .as_array()
        .unwrap()
        .iter()
        .find(|x| x["bezeichnung"] == "Reserve")
        .unwrap()["id"]
        .as_i64()
        .unwrap();
    let spaet = plan["helfer"]
        .as_array()
        .unwrap()
        .iter()
        .find(|x| x["name"] == "Spät Dazu")
        .unwrap()["id"]
        .as_i64()
        .unwrap();
    let einlass = plan["programmpunkte"][0]["id"].as_i64().unwrap();
    let schritte: Vec<(&str, String, Option<Value>)> = vec![
        (
            "PUT",
            format!("{PFAD}/{p}/posts/order"),
            Some(json!({"posten_ids": [reserve, streife]})),
        ),
        (
            "POST",
            format!("{PFAD}/{p}/blocks"),
            Some(json!({"posten_id": reserve, "von": "2027-03-13 09:00:00",
                        "bis": "2027-03-13 11:00:00"})),
        ),
        (
            "POST",
            format!("{PFAD}/{p}/generate"),
            Some(json!({"posten_id": reserve, "von": "2027-03-13 18:00:00",
                        "bis": "2027-03-13 22:00:00"})),
        ),
        (
            "PATCH",
            format!("{PFAD}/{p}/agenda-items/{einlass}"),
            Some(json!({"bezeichnung": "Einlass Bühne"})),
        ),
        ("DELETE", format!("{PFAD}/{p}/agenda-items/{einlass}"), None),
        ("DELETE", format!("{PFAD}/{p}/helpers/{spaet}"), None),
    ];
    for (methode, pfad, body) in schritte {
        let (s, v) = anfrage_json(&app, methode, &pfad, &admin, body.as_ref()).await;
        assert!(s.is_success(), "{methode} {pfad}: {s} {v}");
        let jetzt = stand(&app, &admin, p).await;
        assert!(jetzt > zuletzt, "{methode} {pfad}: {jetzt} > {zuletzt}");
        zuletzt = jetzt;
    }

    // Block ändern und löschen, zuletzt den Posten samt Blöcken.
    let plan = get(&app, &admin, &format!("{PFAD}/{p}")).await;
    let block = plan["bloecke"]
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["von"] == "2027-03-13 09:00:00")
        .unwrap()
        .clone();
    let schritte: Vec<(&str, String, Option<Value>)> = vec![
        (
            "PATCH",
            format!("{PFAD}/{p}/blocks/{}", block["id"]),
            Some(json!({"version": block["version"], "notiz": "Funk prüfen"})),
        ),
        (
            "DELETE",
            format!(
                "{PFAD}/{p}/blocks/{}?version={}",
                block["id"],
                block["version"].as_i64().unwrap() + 1
            ),
            None,
        ),
        (
            "DELETE",
            format!("{PFAD}/{p}/posts/{reserve}?mit_bloecken=true"),
            None,
        ),
    ];
    for (methode, pfad, body) in schritte {
        let (s, v) = anfrage_json(&app, methode, &pfad, &admin, body.as_ref()).await;
        assert!(s.is_success(), "{methode} {pfad}: {s} {v}");
        let jetzt = stand(&app, &admin, p).await;
        assert!(jetzt > zuletzt, "{methode} {pfad}: {jetzt} > {zuletzt}");
        zuletzt = jetzt;
    }

    // Ein abgelehnter Schreibweg (409) rollt den Stand mit zurück.
    let (s, _) = anfrage_json(
        &app,
        "PATCH",
        &format!("{PFAD}/{p}"),
        &admin,
        Some(&json!({"version": 0, "ort": "Veraltet"})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(stand(&app, &admin, p).await, zuletzt, "Fehler zählt nicht");
}

/// Legt in der Planung `p` einen Posten (ohne Block) an.
async fn posten_anlegen(app: &axum::Router, cookie: &str, p: i64, body: Value) {
    let (s, v) = post(app, cookie, &format!("{PFAD}/{p}/posts"), body).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
}

/// LLH-1609: Die Abschnitte der Posten entstehen im neuen Einsatz mit, jeder Name einmal, auch
/// in anderer Schreibweise; die Vorschau schreibt keinen.
#[tokio::test]
async fn abschnitte_der_posten_entstehen_einmal_je_name() {
    let (app, pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let (s, plan) = post(
        &app,
        &admin,
        PFAD,
        json!({"bezeichnung": "Konzert", "von": "2027-03-13 08:00:00", "bis": "2027-03-13 23:00:00"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    let p = plan["kopf"]["id"].as_i64().unwrap();
    for body in [
        json!({"bezeichnung": "Streife 1", "art": "einheit", "abschnitt": "Festmeile"}),
        json!({"bezeichnung": "Streife 2", "art": "einheit", "abschnitt": " festmeile "}),
        json!({"bezeichnung": "UHS Bühne", "art": "uhs", "uhs_typ": "behandlungsplatz",
               "abschnitt": "Bühne"}),
        json!({"bezeichnung": "Reserve", "art": "einheit"}),
    ] {
        posten_anlegen(&app, &admin, p, body).await;
    }
    let abschnitte_gesamt = || async {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM einsatzabschnitt")
            .fetch_one(&pool)
            .await
            .unwrap()
    };
    let vorher = abschnitte_gesamt().await;
    let ziel = json!({"ziel": {"art": "neu"}});

    let (s, vorschau) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/transfer/preview"),
        ziel.clone(),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{vorschau}");
    assert_eq!(
        vorschau["abschnitte_neu"],
        json!(["Festmeile", "Bühne"]),
        "{vorschau}"
    );
    assert_eq!(vorschau["zaehlung"]["abschnitte_neu"], 2, "{vorschau}");
    assert_eq!(
        abschnitte_gesamt().await,
        vorher,
        "Vorschau schreibt nichts"
    );

    let (s, ergebnis) = uebernehmen(&app, &admin, p, ziel).await;
    assert_eq!(s, StatusCode::OK, "{ergebnis}");
    let einsatz = ergebnis["einsatz_id"].as_i64().unwrap();
    assert_eq!(ergebnis["zaehlung"]["abschnitte_neu"], 2, "{ergebnis}");
    assert_eq!(
        abschnitt_namen(&pool, einsatz).await,
        ["Festmeile", "Bühne"]
    );
    let s = |x: &str| Some(x.to_string());
    assert_eq!(
        posten_abschnitte(&pool, einsatz).await,
        [
            ("Reserve".to_string(), None),
            ("Streife 1".to_string(), s("Festmeile")),
            ("Streife 2".to_string(), s("Festmeile")),
            ("UHS Bühne".to_string(), s("Bühne")),
        ]
    );
}

/// Ohne Freigabe des Moduls Einsatzabschnitte entsteht kein Abschnitt; der Posten bleibt ohne
/// und die Vorschau sagt es wie vor LLH-1609. Ausgeblendet trifft es nur Nicht-Admins: eine
/// Führungskraft der Organisation, die den neuen Einsatz leitet.
#[tokio::test]
async fn ohne_modul_abschnitte_bleibt_der_hinweis() {
    let (app, pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let (s, plan) = post(
        &app,
        &admin,
        PFAD,
        json!({"bezeichnung": "Konzert", "von": "2027-03-13 08:00:00", "bis": "2027-03-13 23:00:00"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{plan}");
    let p = plan["kopf"]["id"].as_i64().unwrap();
    posten_anlegen(
        &app,
        &admin,
        p,
        json!({"bezeichnung": "Streife 1", "art": "einheit", "abschnitt": "Festmeile"}),
    )
    .await;
    let (s, v) = anfrage_json(
        &app,
        "PUT",
        "/api/org-module-settings/einsatzabschnitte",
        &admin,
        Some(&json!({"benoetigte_rolle": null, "sichtbar": false})),
    )
    .await;
    assert!(s.is_success(), "{s}: {v}");
    benutzer_anlegen(&app, &admin, "kraft", "fuehrungskraft").await;
    let kraft = login_cookie(&app, "kraft", "kraftpw1").await;
    let ziel = json!({"ziel": {"art": "neu"}});

    let (s, vorschau) = post(
        &app,
        &kraft,
        &format!("{PFAD}/{p}/transfer/preview"),
        ziel.clone(),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{vorschau}");
    assert_eq!(vorschau["abschnitte_neu"], json!([]), "{vorschau}");
    assert!(
        vorschau["meldungen"]
            .to_string()
            .contains("Abschnitt «Festmeile» nicht gefunden"),
        "{vorschau}"
    );
    let (s, ergebnis) = uebernehmen(&app, &kraft, p, ziel).await;
    assert_eq!(s, StatusCode::OK, "{ergebnis}");
    let einsatz = ergebnis["einsatz_id"].as_i64().unwrap();
    assert!(abschnitt_namen(&pool, einsatz).await.is_empty());
    assert_eq!(
        posten_abschnitte(&pool, einsatz).await,
        [("Streife 1".to_string(), None)]
    );
}

/// LLH-2299: „Als Kopie anlegen“. Eine übernommene Planung wird als offene Kopie angelegt, um
/// ganze Tage verschoben (Uhrzeit in der Zone der Organisation bleibt) und mit allem, was sie
/// trägt; die Kopie lässt sich wieder übernehmen, mit neuen Helfern.
#[tokio::test]
async fn kopie_einer_uebernommenen_planung_ist_offen_verschoben_und_wieder_uebernehmbar() {
    let app = setup().await;
    let admin = admin(&app).await;
    let (p, mia) = kleine_planung(&app, &admin, "Konzert").await;
    let (s, v) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/agenda-items"),
        json!({"bezeichnung": "Einlass", "zeitpunkt_at": "2027-03-13 17:00:00"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, ergebnis) = uebernehmen(&app, &admin, p, json!({"ziel": {"art": "neu"}})).await;
    assert_eq!(s, StatusCode::OK, "{ergebnis}");
    let quelle = get(&app, &admin, &format!("{PFAD}/{p}")).await;

    // Sa 13.03.2027 → Sa 11.03.2028, beide Winterzeit: dieselbe UTC-Uhrzeit.
    let (s, kopie) = post(
        &app,
        &admin,
        &format!("{PFAD}/{p}/copy"),
        json!({"bezeichnung": "Konzert 2028", "erster_tag": "2028-03-11"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{kopie}");
    let k = kopie["kopf"]["id"].as_i64().unwrap();
    assert_ne!(k, p);
    assert!(
        kopie["kopf"].get("uebernahme").is_none(),
        "Kopie ist offen: {kopie}"
    );
    assert_eq!(kopie["kopf"]["bezeichnung"], "Konzert 2028");
    assert_eq!(kopie["kopf"]["von"], "2028-03-11 08:00:00");
    assert_eq!(kopie["kopf"]["bis"], "2028-03-11 23:00:00");
    assert_eq!(kopie["posten"][0]["bezeichnung"], "Streife 2", "{kopie}");
    assert_eq!(kopie["posten"][0]["soll_anzahl"], 2, "{kopie}");
    let block = &kopie["bloecke"][0];
    assert_eq!(block["von"], "2028-03-11 14:00:00", "{block}");
    assert_eq!(block["bis"], "2028-03-11 17:00:00", "{block}");
    let personen = block["personen"].as_array().unwrap();
    assert_eq!(personen.len(), 2, "{block}");
    let nora = &kopie["helfer"][0];
    assert_eq!(nora["name"], "Nora Exempel");
    assert_ne!(nora["id"], quelle["helfer"][0]["id"], "neuer Helfer");
    assert!(personen.iter().any(|x| x["personal_id"] == mia), "{block}");
    assert!(
        personen.iter().any(|x| x["helfer_id"] == nora["id"]),
        "eingeteilt ist der neue Helfer: {block}"
    );
    assert_eq!(kopie["programmpunkte"][0]["bezeichnung"], "Einlass");
    assert_eq!(
        kopie["programmpunkte"][0]["zeitpunkt_at"],
        "2028-03-11 17:00:00"
    );
    // Die Quelle bleibt, wie sie ist.
    assert_eq!(get(&app, &admin, &format!("{PFAD}/{p}")).await, quelle);

    let (s, ergebnis) = uebernehmen(&app, &admin, k, json!({"ziel": {"art": "neu"}})).await;
    assert_eq!(s, StatusCode::OK, "{ergebnis}");
    assert_eq!(ergebnis["zaehlung"]["helfer_neu"], 1, "{ergebnis}");
    assert_eq!(ergebnis["zaehlung"]["bloecke_neu"], 1, "{ergebnis}");
}

/// Ohne ersten Tag behält die Kopie die Zeiten. Bezeichnung doppelt 409, ein ungültiger Tag 400,
/// ohne Recht 403, eine fremde oder unbekannte Planung 404.
#[tokio::test]
async fn kopie_ohne_tag_grenzen_und_rechte() {
    let (app, pool) = setup_mit_pool().await;
    let admin = admin(&app).await;
    let (p, _) = kleine_planung(&app, &admin, "Konzert").await;
    let pfad = format!("{PFAD}/{p}/copy");

    let (s, kopie) = post(
        &app,
        &admin,
        &pfad,
        json!({"bezeichnung": "Konzert (Kopie)"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{kopie}");
    assert_eq!(kopie["kopf"]["von"], "2027-03-13 08:00:00");
    assert_eq!(kopie["bloecke"][0]["von"], "2027-03-13 14:00:00");

    let (s, v) = post(
        &app,
        &admin,
        &pfad,
        json!({"bezeichnung": "konzert (kopie)"}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    let (s, v) = post(
        &app,
        &admin,
        &pfad,
        json!({"bezeichnung": "Konzert X", "erster_tag": "13.03.2028"}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    let (s, v) = post(&app, &admin, &pfad, json!({"bezeichnung": "  "})).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    let (s, v) = post(
        &app,
        &admin,
        &pfad,
        json!({"bezeichnung": "Konzert 2300", "erster_tag": "2300-03-13"}),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::BAD_REQUEST,
        "außerhalb des Jahresbereichs: {v}"
    );

    benutzer_anlegen(&app, &admin, "beobachter", "keine").await;
    let beob = login_cookie(&app, "beobachter", "beobachterpw1").await;
    let (s, _) = post(&app, &beob, &pfad, json!({"bezeichnung": "Konzert Y"})).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    fremde_org_anlegen(&pool, "Andere", "fremd", "fremdpw12", "fuehrungskraft").await;
    let fremd = login_cookie(&app, "fremd", "fremdpw12").await;
    let (s, _) = post(&app, &fremd, &pfad, json!({"bezeichnung": "Konzert Z"})).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = post(
        &app,
        &admin,
        &format!("{PFAD}/999999/copy"),
        json!({"bezeichnung": "Konzert Z"}),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}
