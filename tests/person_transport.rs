//! Transport einer Person (LLH-1325, Change `y18v58dt-pat-kern`, Spec `personen-transport`,
//! design.md D2/D5/D6): ein voller Stand je Eintrag, der jüngste ist aktuell, nur ein
//! Prioritätswechsel steht im ETB, Art und Fachrichtung nie in ETB oder Live-Kanal.

use axum::http::StatusCode;
use serde_json::{json, Value};
use std::time::Duration;

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einsatz_anlegen, fremde_org_anlegen, login_cookie, person_anlegen,
    recv_until_tag, rolle_setzen, setup_mit_pool, setup_mit_pool_und_live, system_etb_inhalte,
};

/// Jetzt plus `versatz_sek` als Wire-Zeitstempel (UTC, `YYYY-MM-DD HH:MM:SS`).
fn zeit(versatz_sek: i64) -> String {
    (chrono::Utc::now() + chrono::Duration::seconds(versatz_sek))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string()
}

/// Verlegt das Anlegen der Person in die Vergangenheit, damit ein nachgereichter Stand nicht auf
/// das Anlegen gekappt wird.
async fn angelegt_vor(pool: &sqlx::SqlitePool, person: i64, minuten: i64) {
    sqlx::query("UPDATE einsatz_person SET erfasst_at = ? WHERE id = ?")
        .bind(zeit(-60 * minuten))
        .bind(person)
        .execute(pool)
        .await
        .unwrap();
}

async fn post(app: &axum::Router, cookie: &str, pfad: &str, body: Value) -> (StatusCode, Value) {
    anfrage(app, "POST", pfad, cookie, Some(&body.to_string())).await
}

fn pfad(e: i64, p: i64) -> String {
    format!("/api/incidents/{e}/persons/{p}/transport")
}

async fn detail(app: &axum::Router, cookie: &str, e: i64, p: i64) -> Value {
    let (s, v) = anfrage(
        app,
        "GET",
        &format!("/api/incidents/{e}/persons/{p}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

/// Die ETB-Systemtexte, die eine Transportpriorität nennen.
async fn transport_etb(app: &axum::Router, cookie: &str, e: i64) -> Vec<String> {
    system_etb_inhalte(app, cookie, e)
        .await
        .into_iter()
        .filter(|i| i.contains("Transport"))
        .collect()
}

#[tokio::test]
async fn festgelegter_stand_steht_in_liste_detail_und_verlauf() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "dringlich", "art": "liegend", "fachrichtung": "unfallchirurgie"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["prioritaet"], "dringlich");
    assert!(
        v["erfasst_von"].is_i64() && v["zeitpunkt_at"].is_string() && v["erfasst_at"].is_string()
    );

    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        None,
    )
    .await;
    let zeile = &liste[0];
    assert_eq!(zeile["transport_prioritaet"], "dringlich");
    assert_eq!(zeile["transport_art"], "liegend");
    assert_eq!(zeile["transport_fachrichtung"], "unfallchirurgie");
    assert_eq!(zeile["transport_at"], v["zeitpunkt_at"]);

    let d = detail(&app, &admin, e, p).await;
    assert_eq!(d["transport_prioritaet"], "dringlich");
    let verlauf = d["transporte"].as_array().unwrap();
    assert_eq!(verlauf.len(), 1);
    assert_eq!(verlauf[0]["id"], v["id"]);
    assert_eq!(verlauf[0]["art"], "liegend");
}

#[tokio::test]
async fn drei_leere_felder_heben_den_transport_auf() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "dringlich", "art": "sitzend"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, v) = post(&app, &admin, &pfad(e, p), json!({})).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    let d = detail(&app, &admin, e, p).await;
    for feld in [
        "transport_prioritaet",
        "transport_art",
        "transport_fachrichtung",
        "transport_at",
    ] {
        assert!(d.get(feld).is_none(), "{feld} fehlt nach dem Aufheben: {d}");
    }
    let verlauf = d["transporte"].as_array().unwrap();
    assert_eq!(verlauf.len(), 2, "die Aufhebung steht im Verlauf");
    assert!(verlauf[0].get("prioritaet").is_none() && verlauf[0].get("art").is_none());
    assert_eq!(
        transport_etb(&app, &admin, e).await,
        [
            "Person R-001: Transportpriorität aufgehoben",
            "Person R-001: Transportpriorität dringlich"
        ]
    );
}

#[tokio::test]
async fn nur_ein_prioritaetswechsel_schreibt_ins_etb() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(
        &app,
        &admin,
        e,
        r#"{"name":"Mustermann","vorname":"Erika"}"#,
    )
    .await;
    for body in [
        json!({"prioritaet": "dringlich", "art": "liegend", "fachrichtung": "unfallchirurgie"}),
        // nur die Fachrichtung
        json!({"prioritaet": "dringlich", "art": "liegend", "fachrichtung": "verbrennung"}),
        // nur die Art
        json!({"prioritaet": "dringlich", "art": "mit_notarzt", "fachrichtung": "verbrennung"}),
        // ohne Priorität, aber mit Art: die Priorität ist aufgehoben
        json!({"art": "mit_notarzt"}),
        json!({"art": "sitzend"}),
        json!({"prioritaet": "sofort", "art": "sitzend", "fachrichtung": "psychiatrie"}),
    ] {
        let (s, v) = post(&app, &admin, &pfad(e, p), body).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }
    let etb = transport_etb(&app, &admin, e).await;
    assert_eq!(
        etb,
        [
            "Person R-001: Transportpriorität sofort",
            "Person R-001: Transportpriorität aufgehoben",
            "Person R-001: Transportpriorität dringlich",
        ],
        "kein Eintrag für einen reinen Art- oder Fachrichtungswechsel"
    );
    // Pseudonym: weder Name noch Art noch Fachrichtung im ETB.
    for i in system_etb_inhalte(&app, &admin, e).await {
        for wort in [
            "Mustermann",
            "Erika",
            "liegend",
            "sitzend",
            "mit_notarzt",
            "Notarzt",
            "unfallchirurgie",
            "Unfallchirurgie",
            "verbrennung",
            "Verbrennung",
            "psychiatrie",
            "Psychiatrie",
        ] {
            assert!(!i.contains(wort), "ETB-Leak ({wort}): {i}");
        }
    }
}

#[tokio::test]
async fn live_kanal_traegt_etb_und_person_ohne_art_und_fachrichtung() {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let mut rx = live.abonniere(e);
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "art": "liegend", "fachrichtung": "geburtshilfe"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let etb = recv_until_tag(&mut rx, "etb", Duration::from_secs(2)).await;
    let person = recv_until_tag(&mut rx, "person", Duration::from_secs(2)).await;
    for n in [&etb, &person] {
        for wort in ["liegend", "geburtshilfe", "sofort"] {
            assert!(!n.data.contains(wort), "Live-Leak ({wort}): {}", n.data);
        }
    }
    let v: Value = serde_json::from_str(&person.data).unwrap();
    assert_eq!(
        v.as_object().unwrap().len(),
        2,
        "nur einsatz_id und person_id: {v}"
    );
}

#[tokio::test]
async fn beobachter_darf_nicht_und_fremde_org_ist_403() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let beob = benutzer_anlegen(&app, &admin, "beobacht", "keine").await;
    rolle_setzen(&app, &admin, e, beob, "beobachter").await;
    let beob = login_cookie(&app, "beobacht", "beobachtpw1").await;
    fremde_org_anlegen(&pool, "Fremd-Orga", "fremd", "fremdpw1", "fuehrungskraft").await;
    let fremd = login_cookie(&app, "fremd", "fremdpw1").await;
    for cookie in [&beob, &fremd] {
        let (s, v) = post(&app, cookie, &pfad(e, p), json!({"prioritaet": "sofort"})).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{v}");
    }
    assert!(detail(&app, &admin, e, p).await["transporte"]
        .as_array()
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn unbekannter_katalogwert_ist_400() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    for body in [
        json!({"prioritaet": "eilig"}),
        json!({"art": "fliegend"}),
        json!({"fachrichtung": "zahnmedizin"}),
    ] {
        let (s, v) = post(&app, &admin, &pfad(e, p), body.clone()).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{body}: {v}");
    }
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "normal", "zeitpunkt_at": zeit(600)}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "Zukunft");
    assert!(detail(&app, &admin, e, p).await["transporte"]
        .as_array()
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn storniert_409_vermisst_und_abgemeldet_422() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let storniert = person_anlegen(&app, &admin, e, "{}").await;
    let (s, _) = anfrage(
        &app,
        "DELETE",
        &format!("/api/incidents/{e}/persons/{storniert}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, storniert),
        json!({"prioritaet": "sofort"}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");

    for status in ["vermisst", "abgemeldet"] {
        let p = person_anlegen(&app, &admin, e, "{}").await;
        let (s, _) = anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{e}/persons/{p}/status"),
            &admin,
            Some(&json!({"status": status}).to_string()),
        )
        .await;
        assert_eq!(s, StatusCode::OK);
        let (s, v) = post(&app, &admin, &pfad(e, p), json!({"prioritaet": "sofort"})).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{status}: {v}");
    }
}

#[tokio::test]
async fn replay_derselben_client_id_legt_einen_stand_und_einen_etb_eintrag_an() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let andere = person_anlegen(&app, &admin, e, "{}").await;
    let body = json!({"prioritaet": "dringlich", "client_id": "tr-1"});
    let (s1, v1) = post(&app, &admin, &pfad(e, p), body.clone()).await;
    let (s2, v2) = post(&app, &admin, &pfad(e, p), body.clone()).await;
    assert_eq!(
        (s1, s2),
        (StatusCode::CREATED, StatusCode::CREATED),
        "{v1} {v2}"
    );
    assert_eq!(
        v1["id"], v2["id"],
        "der Replay liefert den gespeicherten Stand"
    );
    assert_eq!(
        detail(&app, &admin, e, p).await["transporte"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        transport_etb(&app, &admin, e).await.len(),
        1,
        "kein zweiter ETB-Eintrag"
    );

    let (s, v) = post(&app, &admin, &pfad(e, andere), body.clone()).await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "Schlüssel einer anderen Person: {v}"
    );

    // Nach dem Abschluss kommt der Replay noch zurück, ein neuer Stand nicht mehr.
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (s, replay) = post(&app, &admin, &pfad(e, p), body).await;
    assert_eq!(s, StatusCode::CREATED, "{replay}");
    assert_eq!(replay["id"], v1["id"]);
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "client_id": "tr-2"}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
}

#[tokio::test]
async fn nachgereichter_aelterer_stand_aendert_den_cache_nicht() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    angelegt_vor(&pool, p, 30).await;
    let (s, aktuell) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "art": "liegend"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);

    // Vor 20 min ohne Netz „normal“ vorgemerkt, vor 10 min „normal, sitzend“.
    let frueh = zeit(-1200);
    let spaeter = zeit(-600);
    for (t, body, cid) in [
        (&frueh, json!({"prioritaet": "normal"}), "off-1"),
        (
            &spaeter,
            json!({"prioritaet": "normal", "art": "sitzend"}),
            "off-2",
        ),
    ] {
        let mut body = body;
        body["zeitpunkt_at"] = json!(t);
        body["client_id"] = json!(cid);
        let (s, v) = post(&app, &admin, &pfad(e, p), body).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        assert_eq!(v["zeitpunkt_at"], t.as_str(), "die Erfassungszeit gilt");
    }

    let d = detail(&app, &admin, e, p).await;
    assert_eq!(
        d["transport_prioritaet"], "sofort",
        "der jüngste Stand bleibt aktuell"
    );
    assert_eq!(d["transport_art"], "liegend");
    assert_eq!(d["transport_at"], aktuell["zeitpunkt_at"]);
    let folge: Vec<&str> = d["transporte"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["zeitpunkt_at"].as_str().unwrap())
        .collect();
    assert_eq!(
        folge,
        [
            aktuell["zeitpunkt_at"].as_str().unwrap(),
            spaeter.as_str(),
            frueh.as_str()
        ],
        "zeitliche Folge, jüngster zuerst"
    );

    // Der erste Nachtrag wechselt die Priorität (vorher keine), der zweite nicht.
    let (_, etb) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/etb"),
        &admin,
        None,
    )
    .await;
    let nachtraege: Vec<&Value> = etb
        .as_array()
        .unwrap()
        .iter()
        .filter(|z| z["inhalt"].as_str().unwrap().contains("nachgetragen"))
        .collect();
    assert_eq!(nachtraege.len(), 1, "{etb}");
    assert_eq!(
        nachtraege[0]["inhalt"],
        "Person R-001: Transportpriorität normal, nachgetragen, aktuelle Priorität bleibt sofort"
    );
    assert_eq!(
        nachtraege[0]["ereigniszeit"],
        frueh.as_str(),
        "ETB trägt die Erfassungszeit"
    );
    assert!(
        !transport_etb(&app, &admin, e)
            .await
            .iter()
            .any(|i| i == "Person R-001: Transportpriorität normal"),
        "kein Eintrag, der den aktuellen Stand behauptet"
    );
}

/// Review A3 (Spec `personen-transport`, „Nur die Priorität steht im ETB“): ein eingeschobener
/// älterer Stand, der die Priorität gegenüber seinem Vorgänger ändert, nennt im ETB die weiter
/// geltende Priorität wie die Sichtung. Sonst läse das ETB „sofort“ als letzten Stand, obwohl ein
/// späterer Stand ohne eigenen Eintrag „normal“ hält.
#[tokio::test]
async fn eingeschobener_aelterer_stand_nennt_die_aktuelle_prioritaet() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    for (rest, eingeschoben, erwartet) in [
        (
            json!({"prioritaet": "normal", "art": "liegend"}),
            "sofort",
            "Transportpriorität sofort, nachgetragen, aktuelle Priorität bleibt normal",
        ),
        (
            json!({}),
            "dringlich",
            "Transportpriorität dringlich, nachgetragen, aktuell keine Priorität",
        ),
    ] {
        let p = person_anlegen(&app, &admin, e, "{}").await;
        angelegt_vor(&pool, p, 60).await;
        let (s, _) = post(
            &app,
            &admin,
            &pfad(e, p),
            json!({"prioritaet": "normal", "zeitpunkt_at": zeit(-1800)}),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED);
        let (s, _) = post(&app, &admin, &pfad(e, p), rest).await;
        assert_eq!(s, StatusCode::CREATED);
        let (s, v) = post(
            &app,
            &admin,
            &pfad(e, p),
            json!({"prioritaet": eingeschoben, "zeitpunkt_at": zeit(-900)}),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        let etb = transport_etb(&app, &admin, e).await;
        assert!(
            etb.iter().any(|i| i.ends_with(erwartet)),
            "{erwartet}: {etb:?}"
        );
    }
}

/// LLH-2550: der PZC geht als Teil des Stands mit. Ohne Liste gilt die des Einsatzes (Vorgabe
/// `ost-1.1`), der Cache an der Person trägt Indikation, Dringlichkeit und Liste, der Verlauf
/// dazu die Marke „aus Sichtung“. Ein Stand nur mit PZC ist ein Transport, kein Aufheben.
#[tokio::test]
async fn pzc_steht_im_stand_im_cache_und_im_verlauf() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"pzc_indikation": "332", "pzc_dringlichkeit": 1,
               "pzc_dringlichkeit_aus_sk": true}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["pzc_indikation"], "332");
    assert_eq!(v["pzc_dringlichkeit"], 1);
    assert_eq!(
        v["pzc_liste"], "ost-1.1",
        "ohne Angabe die Liste des Einsatzes"
    );
    assert_eq!(v["pzc_dringlichkeit_aus_sk"], true);

    let d = detail(&app, &admin, e, p).await;
    assert_eq!(d["transport_pzc_indikation"], "332");
    assert_eq!(d["transport_pzc_dringlichkeit"], 1);
    assert_eq!(d["transport_pzc_liste"], "ost-1.1");
    assert_eq!(
        d["transport_at"], v["zeitpunkt_at"],
        "ein Stand nur mit PZC hebt nicht auf"
    );
    assert_eq!(d["gueltige_pzc_liste"], "ost-1.1");
    assert_eq!(d["transporte"][0]["pzc_dringlichkeit_aus_sk"], true);

    // Eine genannte Liste gilt; ohne Dringlichkeit keine Marke, ohne Indikation keine Liste.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "dringlich", "pzc_indikation": "332", "pzc_liste": "by-2023-12",
               "pzc_dringlichkeit_aus_sk": true}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["pzc_liste"], "by-2023-12");
    assert!(v.get("pzc_dringlichkeit_aus_sk").is_none(), "{v}");
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"pzc_dringlichkeit": 3, "pzc_liste": "by-2023-12"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert!(v.get("pzc_liste").is_none(), "{v}");
    assert_eq!(v["pzc_dringlichkeit_aus_sk"], false);

    let (s, _) = post(&app, &admin, &pfad(e, p), json!({})).await;
    assert_eq!(s, StatusCode::CREATED);
    let d = detail(&app, &admin, e, p).await;
    for feld in [
        "transport_pzc_indikation",
        "transport_pzc_dringlichkeit",
        "transport_pzc_liste",
        "transport_at",
    ] {
        assert!(d.get(feld).is_none(), "{feld} fehlt nach dem Aufheben: {d}");
    }
}

/// LLH-2550: unbekannte Liste, Indikation oder Dringlichkeit sind 400 (Katalogwert); eine
/// Dringlichkeit, die die Liste für die Indikation nicht vorsieht (Ost: 332 nur Notfall), ist 422.
#[tokio::test]
async fn pzc_wird_gegen_die_liste_geprueft() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    for body in [
        json!({"pzc_indikation": "999"}),
        json!({"pzc_indikation": "33"}),
        json!({"pzc_dringlichkeit": 0}),
        json!({"pzc_dringlichkeit": 4}),
        json!({"pzc_indikation": "332", "pzc_liste": "bund-9"}),
    ] {
        let (s, v) = post(&app, &admin, &pfad(e, p), body.clone()).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{body}: {v}");
    }
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"pzc_indikation": "332", "pzc_dringlichkeit": 2}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert!(detail(&app, &admin, e, p).await["transporte"]
        .as_array()
        .unwrap()
        .is_empty());
    // In Bayern ist 332 nicht eingeschränkt.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"pzc_indikation": "332", "pzc_dringlichkeit": 2, "pzc_liste": "by-2023-12"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
}

/// LLH-2550 (Entwurf Teil 1, „Datenschutz“): Indikation und Dringlichkeit sind diagnosenah. Weder
/// das ETB noch der Live-Kanal nennen sie; ein reiner PZC-Wechsel schreibt kein ETB.
#[tokio::test]
async fn pzc_steht_nie_im_etb_oder_live_kanal() {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let mut rx = live.abonniere(e);
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "pzc_indikation": "421", "pzc_dringlichkeit": 1}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let etb = recv_until_tag(&mut rx, "etb", Duration::from_secs(2)).await;
    let person = recv_until_tag(&mut rx, "person", Duration::from_secs(2)).await;
    for n in [&etb, &person] {
        for wort in ["421", "Schlaganfall", "pzc", "Notfall", "ost-1.1"] {
            assert!(!n.data.contains(wort), "Live-Leak ({wort}): {}", n.data);
        }
    }
    // Nur der PZC wechselt: kein weiterer Eintrag.
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "pzc_indikation": "332", "pzc_dringlichkeit": 1}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(
        transport_etb(&app, &admin, e).await,
        ["Person R-001: Transportpriorität sofort"]
    );
    for i in system_etb_inhalte(&app, &admin, e).await {
        for wort in ["421", "332", "Schlaganfall", "STEMI", "PZC", "Notfall"] {
            assert!(!i.contains(wort), "ETB-Leak ({wort}): {i}");
        }
    }
}

/// LLH-2552 (Entwurf Teil 4): die Zielklinik ist Teil des vollen Stands. Getrimmt gespeichert,
/// im Cache der Liste und im Verlauf; ein Stand nur mit Zielklinik ist ein Transport. Ein späterer
/// Stand ohne Zielklinik nimmt sie zurück, leer oder nur Leerzeichen heißt keine, und erst alle
/// leeren Felder heben auf.
#[tokio::test]
async fn zielklinik_steht_im_stand_im_cache_und_faellt_ohne_angabe() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"zielklinik": "  Klinikum Musterstadt  "}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["zielklinik"], "Klinikum Musterstadt", "getrimmt");

    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste[0]["transport_zielklinik"], "Klinikum Musterstadt");
    assert_eq!(
        liste[0]["transport_at"], v["zeitpunkt_at"],
        "ein Stand nur mit Zielklinik hebt nicht auf"
    );
    let d = detail(&app, &admin, e, p).await;
    assert_eq!(d["transporte"][0]["zielklinik"], "Klinikum Musterstadt");

    // Ein voller Stand ohne Zielklinik nimmt sie zurück, der Rest bleibt ein Transport.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "dringlich", "zielklinik": "   "}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert!(
        v.get("zielklinik").is_none(),
        "nur Leerzeichen heißt keine: {v}"
    );
    let d = detail(&app, &admin, e, p).await;
    assert!(d.get("transport_zielklinik").is_none(), "{d}");
    assert_eq!(d["transport_prioritaet"], "dringlich");

    // Mit Zielklinik und dann alles leer, auch die Zielklinik: aufgehoben.
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "dringlich", "zielklinik": "Klinikum Musterstadt"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, _) = post(&app, &admin, &pfad(e, p), json!({"zielklinik": ""})).await;
    assert_eq!(s, StatusCode::CREATED);
    let d = detail(&app, &admin, e, p).await;
    for feld in [
        "transport_zielklinik",
        "transport_prioritaet",
        "transport_at",
    ] {
        assert!(d.get(feld).is_none(), "{feld} fehlt nach dem Aufheben: {d}");
    }

    let lang = "K".repeat(201);
    let (s, v) = post(&app, &admin, &pfad(e, p), json!({ "zielklinik": lang })).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
}

/// LLH-2552: der Cache folgt dem jüngsten Stand, auch für Zielklinik und die Marke „aus
/// Sichtung“; ein nachgereichter älterer Stand mit anderer Zielklinik ändert ihn nicht.
#[tokio::test]
async fn zielklinik_und_marke_im_cache_folgen_dem_juengsten_stand() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    angelegt_vor(&pool, p, 30).await;
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "pzc_indikation": "421", "pzc_dringlichkeit": 1,
               "pzc_dringlichkeit_aus_sk": true, "zielklinik": "Klinikum Nord"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let mut alt = json!({"prioritaet": "normal", "zielklinik": "Klinikum Süd"});
    alt["zeitpunkt_at"] = json!(zeit(-600));
    alt["client_id"] = json!("off-z1");
    let (s, v) = post(&app, &admin, &pfad(e, p), alt).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    let (_, liste) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{e}/persons"),
        &admin,
        None,
    )
    .await;
    assert_eq!(liste[0]["transport_zielklinik"], "Klinikum Nord");
    assert_eq!(liste[0]["transport_pzc_dringlichkeit_aus_sk"], true);
    let d = detail(&app, &admin, e, p).await;
    assert_eq!(d["transporte"].as_array().unwrap().len(), 2);
    assert_eq!(d["transporte"][1]["zielklinik"], "Klinikum Süd");

    // Ein jüngerer Stand ohne Marke nimmt sie aus dem Cache.
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "pzc_indikation": "421", "pzc_dringlichkeit": 1,
               "zielklinik": "Klinikum Nord"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let d = detail(&app, &admin, e, p).await;
    assert_eq!(d["transport_pzc_dringlichkeit_aus_sk"], false);
    assert_eq!(d["transport_zielklinik"], "Klinikum Nord");
}

/// LLH-2552: die Zielklinik ist ein Verbringungsort; weder ETB noch Live-Kanal nennen sie, und
/// ein reiner Wechsel der Zielklinik schreibt kein ETB.
#[tokio::test]
async fn zielklinik_steht_nie_im_etb_oder_live_kanal() {
    let (app, _pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let mut rx = live.abonniere(e);
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "zielklinik": "Klinikum Musterstadt"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let etb = recv_until_tag(&mut rx, "etb", Duration::from_secs(2)).await;
    let person = recv_until_tag(&mut rx, "person", Duration::from_secs(2)).await;
    for n in [&etb, &person] {
        assert!(!n.data.contains("Musterstadt"), "Live-Leak: {}", n.data);
    }
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "zielklinik": "Klinikum Nord"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(
        transport_etb(&app, &admin, e).await,
        ["Person R-001: Transportpriorität sofort"]
    );
    for i in system_etb_inhalte(&app, &admin, e).await {
        assert!(!i.contains("Klinikum"), "ETB-Leak: {i}");
    }
}

/// LLH-2744: der Stand beim Öffnen als `erwartet`. Die Akte legt die Priorität fest, während die
/// Anmeldung eine Zielklinik eingetragen hat, und umgekehrt: keiner löscht die Angabe des anderen.
#[tokio::test]
async fn erwartet_uebernimmt_unberuehrte_angaben_vom_aktuellen_stand() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "dringlich", "art": "liegend"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    let beim_oeffnen = json!({"prioritaet": "dringlich", "art": "liegend"});

    // Anmeldung: nur die Zielklinik neu.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "dringlich", "art": "liegend", "zielklinik": "Klinikum Nord",
               "erwartet": beim_oeffnen}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    // Akte, seit vorher offen: Priorität neu, Zielklinik kennt sie nicht.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "art": "liegend", "erwartet": beim_oeffnen}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(
        v["zielklinik"], "Klinikum Nord",
        "die Zielklinik bleibt: {v}"
    );
    assert_eq!(v["prioritaet"], "sofort");

    // Und umgekehrt: eine Anmeldung, die noch „dringlich“ sah, setzt die Priorität nicht zurück.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "dringlich", "art": "liegend", "zielklinik": "Klinikum Süd",
               "erwartet": {"prioritaet": "dringlich", "art": "liegend",
                            "zielklinik": "Klinikum Nord"}}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let d = detail(&app, &admin, e, p).await;
    assert_eq!(d["transport_prioritaet"], "sofort", "{d}");
    assert_eq!(d["transport_zielklinik"], "Klinikum Süd");
    assert_eq!(d["transport_art"], "liegend");
    // Nur der Wechsel auf „sofort“ steht im ETB, nicht ein Zurück auf „dringlich“.
    assert_eq!(
        transport_etb(&app, &admin, e).await,
        [
            "Person R-001: Transportpriorität sofort",
            "Person R-001: Transportpriorität dringlich"
        ],
        "jüngster zuerst"
    );
}

/// LLH-2744: ändern zwei dieselbe Angabe, ist das online 409 `veraltet`, und nichts wird
/// gespeichert. Hat der andere schon denselben Wert gesetzt, gibt es nichts zu entscheiden.
#[tokio::test]
async fn dieselbe_angabe_fremd_geaendert_ist_409_veraltet() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"zielklinik": "Klinikum Nord"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);

    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"zielklinik": "Klinikum Süd", "erwartet": {}}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["grund"], "veraltet");
    let d = detail(&app, &admin, e, p).await;
    assert_eq!(
        d["transport_zielklinik"], "Klinikum Nord",
        "nichts gespeichert"
    );
    assert_eq!(d["transporte"].as_array().unwrap().len(), 1);

    // Schon derselbe Wert: kein Streit.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"zielklinik": "Klinikum Nord", "erwartet": {}}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    // Mit dem frischen Stand als `erwartet` geht die eigene Änderung durch.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"zielklinik": "Klinikum Süd", "erwartet": {"zielklinik": "Klinikum Nord"}}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["zielklinik"], "Klinikum Süd");
}

/// LLH-2744: PZC-Indikation und -Dringlichkeit sind getrennte Angaben; die Liste gehört zur
/// Indikation, die Marke „aus Sichtung“ zur Dringlichkeit.
#[tokio::test]
async fn pzc_teile_werden_einzeln_abgeglichen() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let (s, alt) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"pzc_indikation": "332", "pzc_dringlichkeit": 1, "pzc_dringlichkeit_aus_sk": true}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{alt}");
    let liste = alt["pzc_liste"].clone();
    let beim_oeffnen = json!({"pzc_indikation": "332", "pzc_liste": liste,
                              "pzc_dringlichkeit": 1, "pzc_dringlichkeit_aus_sk": true});
    // Jemand ändert die Indikation.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"pzc_indikation": "421", "pzc_liste": liste, "pzc_dringlichkeit": 1,
               "pzc_dringlichkeit_aus_sk": true, "erwartet": beim_oeffnen}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    // Die Anmeldung, die noch 332 sah, trägt nur die Zielklinik ein.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"pzc_indikation": "332", "pzc_liste": liste, "pzc_dringlichkeit": 1,
               "pzc_dringlichkeit_aus_sk": true, "zielklinik": "Klinikum Nord",
               "erwartet": beim_oeffnen}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["pzc_indikation"], "421", "{v}");
    assert_eq!(v["pzc_liste"], liste);
    assert_eq!(v["pzc_dringlichkeit"], 1);
    assert_eq!(v["pzc_dringlichkeit_aus_sk"], true);
    assert_eq!(v["zielklinik"], "Klinikum Nord");
}

/// LLH-2744: ohne Netz Vorgemerktes hängt nie an einer Rückfrage. Es wird abgeglichen, bei
/// derselben Angabe gilt die eigene, spätere Erfassung. Ein nachgereichter älterer Stand wird
/// Verlauf wie bisher.
#[tokio::test]
async fn vorgemerkt_wird_abgeglichen_ohne_409_und_nachgetragen_bleibt_verlauf() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    angelegt_vor(&pool, p, 30).await;
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "normal", "zeitpunkt_at": zeit(-1500), "client_id": "a-0"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);
    // Online, vor 5 min: Zielklinik und Priorität „dringlich“ (die Leitstelle).
    let (s, _) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "dringlich", "zielklinik": "Klinikum Nord",
               "zeitpunkt_at": zeit(-300), "client_id": "a-1"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED);

    // Am Gerät ohne Netz vor 1 min: Priorität „sofort“ und Art, gesehen hatte es nur „normal“.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "art": "liegend", "zeitpunkt_at": zeit(-60),
               "client_id": "off-1", "erwartet": {"prioritaet": "normal"}}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "kein 409 für Vorgemerktes: {v}");
    assert_eq!(
        v["prioritaet"], "sofort",
        "die spätere eigene Erfassung gilt"
    );
    assert_eq!(v["art"], "liegend");
    assert_eq!(
        v["zielklinik"], "Klinikum Nord",
        "die fremde Angabe bleibt: {v}"
    );

    // Ein älterer Stand (vor 20 min) wird Verlauf, so wie gesendet, und ändert nichts Aktuelles.
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "normal", "art": "sitzend", "zeitpunkt_at": zeit(-1200),
               "client_id": "off-2", "erwartet": {"prioritaet": "normal"}}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["art"], "sitzend");
    assert!(v.get("zielklinik").is_none(), "nicht abgeglichen: {v}");
    let d = detail(&app, &admin, e, p).await;
    assert_eq!(d["transport_prioritaet"], "sofort");
    assert_eq!(d["transport_art"], "liegend");
    assert_eq!(d["transport_zielklinik"], "Klinikum Nord");

    // Der Replay derselben `client_id` liefert den gespeicherten Stand, auch mit `erwartet`.
    let (s, r) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "art": "liegend", "zeitpunkt_at": zeit(-60),
               "client_id": "off-1", "erwartet": {"prioritaet": "normal"}}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    assert_eq!(d["transporte"].as_array().unwrap().len(), 4);
    assert_eq!(r["zielklinik"], "Klinikum Nord");
}

/// LLH-2744: ein unbekannter Katalogwert in `erwartet` ist 400 wie im Stand selbst.
#[tokio::test]
async fn unbekannter_wert_in_erwartet_ist_400() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let p = person_anlegen(&app, &admin, e, "{}").await;
    let (s, v) = post(
        &app,
        &admin,
        &pfad(e, p),
        json!({"prioritaet": "sofort", "erwartet": {"prioritaet": "eilig"}}),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
}
