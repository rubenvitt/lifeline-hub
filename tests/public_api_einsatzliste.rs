//! Liste der laufenden Einsätze der Org für Fremdsysteme (LLH-2564, ADR-0186): Scope
//! `einsaetze:list` ohne Einsatzbezug, Route `GET /api/v1/organization/incidents`, nur der Kopf.

use axum::http::StatusCode;
use lifeline_machine_client::Credentials;
use serde_json::{json, Value};

use crate::common;
use common::maschine::{angebunden_als, jetzt, schluessel, senden, signiert};
use common::{anfrage, anfrage_json, einsatz_anlegen_mit, login_cookie, setup_mit_pool};

const IP: &str = "198.51.100.24";
const LISTE: &str = "/api/v1/organization/incidents";
const EINSAETZE: &str = "/api/v1/incidents";

struct Lage {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    admin: String,
}

async fn lage() -> Lage {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    Lage { app, pool, admin }
}

async fn anbindung(l: &Lage, name: &str, scopes: Value, n: u8) -> Credentials {
    angebunden_als(&l.app, &l.admin, name, scopes, &schluessel(n), IP).await
}

/// Die Schichtplanung der iuk-suite: listet nur.
async fn planung(l: &Lage, n: u8) -> Credentials {
    anbindung(l, "Schichtplanung", json!(["einsaetze:list"]), n).await
}

async fn abruf(l: &Lage, cred: &Credentials, pfad: &str) -> (StatusCode, Value) {
    let jti = uuid::Uuid::new_v4().simple().to_string();
    let (s, _, v) = signiert(&l.app, cred, "GET", pfad, jetzt(), &jti, IP).await;
    (s, v)
}

async fn ids(l: &Lage, cred: &Credentials) -> Vec<i64> {
    let (s, v) = abruf(l, cred, LISTE).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v["einsaetze"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["id"].as_i64().unwrap())
        .collect()
}

async fn kopf_patch(l: &Lage, einsatz: i64, body: Value) {
    let (s, v) = anfrage_json(
        &l.app,
        "PATCH",
        &format!("/api/incidents/{einsatz}"),
        &l.admin,
        Some(&body),
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
}

async fn abschliessen(l: &Lage, einsatz: i64) {
    let (s, v) = anfrage(
        &l.app,
        "POST",
        &format!("/api/incidents/{einsatz}/close"),
        &l.admin,
        None,
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
}

async fn begonnen_setzen(l: &Lage, einsatz: i64, wann: &str) {
    sqlx::query("UPDATE einsatz SET begonnen_at = ? WHERE id = ?")
        .bind(wann)
        .bind(einsatz)
        .execute(&l.pool)
        .await
        .unwrap();
}

#[tokio::test]
async fn ohne_freigabe_kommen_die_laufenden_einsaetze_der_org_nur_mit_kopf() {
    let l = lage().await;
    let hochwasser = einsatz_anlegen_mit(&l.app, &l.admin, "Hochwasser").await;
    let stadtfest = einsatz_anlegen_mit(&l.app, &l.admin, "Stadtfest").await;
    kopf_patch(
        &l,
        hochwasser,
        json!({
            "stichwort": "B3",
            "leitstellen_nr": "L-2026-77",
            "einsatzort": "Marktplatz 1",
            "einsatzort_lat": 52.1,
            "einsatzort_lon": 9.3,
            "sachverhalt": "Familie Muster im Keller eingeschlossen",
            "meldende_stelle": "Herr Muster, 0171 000000"
        }),
    )
    .await;
    begonnen_setzen(&l, hochwasser, "2026-12-01 08:00:00").await;
    begonnen_setzen(&l, stadtfest, "2026-12-02 08:00:00").await;
    let cred = planung(&l, 1).await;

    let jti = "jti-org-liste";
    let auth = cred.sign_request("GET", LISTE, b"", jetzt(), jti).unwrap();
    let (s, kopf, body) = senden(
        &l.app,
        "GET",
        LISTE,
        Some(("authorization", auth)),
        vec![],
        IP,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let signatur = kopf
        .get(lifeline_machine_client::RESPONSE_HEADER)
        .expect("Antwort ist signiert")
        .to_str()
        .unwrap();
    cred.verify_response(signatur, jti, 200, &body, jetzt())
        .expect("Signatur gilt für diese Anfrage");
    assert_eq!(kopf.get("cache-control").unwrap(), "no-store");

    let v: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(
        v.as_object().unwrap().keys().collect::<Vec<_>>(),
        ["einsaetze"],
        "kein Cursor: {v}"
    );
    let liste = v["einsaetze"].as_array().unwrap();
    assert_eq!(
        liste.iter().map(|e| e["id"].clone()).collect::<Vec<_>>(),
        [json!(stadtfest), json!(hochwasser)],
        "der zuletzt begonnene zuerst: {v}"
    );
    let e = liste[1].as_object().unwrap();
    assert_eq!(e["bezeichnung"], "Hochwasser");
    assert_eq!(e["stichwort"], "B3");
    assert_eq!(e["einsatzart"], "realeinsatz");
    assert_eq!(e["begonnen_at"], "2026-12-01 08:00:00");
    assert!(e["einsatznummer"].is_string(), "{v}");
    let mut felder: Vec<&str> = e.keys().map(String::as_str).collect();
    felder.sort();
    assert_eq!(
        felder,
        [
            "begonnen_at",
            "bezeichnung",
            "einsatzart",
            "einsatznummer",
            "id",
            "stichwort"
        ]
    );
    let text = String::from_utf8(body).unwrap();
    for fehlt in ["Muster", "Marktplatz", "L-2026-77", "52.1"] {
        assert!(!text.contains(fehlt), "{fehlt} gehört nicht in die Liste");
    }
    // Leeres Stichwort fehlt.
    assert!(!liste[0].as_object().unwrap().contains_key("stichwort"));

    // Ohne Freigabe gibt es keine Freigabezeile; die Liste hängt an keiner.
    let freigaben: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM maschinenzugang_freigabe")
        .fetch_one(&l.pool)
        .await
        .unwrap();
    assert_eq!(freigaben, 0);
}

#[tokio::test]
async fn beendete_geloeschte_und_fremde_einsaetze_fehlen_spiegel_gehoeren_dazu() {
    let l = lage().await;
    let laufend = einsatz_anlegen_mit(&l.app, &l.admin, "Hochwasser").await;
    let beendet = einsatz_anlegen_mit(&l.app, &l.admin, "Stadtfest").await;
    let geloescht = einsatz_anlegen_mit(&l.app, &l.admin, "Probe").await;
    let gespiegelt = einsatz_anlegen_mit(&l.app, &l.admin, "Vom ELW").await;
    let abgerissen = einsatz_anlegen_mit(&l.app, &l.admin, "Abgleich beendet").await;
    abschliessen(&l, beendet).await;
    sqlx::query("UPDATE einsatz SET geloescht_at = datetime('now') WHERE id = ?")
        .bind(geloescht)
        .execute(&l.pool)
        .await
        .unwrap();
    // Beide führt ein ELW, der Hub hält sie als Spiegel. Beim zweiten ist der Abgleich beendet:
    // Ob der ELW ihn noch führt, weiß der Hub nicht, also fehlt er.
    let mut tx = l.pool.begin().await.unwrap();
    sqlx::query("INSERT INTO spiegel_uebernahme (id) VALUES (1)")
        .execute(&mut *tx)
        .await
        .unwrap();
    for (einsatz, beendet_at) in [
        (gespiegelt, None),
        (abgerissen, Some("2026-12-18 08:00:00")),
    ] {
        sqlx::query(
            "INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung, beendet_at) \
             VALUES (?1, 'x/' || ?1, ?2)",
        )
        .bind(einsatz)
        .bind(beendet_at)
        .execute(&mut *tx)
        .await
        .unwrap();
    }
    sqlx::query("DELETE FROM spiegel_uebernahme")
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let (fremde_org, _) = common::fremde_org_anlegen(
        &l.pool,
        "Nachbar-Orga",
        "nachbar",
        "startpw12",
        "fuehrungskraft",
    )
    .await;
    let fremd: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (?, 'Fremd') RETURNING id",
    )
    .bind(fremde_org)
    .fetch_one(&l.pool)
    .await
    .unwrap();

    let cred = planung(&l, 2).await;
    let mut gesehen = ids(&l, &cred).await;
    gesehen.sort();
    let mut erwartet = vec![laufend, gespiegelt];
    erwartet.sort();
    assert_eq!(
        gesehen, erwartet,
        "fremd {fremd}, beendet {beendet}, gelöscht {geloescht}, abgerissen {abgerissen}"
    );
}

#[tokio::test]
async fn die_liste_ersetzt_weder_einsaetze_lesen_noch_die_freigabe() {
    let l = lage().await;
    let einsatz = einsatz_anlegen_mit(&l.app, &l.admin, "Hochwasser").await;

    // Nur auflisten: die Leserouten bleiben zu.
    let liste = planung(&l, 3).await;
    for pfad in [EINSAETZE.to_string(), format!("{EINSAETZE}/{einsatz}")] {
        let (s, v) = abruf(&l, &liste, &pfad).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{pfad}: {v}");
        assert_eq!(v["code"], "missing_scope");
    }
    // Nicht freigebbar: das Paneel des Einsatzes bietet den Zugang nicht an.
    let (s, _) = anfrage(
        &l.app,
        "PUT",
        &format!(
            "/api/incidents/{einsatz}/integrations/{}/grant",
            liste.zugang_id
        ),
        &l.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "ohne Einsatzbezug keine Freigabe");

    // Nur lesen: die Liste der Org bleibt zu.
    let buch = anbindung(&l, "Einsatzbuch", json!(["einsaetze:read"]), 4).await;
    let (s, v) = abruf(&l, &buch, LISTE).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    assert_eq!(v["code"], "missing_scope");

    // Beide zusammen: `incidents` zeigt weiter nur den freigegebenen (hier keinen).
    let beides = anbindung(&l, "Beides", json!(["einsaetze:read", "einsaetze:list"]), 5).await;
    assert_eq!(ids(&l, &beides).await, [einsatz]);
    let (s, v) = abruf(&l, &beides, EINSAETZE).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["einsaetze"], json!([]), "ohne Freigabe leer: {v}");
}

#[tokio::test]
async fn events_mit_der_liste_oeffnet_keine_ereignisart() {
    let l = lage().await;
    let cred = anbindung(&l, "Planung", json!(["einsaetze:list", "events:read"]), 6).await;
    let einsatz = einsatz_anlegen_mit(&l.app, &l.admin, "Hochwasser").await;
    kopf_patch(&l, einsatz, json!({ "stichwort": "B3" })).await;
    let (s, v) = abruf(&l, &cred, "/api/v1/events").await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["events"], json!([]), "{v}");
}

#[tokio::test]
async fn jeder_abruf_zaehlt_im_abrufprotokoll() {
    let l = lage().await;
    let cred = planung(&l, 7).await;
    ids(&l, &cred).await;
    ids(&l, &cred).await;
    let zahl: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(anzahl), 0) FROM maschine_abruf WHERE zugang_id = ? AND route LIKE '%organization/incidents%'",
    )
    .bind(&cred.zugang_id)
    .fetch_one(&l.pool)
    .await
    .unwrap();
    assert_eq!(zahl, 2);
}

/// Am ELW, der sich für die Org beim Hub meldet, gilt der Zugang nicht (ADR-0186): Die Liste
/// kommt vom Hub, der die Einsätze des ELW als Spiegel kennt.
#[tokio::test]
async fn am_gekoppelten_elw_lehnt_die_liste_mit_instanz_gekoppelt_ab() {
    let l = lage().await;
    einsatz_anlegen_mit(&l.app, &l.admin, "Hochwasser").await;
    let cred = planung(&l, 6).await;
    let org: i64 = sqlx::query_scalar("SELECT org_id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&l.pool)
        .await
        .unwrap();
    let kopplung: i64 = sqlx::query_scalar(
        "INSERT INTO instanz_kopplung (gegenueber_kennung, gegenueber_schluessel, gegenueber_name, \
         richtung, gegenueber_adresse, zustand, art) VALUES ('hub-1', 'X', 'Hub', 'meldet_sich', \
         'https://hub.example', 'aktiv', 'standard') RETURNING id",
    )
    .fetch_one(&l.pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, fremde_org_name) \
         VALUES (?, ?, 'hub-1/1', 'Kreis')",
    )
    .bind(kopplung)
    .bind(org)
    .execute(&l.pool)
    .await
    .unwrap();

    let (s, _) = abruf(&l, &cred, LISTE).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    let (_, liste) = anfrage_json(&l.app, "GET", "/api/admin/integrations", &l.admin, None).await;
    let zeile = liste["zugaenge"]
        .as_array()
        .unwrap()
        .iter()
        .find(|z| z["id"] == cred.zugang_id.as_str())
        .cloned()
        .unwrap();
    assert_eq!(zeile["letzte_ablehnung"]["grund"], "instanz_gekoppelt");
}
